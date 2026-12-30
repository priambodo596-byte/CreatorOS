#!/usr/bin/env python3
"""Thumbnail worker for CreatorOS queue jobs (params.feature="thumbnail-generate").

What this does, honestly: it renders a REAL 1280x720 thumbnail image locally
on Muse's machine with PIL (+ ffmpeg for a video frame) and saves it
automatically so it shows up in the Saved Thumbnails panel and the Asset
Library. It is NOT an AI image generator: there is no image provider
connected yet (see lib/providers.ts / docs/providers.md). Every result and
asset row is labelled "render lokal Muse".

Background choice:
  - params.storage_path present (video from the shared library, chunked
    uploads included): download the user's own uploaded video, extract a
    frame with ffmpeg (params.frame_at_seconds, else ~1/3 into the video),
    cover-crop it, darken it, and put the hook text on top.
  - otherwise: a deterministic gradient background (palette from
    params.brandStyle/category) with big hook text.

Then: upload JPEG to the public "assets" storage bucket at
<user_id>/thumbnails/generated/<job-id>.jpg, insert (or reuse, idempotent
per job) an assets row (type=image, category=thumbnails, metadata.source=
thumbnail-generate, metadata.job_id=<job-id>), and finish the job with
result.thumbnail.public_url so the queue UI can show the image.

Hook text: params.hook_text if given, else derived from params.title
(first ~6 words, uppercased). The full title is kept in metadata/result.

Auth: same as scripts/video-clipper.py — service-role surrogate from the
registered custom.supabase-creatoros connection; apikey header uses the
public anon key from .env.local. Neither value is printed. Only
user-uploaded videos are downloaded; YouTube links are never fetched.

Usage:
  python3 scripts/thumbnail-worker.py <job-id>
  python3 scripts/thumbnail-worker.py --list-pending
  python3 scripts/thumbnail-worker.py --render-only --title "Judul" \
      [--hook "TEKS HOOK"] [--video file.mp4] [--style Bold] \
      [--category Finance] --out /tmp/thumb.jpg
"""
import argparse, hashlib, importlib.util, json, os, re, shutil, subprocess, sys, tempfile, textwrap
from datetime import datetime, timezone

_here = os.path.dirname(os.path.abspath(__file__))


def _load(name, filename):
    spec = importlib.util.spec_from_file_location(name, os.path.join(_here, filename))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# Reuse the clipper's storage/auth helpers and the video worker's
# chunked-download / claim / fail helpers.
vc = _load("video_clipper", "video-clipper.py")
vw = _load("video_worker", "video-worker.py")

BASE = vc.BASE
WIDTH, HEIGHT = 1280, 720
SOURCE_LABEL = "render lokal worker server CreatorOS (PIL/ffmpeg) — bukan AI image generator"

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
]

# (top, bottom, accent) per brand style; category only nudges the hue choice
# when the style is unknown. Deterministic, no randomness per run.
PALETTES = {
    "bold": ((24, 24, 48), (120, 16, 48), (255, 209, 0)),
    "minimal": ((245, 245, 245), (205, 212, 224), (220, 38, 38)),
    "cinematic": ((10, 12, 20), (38, 32, 54), (255, 180, 84)),
    "neon": ((8, 8, 32), (64, 0, 96), (0, 255, 200)),
    "clean": ((16, 64, 96), (8, 32, 64), (255, 255, 255)),
    "vibrant": ((255, 94, 0), (196, 0, 110), (255, 240, 0)),
    "dark": ((12, 12, 16), (40, 40, 52), (255, 84, 84)),
}
DEFAULT_PALETTE = PALETTES["bold"]


def now():
    return datetime.now(timezone.utc).isoformat()


def find_font():
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return path
    raise SystemExit("font bold tidak ditemukan di mesin ini (DejaVu/Liberation/Noto).")


