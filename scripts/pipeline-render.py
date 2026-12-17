#!/usr/bin/env python3
"""Render file video sungguhan untuk Pipeline Video CreatorOS.

Tahap 5 pipeline sebelumnya hanya menghasilkan paket produksi teks.
Worker ini mengubah naskah tahap 3 menjadi MP4 vertikal 9:16 nyata:
adegan grafis dibuat sendiri (PIL, bukan footage orang lain), narasi
TTS Bahasa Indonesia (edge-tts bila tersedia), subtitle terbakar di
video, musik latar orisinal hasil generate ffmpeg. Hasil diunggah ke
bucket publik "clips", didaftarkan ke Asset Library (assets) dan
pustaka bersama (video_imports), lalu ditautkan ke tahap 5 pipeline
(provider.video) supaya halaman Pipeline Video bisa memutarnya.

Tidak pernah menerbitkan ke platform mana pun; video berhenti di
approval final Rio.

Usage:
  python3 scripts/pipeline-render.py <pipeline-id> [--force]
  python3 scripts/pipeline-render.py --pending   # semua pipeline tahap>=5 tanpa video
"""
import asyncio
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import textwrap

sys.path.insert(
    0, os.path.expanduser("~/workspace/custom-connectors/custom.supabase-creatoros/bin")
)
import ai_studio_jobs as queue  # noqa: E402

HOST = queue.HOST
BASE = f"https://{HOST}"
PIPELINES = f"{BASE}/rest/v1/video_pipelines"
STAGES = f"{BASE}/rest/v1/video_pipeline_stages"
W, H = 720, 1280
FONT_BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
if not os.path.exists(FONT_BOLD):
    FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

PALETTES = [
    ((15, 23, 42), (15, 118, 110)),
    ((30, 27, 75), (13, 148, 136)),
    ((12, 32, 54), (217, 119, 6)),
    ((24, 24, 27), (15, 118, 110)),
    ((31, 41, 55), (202, 138, 4)),
]


def run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"{cmd[0]} gagal: {p.stderr[-600:]}")
    return p


def probe(path):
    out = run(["ffprobe", "-v", "quiet", "-print_format", "json",
               "-show_format", "-show_streams", path]).stdout
    d = json.loads(out)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"), {})
    return (float(d["format"]["duration"]), int(v.get("width", 0)),
            int(v.get("height", 0)),
            any(s["codec_type"] == "audio" for s in d["streams"]))


def parse_narration(script_text):
    """Ambil baris narasi verbatim dari tabel naskah tahap 3."""
    lines = []
    for m in re.finditer(r"\|\s*\*\*[\d–\-]+\*\*\s*\|\s*\"([^\"]+)\"", script_text or ""):
        t = m.group(1).replace("//", " ").strip()
        t = re.sub(r"\s+", " ", t)
        if len(t) > 8 and t not in lines:
            lines.append(t)
    if len(lines) >= 4:
        return lines[:12]
    # Cadangan: kalimat narasi dari teks bebas.
    text = re.sub(r"[#*|>`]", " ", script_text or "")
    sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if 25 < len(s.strip()) < 180]
    return sents[:10]


def headline(text, idx):
    special = [
        ("jam sembilan", "JAM 9 MALAM"), ("jadi guru", "PULANG KERJA,\nJADI GURU"),
        ("minta ai", "1 LANGKAH:\nTANYA AI"), ("tiga aturan", "3 ATURAN"),
        ("jelasin ulang", "JELASIN ULANG"), ("pr-nya kelar", "PR KELAR"),
        ("bukan karena ai", "BUKAN KARENA\nAI-NYA PINTAR"),
        ("di sebelahnya", "ORANG DI\nSEBELAHNYA"), ("komentar", "CARA KAMU?"),
    ]
    low = text.lower()
    for key, head in special:
        if key in low:
            return head
    words = re.findall(r"[A-Za-zÀ-ÿ0-9]+", text)[:5]
    return " ".join(words).upper()


