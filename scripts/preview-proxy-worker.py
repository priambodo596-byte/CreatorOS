#!/usr/bin/env python3
"""Buat preview ringan untuk video chunked CreatorOS.

File library >40 MB disimpan sebagai potongan-potongan di bucket privat
(batas satu objek Supabase 50 MiB), jadi browser tidak punya satu URL utuh
untuk diputar di Video Editor. Worker ini menggabungkan potongannya di
server, membuat proxy MP4 kecil (sisi panjang maks 854, faststart) di
bucket privat yang sama, lalu mencatat metadata.preview_path pada baris
video_imports. Frontend memutar proxy itu lewat signed URL; file asli
tidak diubah dan tetap dipakai untuk export.

Usage:
  preview-proxy-worker.py            proses job pending feature
                                     "video-preview-proxy" (maks 3)
  preview-proxy-worker.py <job-id>   proses satu job

Auth: di VPS memakai SUPABASE_SERVICE_ROLE_KEY dari environment (modul
agent-worker/supabase_api.py); di mesin Muse memakai surrogate connector
custom.supabase-creatoros. Nilai kunci tidak pernah dicetak.
"""
import fcntl
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone

ROOT = os.environ.get("CREATOROS_ROOT") or os.path.dirname(
    os.path.dirname(os.path.abspath(__file__)))
FEATURE = "video-preview-proxy"
MAX_PREVIEW_BYTES = 32 * 1024 * 1024
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import media_storage  # noqa: E402

if os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
    sys.path.insert(0, os.path.join(ROOT, "scripts", "agent-worker"))
    import supabase_api as sb  # noqa: E402

    BASE = sb.SUPABASE_URL

    def api_json(method, path, payload=None, prefer=None):
        return sb.api(method, BASE + path, payload, prefer=prefer, timeout=120)

    def storage_get(bucket, path):
        body = media_storage.download(bucket, path)
        if body is not None:
            return body
        _, body = sb.request_raw(
            "GET", f"{BASE}/storage/v1/object/{bucket}/{path}", timeout=600)
        return body

    def storage_put(bucket, path, raw, content_type):
        if media_storage.configured():
            return media_storage.upload(bucket, path, raw, content_type)
        sb.request_raw(
            "POST", f"{BASE}/storage/v1/object/{bucket}/{path}", raw=raw,
            content_type=content_type, upsert=True, timeout=600)
else:
    import importlib.util
    _spec = importlib.util.spec_from_file_location(
        "video_clipper", os.path.join(ROOT, "scripts", "video-clipper.py"))
    vc = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(vc)
    BASE = vc.BASE
    api_json = vc.api_json

    def storage_get(bucket, path):
        body = media_storage.download(bucket, path)
        if body is not None:
            return body
        _, body = vc.request("GET", f"{BASE}/storage/v1/object/{bucket}/{path}")
        return body

    def storage_put(bucket, path, raw, content_type):
        if media_storage.configured():
            return media_storage.upload(bucket, path, raw, content_type)
        vc.request("POST", f"{BASE}/storage/v1/object/{bucket}/{path}",
                   raw=raw, content_type=content_type, upsert=True)


def now():
    return datetime.now(timezone.utc).isoformat()


def run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(
            f"perintah gagal ({' '.join(cmd[:3])}...): {p.stderr[-500:]}")
    return p


def probe(path):
    out = run(["ffprobe", "-v", "quiet", "-print_format", "json",
               "-show_format", "-show_streams", path]).stdout
    data = json.loads(out)
    duration = float(data["format"]["duration"])
    v = next((s for s in data["streams"] if s["codec_type"] == "video"), {})
    has_audio = any(s["codec_type"] == "audio" for s in data["streams"])
    return duration, int(v.get("width", 0)), int(v.get("height", 0)), has_audio


def get_job(job_id):
    _, jobs = api_json(
        "GET", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}&select=*")
    if not jobs:
        raise RuntimeError(f"job {job_id} tidak ditemukan")
    return jobs[0]