def clean_hook_text(text):
    """Strip markdown/draft formatting so it never renders on a thumbnail."""
    hook = (text or "").strip()
    hook = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", hook)   # images
    hook = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", hook)    # links
    hook = re.sub(r"(?m)^\s{0,3}#{1,6}\s*", "", hook)       # headings
    hook = re.sub(r"(?m)^\s*[-*+>]\s+", "", hook)           # bullets/quotes
    hook = re.sub(r"(\*\*|__)(.*?)\1", r"\2", hook)         # bold
    hook = re.sub(r"(\*|_)(.*?)\1", r"\2", hook)            # italic
    hook = hook.replace("`", "").replace("#", "")
    hook = re.sub(r"(?i)^\s*(judul|hook|teks hook)\s*:\s*", "", hook)
    hook = re.sub(r"\s+", " ", hook).strip(" \t\r\n-*_\"'")
    return hook


def derive_hook(title, hook_text=None):
    hook = clean_hook_text(hook_text)
    if not hook:
        words = re.findall(r"[^\s]+", clean_hook_text(title))
        hook = " ".join(words[:6]) or "TONTON INI"
    return hook.upper()[:80]


def gradient_background(style, seed_text):
    from PIL import Image, ImageDraw
    top, bottom, accent = PALETTES.get((style or "").strip().lower(), DEFAULT_PALETTE)
    img = Image.new("RGB", (WIDTH, HEIGHT))
    draw = ImageDraw.Draw(img, "RGBA")
    for y in range(HEIGHT):
        t = y / max(1, HEIGHT - 1)
        draw.line([(0, y), (WIDTH, y)],
                  fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    # Deterministic decorative circles from the title hash.
    digest = hashlib.sha256((seed_text or "").encode()).digest()
    for i in range(5):
        cx = digest[i * 3] / 255 * WIDTH
        cy = digest[i * 3 + 1] / 255 * HEIGHT
        r = 90 + digest[i * 3 + 2] % 220
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=accent + (28,))
    return img, accent


def frame_background(video_path, at_seconds):
    from PIL import Image, ImageDraw, ImageEnhance
    with tempfile.TemporaryDirectory() as tmp:
        frame = os.path.join(tmp, "frame.jpg")
        duration, _, _, _ = vc.probe(video_path)
        at = at_seconds if at_seconds is not None else min(max(duration / 3, 0.5), max(duration - 0.2, 0.5))
        vc.run(["ffmpeg", "-y", "-ss", str(max(0.0, at)), "-i", video_path,
                "-frames:v", "1", "-q:v", "3", frame])
        img = Image.open(frame).convert("RGB")
    # Cover-crop to 1280x720, then darken so text stays readable.
    scale = max(WIDTH / img.width, HEIGHT / img.height)
    img = img.resize((int(img.width * scale) + 1, int(img.height * scale) + 1))
    x = (img.width - WIDTH) // 2
    y = (img.height - HEIGHT) // 2
    img = img.crop((x, y, x + WIDTH, y + HEIGHT))
    img = ImageEnhance.Brightness(img).enhance(0.62)
    img = ImageEnhance.Color(img).enhance(1.15)
    overlay = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for yy in range(HEIGHT):
        alpha = int(150 * (yy / HEIGHT) ** 1.6)
        od.line([(0, yy), (WIDTH, yy)], fill=(0, 0, 0, alpha))
    img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    return img, (255, 209, 0), round(float(at), 2)


