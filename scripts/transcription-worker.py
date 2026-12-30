#!/usr/bin/env python3
"""Transcription worker for CreatorOS subtitle jobs (AssemblyAI).

Route: params.feature in ("subtitles", "transcription") with
params.storage_path (video/audio Rio uploaded himself, shared library
context from lib/video-library.ts, chunked uploads included).

What it does, for real:
  1. Claim the ai_studio_jobs row.
  2. Download the uploaded file from Supabase storage (service-role
     surrogate, same as scripts/video-clipper.py).
  3. Extract mono 16 kHz MP3 audio with ffmpeg (smaller upload; the
     original video never leaves storage except its audio track).
  4. AssemblyAI pre-recorded API (https://api.assemblyai.com):
       POST /v2/upload            raw audio bytes -> upload_url
       POST /v2/transcript        {audio_url, language_code,
                                   speech_models:["universal-2"],
                                   speaker_labels, punctuate, format_text}
       GET  /v2/transcript/{id}   poll until completed/error
       GET  /v2/transcript/{id}/srt and /vtt   subtitle export
     Default language_code is "id" (Indonesian, supported by
     Universal-2); params.language="auto" switches to language_detection.
  5. Upload transcript .txt + .srt + .vtt to the public "assets" bucket
     (<user_id>/subtitles/<job-id>.*), register assets rows
     (category=subtitles, metadata.job_id), and finish the job with
     result.transcript {text, srt_url, vtt_url, txt_url, ...} so the
     Subtitles page can show the transcript and download buttons.

API key, never printed or stored in this repo, in order:
  - Registered Muse connection custom.assemblyai (secure entry by Rio;
    surrogate swapped in only on requests to api.assemblyai.com, header
    "authorization: <key>" with no Bearer prefix, per AssemblyAI docs).
  - Env ASSEMBLYAI_API_KEY if the worker later runs server-side
    (e.g. Supabase Edge Function secret of the same name).
If neither exists the job is marked failed with an honest message that
the key is not installed yet. No transcript is ever fabricated.
A 401/403 from AssemblyAI also fails the job honestly (key wrong/revoked)
instead of retrying forever.

Only user-uploaded files are transcribed; YouTube links are never
downloaded (a job without storage_path fails with that explanation).

Usage:
  python3 scripts/transcription-worker.py <job-id>
  python3 scripts/transcription-worker.py --check-key   # key present?
  python3 scripts/transcription-worker.py --list-pending
"""
import importlib.util, json, os, shutil, sys, tempfile, time, urllib.error, urllib.request
from datetime import datetime, timezone

_here = os.path.dirname(os.path.abspath(__file__))


def _load(name, filename):
    spec = importlib.util.spec_from_file_location(name, os.path.join(_here, filename))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


vc = _load("video_clipper", "video-clipper.py")
vw = _load("video_worker", "video-worker.py")

BASE = vc.BASE
AAI_HOST = "api.assemblyai.com"
AAI_BASE = f"https://{AAI_HOST}"
POLL_SECONDS = 5
POLL_TIMEOUT = 25 * 60  # cron run budget is 30 min; leave headroom

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import (  # noqa: E402
    DynamicCredentialError,
    add_surrogate_to_request,
)

KEY_MISSING_MSG = (
    "API key AssemblyAI belum terpasang, jadi transkripsi belum bisa jalan. "
    "Jalur transkripsinya sudah siap di worker Muse; Rio perlu membuat akun "
    "AssemblyAI (gratis, ada kredit awal) lalu memasukkan API key lewat kartu "
    "aman Muse (bukan lewat chat). Setelah key terpasang, klik lagi "
    "\"Minta Subtitle\" di halaman Subtitles. Tidak ada transkrip yang dikarang."
)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


class KeyMissing(Exception):
    pass


class AssemblyAIError(Exception):
    pass


def now():
    return datetime.now(timezone.utc).isoformat()


def aai_request(method, path, payload=None, raw=None, content_type=None, timeout=120):
    """One AssemblyAI call. Key comes from the registered connection
    surrogate, or ASSEMBLYAI_API_KEY env as a server-side fallback."""
    data = raw if raw is not None else (
        json.dumps(payload).encode() if payload is not None else None)
    req = urllib.request.Request(AAI_BASE + path, data=data, method=method)
    if content_type:
        req.add_header("Content-Type", content_type)
    elif payload is not None:
        req.add_header("Content-Type", "application/json")
    env_key = os.environ.get("ASSEMBLYAI_API_KEY", "").strip()
    if env_key:
        req.add_header("authorization", env_key)
    else:
        try:
            add_surrogate_to_request(req, "custom.assemblyai",
                                     allowed_hosts=[AAI_HOST])
        except DynamicCredentialError as e:
            raise KeyMissing(str(e)) from e
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=timeout) as r:
            body = r.read()
            return r.status, body
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")
        if e.code in (401, 403):
            raise AssemblyAIError(
                f"AssemblyAI menolak API key (HTTP {e.code}). Key mungkin salah, "
                "tercabut, atau kredit habis. Periksa key di dashboard AssemblyAI "
                "lalu pasang ulang lewat kartu aman Muse.") from e
        raise AssemblyAIError(f"AssemblyAI HTTP {e.code} di {path}: {body[:300]}") from e


