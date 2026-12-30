#!/usr/bin/env python3
"""AI Clipper worker for CreatorOS (personal-first).

Worker model: CreatorOS enqueues an ai_studio_jobs row
(params.feature="video-clipper", params.storage_bucket/storage_path pointing
at a video the user uploaded and confirmed rights to). The always-on agent
worker on Rio's VPS runs this script (no argument = sweep pending jobs);
Muse is only monitor/backup. It downloads the uploaded file from
Supabase Storage, analyse it with ffprobe/ffmpeg (scene cuts, per-second
audio loudness), pick the strongest measured segments, cut up to 3 vertical
9:16 clips, upload them to the public "clips" bucket, and write the result
(timestamp segments, measured reasons, clip URLs) back to the job row.

Scores here are measured signal scores (scene-change density + audio
energy), NOT viral/CTR/retention predictions.

When CreatorOS launches, this worker can be swapped for a provider /
Composio Platform integration; the enqueue/result shape stays the same.

Auth: on the VPS, SUPABASE_SERVICE_ROLE_KEY from the environment (module
agent-worker/supabase_api.py); on Muse's machine, the registered
custom.supabase-creatoros surrogate. Neither value is printed. Fails
honestly when ffmpeg/ffprobe are missing.

Usage:
  python3 scripts/video-clipper.py            # sweep pending jobs (maks 2)
  python3 scripts/video-clipper.py <job-id>   # satu job
"""
import fcntl, json, os, re, shutil, subprocess, sys, tempfile, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone

ROOT = os.environ.get("CREATOROS_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER_MODE = bool(os.environ.get("SUPABASE_SERVICE_ROLE_KEY"))
if SERVER_MODE:
    sys.path.insert(0, os.path.join(ROOT, "scripts", "agent-worker"))
    import supabase_api as _sb  # noqa: E402
else:
    sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
    from dynamic_credentials import add_surrogate_to_request  # noqa: E402

HOST = _sb.HOST if SERVER_MODE else "yjobfhnjitsfaaijwggv.supabase.co"
BASE = _sb.SUPABASE_URL if SERVER_MODE else f"https://{HOST}"
ENV_LOCAL = os.path.expanduser("~/workspace/creatoros/.env.local")
MAX_CLIPS = 3
MAX_CLIP_SECONDS = 60


def anon_key():
    with open(ENV_LOCAL) as f:
        for line in f:
            if line.startswith("NEXT_PUBLIC_SUPABASE_ANON_KEY="):
                return line.strip().split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("NEXT_PUBLIC_SUPABASE_ANON_KEY not found in .env.local")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def request(method, url, payload=None, raw=None, content_type=None, prefer=None, upsert=False):
    if SERVER_MODE:
        data = raw if raw is not None else (json.dumps(payload).encode() if payload is not None else None)
        return _sb.request_raw(method, url, raw=data, content_type=content_type,
                               upsert=upsert, prefer=prefer, timeout=600)
    data = raw if raw is not None else (json.dumps(payload).encode() if payload is not None else None)
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("apikey", anon_key())
    if data:
        req.add_header("Content-Type", content_type or "application/json")
    if prefer:
        req.add_header("Prefer", prefer)
    if upsert:
        req.add_header("x-upsert", "true")
    add_surrogate_to_request(req, "custom.supabase-creatoros", allowed_hosts=[HOST])
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=300) as r:
            body = r.read()
            return r.status, body
    except urllib.error.HTTPError as e:
        raise SystemExit(f"HTTP {e.code} {method} {url}: {e.read().decode(errors='replace')[:400]}")


def api_json(method, path, payload=None, prefer=None):
    status, body = request(method, BASE + path, payload=payload, prefer=prefer)
    return status, (json.loads(body) if body else None)


def now():
    return datetime.now(timezone.utc).isoformat()


def run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise SystemExit(f"command failed: {' '.join(cmd[:3])}... {p.stderr[-500:]}")
    return p


def probe(path):
    out = run(["ffprobe", "-v", "quiet", "-print_format", "json",
               "-show_format", "-show_streams", path]).stdout
    data = json.loads(out)
    duration = float(data["format"]["duration"])
    v = next((s for s in data["streams"] if s["codec_type"] == "video"), {})
    has_audio = any(s["codec_type"] == "audio" for s in data["streams"])
    return duration, int(v.get("width", 0)), int(v.get("height", 0)), has_audio


def scene_cuts(path):
    """Timestamps (s) where ffmpeg scene detection score exceeds 0.35."""
    p = subprocess.run(
        ["ffmpeg", "-i", path, "-vf", "select='gt(scene,0.35)',metadata=print",
         "-f", "null", "-"], capture_output=True, text=True)
    cuts = []
    for m in re.finditer(r"pts_time:([0-9.]+)", p.stderr):
        cuts.append(float(m.group(1)))
    return sorted(set(round(c, 2) for c in cuts))