def claim(job_id):
    _, rows = api_json(
        "PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}&status=eq.pending",
        {"status": "in_progress", "started_at": now()},
        prefer="return=representation")
    return bool(rows)


def fail(job_id, message):
    api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
             {"status": "failed", "error_message": message,
              "completed_at": now()},
             prefer="return=minimal")


def download_source(params, tmp):
    bucket = params.get("storage_bucket") or "videos"
    parts = params.get("parts") or []
    src = os.path.join(tmp, "source.mp4")
    if params.get("chunked") or parts:
        if not parts:
            raise RuntimeError("job chunked tapi daftar potongan kosong")
        total = 0
        with open(src, "wb") as f:
            for part in sorted(parts, key=lambda p: p.get("index", 0)):
                body = storage_get(bucket, part["path"])
                expected = part.get("size_bytes")
                if expected is not None and len(body) != expected:
                    raise RuntimeError(
                        f"potongan {part['path']} ukuran {len(body)} "
                        f"!= manifest {expected}")
                f.write(body)
                total += len(body)
                del body
        expected_total = params.get("size_bytes")
        if expected_total is not None and total != expected_total:
            raise RuntimeError(
                f"hasil gabungan {total} byte != ukuran asli {expected_total}")
    else:
        storage_path = params.get("storage_path")
        if not storage_path:
            raise RuntimeError("job tidak punya storage_path")
        with open(src, "wb") as f:
            f.write(storage_get(bucket, storage_path))
    return src


def make_proxy(src, out, duration, width, height, has_audio):
    # Target ukuran aman di bawah batas satu objek 50 MiB dan ringan di HP:
    # bitrate total dibatasi dari durasi, video maks 1000 kbps.
    total_kbps = int(MAX_PREVIEW_BYTES * 8 / 1024 / max(duration, 1.0))
    audio_kbps = 96 if has_audio else 0
    video_kbps = max(250, min(1000, total_kbps - audio_kbps))
    if width >= height:
        scale = "scale='min(854,iw)':-2"
    else:
        scale = "scale=-2:'min(854,ih)'"
    cmd = ["ffmpeg", "-y", "-i", src,
           "-vf", f"{scale},fps=30",
           "-c:v", "libx264", "-preset", "veryfast",
           "-b:v", f"{video_kbps}k", "-maxrate", f"{video_kbps}k",
           "-bufsize", f"{video_kbps * 2}k",
           "-pix_fmt", "yuv420p"]
    if has_audio:
        cmd += ["-c:a", "aac", "-b:a", f"{audio_kbps}k", "-ac", "2"]
    else:
        cmd += ["-an"]
    cmd += ["-movflags", "+faststart", out]
    run(cmd)
    size = os.path.getsize(out)
    if size > 48 * 1024 * 1024:
        raise RuntimeError(f"preview hasil {size} byte masih di atas 48 MiB")
    return size, video_kbps


