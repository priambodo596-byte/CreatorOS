#!/usr/bin/env python3
"""Video worker for CreatorOS queue jobs that need the actual video file.

Rio's complaint that started this: Hook Analyzer jobs only carried a file
name ("Video Project.mp4"), so the result was a generic template. The fix
is that feature pages now pass the shared library context
(params.storage_bucket/storage_path from video_imports, see
lib/video-library.ts) and this worker opens the real file with ffmpeg.

Commands:
  prepare-hook <job-id>   Claim a hook-analyzer job, download the uploaded
                          video, extract frames (first seconds + scene
                          starts) into contact sheets the Muse agent can
                          view, upload frame thumbnails, store measured
                          stats + frame URLs in job.result, leave the job
                          in_progress, and print local sheet paths as JSON.
                          The agent then writes hook advice from what it
                          actually sees and finishes with complete-hook.
  complete-hook <job-id> --file result.md
                          Mark the hook job done with the agent's text,
                          preserving the frames/stats in job.result.
  scene-detect <job-id>   Detect scenes (ffmpeg scene cuts + thumbnails),
                          store result.scenes, mark done.
  scene-export <job-id>   Cut params.scenes [{start,end,label}] in order,
                          concat into one MP4, upload to clips bucket,
                          insert video_clips + assets rows, mark done.
  video-editor-export <job-id>
                          Timeline export: params.clips[] each carry their
                          own library context (storage_bucket/storage_path/
                          chunked parts) + start/end trim; every clip is
                          normalized to one canvas (params.output.aspect:
                          source|9:16|16:9), concatenated into one MP4,
                          uploaded to clips bucket, registered in
                          video_clips + assets(category=exports) +
                          video_imports, mark done.
  frame-extract <job-id>  Extract thumbnail candidate frames.
  (tanpa argumen)         Sweep job ekspor timeline pending (maks 2);
                          inilah yang dijalankan loop agen VPS tiap siklus,
                          Muse hanya monitor/cadangan.
  <job-id>                Dispatch on params.feature (scene-detect /
                          scene-export / video-editor-export /
                          frame-extract / prepare-hook).

No transcription/OCR tool is installed on this machine, so spoken words
are NOT transcribed; hook analysis is visual (frames) + measured audio
loudness/scene signals, and results must say so honestly.

Auth: service-role surrogate from custom.supabase-creatoros; apikey header
uses the public anon key from .env.local. Neither value is printed.
Only user-uploaded videos are processed; YouTube links are never downloaded.
"""
import fcntl, importlib.util, json, os, shutil, subprocess, sys, tempfile, urllib.parse
from datetime import datetime, timedelta, timezone

# Reuse the clipper worker's storage/ffmpeg helpers.
_spec = importlib.util.spec_from_file_location(
    "video_clipper", os.path.join(os.path.dirname(os.path.abspath(__file__)), "video-clipper.py"))
vc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(vc)

BASE = vc.BASE
SHEET_DIR = os.path.expanduser(
    "~/workspace/goals/antrean-ai-studio-creatoros/hidden_files")


def now():
    return datetime.now(timezone.utc).isoformat()


def get_job(job_id):
    _, jobs = vc.api_json("GET", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}&select=*")
    if not jobs:
        raise SystemExit(f"job {job_id} tidak ditemukan")
    return jobs[0]


def claim(job_id):
    _, rows = vc.api_json(
        "PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}&status=eq.pending",
        {"status": "in_progress", "started_at": now()}, prefer="return=representation")
    return bool(rows)