def loudness_per_second(path, duration):
    """RMS level (dBFS) per second via astats; -inf mapped to -60."""
    p = subprocess.run(
        ["ffmpeg", "-i", path, "-af",
         "astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level",
         "-f", "null", "-"], capture_output=True, text=True)
    levels = []
    for m in re.finditer(r"lavfi\.astats\.Overall\.RMS_level=(-?[0-9.]+|-inf)", p.stderr):
        v = m.group(1)
        levels.append(-60.0 if v == "-inf" else max(-60.0, float(v)))
    # astats reset=1 emits roughly one value per frame-second bucket; if the
    # count differs from duration, resample evenly onto per-second slots.
    seconds = max(1, int(duration))
    if not levels:
        return [-60.0] * seconds
    out = []
    for i in range(seconds):
        idx = min(len(levels) - 1, int(i * len(levels) / seconds))
        out.append(levels[idx])
    return out


def pick_segments(duration, cuts, loudness):
    """Score candidate windows from measured signals only."""
    clip_len = min(30.0, duration / 3) if duration > 45 else min(15.0, duration)
    clip_len = max(3.0, clip_len)
    starts = set()
    t = 0.0
    while t + clip_len <= duration + 0.01:
        starts.add(round(t, 2)); t += max(1.0, clip_len / 3)
    for c in cuts:
        if c + clip_len <= duration + 0.01:
            starts.add(round(max(0.0, c - 1.0), 2))
    if not starts:
        starts = {0.0}
    scored = []
    for s in sorted(starts):
        e = min(duration, s + clip_len)
        seg_cuts = [c for c in cuts if s <= c < e]
        seg_loud = loudness[int(s):max(int(s) + 1, int(e))] or [-60.0]
        avg_loud = sum(seg_loud) / len(seg_loud)
        peak_loud = max(seg_loud)
        # Measured score: scene density + audio energy above -40 dBFS.
        score = len(seg_cuts) * 2.0 + max(0.0, avg_loud + 40.0) / 10.0 + max(0.0, peak_loud + 30.0) / 10.0
        scored.append({"start": round(s, 2), "end": round(e, 2), "score": round(score, 2),
                       "scene_cuts": len(seg_cuts), "avg_loudness_db": round(avg_loud, 1),
                       "peak_loudness_db": round(peak_loud, 1)})
    # Best window in each third of the video, so 3 distinct moments are
    # returned even when the single strongest window sits in the middle.
    chosen = []
    for i in range(MAX_CLIPS):
        lo, hi = duration * i / MAX_CLIPS, duration * (i + 1) / MAX_CLIPS
        pool = [c for c in scored if lo <= (c["start"] + c["end"]) / 2 < hi] or scored
        best = max(pool, key=lambda x: x["score"])
        if best not in chosen:
            chosen.append(best)
    chosen.sort(key=lambda x: x["start"])
    return chosen


