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
  <job-id>                Dispatch on params.feature (scene-detect /
                          scene-export / prepare-hook).

No transcription/OCR tool is installed on this machine, so spoken words
are NOT transcribed; hook analysis is visual (frames) + measured audio
loudness/scene signals, and results must say so honestly.

Auth: service-role surrogate from custom.supabase-creatoros; apikey header
uses the public anon key from .env.local. Neither value is printed.
Only user-uploaded videos are processed; YouTube links are never downloaded.
"""
import importlib.util, json, os, shutil, subprocess, sys, tempfile
from datetime import datetime, timezone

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


def download_source(job, tmp):
    params = job.get("params") or {}
    bucket = params.get("storage_bucket") or "videos"
    storage_path = params.get("storage_path")
    if not storage_path:
        raise SystemExit(
            "job tidak punya params.storage_path; video belum terhubung dari "
            "library/upload, jadi isi video tidak bisa diakses worker.")
    src = os.path.join(tmp, "source.mp4")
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
        _, body = vc.request("GET", f"{BASE}/storage/v1/object/{bucket}/{storage_path}")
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
    vc.request("POST", f"{BASE}/storage/v1/object/clips/{storage_path}",
               raw=raw, content_type=content_type, upsert=True)
    return f"{BASE}/storage/v1/object/public/clips/{storage_path}", len(raw)


def fail(job_id, message):
    vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                {"status": "failed", "error_message": message, "completed_at": now()},
                prefer="return=minimal")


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
        result = {"worker": "muse-ffmpeg",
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
    except SystemExit:
        raise
    except Exception as e:
        fail(job_id, f"Worker frame-extract gagal: {e}")
        raise


def main():
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} tidak tersedia di mesin ini; worker video tidak bisa jalan.")
    args = sys.argv[1:]
    if not args:
        raise SystemExit("usage: video-worker.py [prepare-hook|complete-hook|scene-detect|scene-export] <job-id> [--file result.md]")
    cmd = args[0]
    if cmd in ("prepare-hook", "scene-detect", "scene-export", "frame-extract"):
        {"prepare-hook": prepare_hook, "scene-detect": scene_detect,
         "scene-export": scene_export, "frame-extract": frame_extract}[cmd](args[1])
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
        elif feature == "frame-extract":
            frame_extract(cmd)
        elif feature == "hook-analyzer":
            prepare_hook(cmd)
        else:
            raise SystemExit(f"feature {feature!r} tidak ditangani video-worker; "
                             "video-clipper memakai scripts/video-clipper.py")


if __name__ == "__main__":
    main()