def download_source(job, tmp, params=None, dest_name="source.mp4"):
    """Download one stored library file (chunked parts merged + verified).

    params defaults to the job params (single-video jobs); the timeline
    exporter passes each clip's own params so clips can come from
    different library videos/buckets."""
    if params is None:
        params = job.get("params") or {}
    bucket = params.get("storage_bucket") or "videos"
    storage_path = params.get("storage_path")
    if not storage_path:
        raise SystemExit(
            "job tidak punya params.storage_path; video belum terhubung dari "
            "library/upload, jadi isi video tidak bisa diakses worker.")
    src = os.path.join(tmp, dest_name)
    parts = params.get("parts") or []
    if params.get("chunked") or parts:
        if not parts and params.get("manifest_path"):
            _, mbody = vc.request("GET", f"{BASE}/storage/v1/object/{bucket}/{params['manifest_path']}")
            parts = (json.loads(mbody) or {}).get("parts") or []
        if not parts:
            raise SystemExit("job chunked tapi manifest/potongan tidak ditemukan.")
        total = 0
        with open(src, "wb") as f:
            for part in sorted(parts, key=lambda p: p.get("index", 0)):
                _, body = vc.request("GET", f"{BASE}/storage/v1/object/{bucket}/{part['path']}")
                expected = part.get("size_bytes")
                if expected is not None and len(body) != expected:
                    raise SystemExit(f"potongan {part['path']} ukuran {len(body)} != manifest {expected}")
                f.write(body)
                total += len(body)
        expected_total = params.get("size_bytes")
        if expected_total is not None and total != expected_total:
            raise SystemExit(f"hasil gabungan {total} byte != ukuran asli {expected_total} byte")
    else:
        # Bucket tercatat bisa salah (mis. render pipeline ada di "clips"
        # tetapi draft lama tidak mencatat bucket sehingga ditebak
        # "videos"). Pulihkan sendiri: coba bucket lain, lalu perbaiki
        # catatan job + draft supaya tidak terulang. Rio tidak perlu
        # upload ulang selama file-nya memang ada di storage.
        body = None
        last_err = None
        for candidate in dict.fromkeys([bucket, "clips", "videos"]):
            try:
                _, body = vc.request(
                    "GET", f"{BASE}/storage/v1/object/{candidate}/{storage_path}")
                if candidate != bucket:
                    params["storage_bucket"] = candidate
                    try:
                        vc.api_json(
                            "PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job['id']}",
                            {"params": params}, prefer="return=minimal")
                        draft_id = params.get("draft_id")
                        if draft_id:
                            _, rows = vc.api_json(
                                "GET", f"/rest/v1/publishing_drafts?id=eq.{draft_id}"
                                       "&select=metadata")
                            meta = dict((rows or [{}])[0].get("metadata") or {})
                            meta["storage_bucket"] = candidate
                            vc.api_json(
                                "PATCH", f"/rest/v1/publishing_drafts?id=eq.{draft_id}",
                                {"metadata": meta}, prefer="return=minimal")
                    except Exception:
                        pass  # perbaikan catatan tidak boleh menggagalkan job
                break
            except SystemExit as e:
                last_err = e
        if body is None:
            raise SystemExit(
                "file video tidak ditemukan di storage pada path yang "
                f"tercatat ({storage_path}) di bucket videos maupun clips. "
                "Sistem sudah memeriksa kedua bucket; file perlu dirender/"
                "diupload ulang oleh sistem dari sumbernya, bukan oleh Rio. "
                f"Detail: {last_err}")
        with open(src, "wb") as f:
            f.write(body)
    return src


def extract_frame(src, at, out_path, width=480):
    vc.run(["ffmpeg", "-y", "-ss", str(max(0.0, at)), "-i", src, "-frames:v", "1",
            "-vf", f"scale={width}:-2", "-q:v", "4", out_path])


def contact_sheet(frame_paths, labels, out_path, cols=3, thumb_w=420):
    from PIL import Image, ImageDraw
    thumbs = []
    for p in frame_paths:
        im = Image.open(p).convert("RGB")
        h = int(im.height * thumb_w / im.width)
        thumbs.append(im.resize((thumb_w, h)))
    rows = (len(thumbs) + cols - 1) // cols
    cell_h = max(t.height for t in thumbs) + 26
    sheet = Image.new("RGB", (cols * thumb_w, rows * cell_h), (18, 18, 18))
    draw = ImageDraw.Draw(sheet)
    for i, (t, label) in enumerate(zip(thumbs, labels)):
        x, y = (i % cols) * thumb_w, (i // cols) * cell_h
        sheet.paste(t, (x, y + 26))
        draw.text((x + 8, y + 6), label, fill=(255, 255, 120))
    sheet.save(out_path, quality=82)
    return out_path


def upload_public(local_path, storage_path, content_type):
    with open(local_path, "rb") as f:
        raw = f.read()
    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    import media_storage
    if media_storage.configured():
        return media_storage.upload(
            "clips", storage_path, raw, content_type), len(raw)
    vc.request("POST", f"{BASE}/storage/v1/object/clips/{storage_path}",
               raw=raw, content_type=content_type, upsert=True)
    return f"{BASE}/storage/v1/object/public/clips/{storage_path}", len(raw)


def fail(job_id, message):
    vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                {"status": "failed", "error_message": message, "completed_at": now()},
                prefer="return=minimal")