def cut_clip(src, seg, title, out_path):
    text = title.replace("'", "").replace(":", " ")[:48]
    vf = ("scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,"
          f"drawtext=text='{text}':fontsize=34:fontcolor=white:borderw=2:bordercolor=black"
          ":x=(w-text_w)/2:y=h-110")
    run(["ffmpeg", "-y", "-ss", str(seg["start"]), "-to", str(seg["end"]), "-i", src,
         "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
         "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out_path])



def _fail(job_id, message):
    try:
        api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                 {"status": "failed", "error_message": message,
                  "completed_at": now()}, prefer="return=minimal")
    except Exception:
        pass


def _resolve_source(job, params):
    """Sumber file dari baris database pemilik job, bukan percaya params.

    Mengembalikan (bucket, storage_path, parts, size_bytes, file_name).
    Job tanpa file tersimpan (mis. metadata YouTube saja) gagal jujur:
    agen tidak mengunduh video orang lain.
    """
    user_id = job["user_id"]
    import_id = params.get("video_import_id")
    if import_id:
        _, rows = api_json(
            "GET", f"/rest/v1/video_imports?id=eq.{import_id}"
                   "&select=id,user_id,name,size_bytes,storage_path,metadata")
        if not rows:
            raise RuntimeError("video library sumber tidak ditemukan")
        row = rows[0]
        if row["user_id"] != user_id:
            raise RuntimeError("pemilik video sumber tidak sama dengan pemilik job")
        if not row.get("storage_path"):
            raise RuntimeError(
                "video ini belum punya file tersimpan di library, jadi agen "
                "tidak bisa memotongnya. Upload file-nya atau simpan dulu "
                "video milikmu ke library.")
        meta = row.get("metadata") or {}
        return (meta.get("storage_bucket") or "videos", row["storage_path"],
                meta.get("parts") or [], row.get("size_bytes"),
                row.get("name") or params.get("file_name"))
    asset_id = params.get("asset_id")
    if asset_id:
        _, rows = api_json(
            "GET", f"/rest/v1/assets?id=eq.{asset_id}"
                   "&select=id,user_id,name,size,storage_path,metadata")
        if not rows:
            raise RuntimeError("asset sumber tidak ditemukan")
        row = rows[0]
        if row["user_id"] != user_id:
            raise RuntimeError("pemilik asset sumber tidak sama dengan pemilik job")
        meta = row.get("metadata") or {}
        storage_path = row.get("storage_path") or meta.get("storage_path")
        if not storage_path:
            raise RuntimeError("asset ini belum punya file tersimpan untuk dipotong")
        return (meta.get("storage_bucket") or "assets", storage_path,
                meta.get("parts") or [], row.get("size"),
                row.get("name") or params.get("file_name"))
    storage_path = params.get("storage_path") or params.get("asset_storage_path")
    if not storage_path:
        raise RuntimeError(
            "job tidak membawa file tersimpan; hanya video milikmu di "
            "library yang bisa dipotong agen. Link/metadata YouTube tidak "
            "diunduh.")
    if not str(storage_path).startswith(f"{user_id}/"):
        raise RuntimeError("path file sumber bukan milik pemilik job")
    bucket = (params.get("storage_bucket")
              or params.get("asset_storage_bucket") or "videos")
    return (bucket, storage_path, params.get("parts") or [],
            params.get("size_bytes"), params.get("file_name"))


def process_job(job_id):
    _, jobs = api_json("GET", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}&select=*")
    if not jobs:
        raise RuntimeError(f"job {job_id} tidak ditemukan")
    job = jobs[0]
    if job["status"] == "pending":
        _, claimed = api_json(
            "PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}&status=eq.pending",
            {"status": "in_progress", "started_at": now()},
            prefer="return=representation")
        if not claimed:
            return {"job": job_id, "status": "sudah diambil worker lain"}
    elif job["status"] != "in_progress":
        return {"job": job_id, "status": job["status"]}
    params = job.get("params") or {}
    user_id = job["user_id"]
    try:
        if params.get("rights_confirmed") is not True:
            raise RuntimeError(
                "konfirmasi hak belum ada: centang pernyataan video ini "
                "milikmu / kamu punya hak mengolahnya, lalu minta lagi.")
        bucket, storage_path, parts, size_bytes, file_name = _resolve_source(job, params)
        with tempfile.TemporaryDirectory() as tmp:
            src = os.path.join(tmp, "source.mp4")
            if parts:
                total = 0
                with open(src, "wb") as f:
                    for part in sorted(parts, key=lambda x: x.get("index", 0)):
                        _, body = request(
                            "GET", f"{BASE}/storage/v1/object/{bucket}/{part['path']}")
                        expected = part.get("size_bytes")
                        if expected is not None and len(body) != expected:
                            raise RuntimeError(
                                f"potongan {part['path']} ukuran {len(body)} != manifest {expected}")
                        f.write(body)
                        total += len(body)
                        del body
                if size_bytes is not None and total != size_bytes:
                    raise RuntimeError(
                        f"hasil gabungan {total} byte != ukuran asli {size_bytes} byte")
            else:
                _, body = request(
                    "GET", f"{BASE}/storage/v1/object/{bucket}/{storage_path}")
                with open(src, "wb") as f:
                    f.write(body)
                del body
            duration, width, height, has_audio = probe(src)
            cuts = scene_cuts(src)
            loudness = (loudness_per_second(src, duration) if has_audio
                        else [-60.0] * max(1, int(duration)))
            segments = pick_segments(duration, cuts, loudness)
            base_title = (file_name or "Klip").rsplit(".", 1)[0]
            clips = []
            for i, seg in enumerate(segments, 1):
                title = f"{base_title} - Klip {i}"
                out_path = os.path.join(tmp, f"clip-{i}.mp4")
                cut_clip(src, seg, title, out_path)
                c_dur, c_w, c_h, c_audio = probe(out_path)
                clip_path = f"{user_id}/{job_id}/clip-{i}.mp4"
                with open(out_path, "rb") as f:
                    raw = f.read()
                sys.path.insert(0, os.path.join(ROOT, "scripts"))
                import media_storage
                if media_storage.configured():
                    public_url = media_storage.upload(
                        "clips", clip_path, raw, "video/mp4")
                else:
                    request("POST", f"{BASE}/storage/v1/object/clips/{clip_path}",
                            raw=raw, content_type="video/mp4", upsert=True)
                    public_url = f"{BASE}/storage/v1/object/public/clips/{clip_path}"
                api_json("POST", "/rest/v1/video_clips", {
                    "user_id": user_id, "title": title, "platform": "shorts",
                    "start_time": seg["start"], "end_time": seg["end"],
                    "duration_seconds": round(c_dur, 2),
                    "status": "generated", "output_url": public_url,
                    "source_video_title": file_name,
                }, prefer="return=minimal")
                api_json("POST", "/rest/v1/assets", {
                    "user_id": user_id, "name": f"{title}.mp4", "type": "video",
                    "category": "clips", "url": public_url,
                    "storage_path": clip_path, "duration": round(c_dur, 2),
                    "size": len(raw),
                    "metadata": {"job_id": job_id, "storage_bucket": "clips",
                                 "storage_path": clip_path,
                                 "source_file_name": file_name,
                                 "start": seg["start"], "end": seg["end"],
                                 "score": seg["score"]},
                }, prefer="return=minimal")
                clips.append({**seg, "title": title, "storage_bucket": "clips",
                              "storage_path": clip_path, "public_url": public_url,
                              "size_bytes": len(raw), "width": c_w,
                              "height": c_h, "duration_seconds": round(c_dur, 2),
                              "has_audio": c_audio})
        lines = [f"Agen Clipper selesai: {len(clips)} klip vertikal 9:16 dari "
                 f"video milikmu ({duration:.1f} detik, {width}x{height}), "
                 f"dikerjakan worker server CreatorOS. Skor adalah skor sinyal "
                 f"terukur (kepadatan scene cut + energi audio), bukan "
                 f"prediksi viral/CTR/retention. Belum dipublish.", ""]
        for i, c in enumerate(clips, 1):
            lines.append(
                f"Klip {i}: {c['start']:.1f}–{c['end']:.1f} detik · skor sinyal {c['score']} · "
                f"{c['scene_cuts']} scene cut · loudness rata-rata {c['avg_loudness_db']} dB, "
                f"puncak {c['peak_loudness_db']} dB\n{c['public_url']}")
        result = {"worker": "agen-server-ffmpeg" if SERVER_MODE else "muse-ffmpeg-cadangan",
                  "feature": "video-clipper",
                  "duration_seconds": round(duration, 2),
                  "width": width, "height": height, "scene_cuts": cuts,
                  "clips": clips}
        api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                 {"status": "done", "result_text": "\n".join(lines),
                  "result": result, "completed_at": now(),
                  "error_message": None}, prefer="return=minimal")
        return {"job": job_id, "status": "done", "clips": [
            {"start": c["start"], "end": c["end"], "score": c["score"],
             "width": c["width"], "height": c["height"],
             "duration_seconds": c["duration_seconds"],
             "has_audio": c["has_audio"], "url": c["public_url"]}
            for c in clips]}
    except Exception as e:
        message = f"Agen Clipper gagal: {e}"
        _fail(job_id, message)
        return {"job": job_id, "status": "failed", "error": message}