def process(job):
    job_id = job["id"]
    params = job.get("params") or {}
    import_id = params.get("video_import_id")
    if not import_id:
        raise RuntimeError("job tidak membawa video_import_id")
    _, rows = api_json(
        "GET",
        f"/rest/v1/video_imports?id=eq.{import_id}"
        "&select=id,user_id,name,metadata")
    if not rows:
        raise RuntimeError("baris video_imports tidak ditemukan")
    row = rows[0]
    if row["user_id"] != job["user_id"]:
        raise RuntimeError("pemilik video tidak sama dengan pemilik job")
    metadata = dict(row.get("metadata") or {})
    if metadata.get("preview_path"):
        result = {"feature": FEATURE, "preview_path": metadata["preview_path"],
                  "preview_bucket": metadata.get("preview_bucket", "videos"),
                  "already_ready": True}
        api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                 {"status": "done", "result": result, "completed_at": now(),
                  "error_message": None},
                 prefer="return=minimal")
        return result

    with tempfile.TemporaryDirectory() as tmp:
        src = download_source(params, tmp)
        duration, width, height, has_audio = probe(src)
        out = os.path.join(tmp, "preview.mp4")
        size, video_kbps = make_proxy(
            src, out, duration, width, height, has_audio)
        p_duration, p_width, p_height, _ = probe(out)
        preview_path = f"{job['user_id']}/previews/{import_id}-preview.mp4"
        with open(out, "rb") as f:
            preview_url = storage_put(
                "videos", preview_path, f.read(), "video/mp4")

    # Baca ulang metadata supaya perubahan lain tidak tertimpa.
    _, rows = api_json(
        "GET", f"/rest/v1/video_imports?id=eq.{import_id}&select=metadata")
    metadata = dict((rows or [{}])[0].get("metadata") or {})
    metadata.update({
        "preview_bucket": "videos",
        "preview_path": preview_path,
        "preview_size_bytes": size,
        "preview_width": p_width,
        "preview_height": p_height,
        "preview_duration_seconds": round(p_duration, 2),
        "preview_created_at": now(),
        "preview_status": "ready",
        "preview_url": preview_url,
        "preview_storage": "vps" if preview_url else "supabase",
    })
    metadata.pop("preview_error", None)
    api_json("PATCH", f"/rest/v1/video_imports?id=eq.{import_id}",
             {"metadata": metadata}, prefer="return=minimal")
    result = {
        "feature": FEATURE,
        "video_import_id": import_id,
        "preview_bucket": "videos",
        "preview_path": preview_path,
        "preview_size_bytes": size,
        "preview_width": p_width,
        "preview_height": p_height,
        "preview_duration_seconds": round(p_duration, 2),
        "source_duration_seconds": round(duration, 2),
        "video_kbps": video_kbps,
    }
    api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
             {"status": "done", "result": result,
              "result_text": "Preview ringan siap diputar di Video Editor.",
              "completed_at": now(), "error_message": None},
             prefer="return=minimal")
    return result


def process_one(job_id):
    job = get_job(job_id)
    if job["status"] == "pending":
        if not claim(job_id):
            return {"job": job_id, "status": "sudah diambil worker lain"}
        job = get_job(job_id)
    elif job["status"] != "in_progress":
        return {"job": job_id, "status": job["status"]}
    try:
        result = process(job)
        return {"job": job_id, "status": "done", **result}
    except Exception as e:
        message = f"Worker preview gagal: {e}"
        try:
            fail(job_id, message)
        except Exception:
            pass
        return {"job": job_id, "status": "failed", "error": message}


def main():
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} tidak tersedia; worker preview tidak bisa jalan")
    # Satu proses preview dalam satu waktu (RAM VPS terbatas).
    lock_path = os.path.join(tempfile.gettempdir(), "creatoros-preview-proxy.lock")
    lock_file = open(lock_path, "w")
    try:
        fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print(json.dumps({"ok": True, "skipped": "preview lain sedang dibuat"}))
        return
    if len(sys.argv) > 1:
        print(json.dumps(process_one(sys.argv[1]), ensure_ascii=False))
        return
    # Job in_progress yang ditinggal restart container >10 menit
    # dikembalikan ke pending supaya tidak macet selamanya.
    stale_before = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat().replace("+", "%2B")
    _, stale = api_json(
        "GET",
        "/rest/v1/ai_studio_jobs?status=eq.in_progress"
        f"&params-%3E%3Efeature=eq.{FEATURE}"
        f"&started_at=lt.{stale_before}&select=id&limit=3")
    for j in stale or []:
        api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{j['id']}",
                 {"status": "pending", "started_at": None},
                 prefer="return=minimal")
    _, jobs = api_json(
        "GET",
        "/rest/v1/ai_studio_jobs?status=eq.pending"
        f"&params-%3E%3Efeature=eq.{FEATURE}"
        "&select=id&order=created_at.asc&limit=3")
    results = [process_one(j["id"]) for j in (jobs or [])]
    print(json.dumps({"ok": True, "processed": len(results),
                      "results": results}, ensure_ascii=False))


if __name__ == "__main__":
    main()