WORKER_LABEL = "agen-server-ffmpeg" if vc.SERVER_MODE else "muse-ffmpeg-cadangan"


def set_progress(job, text):
    """Status progres jujur di params.progress (dibaca modal proses UI)."""
    try:
        params = dict(job.get("params") or {})
        params["progress"] = text
        job["params"] = params
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job['id']}",
                    {"params": params}, prefer="return=minimal")
    except Exception:
        pass  # progres tidak boleh menggagalkan ekspor


def prepare_hook(job_id):
    job = get_job(job_id)
    if job["status"] == "pending":
        claim(job_id)
    params = job.get("params") or {}
    with tempfile.TemporaryDirectory() as tmp:
        src = download_source(job, tmp)
        duration, width, height, has_audio = vc.probe(src)
        cuts = vc.scene_cuts(src)
        loudness = vc.loudness_per_second(src, duration) if has_audio else []
        # Frames: dense in the first 10 seconds (the hook), then scene starts.
        hook_times = [t for t in (0.2, 1.0, 2.0, 3.0, 5.0, 7.5, 10.0) if t < duration]
        scene_times = [c + 0.3 for c in cuts if c + 0.3 < duration][:12]
        frames = []
        os.makedirs(SHEET_DIR, exist_ok=True)
        sheet_paths = []
        for name, times in (("hook", hook_times), ("scenes", scene_times)):
            if not times:
                continue
            paths, labels = [], []
            for t in times:
                p = os.path.join(tmp, f"{name}-{t:.1f}.jpg")
                extract_frame(src, t, p)
                paths.append(p)
                labels.append(f"t={t:.1f}s")
                url, _ = upload_public(
                    p, f"{job['user_id']}/{job_id}/frame-{name}-{t:.1f}.jpg", "image/jpeg")
                frames.append({"at_seconds": round(t, 2), "group": name, "public_url": url})
            sheet = os.path.join(SHEET_DIR, f"hook-{job_id[:8]}-{name}.jpg")
            contact_sheet(paths, labels, sheet)
            sheet_paths.append(sheet)
        stats = {
            "duration_seconds": round(duration, 2), "width": width, "height": height,
            "has_audio": has_audio, "scene_cuts": cuts,
            "loudness_first_10s_db": [round(v, 1) for v in loudness[:10]],
            "avg_loudness_db": round(sum(loudness) / len(loudness), 1) if loudness else None,
            "transcript_available": False,
        }
        result = {"worker": "muse-ffmpeg-frames", "stats": stats, "frames": frames,
                  "file_name": params.get("file_name")}
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                    {"status": "in_progress", "result": result}, prefer="return=minimal")
        print(json.dumps({"job": job_id, "status": "prepared", "stats": stats,
                          "contact_sheets": sheet_paths,
                          "frames": frames}, indent=1))


def complete_hook(job_id, result_file):
    job = get_job(job_id)
    with open(result_file) as f:
        text = f.read()
    vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                {"status": "done", "result_text": text, "completed_at": now(),
                 "error_message": None}, prefer="return=minimal")
    print(json.dumps({"job": job_id, "status": "done"}))


def detect_scenes(src, duration):
    cuts = [c for c in vc.scene_cuts(src) if 0.8 <= c <= duration - 0.8]
    bounds = [0.0] + cuts + [duration]
    scenes = []
    for start, end in zip(bounds, bounds[1:]):
        if end - start < 0.8 and scenes:
            scenes[-1]["end"] = round(end, 2)
            continue
        scenes.append({"start": round(start, 2), "end": round(end, 2)})
    return scenes[:40]