def main():
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} tidak tersedia; worker clipper tidak bisa jalan.")
    # Satu proses clipper dalam satu waktu (RAM VPS terbatas).
    lock_path = os.path.join(tempfile.gettempdir(), "creatoros-clipper.lock")
    lock_file = open(lock_path, "w")
    try:
        fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print(json.dumps({"ok": True, "skipped": "clipper lain sedang jalan"}))
        return
    if len(sys.argv) > 1:
        print(json.dumps(process_job(sys.argv[1]), ensure_ascii=False))
        return
    # Job in_progress yang ditinggal restart container >20 menit
    # dikembalikan ke pending supaya tidak macet selamanya.
    stale_before = (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat().replace("+", "%2B")
    _, stale = api_json(
        "GET", "/rest/v1/ai_studio_jobs?status=eq.in_progress"
               "&params-%3E%3Efeature=eq.video-clipper"
               f"&started_at=lt.{stale_before}&select=id&limit=2")
    for j in stale or []:
        api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{j['id']}",
                 {"status": "pending", "started_at": None},
                 prefer="return=minimal")
    _, jobs = api_json(
        "GET", "/rest/v1/ai_studio_jobs?status=eq.pending"
               "&params-%3E%3Efeature=eq.video-clipper"
               "&select=id&order=created_at.asc&limit=2")
    results = [process_job(j["id"]) for j in (jobs or [])]
    print(json.dumps({"ok": True, "processed": len(results),
                      "results": results}, ensure_ascii=False))


if __name__ == "__main__":
    main()