def draw_thumbnail(img, accent, hook, category, font_path):
    from PIL import ImageDraw, ImageFont
    draw = ImageDraw.Draw(img)
    light_bg = sum(img.getpixel((10, 10))) > 600
    text_fill = (17, 17, 17) if light_bg else (255, 255, 255)
    stroke_fill = (255, 255, 255) if light_bg else (0, 0, 0)

    # Category badge, top-left.
    if category:
        badge_font = ImageFont.truetype(font_path, 34)
        label = category.upper()[:24]
        tw = draw.textlength(label, font=badge_font)
        draw.rounded_rectangle([48, 42, 48 + tw + 44, 42 + 58], radius=14, fill=accent)
        draw.text((70, 52), label, font=badge_font, fill=(17, 17, 17))

    # Hook text: largest size that fits <=4 lines in the lower 2/3.
    max_w, max_h = WIDTH - 140, 400
    chosen = None
    for size in range(150, 54, -6):
        font = ImageFont.truetype(font_path, size)
        # Wrap by measured width, not character count.
        words, lines, cur = hook.split(), [], ""
        for w in words:
            trial = f"{cur} {w}".strip()
            if draw.textlength(trial, font=font) <= max_w or not cur:
                cur = trial
            else:
                lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
        line_h = int(size * 1.12)
        if len(lines) <= 4 and line_h * len(lines) <= max_h and \
                all(draw.textlength(l, font=font) <= max_w for l in lines):
            chosen = (font, lines, line_h)
            break
    if chosen is None:  # very long hook: smallest size, hard-wrap, cap lines
        font = ImageFont.truetype(font_path, 56)
        lines = textwrap.wrap(hook, width=18)[:4]
        chosen = (font, lines, int(56 * 1.12))
    font, lines, line_h = chosen
    total_h = line_h * len(lines)
    y = HEIGHT - 96 - total_h
    # Accent bar above the text block.
    draw.rounded_rectangle([56, y - 34, 56 + 180, y - 18], radius=8, fill=accent)
    for i, line in enumerate(lines):
        fill = accent if i == len(lines) - 1 and len(lines) > 1 else text_fill
        draw.text((56, y + i * line_h), line, font=font, fill=fill,
                  stroke_width=max(3, font.size // 22), stroke_fill=stroke_fill)

    # Honest source label, small, bottom-right.
    small = ImageFont.truetype(font_path, 24)
    label = "Render lokal Muse"
    tw = draw.textlength(label, font=small)
    draw.text((WIDTH - tw - 36, HEIGHT - 48), label, font=small,
              fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
    return img


def render(title, hook_text=None, category=None, style=None,
           video_path=None, frame_at_seconds=None):
    """Render to a temp JPEG; return (path, info dict). Caller deletes."""
    font_path = find_font()
    hook = derive_hook(title, hook_text)
    frame_at = None
    if video_path:
        img, accent, frame_at = frame_background(video_path, frame_at_seconds)
        background = "video-frame"
    else:
        img, accent = gradient_background(style, title)
        background = "gradient"
    img = draw_thumbnail(img, accent, hook, category, font_path)
    fd, out = tempfile.mkstemp(suffix=".jpg", prefix="creatoros-thumbnail-")
    os.close(fd)
    img.save(out, "JPEG", quality=90)
    info = {"hook_text": hook, "background": background,
            "frame_at_seconds": frame_at, "width": WIDTH, "height": HEIGHT,
            "source_label": SOURCE_LABEL}
    return out, info


def provider_status(user_id):
    """Honest image-provider status from ai_provider_keys (never reads keys).

    A stored key row is NOT proof the provider API works, and this worker
    does not call any image API yet, so the render stays local either way.
    """
    try:
        _, rows = vc.api_json(
            "GET", "/rest/v1/ai_provider_keys"
                   f"?user_id=eq.{user_id}&is_active=eq.true"
                   "&select=provider,status,capability,model")
    except SystemExit:
        # Pre-migration schema (no capability/model columns yet).
        try:
            _, rows = vc.api_json(
                "GET", "/rest/v1/ai_provider_keys"
                       f"?user_id=eq.{user_id}&is_active=eq.true&select=provider,status")
        except SystemExit:
            return {"capability": "image", "status": "not_connected",
                    "fallback": "muse-queue-render-lokal"}
    image_providers = {"openai", "fal", "fal.ai", "replicate", "stability",
                       "ideogram", "google", "gemini"}
    for row in rows or []:
        cap = (row.get("capability") or "").lower()
        if cap in ("image", "any") or (not cap and (row.get("provider") or "").lower() in image_providers):
            return {"capability": "image", "status": "key_stored_unverified",
                    "provider": row.get("provider"), "model": row.get("model"),
                    "fallback": "muse-queue-render-lokal",
                    "note": "Kunci provider tersimpan tapi jalur API gambar belum "
                            "diimplementasikan/diverifikasi; render lokal dipakai."}
    return {"capability": "image", "status": "not_connected",
            "fallback": "muse-queue-render-lokal"}


def existing_asset(job_id):
    _, rows = vc.api_json(
        "GET", f"/rest/v1/assets?metadata-%3E%3Ejob_id=eq.{job_id}"
               "&select=id,url,storage_path&limit=1")
    return rows[0] if rows else None


def process_job(job_id):
    job = vw.get_job(job_id)
    if job["status"] == "done":
        print(json.dumps({"job": job_id, "status": "already_done"}))
        return
    if job["status"] == "pending" and not vw.claim(job_id):
        raise SystemExit(f"job {job_id} sudah diambil worker lain")
    params = job.get("params") or {}
    title = (params.get("title") or params.get("file_name") or "Thumbnail").strip()
    try:
        with tempfile.TemporaryDirectory() as tmp:
            video_path = None
            if params.get("storage_path"):
                video_path = vw.download_source(job, tmp)
            rendered, info = render(
                title,
                hook_text=params.get("hook_text") or params.get("hook"),
                category=params.get("category"),
                style=params.get("brandStyle") or params.get("style"),
                video_path=video_path,
                frame_at_seconds=params.get("frame_at_seconds"),
            )
            try:
                with open(rendered, "rb") as f:
                    raw = f.read()
            finally:
                os.unlink(rendered)
        storage_path = f"{job['user_id']}/thumbnails/generated/{job_id}.jpg"
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import media_storage
        if media_storage.configured():
            public_url = media_storage.upload(
                "assets", storage_path, raw, "image/jpeg")
        else:
            vc.request("POST", f"{BASE}/storage/v1/object/assets/{storage_path}",
                       raw=raw, content_type="image/jpeg", upsert=True)
            public_url = f"{BASE}/storage/v1/object/public/assets/{storage_path}"

        asset = existing_asset(job_id)
        if asset:
            asset_id = asset["id"]
            vc.api_json("PATCH", f"/rest/v1/assets?id=eq.{asset_id}", {
                "url": public_url, "thumbnail_url": public_url,
                "size": len(raw), "size_bytes": len(raw),
                "storage_path": storage_path, "is_deleted": False,
            }, prefer="return=minimal")
        else:
            _, rows = vc.api_json("POST", "/rest/v1/assets", {
                "user_id": job["user_id"],
                "name": f"Thumbnail - {title}"[:180],
                "type": "image", "category": "thumbnails",
                "url": public_url, "thumbnail_url": public_url,
                "size": len(raw), "size_bytes": len(raw),
                "mime_type": "image/jpeg", "storage_path": storage_path,
                "tags": ["thumbnail", "thumbnail-generate"],
                "metadata": {
                    "source": "thumbnail-generate",
                    "render": SOURCE_LABEL,
                    "job_id": job_id, "job_title": title,
                    "hook_text": info["hook_text"],
                    "background": info["background"],
                    "frame_at_seconds": info["frame_at_seconds"],
                    "storage_bucket": "assets", "storage_path": storage_path,
                    "width": WIDTH, "height": HEIGHT,
                    "category": params.get("category"),
                    "emotion": params.get("emotion"),
                    "brand_style": params.get("brandStyle"),
                },
            }, prefer="return=representation")
            asset_id = rows[0]["id"] if rows else None

        provider = provider_status(job["user_id"])
        bg_note = ("frame dari video upload kamu" if info["background"] == "video-frame"
                   else "latar gradien (tidak ada video terlampir)")
        lines = [
            f"Thumbnail selesai dirender lokal oleh worker server CreatorOS (PIL/ffmpeg, {bg_note}) "
            f"dan tersimpan otomatis ke Saved Thumbnails + Asset Library.",
            f"Teks hook: \"{info['hook_text']}\" · {WIDTH}x{HEIGHT} JPEG.",
            "Ini render lokal, bukan hasil AI image generator — belum ada "
            "provider gambar yang terhubung.",
            public_url,
        ]
        result = {
            "worker": "agen-server-thumbnail-render-lokal",
            "provider": provider,
            "thumbnail": {
                "public_url": public_url, "url": public_url,
                "storage_bucket": "assets", "storage_path": storage_path,
                "asset_id": asset_id, "width": WIDTH, "height": HEIGHT,
                "size_bytes": len(raw), "title": title,
                "hook_text": info["hook_text"], "background": info["background"],
                "frame_at_seconds": info["frame_at_seconds"],
                "source_label": SOURCE_LABEL,
            },
        }
        vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{job_id}", {
            "status": "done", "result_text": "\n".join(lines), "result": result,
            "completed_at": now(), "error_message": None,
        }, prefer="return=minimal")
        # Read back and verify before claiming success.
        check = vw.get_job(job_id)
        if check["status"] != "done" or \
                (check.get("result") or {}).get("thumbnail", {}).get("public_url") != public_url:
            raise SystemExit("verifikasi job gagal setelah update done")
        print(json.dumps({"job": job_id, "status": "done",
                          "thumbnail_url": public_url, "asset_id": asset_id,
                          "background": info["background"],
                          "hook_text": info["hook_text"]}, indent=1))
    except SystemExit as e:
        vw.fail(job_id, f"Worker thumbnail gagal: {e}")
        raise
    except Exception as e:
        vw.fail(job_id, f"Worker thumbnail gagal: {e}")
        raise


def list_pending():
    _, rows = vc.api_json(
        "GET", "/rest/v1/ai_studio_jobs?status=eq.pending"
               "&select=id,created_at,params&order=created_at.asc&limit=100")
    pending = [r for r in (rows or [])
               if (r.get("params") or {}).get("feature") in ("thumbnail-generate", "thumbnail")]
    print(json.dumps([{"id": r["id"], "created_at": r["created_at"],
                       "title": (r.get("params") or {}).get("title")}
                      for r in pending], indent=1))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("job_id", nargs="?", help="ai_studio_jobs UUID")
    parser.add_argument("--list-pending", action="store_true")
    parser.add_argument("--render-only", action="store_true",
                        help="render lokal ke file saja, tanpa database/storage")
    parser.add_argument("--title", default="Contoh Judul Video")
    parser.add_argument("--hook")
    parser.add_argument("--category")
    parser.add_argument("--style", default="Bold")
    parser.add_argument("--video", help="file video lokal untuk frame latar")
    parser.add_argument("--frame-at", type=float)
    parser.add_argument("--out", help="path output JPEG untuk --render-only")
    args = parser.parse_args()

    if args.render_only:
        if not args.out:
            raise SystemExit("--render-only butuh --out <file.jpg>")
        if args.video and not shutil.which("ffmpeg"):
            raise SystemExit("ffmpeg tidak tersedia di mesin ini.")
        rendered, info = render(args.title, hook_text=args.hook,
                                category=args.category, style=args.style,
                                video_path=args.video,
                                frame_at_seconds=args.frame_at)
        shutil.move(rendered, args.out)
        print(json.dumps({"out": args.out, "bytes": os.path.getsize(args.out),
                          **info}, indent=1))
        return
    if args.list_pending:
        list_pending()
        return
    if not args.job_id:
        # Mode sapu untuk loop agen server VPS: kerjakan maks 2 job
        # thumbnail pending tertua, pulihkan yang macet >20 menit.
        _, rows = vc.api_json(
            "GET", "/rest/v1/ai_studio_jobs?status=in.(pending,in_progress)"
                   "&select=id,created_at,started_at,params,status"
                   "&order=created_at.asc&limit=100")
        from datetime import timedelta
        cutoff = datetime.now(timezone.utc) - timedelta(minutes=20)
        todo = []
        for r in rows or []:
            if (r.get("params") or {}).get("feature") not in ("thumbnail-generate", "thumbnail"):
                continue
            if r.get("status") == "in_progress":
                started = r.get("started_at") or ""
                try:
                    started_dt = datetime.fromisoformat(started.replace("Z", "+00:00"))
                except ValueError:
                    continue
                if started_dt > cutoff:
                    continue
                vc.api_json("PATCH", f"/rest/v1/ai_studio_jobs?id=eq.{r['id']}&status=eq.in_progress",
                            {"status": "pending", "started_at": None},
                            prefer="return=minimal")
            todo.append(r["id"])
        done, errors = [], []
        for job_id in todo[:2]:
            try:
                process_job(job_id)
                done.append(job_id)
            except SystemExit as e:
                errors.append({"job": job_id, "error": str(e)[:200]})
        print(json.dumps({"ok": not errors, "processed": done,
                          "pending_seen": len(todo), "errors": errors}))
        return
    process_job(args.job_id)


if __name__ == "__main__":
    main()