def aai_json(method, path, payload=None, raw=None, content_type=None, timeout=120):
    _, body = aai_request(method, path, payload=payload, raw=raw,
                          content_type=content_type, timeout=timeout)
    return json.loads(body) if body else {}


def check_key():
    """Harmless read: list 1 transcript. Proves key presence + validity
    without spending transcription credit."""
    try:
        aai_json("GET", "/v2/transcript?limit=1")
        return {"key": "present_and_accepted"}
    except KeyMissing:
        return {"key": "missing", "message": KEY_MISSING_MSG}
    except AssemblyAIError as e:
        return {"key": "rejected", "message": str(e)}


def extract_audio(src, tmp):
    out = os.path.join(tmp, "audio.mp3")
    vc.run(["ffmpeg", "-y", "-i", src, "-vn", "-ac", "1", "-ar", "16000",
            "-b:a", "64k", out])
    if not os.path.exists(out) or os.path.getsize(out) == 0:
        raise AssemblyAIError(
            "File upload tidak punya trek audio yang bisa diekstrak, "
            "jadi tidak ada ucapan untuk ditranskrip.")
    return out


def transcribe(audio_path, language, speaker_labels):
    with open(audio_path, "rb") as f:
        raw = f.read()
    up = aai_json("POST", "/v2/upload", raw=raw,
                  content_type="application/octet-stream", timeout=600)
    upload_url = up.get("upload_url")
    if not upload_url:
        raise AssemblyAIError(f"Upload AssemblyAI tidak mengembalikan upload_url: {up}")
    body = {
        "audio_url": upload_url,
        "speech_models": ["universal-2"],
        "speaker_labels": bool(speaker_labels),
        "punctuate": True,
        "format_text": True,
    }
    if language and language != "auto":
        body["language_code"] = language
    else:
        body["language_detection"] = True
    try:
        created = aai_json("POST", "/v2/transcript", payload=body)
    except AssemblyAIError as e:
        # Older API revisions reject speech_models; retry once without it
        # rather than failing Rio's job over a parameter name.
        if "speech_models" not in str(e) and "400" not in str(e):
            raise
        body.pop("speech_models", None)
        created = aai_json("POST", "/v2/transcript", payload=body)
    tid = created.get("id")
    if not tid:
        raise AssemblyAIError(f"AssemblyAI tidak mengembalikan id transkrip: {created}")
    deadline = time.time() + POLL_TIMEOUT
    while True:
        t = aai_json("GET", f"/v2/transcript/{tid}")
        status = t.get("status")
        if status == "completed":
            break
        if status == "error":
            raise AssemblyAIError(
                f"AssemblyAI gagal mentranskrip: {t.get('error') or 'tanpa rincian'}")
        if time.time() > deadline:
            raise AssemblyAIError(
                f"Transkrip AssemblyAI {tid} belum selesai dalam "
                f"{POLL_TIMEOUT // 60} menit (status terakhir {status}). "
                "Job ditandai gagal; minta lagi dari halaman Subtitles.")
        time.sleep(POLL_SECONDS)
    _, srt = aai_request("GET", f"/v2/transcript/{tid}/srt?chars_per_caption=42")
    _, vtt = aai_request("GET", f"/v2/transcript/{tid}/vtt?chars_per_caption=42")
    return t, srt.decode(errors="replace"), vtt.decode(errors="replace")


def upload_asset(job, ext, content, content_type, name, metadata):
    storage_path = f"{job['user_id']}/subtitles/{job['id']}.{ext}"
    raw = content.encode() if isinstance(content, str) else content
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import media_storage
    if media_storage.configured():
        public_url = media_storage.upload(
            "assets", storage_path, raw, content_type)
    else:
        vc.request("POST", f"{BASE}/storage/v1/object/assets/{storage_path}",
                   raw=raw, content_type=content_type, upsert=True)
        public_url = f"{BASE}/storage/v1/object/public/assets/{storage_path}"
    # Idempotent per job+ext: reuse the assets row if a retry re-runs.
    _, rows = vc.api_json(
        "GET", "/rest/v1/assets?metadata-%3E%3Ejob_id=eq." + job["id"]
        + f"&storage_path=eq.{storage_path}&select=id&limit=1")
    if rows:
        vc.api_json("PATCH", f"/rest/v1/assets?id=eq.{rows[0]['id']}", {
            "url": public_url, "size": len(raw), "size_bytes": len(raw),
            "is_deleted": False, "metadata": metadata,
        }, prefer="return=minimal")
    else:
        vc.api_json("POST", "/rest/v1/assets", {
            "user_id": job["user_id"], "name": name[:180], "type": "document",
            "category": "subtitles", "url": public_url,
            "size": len(raw), "size_bytes": len(raw),
            "mime_type": content_type, "storage_path": storage_path,
            "tags": ["subtitle", "transcription", "assemblyai"],
            "metadata": metadata,
        }, prefer="return=minimal")
    return public_url, storage_path, len(raw)