def scene_detect(job_id):
    job = get_job(job_id)
    if job["status"] == "pending":
        claim(job_id)
    params = job.get("params") or {}
    try:
        with tempfile.TemporaryDirectory() as tmp:
            src = download_source(job, tmp)
            duration, width, height, has_audio = vc.probe(src)
            scenes = detect_scenes(src, duration)
            for i, sc in enumerate(scenes, 1):
                thumb = os.path.join(tmp, f"scene-{i}.jpg")
                extract_frame(src, sc["start"] + min(0.5, (sc["end"] - sc["start"]) / 2), thumb, width=320)
                url, _ = upload_public(
                    thumb, f"{job['user_id']}/{job_id}/scene-{i}.jpg", "image/jpeg")
                sc.update({"index": i, "label": f"Adegan {i}", "thumbnail_url": url})
        lines = [
            f"Deteksi adegan selesai: {len(scenes)} adegan dari video "
            f"\"{params.get('file_name') or 'upload'}\" ({duration:.1f} detik, {width}x{height}), "
            "berdasarkan scene cut ffmpeg. Pilih/urutkan/hapus adegan di Scene Editor, "
            "lalu minta ekspor MP4.", ""]
        for sc in scenes:
            lines.append(f"Adegan {sc['index']}: {sc['start']:.1f}–{sc['end']:.1f} detik")
        result = {"worker": "muse-ffmpeg", "duration_seconds": round(duration, 2),
                  "width": width, "height": height, "scenes": scenes}
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                    {"status": "done", "result_text": "\n".join(lines), "result": result,
                     "completed_at": now(), "error_message": None}, prefer="return=minimal")
        print(json.dumps({"job": job_id, "status": "done", "scenes": len(scenes)}))
    except SystemExit:
        raise
    except Exception as e:
        fail(job_id, f"Worker scene-detect gagal: {e}")
        raise


def scene_export(job_id):
    job = get_job(job_id)
    if job["status"] == "pending":
        claim(job_id)
    params = job.get("params") or {}
    chosen = params.get("scenes") or []
    if not chosen:
        fail(job_id, "Ekspor adegan tanpa daftar adegan terpilih.")
        raise SystemExit("params.scenes kosong")
    try:
        with tempfile.TemporaryDirectory() as tmp:
            src = download_source(job, tmp)
            duration, width, height, has_audio = vc.probe(src)
            # Uniform encode per segment, then concat demuxer.
            seg_paths = []
            for i, sc in enumerate(chosen, 1):
                start = max(0.0, float(sc["start"]))
                end = min(duration, float(sc["end"]))
                if end - start < 0.2:
                    continue
                seg = os.path.join(tmp, f"seg-{i}.mp4")
                cmd = ["ffmpeg", "-y", "-ss", str(start), "-to", str(end), "-i", src,
                       "-vf", "scale='min(1080,iw)':-2", "-c:v", "libx264",
                       "-preset", "veryfast", "-crf", "23", "-r", "30"]
                if has_audio:
                    cmd += ["-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2"]
                else:
                    cmd += ["-an"]
                cmd.append(seg)
                vc.run(cmd)
                seg_paths.append(seg)
            if not seg_paths:
                raise SystemExit("tidak ada adegan valid untuk diekspor")
            list_path = os.path.join(tmp, "concat.txt")
            with open(list_path, "w") as f:
                for p in seg_paths:
                    f.write(f"file '{p}'\n")
            out = os.path.join(tmp, "export.mp4")
            vc.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", list_path,
                    "-c", "copy", "-movflags", "+faststart", out])
            export_duration, ew, eh, _ = vc.probe(out)
            storage_path = f"{job['user_id']}/{job_id}/scene-export.mp4"
            public_url, size = upload_public(out, storage_path, "video/mp4")
        title = f"Ekspor adegan {params.get('file_name') or ''}".strip()
        vc.api_json("POST", "/rest/v1/video_clips", {
            "user_id": job["user_id"], "title": title, "platform": "scene-editor",
            "start_time": 0, "end_time": round(export_duration, 2),
            "duration_seconds": round(export_duration, 2), "status": "generated",
            "output_url": public_url, "source_video_title": params.get("file_name"),
        }, prefer="return=minimal")
        # Asset Library reads the assets table; register the export there too.
        try:
            vc.api_json("POST", "/rest/v1/assets", {
                "user_id": job["user_id"], "name": f"{title}.mp4", "type": "video",
                "url": public_url, "size_bytes": size,
            }, prefer="return=minimal")
        except SystemExit:
            pass  # assets registration is best-effort, export itself succeeded
        lines = [
            f"Ekspor adegan selesai: {len(seg_paths)} adegan digabung jadi MP4 "
            f"{export_duration:.1f} detik ({ew}x{eh}).", public_url]
        result = {"worker": WORKER_LABEL,
                  "export": {"public_url": public_url, "storage_bucket": "clips",
                             "storage_path": storage_path, "size_bytes": size,
                             "duration_seconds": round(export_duration, 2),
                             "width": ew, "height": eh, "scene_count": len(seg_paths)},
                  "clips": [{"title": title, "start": 0, "end": round(export_duration, 2),
                             "public_url": public_url, "storage_path": storage_path}]}
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                    {"status": "done", "result_text": "\n".join(lines), "result": result,
                     "completed_at": now(), "error_message": None}, prefer="return=minimal")
        print(json.dumps({"job": job_id, "status": "done", "export_url": public_url,
                          "duration_seconds": round(export_duration, 2)}))
    except SystemExit:
        raise
    except Exception as e:
        fail(job_id, f"Worker scene-export gagal: {e}")
        raise


