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



def parse_scenes(script_text):
    """Ambil adegan dialog/narasi beserta pembicaranya dari naskah tahap 3."""
    scenes=[]
    for raw in (script_text or '').splitlines():
        line=raw.strip().lstrip('-').strip()
        m=re.match(r'\*\*([^*]{2,40}?)(?:\s*\([^)]*\))?:\*\*\s*"([^"]+)"', line)
        if not m:
            m=re.match(r'([A-Z][A-Za-zÀ-ÿ ]{1,30}?)(?:\s*\([^)]*\))?:\s*"([^"]+)"', line)
        if m:
            speaker=re.sub(r'\s+',' ',m.group(1)).strip(' *')
            text=re.sub(r'\s+',' ',m.group(2)).strip()
            if speaker.lower().startswith(('vo','voice','narator','suara kulkas')):
                speaker='Narator'
            if speaker.lower() not in ('teks layar','teks bubble','visual','dialog') and len(text)>8 and (speaker,text) not in [(x['speaker'],x['text']) for x in scenes]:
                scenes.append({'speaker':speaker,'text':text})
    if len(scenes)>=4:
        # Utamakan dialog karakter, sisipkan narator secukupnya.
        dialog=[x for x in scenes if x['speaker']!='Narator']
        if len(dialog)>=4:
            out=[]; narr=[x for x in scenes if x['speaker']=='Narator']
            if narr: out.append(narr[0])
            out+=dialog[:11]
            return out[:12]
        return scenes[:12]
    return [{'speaker':'Narator','text':t} for t in parse_narration(script_text)]

CHAR_COLORS=[(249,115,22),(34,197,94),(14,165,233),(236,72,153),(234,179,8),(168,85,247),(239,68,68),(20,184,166)]
def char_color(name):
    return CHAR_COLORS[sum(name.encode())%len(CHAR_COLORS)]

def draw_character(d, name, cx, cy, scale, expr, active):
    """Karakter ilustrasi vektor orisinal, konsisten per nama tokoh."""
    col=char_color(name); low=name.lower(); s=scale
    # bayangan + kaki/lengan
    d.ellipse([cx-70*s,cy+150*s,cx+70*s,cy+178*s],fill=(0,0,0,70))
    arm_y=cy+40*s; lift=(-55 if expr%3==0 else 25)*s
    d.line([cx-45*s,arm_y,cx-105*s,arm_y+lift],fill=(60,40,30),width=max(5,int(13*s)))
    d.line([cx+45*s,arm_y,cx+105*s,arm_y-lift],fill=(60,40,30),width=max(5,int(13*s)))
    if 'wortel' in low:
        d.polygon([(cx-62*s,cy-95*s),(cx+62*s,cy-95*s),(cx,cy+165*s)],fill=(249,115,22),outline=(154,52,18))
        for dx in (-38,0,38):
            d.polygon([(cx+dx*s,cy-95*s),(cx+(dx-18)*s,cy-175*s),(cx+(dx+22)*s,cy-160*s)],fill=(34,197,94))
        face_y=cy-35*s
    elif 'bayam' in low:
        for dx,dy in [(-55,-70),(0,-105),(55,-70),(-35,-20),(35,-20)]:
            d.ellipse([cx+(dx-48)*s,cy+(dy-62)*s,cx+(dx+48)*s,cy+(dy+62)*s],fill=(22,163,74),outline=(21,101,52))
        d.rounded_rectangle([cx-42*s,cy-5*s,cx+42*s,cy+155*s],int(38*s),fill=(74,222,128),outline=(21,101,52))
        face_y=cy+45*s
    elif 'timun' in low:
        d.rounded_rectangle([cx-58*s,cy-150*s,cx+58*s,cy+160*s],int(58*s),fill=(22,163,74),outline=(20,83,45))
        d.rounded_rectangle([cx-34*s,cy-132*s,cx+34*s,cy+142*s],int(34*s),fill=(187,247,208))
        face_y=cy-45*s
    elif any(k in low for k in ('tomat','cabai','bawang','kentang','brokoli')):
        d.ellipse([cx-82*s,cy-105*s,cx+82*s,cy+130*s],fill=col,outline=(0,0,0,90))
        d.polygon([(cx-35*s,cy-100*s),(cx,cy-165*s),(cx+38*s,cy-100*s)],fill=(34,197,94))
        face_y=cy-5*s
    else:  # tokoh manusia generik
        d.rounded_rectangle([cx-62*s,cy+25*s,cx+62*s,cy+165*s],int(30*s),fill=col,outline=(0,0,0,80))
        d.ellipse([cx-58*s,cy-118*s,cx+58*s,cy+8*s],fill=(255,205,160),outline=(120,72,40))
        d.pieslice([cx-60*s,cy-128*s,cx+60*s,cy-18*s],180,360,fill=(55,38,28))
        face_y=cy-48*s
    # wajah: mata, alis, mulut berubah per adegan
    eye_dx=27*s; eye_r=(11 if expr%3 else 8)*s
    for dx in (-eye_dx,eye_dx):
        d.ellipse([cx+dx-eye_r,face_y-eye_r,cx+dx+eye_r,face_y+eye_r],fill=(25,25,25))
        d.ellipse([cx+dx-3*s,face_y-5*s,cx+dx+3*s,face_y+1*s],fill='white')
    brow=(-12 if expr%3==0 else 4)*s
    d.line([cx-42*s,face_y-28*s+brow,cx-14*s,face_y-34*s],fill=(40,30,25),width=max(3,int(6*s)))
    d.line([cx+14*s,face_y-34*s,cx+42*s,face_y-28*s+brow],fill=(40,30,25),width=max(3,int(6*s)))
    if expr%3==0:
        d.ellipse([cx-17*s,face_y+24*s,cx+17*s,face_y+58*s],fill=(120,35,35))
    elif expr%3==1:
        d.arc([cx-30*s,face_y+12*s,cx+30*s,face_y+58*s],15,165,fill=(90,35,35),width=max(3,int(6*s)))
    else:
        d.line([cx-24*s,face_y+40*s,cx+24*s,face_y+34*s],fill=(90,35,35),width=max(3,int(6*s)))
    for dx in (-48,48):
        d.ellipse([cx+(dx-13)*s,face_y+16*s,cx+(dx+13)*s,face_y+36*s],fill=(244,114,182,120))
    if active:
        d.ellipse([cx-118*s,cy-190*s,cx+118*s,cy+190*s],outline=(255,255,255,190),width=max(3,int(5*s)))