def process_job(job_id):
    job = vw.get_job(job_id)
    if job["status"] == "done":
        print(json.dumps({"job": job_id, "status": "already_done"}))
        return
    if job["status"] == "pending" and not vw.claim(job_id):
        raise SystemExit(f"job {job_id} sudah diambil worker lain")
    params = job.get("params") or {}
    file_name = params.get("file_name") or "video upload"
    try:
        if not params.get("storage_path"):
            raise AssemblyAIError(
                "Job subtitle ini tidak membawa file upload (storage_path), "
                "mis. hanya link/metadata YouTube. Worker tidak mengunduh video "
                "YouTube; upload file-nya lewat AI Clipper/Video Studio lalu "
                "pilih dari library di halaman Subtitles.")
        # Fail fast and honestly before downloading anything if no key.
        key = check_key()
        if key["key"] != "present_and_accepted":
            raise AssemblyAIError(key["message"])
        language = (params.get("language") or "id").strip().lower()
        with tempfile.TemporaryDirectory() as tmp:
            src = vw.download_source(job, tmp)
            duration, _w, _h, has_audio = vc.probe(src)
            if not has_audio:
                raise AssemblyAIError(
                    f"\"{file_name}\" tidak punya trek audio, jadi tidak ada "
                    "ucapan untuk ditranskrip.")
            audio = extract_audio(src, tmp)
            transcript, srt, vtt = transcribe(
                audio, language, params.get("speakerDetection"))
        text = (transcript.get("text") or "").strip()
        meta = {
            "source": "assemblyai-transcription", "job_id": job_id,
            "provider": "assemblyai", "model": "universal-2",
            "assemblyai_transcript_id": transcript.get("id"),
            "language_code": transcript.get("language_code") or language,
            "source_file_name": file_name,
            "audio_duration_seconds": transcript.get("audio_duration"),
        }
        srt_url, srt_path, _ = upload_asset(
            job, "srt", srt, "application/x-subrip",
            f"Subtitle SRT - {file_name}", {**meta, "format": "srt"})
        vtt_url, vtt_path, _ = upload_asset(
            job, "vtt", vtt, "text/vtt",
            f"Subtitle VTT - {file_name}", {**meta, "format": "vtt"})
        txt_url, txt_path, _ = upload_asset(
            job, "txt", text + "\n", "text/plain; charset=utf-8",
            f"Transkrip - {file_name}", {**meta, "format": "txt"})
        words = transcript.get("words") or []
        utterances = transcript.get("utterances") or []
        lines = [
            f"Transkripsi AssemblyAI selesai untuk \"{file_name}\" "
            f"(bahasa {meta['language_code']}, model Universal-2, "
            f"{len(words)} kata"
            + (f", {len(utterances)} giliran pembicara" if utterances else "")
            + ").",
            "File SRT, VTT, dan transkrip teks tersimpan di Asset Library "
            "(kategori subtitles) dan bisa diunduh dari hasil ini.",
            "",
            "Transkrip:",
            text or "(AssemblyAI tidak menemukan ucapan di audio ini.)",
        ]
        result = {
            "worker": "assemblyai-transcription",
            "transcript": {
                "provider": "assemblyai", "model": "universal-2",
                "assemblyai_transcript_id": transcript.get("id"),
                "language_code": meta["language_code"],
                "audio_duration_seconds": transcript.get("audio_duration"),
                "word_count": len(words),
                "text": text,
                "srt_url": srt_url, "vtt_url": vtt_url, "txt_url": txt_url,
                "srt_storage_path": srt_path, "vtt_storage_path": vtt_path,
                "txt_storage_path": txt_path,
                "file_name": file_name,
            },
        }
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                    {"status": "done", "result_text": "\n".join(lines),
                     "result": result, "completed_at": now(),
                     "error_message": None}, prefer="return=minimal")
        print(json.dumps({"job": job_id, "status": "done",
                          "language_code": meta["language_code"],
                          "words": len(words), "srt_url": srt_url}))
    except AssemblyAIError as e:
        vw.fail(job_id, str(e))
        print(json.dumps({"job": job_id, "status": "failed", "error": str(e)}))
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 - job must fail honestly, not hang
        vw.fail(job_id, f"Worker transkripsi gagal: {e}")
        raise


def list_pending():
    _, rows = vc.api_json(
        "GET", "/rest/v1/ai_studio_jobs?status=eq.pending"
        "&select=id,prompt,params,created_at&order=created_at.asc")
    out = [r for r in rows or []
           if (r.get("params") or {}).get("feature") in ("subtitles", "transcription")]
    print(json.dumps({"pending_subtitles": out}, ensure_ascii=False, indent=1))


def main():
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise SystemExit(f"{tool} tidak tersedia di mesin ini.")
    args = sys.argv[1:]
    if args == ["--check-key"]:
        print(json.dumps(check_key(), ensure_ascii=False))
    elif args == ["--list-pending"]:
        list_pending()
    elif len(args) == 1 and not args[0].startswith("-"):
        process_job(args[0])
    else:
        raise SystemExit(
            "usage: transcription-worker.py <job-id> | --check-key | --list-pending")


if __name__ == "__main__":
    main()