MAX_EXPORT_BYTES = 50 * 1024 * 1024  # Supabase per-file limit on this project
MAX_TIMELINE_CLIPS = 20


def _even(value):
    return max(2, int(round(value / 2.0)) * 2)


def _canvas_for(aspect, first_w, first_h):
    """Target canvas: long side capped at 1080, even dimensions."""
    if aspect == "9:16":
        return _even(1080 * 9 / 16), 1080
    if aspect == "16:9":
        return 1080, _even(1080 * 9 / 16)
    # "source": follow the first clip, never upscale.
    scale = min(1.0, 1080.0 / max(first_w, first_h, 1))
    return _even(first_w * scale), _even(first_h * scale)


def _existing_by_job(table, job_id):
    # The ->> operator must be percent-encoded or the proxy drops the
    # connection (verified live); supabase-js encodes it the same way.
    key = urllib.parse.quote("metadata->>job_id", safe="")
    _, rows = vc.api_json(
        "GET", f"/rest/v1/{table}?{key}=eq.{job_id}&select=id&limit=1")
    return rows[0]["id"] if rows else None


def video_editor_export(job_id):
    job = get_job(job_id)
    if job["status"] == "pending" and not claim(job_id):
        print(json.dumps({"job": job_id, "status": "already-claimed"}))
        return
    params = job.get("params") or {}
    try:
        if params.get("rights_confirmed") is not True and not all(
                isinstance(c, dict) and c.get("rights_confirmed") is True
                for c in (params.get("clips") or [{}])):
            raise SystemExit(
                "konfirmasi hak belum ada: centang pernyataan hak di panel "
                "Timeline sebelum export, lalu ekspor lagi.")
        set_progress(job, "Agen server mengambil ekspor timeline…")
        clips = params.get("clips") or []
        if not isinstance(clips, list) or not clips:
            raise SystemExit("Ekspor timeline tanpa klip: params.clips kosong.")
        if len(clips) > MAX_TIMELINE_CLIPS:
            raise SystemExit(
                f"Timeline {len(clips)} klip melebihi batas {MAX_TIMELINE_CLIPS} klip per ekspor.")
        output = params.get("output") or {}
        aspect = output.get("aspect") if isinstance(output, dict) else str(output)
        if aspect not in ("source", "9:16", "16:9"):
            aspect = "source"
        title = str(params.get("title") or "Ekspor Video Editor").strip() or "Ekspor Video Editor"

        seg_paths = []
        clip_summaries = []
        canvas = None
        with tempfile.TemporaryDirectory() as tmp:
            for i, clip in enumerate(clips, 1):
                if not isinstance(clip, dict) or not clip.get("storage_path"):
                    raise SystemExit(
                        f"Klip {i} tidak punya file tersimpan di library "
                        "(storage_path kosong); video YouTube tanpa file tidak bisa diekspor. "
                        "Upload/unduh dulu file-nya ke library.")
                try:
                    start = float(clip.get("start") or 0)
                    end = float(clip.get("end"))
                except (TypeError, ValueError):
                    raise SystemExit(f"Klip {i} punya trim start/end tidak valid.")
                if start < 0 or end <= start:
                    raise SystemExit(f"Klip {i} trim tidak valid: start {start} harus < end {end}.")
                # Sumber dari baris database pemilik job, bukan percaya
                # params mentah (sama seperti Agen Clipper).
                bucket, storage_path, parts, size_bytes, _name = vc._resolve_source(job, clip)
                clip = {**clip, "storage_bucket": bucket,
                        "storage_path": storage_path,
                        "chunked": bool(parts), "parts": parts,
                        "size_bytes": size_bytes}
                set_progress(job, f"Agen server memotong klip {i} dari {len(clips)}…")
                src = download_source(job, tmp, params=clip, dest_name=f"clip-{i}-source.mp4")
                try:
                    src_duration, src_w, src_h, has_audio = vc.probe(src)
                    if start >= src_duration:
                        raise SystemExit(
                            f"Klip {i} mulai di {start:.1f} detik padahal video sumber "
                            f"hanya {src_duration:.1f} detik.")
                    end = min(end, src_duration)
                    if end - start < 0.2:
                        raise SystemExit(f"Klip {i} terlalu pendek setelah trim ({end - start:.2f} detik).")
                    if canvas is None:
                        canvas = _canvas_for(aspect, src_w, src_h)
                    cw, ch = canvas
                    seg = os.path.join(tmp, f"seg-{i}.mp4")
                    vf = (f"scale={cw}:{ch}:force_original_aspect_ratio=decrease,"
                          f"pad={cw}:{ch}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p")
                    cmd = ["ffmpeg", "-y", "-ss", str(start), "-i", src]
                    if not has_audio:
                        cmd += ["-f", "lavfi", "-i",
                                "anullsrc=channel_layout=stereo:sample_rate=44100"]
                    cmd += ["-t", str(round(end - start, 3)),
                            "-map", "0:v:0", "-map", "0:a:0" if has_audio else "1:a:0",
                            "-vf", vf, "-c:v", "libx264", "-preset", "veryfast",
                            "-crf", "23",
                            "-af", "aresample=44100:async=1:first_pts=0,apad",
                            "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
                            seg]
                    vc.run(cmd)
                finally:
                    if os.path.exists(src):
                        os.remove(src)
                seg_paths.append(seg)
                clip_summaries.append({
                    "label": clip.get("label") or clip.get("file_name") or f"Klip {i}",
                    "file_name": clip.get("file_name"),
                    "start": round(start, 2), "end": round(end, 2),
                })
            list_path = os.path.join(tmp, "concat.txt")
            with open(list_path, "w") as f:
                for seg in seg_paths:
                    f.write(f"file '{seg}'\n")
            set_progress(job, "Agen server menggabungkan klip jadi satu MP4…")
            out = os.path.join(tmp, "export.mp4")
            vc.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", list_path,
                    "-c", "copy", "-movflags", "+faststart", out])
            export_duration, ew, eh, export_has_audio = vc.probe(out)
            size = os.path.getsize(out)
            if size > MAX_EXPORT_BYTES:
                raise SystemExit(
                    f"Hasil ekspor {size / 1024 / 1024:.1f} MB melebihi batas upload "
                    "50 MB per file, jadi tidak diupload. Persingkat timeline atau "
                    "pilih aspek 9:16/16:9 (kanvas lebih kecil) lalu ekspor lagi.")
            set_progress(job, "Agen server mengupload hasil ekspor…")
            storage_path = f"{job['user_id']}/{job_id}/video-editor-export.mp4"
            public_url, size = upload_public(out, storage_path, "video/mp4")

        # Registration (idempotent by metadata.job_id where the table has
        # metadata): video_clips, Asset Library exports, and the shared
        # library so other menus can reuse the export as a source.
        if not _existing_by_job("video_clips", job_id):
            vc.api_json("POST", "/rest/v1/video_clips", {
                "user_id": job["user_id"], "title": title,
                "platform": "video-editor",
                "start_time": 0, "end_time": round(export_duration, 2),
                "duration_seconds": round(export_duration, 2),
                "status": "generated", "output_url": public_url,
                "source_video_title": clip_summaries[0]["file_name"],
                "metadata": {"source": "video-editor-export", "job_id": job_id,
                             "storage_bucket": "clips", "storage_path": storage_path,
                             "clips": clip_summaries},
            }, prefer="return=minimal")
        asset_id = _existing_by_job("assets", job_id)
        if not asset_id:
            _, rows = vc.api_json("POST", "/rest/v1/assets", {
                "user_id": job["user_id"], "name": f"{title}.mp4", "type": "video",
                "category": "exports", "url": public_url,
                "mime_type": "video/mp4", "duration": round(export_duration, 2),
                "size": size, "size_bytes": size, "storage_path": storage_path,
                "metadata": {"source": "video-editor-export", "job_id": job_id,
                             "storage_bucket": "clips", "width": ew, "height": eh,
                             "clips": clip_summaries},
            }, prefer="return=representation")
            asset_id = rows[0]["id"] if rows else None
        import_id = _existing_by_job("video_imports", job_id)
        if not import_id:
            _, rows = vc.api_json("POST", "/rest/v1/video_imports", {
                "user_id": job["user_id"], "source": "video-editor-export",
                "name": f"{title}.mp4", "url": public_url,
                "duration_seconds": int(round(export_duration)),
                "size_bytes": size, "storage_path": storage_path,
                "metadata": {"source": "video-editor-export", "job_id": job_id,
                             "storage_bucket": "clips", "rights_confirmed": True,
                             "width": ew, "height": eh, "clips": clip_summaries},
            }, prefer="return=representation")
            import_id = rows[0]["id"] if rows else None

        lines = [
            f"Ekspor Video Editor selesai: {len(seg_paths)} klip timeline digabung "
            f"jadi MP4 {export_duration:.1f} detik ({ew}x{eh}, aspek {aspect}), "
            "dikerjakan worker server CreatorOS.",
            public_url,
            "Hasil masuk Asset Library (Exports) dan library video bersama, "
            "jadi bisa dipakai lagi di menu lain.",
        ]
        result = {"worker": WORKER_LABEL,
                  "export": {"public_url": public_url, "storage_bucket": "clips",
                             "storage_path": storage_path, "size_bytes": size,
                             "duration_seconds": round(export_duration, 2),
                             "width": ew, "height": eh, "aspect": aspect,
                             "has_audio": export_has_audio,
                             "clip_count": len(seg_paths),
                             "asset_id": asset_id, "video_import_id": import_id},
                  "clips": [{"title": title, "start": 0,
                             "end": round(export_duration, 2),
                             "width": ew, "height": eh,
                             "public_url": public_url,
                             "storage_path": storage_path}]}
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                    {"status": "done", "result_text": "\n".join(lines), "result": result,
                     "completed_at": now(), "error_message": None}, prefer="return=minimal")
        print(json.dumps({"job": job_id, "status": "done", "export_url": public_url,
                          "duration_seconds": round(export_duration, 2),
                          "width": ew, "height": eh, "size_bytes": size,
                          "asset_id": asset_id, "video_import_id": import_id}))
    except (SystemExit, Exception) as e:
        # Unlike the older handlers, never leave the job hanging
        # in_progress: every failure (including SystemExit from helpers)
        # is written back as failed with the honest reason.
        message = str(e) or e.__class__.__name__
        try:
            fail(job_id, f"Worker video-editor-export gagal: {message}")
        except Exception:
            pass
        raise