def draw_scene(path, idx, total, head, subtitle):
    from PIL import Image, ImageDraw, ImageFont
    top, accent = PALETTES[idx % len(PALETTES)]
    img = Image.new("RGB", (W, H), top)
    d = ImageDraw.Draw(img, "RGBA")
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=tuple(
            int(top[i] + (accent[i] - top[i]) * t * 0.55) for i in range(3)))
    # Lingkaran dekoratif + ikon sederhana per adegan (grafis sendiri).
    cx, cy, r = W // 2, 360, 150
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=accent + (70,),
              outline=(255, 255, 255, 160), width=4)
    kind = idx % 5
    if kind == 0:  # jam
        d.ellipse([cx - 90, cy - 90, cx + 90, cy + 90], outline="white", width=10)
        d.line([cx, cy, cx, cy - 62], fill="white", width=10)
        d.line([cx, cy, cx + 48, cy + 28], fill="white", width=10)
    elif kind == 1:  # buku
        d.rounded_rectangle([cx - 110, cy - 75, cx + 110, cy + 85], 14,
                            outline="white", width=9)
        d.line([cx, cy - 75, cx, cy + 85], fill="white", width=7)
        for i in range(3):
            y = cy - 38 + i * 38
            d.line([cx - 82, y, cx - 22, y], fill=(255, 255, 255, 190), width=7)
            d.line([cx + 22, y, cx + 82, y], fill=(255, 255, 255, 190), width=7)
    elif kind == 2:  # ponsel
        d.rounded_rectangle([cx - 62, cy - 112, cx + 62, cy + 112], 22,
                            outline="white", width=9)
        d.line([cx - 34, cy - 62, cx + 34, cy - 62], fill="white", width=8)
        d.ellipse([cx - 12, cy + 68, cx + 12, cy + 92], fill="white")
    elif kind == 3:  # centang aturan
        d.line([cx - 78, cy + 4, cx - 24, cy + 62], fill="white", width=16)
        d.line([cx - 24, cy + 62, cx + 86, cy - 66], fill="white", width=16)
    else:  # dua orang / pendamping
        for dx in (-58, 58):
            d.ellipse([cx + dx - 34, cy - 88, cx + dx + 34, cy - 20], fill="white")
            d.pieslice([cx + dx - 62, cy - 6, cx + dx + 62, cy + 118], 180, 360, fill="white")
    f_head = ImageFont.truetype(FONT_BOLD, 58)
    f_sub = ImageFont.truetype(FONT_BOLD, 32)
    f_small = ImageFont.truetype(FONT_REG, 28)
    d.multiline_text((W // 2, 640), head, font=f_head, fill="white",
                     anchor="ma", align="center", spacing=10)
    # Subtitle terbakar: kotak gelap + teks narasi.
    wrapped = "\n".join(textwrap.wrap(subtitle, width=27))
    bbox = d.multiline_textbbox((0, 0), wrapped, font=f_sub, spacing=7, align="center")
    th = bbox[3] - bbox[1]
    y0 = H - 120 - th
    d.rounded_rectangle([64, y0 - 22, W - 64, y0 + th + 26], 22, fill=(0, 0, 0, 165))
    d.multiline_text((W // 2, y0), wrapped, font=f_sub, fill=(255, 244, 214),
                     anchor="ma", align="center", spacing=8)
    d.text((W // 2, 56), "PRIDEV · PEJUANG RUPIAH", font=f_small,
           fill=(255, 255, 255, 215), anchor="ma")
    # Progress bar adegan.
    d.rounded_rectangle([48, H - 56, W - 48, H - 44], 6, fill=(255, 255, 255, 70))
    d.rounded_rectangle([48, H - 56, 48 + int((W - 96) * (idx + 1) / total), H - 44],
                        6, fill=accent + (255,))
    img.save(path, quality=92)


async def tts_one(text, out):
    import edge_tts
    comm = edge_tts.Communicate(text, "id-ID-ArdiNeural", rate="-4%")
    await comm.save(out)


def make_narration(lines, tmp):
    """Kembalikan (path_audio_gabungan, [durasi_per_baris], sumber).

    Urutan: gTTS Bahasa Indonesia, lalu edge-tts, lalu tanpa narasi
    (teks besar + musik, dilabeli jujur di metadata video).
    """
    source = None
    try:
        from gtts import gTTS
        source = "gtts-id"
    except ImportError:
        try:
            import edge_tts  # noqa: F401
            source = "edge-tts id-ID-ArdiNeural"
        except ImportError:
            return None, [max(3.2, len(t) / 14.0) for t in lines], "tanpa-narasi"
    parts, durations = [], []
    for i, text in enumerate(lines):
        p = os.path.join(tmp, f"voice-{i}.mp3")
        try:
            if source == "gtts-id":
                from gtts import gTTS
                gTTS(text, lang="id").save(p)
            else:
                asyncio.run(tts_one(text, p))
        except Exception:
            return None, [max(3.2, len(t) / 14.0) for t in lines], "tanpa-narasi"
        dur, *_ = probe(p)
        # Percepat narasi 12% agar total masuk rentang Shorts/Reels,
        # lalu jeda napas 0,35 dtk antar adegan.
        padded = os.path.join(tmp, f"voice-pad-{i}.wav")
        run(["ffmpeg", "-y", "-i", p, "-af", "atempo=1.12,apad=pad_dur=0.35",
             "-ar", "44100", "-ac", "2", padded])
        parts.append(padded)
        durations.append(dur / 1.12 + 0.35)
    list_path = os.path.join(tmp, "voice-list.txt")
    with open(list_path, "w") as f:
        for p in parts:
            f.write(f"file '{p}'\n")
    voice = os.path.join(tmp, "voice.wav")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", list_path,
         "-c:a", "pcm_s16le", voice])
    return voice, durations, source


def make_music(tmp, duration):
    """Musik latar orisinal: progresi akor sine lembut hasil generate."""
    chords = [(261.63, 329.63, 392.0), (220.0, 261.63, 329.63),
              (174.61, 220.0, 261.63), (196.0, 246.94, 293.66)]
    seg = max(2.0, duration / (len(chords) * 3))
    inputs, filters = [], []
    n = 0
    t = 0.0
    while t < duration:
        for freq in chords[n % len(chords)]:
            inputs += ["-f", "lavfi", "-t", f"{seg:.2f}",
                       "-i", f"sine=frequency={freq}:sample_rate=44100"]
        base = n * 3
        filters.append(
            f"[{base}][{base+1}][{base+2}]amix=inputs=3:duration=first,"
            f"afade=t=in:d=0.4,afade=t=out:st={max(0, seg-0.5):.2f}:d=0.5,"
            f"volume=0.16[a{n}]")
        n += 1
        t += seg
    concat = "".join(f"[a{i}]" for i in range(n)) + f"concat=n={n}:v=0:a=1[music]"
    out = os.path.join(tmp, "music.wav")
    run(["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters + [concat]),
         "-map", "[music]", "-t", f"{duration:.2f}", out])
    return out


def render(lines, tmp, out_mp4):
    voice, durations, voice_source = make_narration(lines, tmp)
    total = sum(durations)
    scenes = []
    for i, (text, dur) in enumerate(zip(lines, durations)):
        img = os.path.join(tmp, f"scene-{i}.jpg")
        draw_scene(img, i, len(lines), headline(text, i), text)
        seg = os.path.join(tmp, f"seg-{i}.mp4")
        frames = max(1, int(dur * 30))
        run(["ffmpeg", "-y", "-loop", "1", "-i", img,
             "-vf", (f"scale=792:1408,zoompan=z='min(zoom+0.0009,1.07)':"
                     f"d={frames}:s={W}x{H}:fps=30,format=yuv420p"),
             "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "veryfast",
             "-crf", "21", "-r", "30", seg])
        scenes.append(seg)
    list_path = os.path.join(tmp, "scene-list.txt")
    with open(list_path, "w") as f:
        for p in scenes:
            f.write(f"file '{p}'\n")
    silent = os.path.join(tmp, "silent.mp4")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", list_path,
         "-c", "copy", silent])
    music = make_music(tmp, total)
    if voice:
        run(["ffmpeg", "-y", "-i", silent, "-i", voice, "-i", music,
             "-filter_complex",
             "[1:a]volume=1.0[v];[2:a]volume=0.5[m];"
             "[v][m]amix=inputs=2:duration=first:dropout_transition=0,"
             "alimiter=limit=0.95[a]",
             "-map", "0:v", "-map", "[a]", "-c:v", "copy",
             "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2",
             "-movflags", "+faststart", "-shortest", out_mp4])
    else:
        run(["ffmpeg", "-y", "-i", silent, "-i", music,
             "-map", "0:v", "-map", "1:a", "-c:v", "copy",
             "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
             "-shortest", out_mp4])
    return voice_source


