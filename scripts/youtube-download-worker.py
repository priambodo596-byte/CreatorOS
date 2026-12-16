#!/usr/bin/env python3
"""YouTube download-and-save worker for CreatorOS (own/licensed videos only).

Route: params.feature="youtube-download-own" with params.video_id and/or
params.youtube_url, enqueued from Video Studio > Unduh & Simpan Video.

Rights gate (enforced here, not just in the UI): a video is downloaded only
when EITHER
  (a) it belongs to the user's connected YouTube channel
      (youtube_connections.channel_id matches the video's channel, checked
      against youtube_videos and the yt-dlp metadata), OR
  (b) the job carries params.rights_confirmed=true with the recorded
      rights statement the user ticked in the UI.
Anything else fails honestly. Third-party copyrighted videos are never
downloaded for saving/re-upload/clipping, and no protection bypass is
attempted: private/age-gated/members-only videos fail with the reason.

Flow: claim job -> verify rights -> yt-dlp metadata -> download best MP4
(max 1080p, max 500 MB) -> upload to private bucket videos/<user-id>/
(chunked in 40 MB parts above 40 MB, same pattern as browser uploads) ->
register video_imports (source=youtube) + assets rows so the video appears
in the shared library for Clipper/Analyzer/Hook/Scene/Subtitles -> finish
job with result.download {title, size, duration, storage_path, ...}.

yt-dlp location: $YT_DLP, PATH, or ~/workspace/tools/yt-dlp-venv/bin/yt-dlp
(installed in a workspace venv, not system-wide). Missing yt-dlp fails the
job honestly with install guidance.

Usage:
  python3 scripts/youtube-download-worker.py <job-id>
  python3 scripts/youtube-download-worker.py --list-pending
"""
import importlib.util, json, os, re, shutil, subprocess, sys, tempfile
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
CHUNK_THRESHOLD = 40 * 1024 * 1024
CHUNK_SIZE = 40 * 1024 * 1024
MAX_BYTES = 500 * 1024 * 1024
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
URL_ID_RE = re.compile(
    r"(?:youtube\.com/(?:watch\?[^#]*v=|shorts/|live/|embed/)|youtu\.be/)([A-Za-z0-9_-]{11})")


class DownloadError(Exception):
    pass


def now():
    return datetime.now(timezone.utc).isoformat()


def yt_dlp_bin():
    for cand in (os.environ.get("YT_DLP"), shutil.which("yt-dlp"),
                 os.path.expanduser("~/workspace/tools/yt-dlp-venv/bin/yt-dlp")):
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def parse_video_id(params):
    vid = (params.get("video_id") or "").strip()
    if VIDEO_ID_RE.match(vid):
        return vid
    url = params.get("youtube_url") or params.get("url") or ""
    m = URL_ID_RE.search(url)
    if m:
        return m.group(1)
    raise DownloadError(
        "URL/ID video YouTube tidak dikenali. Tempel URL seperti "
        "https://www.youtube.com/watch?v=... atau https://youtu.be/... "
        "dari video milikmu sendiri.")


def connected_channel(user_id):
    _, rows = vc.api_json(
        "GET", "/rest/v1/youtube_connections?user_id=eq." + user_id
        + "&select=channel_id,channel_title&limit=1")
    return rows[0] if rows else None


def synced_video(user_id, video_id):
    _, rows = vc.api_json(
        "GET", "/rest/v1/youtube_videos?user_id=eq." + user_id
        + "&video_id=eq." + video_id
        + "&select=video_id,title,channel_id,privacy_status,thumbnail_url,duration&limit=1")
    return rows[0] if rows else None


def run_ytdlp(args, timeout=1200):
    p = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    return p


# YouTube bot-checks this machine's IP on the default web client; the
# android_vr player client answers without cookies. Try default first,
# then android_vr. No cookies/credentials are ever passed.
PLAYER_CLIENTS = [None, "android_vr"]


def client_args(client):
    return ["--extractor-args", f"youtube:player_client={client}"] if client else []


def fetch_metadata(bin_path, url):
    """Returns (metadata, player_client_that_worked)."""
    last_reason = "yt-dlp gagal membaca metadata"
    for client in PLAYER_CLIENTS:
        p = run_ytdlp([bin_path, "--no-playlist", "--skip-download",
                       "--dump-single-json", "--no-warnings",
                       *client_args(client), url], timeout=180)
        if p.returncode == 0:
            return json.loads(p.stdout), client
        tail = (p.stderr or p.stdout or "").strip().splitlines()
        if tail:
            last_reason = tail[-1]
    raise DownloadError(
        "Video tidak bisa diakses untuk diunduh: " + last_reason[:300]
        + " Video private/terbatas memang tidak diunduh; tidak ada "
          "jalan pintas melewati proteksi YouTube.")