def frame_extract(job_id):
    """Upload Center Processing: extract thumbnail candidate frames."""
    job = get_job(job_id)
    if job["status"] == "pending":
        claim(job_id)
    params = job.get("params") or {}
    try:
        with tempfile.TemporaryDirectory() as tmp:
            src = download_source(job, tmp)
            duration, width, height, _ = vc.probe(src)
            points = sorted({round(duration * f, 2) for f in (0.1, 0.35, 0.6, 0.85)})
            frames = []
            for i, at in enumerate(points, 1):
                out = os.path.join(tmp, f"frame-{i}.jpg")
                extract_frame(src, min(at, max(0.0, duration - 0.1)), out, width=1280)
                url, _ = upload_public(out, f"{job['user_id']}/{job_id}/frame-{i}.jpg", "image/jpeg")
                frames.append({"index": i, "at_seconds": at, "thumbnail_url": url, "url": url})
        lines = [f"Ekstraksi frame selesai: {len(frames)} kandidat thumbnail dari "
                 f"\"{params.get('file_name') or 'video'}\" ({duration:.1f} detik). "
                 "Pilih satu di langkah Thumbnail Upload Center."]
        result = {"worker": "muse-ffmpeg", "duration_seconds": round(duration, 2),
                  "width": width, "height": height, "frames": frames}
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                    {"status": "done", "result_text": "\n".join(lines), "result": result,
                     "completed_at": now(), "error_message": None}, prefer="return=minimal")
        print(json.dumps({"job": job_id, "status": "done", "frames": len(frames)}))
    except (SystemExit, Exception) as e:
        message = str(e) or e.__class__.__name__
        try:
            fail(job_id, f"Ekstraksi frame thumbnail gagal: {message}")
        except Exception:
            pass
        raise