def draw_scene(path, idx, total, scene, characters, title):
    from PIL import Image, ImageDraw, ImageFont
    vertical = H > W
    img = Image.new("RGB", (W, H), (186, 230, 253))
    d = ImageDraw.Draw(img, "RGBA")
    # Latar dapur/kulkas: dinding, rak, lantai — adegan, bukan slide teks.
    for y in range(H):
        t=y/H
        d.line([(0,y),(W,y)],fill=(int(186-70*t),int(230-80*t),int(253-60*t)))
    shelf_ys=[int(H*0.30),int(H*0.52),int(H*0.74)] if vertical else [int(H*0.42),int(H*0.72)]
    for sy in shelf_ys:
        d.rounded_rectangle([int(W*0.05),sy,int(W*0.95),sy+18],8,fill=(255,255,255,210),outline=(100,160,190))
    for i in range(7):
        x=int(W*(0.10+i*0.13)); sy=shelf_ys[i%len(shelf_ys)]
        d.rounded_rectangle([x,sy-58,x+44,sy],10,fill=CHAR_COLORS[i%len(CHAR_COLORS)]+(190,))
    d.rectangle([0,int(H*0.86),W,H],fill=(71,85,105,255))
    f_title=ImageFont.truetype(FONT_BOLD,30 if vertical else 28)
    f_name=ImageFont.truetype(FONT_BOLD,27)
    f_sub=ImageFont.truetype(FONT_BOLD,31 if vertical else 30)
    d.rounded_rectangle([28,26,W-28,82],18,fill=(15,23,42,190))
    tt=title.upper();
    while d.textlength(tt,font=f_title)>W-90 and len(tt)>10: tt=tt[:-1]
    d.text((W//2,54),tt,font=f_title,fill='white',anchor='mm')
    speaker=scene['speaker']
    cast=[c for c in characters if c!='Narator'][:3] or [speaker]
    if speaker!='Narator' and speaker not in cast:
        cast=(cast+[speaker])[-3:]
    base_y=int(H*(0.60 if vertical else 0.58))
    if len(cast)==1:
        positions=[(W//2,base_y,1.25 if vertical else 0.95)]
    elif len(cast)==2:
        positions=[(int(W*0.30),base_y,1.0),(int(W*0.70),base_y,1.0)]
    else:
        positions=[(int(W*0.20),base_y+30,0.82),(int(W*0.50),base_y-10,1.12),(int(W*0.80),base_y+30,0.82)]
    # Tokoh aktif di tengah/besar.
    if speaker in cast and len(cast)>1:
        cast.remove(speaker); cast.insert(1 if len(cast)>1 else 0,speaker)
    for name,(cx,cy,sc) in zip(cast,positions):
        active=(name==speaker)
        draw_character(d,name,cx,cy,sc*(1.12 if active else 0.92),idx+(0 if active else 1),active)
        label=name.upper()[:18]
        tw=d.textlength(label,font=f_name)
        d.rounded_rectangle([cx-tw/2-14,cy+185*sc,cx+tw/2+14,cy+228*sc],14,fill=(15,23,42,215))
        d.text((cx,cy+206*sc),label,font=f_name,fill='white',anchor='mm')
    # Bubble dialog singkat di atas karakter aktif.
    text=scene['text']
    wrapped="\n".join(textwrap.wrap(text,width=30 if vertical else 46))
    bbox=d.multiline_textbbox((0,0),wrapped,font=f_sub,spacing=7,align='center')
    th=bbox[3]-bbox[1]; bw=min(W-72,(bbox[2]-bbox[0])+56)
    bx=(W-bw)//2; by=int(H*0.10) if vertical else 96
    d.rounded_rectangle([bx,by,bx+bw,by+th+42],24,fill=(255,255,255,242),outline=char_color(speaker),width=5)
    d.polygon([(W//2-18,by+th+40),(W//2+18,by+th+40),(W//2,by+th+72)],fill=(255,255,255,242))
    d.multiline_text((W//2,by+20),wrapped,font=f_sub,fill=(15,23,42),anchor='ma',align='center',spacing=7)
    # Progress bar.
    d.rounded_rectangle([48,H-42,W-48,H-30],6,fill=(255,255,255,90))
    d.rounded_rectangle([48,H-42,48+int((W-96)*(idx+1)/total),H-30],6,fill=(15,118,110,255))
    img.save(path,quality=92)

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


def render(scenes, tmp, out_mp4, title=""):
    lines=[x["text"] for x in scenes]
    characters=[]
    for x in scenes:
        if x["speaker"] not in characters: characters.append(x["speaker"])
    voice, durations, voice_source = make_narration(lines, tmp)
    total = sum(durations)
    segments = []
    for i, (scene, dur) in enumerate(zip(scenes, durations)):
        img = os.path.join(tmp, f"scene-{i}.jpg")
        draw_scene(img, i, len(scenes), scene, characters, title)
        seg = os.path.join(tmp, f"seg-{i}.mp4")
        frames = max(1, int(dur * 30))
        run(["ffmpeg", "-y", "-loop", "1", "-i", img,
             "-vf", (f"scale={int(W*1.1)}:{int(H*1.1)},zoompan=z='min(zoom+0.0009,1.07)':"
                     f"d={frames}:s={W}x{H}:fps=30,format=yuv420p"),
             "-t", f"{dur:.2f}", "-c:v", "libx264", "-preset", "veryfast",
             "-crf", "21", "-r", "30", seg])
        segments.append(seg)
    list_path = os.path.join(tmp, "scene-list.txt")
    with open(list_path, "w") as f:
        for p in segments:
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
    scenes = parse_scenes(script)
    lines = [x["text"] for x in scenes]
    if len(lines) < 3:
        raise SystemExit("Naskah tahap 3 tidak punya baris narasi yang bisa dirender.")
    out_dir = out_dir or os.path.expanduser(
        f"~/workspace/pipeline-video-{slug(pipeline['idea'])}")
    os.makedirs(out_dir, exist_ok=True)
    global W, H
    fmt = (pipeline.get("format") or "").lower()
    W, H = (1280, 720) if "horizontal" in fmt else (720, 1280)
    version = "v2-karakter-vertikal" if H > W else "v2-karakter-horizontal"
    out_mp4 = os.path.join(out_dir, f"{slug(pipeline['idea'])}-{version}.mp4")
    with tempfile.TemporaryDirectory() as tmp:
        voice_source = render(scenes, tmp, out_mp4, pipeline["idea"])
    duration, width, height, has_audio = probe(out_mp4)
    storage_path = f"{pipeline['user_id']}/pipeline/{pipeline_id}-{version}.mp4"
    public_url, size = upload_public(out_mp4, storage_path)
    video = {
        "public_url": public_url, "storage_bucket": "clips",
        "storage_path": storage_path, "size_bytes": size,
        "duration_seconds": round(duration, 2), "width": width, "height": height,
        "has_audio": has_audio, "scene_count": len(lines),
        "voice_source": voice_source,
        "visual_source": "karakter-ilustrasi-vektor-orisinal",
        "format": pipeline.get("format"), "characters": sorted({x["speaker"] for x in scenes}),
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