def download(bin_path, url, tmp, client=None):
    out_tpl = os.path.join(tmp, "video.%(ext)s")
    fmt = ("bv*[height<=1080][ext=mp4]+ba[ext=m4a]/"
           "b[height<=1080][ext=mp4]/"
           "bv*[height<=1080]+ba/b[height<=1080]/b")
    p = run_ytdlp([bin_path, "--no-playlist", "--no-warnings",
                   *client_args(client),
                   "-f", fmt, "--merge-output-format", "mp4",
                   "--max-filesize", "500M",
                   "-o", out_tpl, url])
    files = [os.path.join(tmp, f) for f in os.listdir(tmp)
             if f.startswith("video.") and not f.endswith(".part")]
    if p.returncode != 0 or not files:
        tail = (p.stderr or p.stdout or "").strip().splitlines()
        reason = tail[-1] if tail else "yt-dlp gagal mengunduh"
        raise DownloadError("Unduhan gagal: " + reason[:300])
    path = max(files, key=os.path.getsize)
    size = os.path.getsize(path)
    if size == 0:
        raise DownloadError("File hasil unduhan kosong (0 byte).")
    if size > MAX_BYTES:
        raise DownloadError(
            f"File hasil unduhan {size/1024/1024:.1f} MB melebihi batas "
            f"{MAX_BYTES//1024//1024} MB library. Pilih video yang lebih pendek.")
    return path, size


def upload_to_videos(job, local_path, size, safe_name):
    """Upload into private bucket videos/<user-id>/, chunked above 40 MB
    exactly like browser uploads so every worker can reassemble it."""
    base_path = f"{job['user_id']}/{int(datetime.now(timezone.utc).timestamp())}-{safe_name}"
    if size <= CHUNK_THRESHOLD:
        with open(local_path, "rb") as f:
            raw = f.read()
        vc.request("POST", f"{BASE}/storage/v1/object/videos/{base_path}",
                   raw=raw, content_type="video/mp4", upsert=True)
        return base_path, None
    parts = []
    with open(local_path, "rb") as f:
        index = 0
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break
            part_path = f"{base_path}.parts/part-{index:04d}"
            vc.request("POST", f"{BASE}/storage/v1/object/videos/{part_path}",
                       raw=chunk, content_type="video/mp4", upsert=True)
            parts.append({"path": part_path, "size_bytes": len(chunk), "index": index})
            index += 1
    return f"{base_path}.parts", parts