def upload_public(local_path, storage_path):
    # Pakai request mentah video-clipper (surrogate service-role yang sama).
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import importlib.util
    spec = importlib.util.spec_from_file_location(
        "video_clipper", os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                     "video-clipper.py"))
    vc = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(vc)
    with open(local_path, "rb") as f:
        raw = f.read()
    vc.request("POST", f"{BASE}/storage/v1/object/clips/{storage_path}",
               raw=raw, content_type="video/mp4", upsert=True)
    # Verifikasi objek benar-benar ada di bucket clips dengan ukuran sama,
    # supaya path yang tercatat di draft/library tidak pernah menunjuk
    # file yang tidak ada (penyebab frame-extract 404).
    _, body = vc.request("GET", f"{BASE}/storage/v1/object/clips/{storage_path}")
    if len(body) != len(raw):
        raise SystemExit(
            f"Verifikasi upload gagal: objek clips/{storage_path} "
            f"{len(body)} byte != file lokal {len(raw)} byte")
    return f"{BASE}/storage/v1/object/public/clips/{storage_path}", len(raw)


def slug(text):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:60] or "pipeline-video"


def render_pipeline(pipeline_id, force=False, out_dir=None):
    _, pipes = queue.api("GET", f"{PIPELINES}?select=*&id=eq.{pipeline_id}")
    if not pipes:
        raise SystemExit(f"Pipeline {pipeline_id} tidak ditemukan.")
    pipeline = pipes[0]
    _, stages = queue.api(
        "GET", f"{STAGES}?select=*&pipeline_id=eq.{pipeline_id}&order=stage_no.asc")
    stage5 = next((s for s in stages if s["stage_no"] == 5), None)
    existing = ((stage5 or {}).get("provider") or {}).get("video")
    if existing and not force:
        print(json.dumps({"pipeline": pipeline_id, "skipped": "video sudah ada",
                          "video": existing}, ensure_ascii=False, indent=2))
        return existing
    script = next((s.get("result_text") for s in stages if s["stage_no"] == 3), "")
    lines = parse_narration(script)
    if len(lines) < 3:
        raise SystemExit("Naskah tahap 3 tidak punya baris narasi yang bisa dirender.")
    out_dir = out_dir or os.path.expanduser(
        f"~/workspace/pipeline-video-{slug(pipeline['idea'])}")
    os.makedirs(out_dir, exist_ok=True)
    out_mp4 = os.path.join(out_dir, f"{slug(pipeline['idea'])}.mp4")
    with tempfile.TemporaryDirectory() as tmp:
        voice_source = render(lines, tmp, out_mp4)
    duration, width, height, has_audio = probe(out_mp4)
    storage_path = f"{pipeline['user_id']}/pipeline/{pipeline_id}.mp4"
    public_url, size = upload_public(out_mp4, storage_path)
    video = {
        "public_url": public_url, "storage_bucket": "clips",
        "storage_path": storage_path, "size_bytes": size,
        "duration_seconds": round(duration, 2), "width": width, "height": height,
        "has_audio": has_audio, "scene_count": len(lines),
        "voice_source": voice_source,
        "visual_source": "grafis-teks-animasi-dibuat-sendiri",
        "music_source": "musik-orisinal-generate-ffmpeg",
        "rendered_by": "muse-pipeline-render",
    }
    title = pipeline["idea"][:120]
    # Asset Library + pustaka bersama (idempotent per pipeline).
    _, assets = queue.api(
        "GET", f"{BASE}/rest/v1/assets?select=id&user_id=eq.{pipeline['user_id']}"
               f"&url=eq.{public_url}")
    if not assets:
        queue.api("POST", f"{BASE}/rest/v1/assets", {
            "user_id": pipeline["user_id"], "name": f"{title}.mp4", "type": "video",
            "url": public_url, "size_bytes": size,
        }, prefer="return=minimal")
    _, imports = queue.api(
        "GET", f"{BASE}/rest/v1/video_imports?select=id&storage_path=eq.{storage_path}")
    if not imports:
        queue.api("POST", f"{BASE}/rest/v1/video_imports", {
            "user_id": pipeline["user_id"], "source": "pipeline-video",
            "name": f"{title}.mp4", "url": public_url,
            "duration_seconds": int(round(duration)), "size_bytes": size,
            "storage_path": storage_path,
            "metadata": {"source": "pipeline-video", "pipeline_id": pipeline_id,
                         "storage_bucket": "clips", "rights_confirmed": True,
                         "width": width, "height": height},
        }, prefer="return=minimal")
    # Tautkan ke tahap 5 (dan catat di tahap 7) tanpa mengubah status approval.
    for no in (5, 7):
        stage = next((s for s in stages if s["stage_no"] == no), None)
        if not stage:
            continue
        provider = dict(stage.get("provider") or {})
        provider["video"] = video
        queue.api("PATCH", f"{STAGES}?id=eq.{stage['id']}",
                  {"provider": provider}, prefer="return=minimal")
    # Bila draft publishing pipeline ini sudah ada, tautkan file+bucket
    # yang terverifikasi ke draft itu juga.
    draft_id = pipeline.get("publishing_draft_id")
    if draft_id:
        _, rows = queue.api(
            "GET", f"{BASE}/rest/v1/publishing_drafts?id=eq.{draft_id}&select=metadata,status")
        if rows and rows[0].get("status") != "published":
            meta = dict(rows[0].get("metadata") or {})
            meta.update({"storage_bucket": "clips", "source": "video-pipeline",
                         "pipeline_id": pipeline_id})
            queue.api("PATCH", f"{BASE}/rest/v1/publishing_drafts?id=eq.{draft_id}", {
                "video_storage_path": storage_path, "video_url": public_url,
                "storage_size": size, "storage_mime": "video/mp4",
                "metadata": meta}, prefer="return=minimal")
    print(json.dumps({"pipeline": pipeline_id, "mp4": out_mp4, "video": video},
                     ensure_ascii=False, indent=2))
    return video


def pending():
    _, stages = queue.api(
        "GET", f"{STAGES}?select=pipeline_id,stage_no,status,provider"
               "&stage_no=eq.5&status=eq.done")
    done = []
    for s in stages or []:
        if ((s.get("provider") or {}).get("video")):
            continue
        done.append(render_pipeline(s["pipeline_id"]))
    print(json.dumps({"rendered": len(done)}, ensure_ascii=False))
    return done


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--force"]
    if args and args[0] == "--pending":
        pending()
    elif args:
        render_pipeline(args[0], force="--force" in sys.argv)
    else:
        raise SystemExit(__doc__)