def sweep_exports():
    """Sweep ekspor timeline pending untuk loop agen VPS (maks 2/siklus).

    Job in_progress yang ditinggal restart container >20 menit
    dikembalikan ke pending supaya tidak macet selamanya."""
    lock_path = os.path.join(tempfile.gettempdir(), "creatoros-video-editor-export.lock")
    lock_file = open(lock_path, "w")
    try:
        fcntl.flock(lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print(json.dumps({"ok": True, "skipped": "ekspor timeline lain sedang jalan"}))
        return
    stale_before = (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat().replace("+", "%2B")
    _, stale = vc.api_json(
        "GET", "/rest/v1/ai_studio_jobs?status=eq.in_progress"
               "&params-%3E%3Efeature=eq.video-editor-export"
               f"&started_at=lt.{stale_before}&select=id&limit=2")
    for j in stale or []:
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{j['id']}",
                    {"status": "pending", "started_at": None},
                    prefer="return=minimal")
    _, jobs = vc.api_json(
        "GET", "/rest/v1/ai_studio_jobs?status=eq.pending"
               "&params-%3E%3Efeature=eq.video-editor-export"
               "&select=id&order=created_at.asc&limit=2")
    results = []
    for j in jobs or []:
        try:
            video_editor_export(j["id"])
            results.append({"job": j["id"], "status": "done"})
        except BaseException as e:  # job sudah ditandai failed di handler
            results.append({"job": j["id"], "status": "failed",
                            "error": str(e)[:300]})
    print(json.dumps({"ok": True, "processed": len(results),
                      "results": results}, ensure_ascii=False))


def main():
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} tidak tersedia di mesin ini; worker video tidak bisa jalan.")
    args = sys.argv[1:]
    if not args:
        sweep_exports()
        return
    cmd = args[0]
    if cmd in ("prepare-hook", "scene-detect", "scene-export",
               "video-editor-export", "frame-extract"):
        {"prepare-hook": prepare_hook, "scene-detect": scene_detect,
         "scene-export": scene_export, "video-editor-export": video_editor_export,
         "frame-extract": frame_extract}[cmd](args[1])
    elif cmd == "complete-hook":
        result_file = args[args.index("--file") + 1]
        complete_hook(args[1], result_file)
    else:
        # Bare job id: dispatch on params.feature.
        job = get_job(cmd)
        feature = (job.get("params") or {}).get("feature")
        if feature == "scene-detect":
            scene_detect(cmd)
        elif feature == "scene-export":
            scene_export(cmd)
        elif feature == "video-editor-export":
            video_editor_export(cmd)
        elif feature == "frame-extract":
            frame_extract(cmd)
        elif feature == "hook-analyzer":
            prepare_hook(cmd)
        else:
            raise SystemExit(f"feature {feature!r} tidak ditangani video-worker; "
                             "video-clipper memakai scripts/video-clipper.py")


if __name__ == "__main__":
    main()