def process_job(job_id):
    job = vw.get_job(job_id)
    if job["status"] == "done":
        print(json.dumps({"job": job_id, "status": "already_done"}))
        return
    if job["status"] == "pending" and not vw.claim(job_id):
        raise SystemExit(f"job {job_id} sudah diambil worker lain")
    params = job.get("params") or {}
    try:
        bin_path = yt_dlp_bin()
        if not bin_path:
            raise DownloadError(
                "yt-dlp belum tersedia di mesin worker Muse, jadi unduhan "
                "belum bisa jalan. Pasang di workspace: python3 -m venv "
                "~/workspace/tools/yt-dlp-venv && "
                "~/workspace/tools/yt-dlp-venv/bin/pip install yt-dlp, "
                "lalu minta lagi dari halaman Unduh & Simpan Video.")
        video_id = parse_video_id(params)
        url = f"https://www.youtube.com/watch?v={video_id}"
        rights_confirmed = bool(params.get("rights_confirmed"))
        rights_statement = (params.get("rights_statement") or "").strip()
        conn = connected_channel(job["user_id"])
        synced = synced_video(job["user_id"], video_id)
        own_synced = bool(
            conn and synced and synced.get("channel_id") == conn.get("channel_id"))
        if not own_synced and not rights_confirmed:
            raise DownloadError(
                "Video ini bukan dari channel YouTube terhubungmu"
                + (f" ({conn.get('channel_title')})" if conn else "")
                + " dan tidak ada pernyataan hak tercatat di permintaan ini, "
                  "jadi tidak diunduh. CreatorOS hanya mengunduh video dari "
                  "channel milikmu sendiri, atau video yang kamu nyatakan "
                  "milikmu/berlisensi lewat checkbox pernyataan hak di "
                  "halaman Unduh & Simpan Video. Video berhak cipta pihak "
                  "ketiga tidak diunduh untuk disimpan/di-upload ulang/diklip.")
        meta, player_client = fetch_metadata(bin_path, url)
        channel_id = meta.get("channel_id")
        channel_title = meta.get("channel") or meta.get("uploader")
        own_channel = bool(conn and channel_id == conn.get("channel_id"))
        if not own_channel and not rights_confirmed:
            raise DownloadError(
                f"Metadata YouTube menunjukkan video ini milik channel "
                f"\"{channel_title}\", bukan channel terhubungmu"
                + (f" ({conn.get('channel_title')})" if conn else "")
                + ", dan tidak ada pernyataan hak tercatat. Unduhan dibatalkan.")
        if meta.get("is_live"):
            raise DownloadError(
                "Video ini siaran langsung yang sedang berjalan; tunggu "
                "selesai jadi VOD dulu baru unduh & simpan.")
        rights_basis = "own_channel" if own_channel else "rights_statement"
        title = meta.get("title") or params.get("title") or video_id
        with tempfile.TemporaryDirectory() as tmp:
            local_path, size = download(bin_path, url, tmp, player_client)
            duration, width, height, _has_audio = vc.probe(local_path)
            safe_name = re.sub(r"[^A-Za-z0-9._-]+", "-", f"{video_id}.mp4")
            storage_path, parts = upload_to_videos(job, local_path, size, safe_name)
        metadata = {
            "source": "youtube-download-own",
            "job_id": job_id,
            "source_url": url,
            "youtube_video_id": video_id,
            "channel_id": channel_id,
            "channel_title": channel_title,
            "rights_confirmed": True,
            "rights_basis": rights_basis,
            "rights_statement": rights_statement or None,
            "mime_type": "video/mp4",
            "width": width, "height": height,
            "downloaded_at": now(),
            **({"chunked": True, "manifest_path": None, "parts": parts} if parts else {}),
        }
        _, import_rows = vc.api_json("POST", "/rest/v1/video_imports", {
            "user_id": job["user_id"], "source": "youtube",
            "name": title[:180], "url": url,
            "thumbnail_url": meta.get("thumbnail"),
            "duration_seconds": int(round(duration)),
            "size_bytes": size, "video_id": video_id,
            "channel_id": channel_id, "storage_path": storage_path,
            "metadata": metadata,
        }, prefer="return=representation")
        import_id = import_rows[0]["id"] if import_rows else None
        _, asset_rows = vc.api_json("POST", "/rest/v1/assets", {
            "user_id": job["user_id"], "name": title[:180], "type": "video",
            "category": "youtube-downloads",
            # Private bucket: url is the source reference, the file itself
            # is reached through storage_path by CreatorOS workers.
            "url": url, "size": size, "size_bytes": size,
            "mime_type": "video/mp4", "storage_path": storage_path,
            "tags": ["youtube", "download", rights_basis],
            "metadata": {**metadata, "storage_bucket": "videos",
                         "video_import_id": import_id},
        }, prefer="return=representation")
        asset_id = asset_rows[0]["id"] if asset_rows else None
        size_mb = size / 1024 / 1024
        basis_label = (
            f"channel milikmu sendiri ({channel_title})" if own_channel
            else "pernyataan hak yang kamu centang")
        lines = [
            f"Video \"{title}\" berhasil diunduh dan disimpan ke library CreatorOS.",
            f"Sumber: {url} · channel {channel_title} · dasar hak: {basis_label}.",
            f"Hasil: MP4 {width}x{height}, durasi {duration:.1f} detik, "
            f"ukuran {size_mb:.2f} MB"
            + (f" (tersimpan terpotong {len(parts)} bagian, digabung otomatis "
               "saat dipakai)" if parts else "")
            + ".",
            "Video ini sekarang muncul di library bersama, jadi bisa langsung "
            "dipakai di AI Clipper, Video Analyzer, Hook Analyzer, Scene "
            "Editor, dan Subtitles, dan tercatat di Asset Library.",
        ]
        result = {
            "worker": "youtube-download-own",
            "download": {
                "title": title, "source_url": url, "video_id": video_id,
                "channel_id": channel_id, "channel_title": channel_title,
                "rights_basis": rights_basis,
                "rights_statement": rights_statement or None,
                "size_bytes": size, "duration_seconds": round(duration, 1),
                "width": width, "height": height,
                "storage_bucket": "videos", "storage_path": storage_path,
                "chunked": bool(parts), "parts": parts or [],
                "video_import_id": import_id, "asset_id": asset_id,
                "thumbnail_url": meta.get("thumbnail"),
            },
        }
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}",
                    {"status": "done", "result_text": "\n".join(lines),
                     "result": result, "completed_at": now(),
                     "error_message": None}, prefer="return=minimal")
        print(json.dumps({"job": job_id, "status": "done", "title": title,
                          "size_bytes": size, "duration": round(duration, 1),
                          "storage_path": storage_path,
                          "video_import_id": import_id}))
    except DownloadError as e:
        vw.fail(job_id, str(e))
        print(json.dumps({"job": job_id, "status": "failed", "error": str(e)}))
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 - job must fail honestly, not hang
        vw.fail(job_id, f"Worker unduh YouTube gagal: {e}")
        raise


def list_pending():
    _, rows = vc.api_json(
        "GET", "/rest/v1/ai_studio_jobs?status=eq.pending"
        "&select=id,prompt,params,created_at&order=created_at.asc")
    out = [r for r in rows or []
           if (r.get("params") or {}).get("feature") == "youtube-download-own"]
    print(json.dumps({"pending_youtube_download": out}, ensure_ascii=False, indent=1))


def main():
    args = sys.argv[1:]
    if args == ["--list-pending"]:
        list_pending()
    elif len(args) == 1 and not args[0].startswith("-"):
        process_job(args[0])
    else:
        raise SystemExit(
            "usage: youtube-download-worker.py <job-id> | --list-pending")


if __name__ == "__main__":
    main()
