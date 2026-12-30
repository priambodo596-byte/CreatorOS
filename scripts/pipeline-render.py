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

ROOT = os.environ.get("CREATOROS_ROOT") or os.path.dirname(
    os.path.dirname(os.path.abspath(__file__)))

if os.environ.get("SUPABASE_SERVICE_ROLE_KEY"):
    # Worker selalu-nyala di VPS Rio: kredensial dari environment.
    sys.path.insert(0, os.path.join(ROOT, "scripts", "agent-worker"))
    import supabase_api as queue  # noqa: E402
else:
    # Cadangan: pengecek antrean Muse lewat connector (surrogate).
    sys.path.insert(
        0, os.path.expanduser(
            "~/workspace/custom-connectors/custom.supabase-creatoros/bin")
    )
    import ai_studio_jobs as queue  # noqa: E402

HOST = queue.HOST
BASE = f"https://{HOST}"
PIPELINES = f"{BASE}/rest/v1/video_pipelines"
STAGES = f"{BASE}/rest/v1/video_pipeline_stages"
W, H = 720, 1280
REF_IMAGES = []  # gambar referensi Rio (PIL Image), wajib dipakai bila ada
PRODUCT_AD = {}  # data formulir Iklan Produk (nama/harga/CTA) untuk overlay+QC
VOICE_CHOICE = "campuran"  # pilihan suara manusia dewasa Rio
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
    scenes=[]; quoted=[]
    for raw in (script_text or '').splitlines():
        is_quote=raw.strip().startswith('>')
        line=raw.strip().lstrip('>-').strip()
        m=re.match(r'\*\*([^*]{2,40}?)(?:\s*\([^)]*\))?:\*\*\s*(?:\*\([^)]*\)\*\s*)?"([^"]+)"', line)
        if not m:
            m=re.match(r'([A-Z][A-Za-zÀ-ÿ ]{1,30}?)(?:\s*\([^)]*\))?:\s*(?:\*\([^)]*\)\*\s*)?"([^"]+)"', line)
        if m:
            speaker=re.sub(r'\s+',' ',m.group(1)).strip(' *')
            text=re.sub(r'\s+',' ',re.sub(r'[\U0001F000-\U0001FAFF☀-➿️]','',m.group(2))).strip()
            if speaker.lower().startswith(('vo','voice','narator','suara kulkas')):
                speaker='Narator'
            if speaker.lower() not in ('teks layar','teks bubble','visual','dialog','text','teks') and len(re.sub(r'[^A-Za-zÀ-ÿ0-9]','',text))>=3 and (speaker,text) not in [(x['speaker'],x['text']) for x in scenes]:
                scenes.append({'speaker':speaker,'text':text})
                if is_quote: quoted.append({'speaker':speaker,'text':text})
    # Dialog dalam blockquote adalah naskah sebenarnya; baris "Nama: ..."
    # di bagian aset/catatan sesudahnya bukan dialog.
    if len(quoted)>=4: scenes=quoted
    if len(scenes)>=4:
        # Utamakan dialog karakter, sisipkan narator secukupnya.
        dialog=[x for x in scenes if x['speaker']!='Narator']
        if len(dialog)>=4:
            # Dialog berkarakter: TANPA narator tunggal. Tiap tokoh
            # berbicara sendiri dengan suaranya masing-masing.
            return dialog[:60]
        return scenes[:60]
    return [{'speaker':'Narator','text':t} for t in parse_narration(script_text)]


# --- Standar frame bersih (22 Des 2026, kasus banner MASTER PRODUCTION
# PROMPT): teks internal/prompt tidak pernah digambar di video.
INTERNAL_PATTERNS = [re.compile(x, re.I) for x in (
    r"master\s+production\s+prompt", r"production\s+prompt", r"\bprompt\b",
    r"role\s+ai\s+agent", r"tahap\s+\d+\s*/\s*9", r"handoff",
    r"standar\s+video\s+creatoros", r"catatan\s+kerja", r"paket\s+produksi")]

def is_internal_text(text):
    t = str(text or "").strip()
    return bool(t) and any(rx.search(t) for rx in INTERNAL_PATTERNS)

def clean_public_title(idea):
    """Judul publik bersih dari ide/prompt Rio; '' bila tidak ada."""
    raw = str(idea or "")
    m = re.search(r'judul\s*:\s*"?([^"\n.]{3,80})"?', raw, re.I)
    if m and not is_internal_text(m.group(1)):
        return m.group(1).strip()
    for line in raw.splitlines()[:8]:
        t = re.sub(r"\*+", "", line.lstrip("# ").strip()).strip()
        if 3 <= len(t) <= 70 and not is_internal_text(t) and not re.match(
                r"(2d|3d|animated|animation|movie|film|video|shorts|reels)\b", t, re.I):
            if len(raw.strip()) <= 120 or line.strip().startswith("#"):
                return t
    return raw.strip().splitlines()[0][:70] if 0 < len(raw.strip()) <= 120 else ""

COLOR_WORDS = {
    "merah muda": (244, 114, 182), "merah": (220, 38, 38),
    "kuning": (234, 179, 8), "biru": (37, 99, 235), "hijau": (22, 163, 74),
    "oranye": (249, 115, 22), "jingga": (249, 115, 22),
    "ungu": (147, 51, 234), "cokelat": (146, 64, 14), "coklat": (146, 64, 14),
    "putih": (248, 250, 252), "hitam": (30, 27, 25), "abu": (100, 116, 139),
    "pink": (244, 114, 182), "toska": (20, 184, 166), "krem": (214, 196, 160),
}
def _color_after(text, keywords):
    low = text.lower()
    for kw in keywords:
        i = low.find(kw)
        if i >= 0:
            seg = low[i:i + 60].split(",")[0].split(";")[0]
            hits = [(seg.find(word), -len(word), word) for word in COLOR_WORDS
                    if word in seg]
            if hits:
                return COLOR_WORDS[sorted(hits)[0][2]]
    return None

def parse_character_specs(text):
    """Spek visual per tokoh dari brief/naskah: warna kaos/celana/tas,
    rambut, aksesori. Dipakai renderer agar karakter konsisten sesuai
    cerita, bukan warna hash nama."""
    specs = {}
    raw = str(text or "")
    # Blok "NAMA:\n<deskripsi>" atau "NAMA — deskripsi"
    for m in re.finditer(r"(?m)^\s*(?:[-*]\s*)?\*{0,2}([A-Z][A-Za-zÀ-ÿ ]{1,24}?)\*{0,2}\s*[:—-]\s*\n?([^\n]{10,220})", raw):
        name = re.sub(r"\s+", " ", m.group(1)).strip().title()
        desc = m.group(2).strip()
        low = desc.lower()
        if name.lower() in ("judul", "genre", "format", "durasi", "visual style",
                            "bahasa dialog", "mood", "target penonton", "catatan"):
            continue
        if not any(k in low for k in ("kaos", "baju", "pakaian", "rambut", "celana", "anak", "kakek", "perempuan", "laki")):
            continue
        shirt = _color_after(desc, ("kaos", "baju", "pakaian", "seragam"))
        pants = _color_after(desc, ("celana",))
        if not shirt and not pants:
            continue
        specs[name] = {
            "desc": desc[:160],
            "shirt": shirt,
            "pants": pants,
            "bag": _color_after(desc, ("tas",)),
            "hair": _color_after(desc, ("rambut",)),
            "ponytail": any(k in low for k in ("kuncir", "dikuncir", "ponytail")),
            "female": "perempuan" in low,
            "elder": any(k in low for k in ("kakek", "nenek", "70 tahun", "tongkat")),
            "staff": "tongkat" in low,
            "chubby": "gemuk" in low,
        }
    return specs

def detect_background(text):
    low = str(text or "").lower()
    if any(k in low for k in ("hutan", "lembah", "jalan setapak", "pohon beringin", "rimba")):
        return "hutan-setapak"
    if any(k in low for k in ("desa", "kampung", "halaman rumah")):
        return "desa"
    if any(k in low for k in ("dapur", "kulkas", "warung", "toko", "pasar")):
        return "warung"
    if any(k in low for k in ("kebun", "sawah", "ladang", "taman")):
        return "kebun"
    if any(k in low for k in ("sekolah", "kelas")):
        return "sekolah"
    return "luar-ruang"

SPECS = {}
BG_KIND = "luar-ruang"

CHAR_COLORS=[(249,115,22),(34,197,94),(14,165,233),(236,72,153),(234,179,8),(168,85,247),(239,68,68),(20,184,166)]
def char_color(name):
    spec = SPECS.get(str(name).title()) or {}
    return spec.get("shirt") or CHAR_COLORS[sum(name.encode())%len(CHAR_COLORS)]

def draw_character(d, name, cx, cy, scale, expr, active, t=0.0, mouth=0.0, phase=0.0):
    """Karakter ilustrasi vektor orisinal, konsisten per nama tokoh."""
    col=char_color(name); low=name.lower(); s=scale
    # Animasi hidup: badan bergoyang, memantul saat berbicara.
    bounce = abs(math.sin(t*7.0+phase))*(14 if active else 5)*s
    sway = math.sin(t*2.6+phase)*(10 if active else 5)*s
    cx = cx + sway; cy = cy - bounce
    # bayangan + kaki/lengan
    d.ellipse([cx-66*s,cy+196*s,cx+66*s,cy+220*s],fill=(0,0,0,60))
    arm_y=cy+40*s
    wave=math.sin(t*9.0+phase)*(46 if active else 14)*s
    is_veg = any(k in low for k in ('wortel','bayam','timun','tomat','cabai','bawang','kentang','brokoli'))
    if is_veg:
        d.line([cx-45*s,arm_y,cx-105*s,arm_y-30*s+wave],fill=(60,40,30),width=max(5,int(13*s)))
        d.line([cx+45*s,arm_y,cx+105*s,arm_y-30*s-wave],fill=(60,40,30),width=max(5,int(13*s)))
        for hx,hy in [(cx-105*s,arm_y-30*s+wave),(cx+105*s,arm_y-30*s-wave)]:
            d.ellipse([hx-13*s,hy-13*s,hx+13*s,hy+13*s],fill=(255,205,160))
    if 'wortel' in low:
        d.polygon([(cx-62*s,cy-95*s),(cx+62*s,cy-95*s),(cx,cy+165*s)],fill=(249,115,22),outline=(154,52,18))
        leaf=math.sin(t*6.0+phase)*16*s
        for dx in (-38,0,38):
            d.polygon([(cx+dx*s,cy-95*s),(cx+(dx-18)*s+leaf,cy-175*s),(cx+(dx+22)*s+leaf,cy-160*s)],fill=(34,197,94))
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
    else:  # tokoh manusia ilustrasi detail sesuai spek cerita
        spec = SPECS.get(str(name).title()) or {}
        shirt = spec.get("shirt") or col
        pants = spec.get("pants") or (120, 84, 50)
        bag = spec.get("bag")
        hair = spec.get("hair") or (38, 28, 22)
        skin = (255, 205, 160)
        wide = 1.18 if spec.get("chubby") else 1.0
        walk = math.sin(t * 7.0 + phase) * (16 if active else 9) * s
        # kaki berjalan bergantian + sepatu
        for side, ph in ((-1, walk), (1, -walk)):
            hip_x = cx + side * 26 * s * wide
            foot_x = hip_x + ph
            foot_y = cy + 205 * s - abs(ph) * 0.35
            d.line([hip_x, cy + 118 * s, (hip_x + foot_x) / 2, cy + 165 * s],
                   fill=skin, width=max(6, int(17 * s)))
            d.line([(hip_x + foot_x) / 2, cy + 165 * s, foot_x, foot_y],
                   fill=skin, width=max(6, int(15 * s)))
            d.rounded_rectangle([foot_x - 17 * s, foot_y - 6 * s, foot_x + 22 * s, foot_y + 9 * s],
                                max(1,int(5 * s)), fill=(70, 45, 30), outline=(40, 26, 18))
        # celana pendek
        d.rounded_rectangle([cx - 52 * s * wide, cy + 78 * s, cx + 52 * s * wide, cy + 128 * s],
                            int(14 * s), fill=pants, outline=(0, 0, 0, 90))
        d.line([cx, cy + 86 * s, cx, cy + 126 * s], fill=(0, 0, 0, 70), width=max(2, int(3 * s)))
        # torso kaos dengan bayangan sisi + kerah
        d.rounded_rectangle([cx - 58 * s * wide, cy - 8 * s, cx + 58 * s * wide, cy + 92 * s],
                            int(24 * s), fill=shirt, outline=(0, 0, 0, 90))
        d.rounded_rectangle([cx + 18 * s * wide, cy - 4 * s, cx + 56 * s * wide, cy + 88 * s],
                            int(20 * s), fill=(0, 0, 0, 36))
        d.pieslice([cx - 24 * s, cy - 24 * s, cx + 24 * s, cy + 16 * s], 0, 180, fill=skin)
        # tali tas punggung
        if bag:
            for side in (-1, 1):
                d.line([cx + side * 34 * s, cy + 2 * s, cx + side * 46 * s, cy + 84 * s],
                       fill=bag, width=max(5, int(13 * s)))
        # lengan baju + tangan (di atas torso)
        for side, wy in ((-1, wave), (1, -wave)):
            sx, sy = cx + side * 52 * s * wide, cy + 16 * s
            hx, hy = cx + side * 88 * s, cy + 96 * s + wy * 0.45
            d.line([sx, sy, (sx + hx) / 2, (sy + hy) / 2], fill=shirt, width=max(7, int(22 * s)))
            d.line([(sx + hx) / 2, (sy + hy) / 2, hx, hy], fill=skin, width=max(6, int(15 * s)))
            d.ellipse([hx - 12 * s, hy - 12 * s, hx + 12 * s, hy + 12 * s], fill=skin, outline=(160, 105, 70))
        # tongkat kakek
        if spec.get("staff"):
            d.line([cx + 108 * s, cy - 30 * s, cx + 122 * s, cy + 205 * s],
                   fill=(110, 72, 40), width=max(5, int(10 * s)))
        # leher, telinga, kepala
        d.rectangle([cx - 15 * s, cy - 34 * s, cx + 15 * s, cy - 2 * s], fill=(240, 188, 140))
        for side in (-1, 1):
            d.ellipse([cx + side * 56 * s - 11 * s, cy - 66 * s, cx + side * 56 * s + 11 * s, cy - 38 * s],
                      fill=skin, outline=(160, 105, 70))
        d.ellipse([cx - 58 * s, cy - 122 * s, cx + 58 * s, cy + 2 * s], fill=skin, outline=(120, 72, 40))
        # rambut: kuncir / putih kakek / pendek berponi
        if spec.get("ponytail") or spec.get("female"):
            d.ellipse([cx + 44 * s, cy - 116 * s, cx + 86 * s, cy - 30 * s], fill=hair)
            d.ellipse([cx + 40 * s, cy - 122 * s, cx + 66 * s, cy - 96 * s], fill=(220, 38, 38))
        d.pieslice([cx - 60 * s, cy - 132 * s, cx + 60 * s, cy - 22 * s], 180, 360, fill=hair)
        d.polygon([(cx - 58 * s, cy - 84 * s), (cx - 20 * s, cy - 104 * s),
                   (cx + 14 * s, cy - 86 * s), (cx + 44 * s, cy - 102 * s),
                   (cx + 58 * s, cy - 82 * s), (cx + 58 * s, cy - 66 * s),
                   (cx - 58 * s, cy - 66 * s)], fill=hair)
        if spec.get("elder"):
            d.pieslice([cx - 46 * s, cy - 44 * s, cx + 46 * s, cy + 34 * s], 20, 160, fill=(235, 235, 230))
        face_y = cy - 52 * s
    # wajah: mata, alis, mulut berubah per adegan
    eye_dx=27*s; eye_r=(11 if expr%3 else 8)*s
    blink = (t+phase) % 3.1 < 0.13
    for dx in (-eye_dx,eye_dx):
        if blink:
            d.line([cx+dx-eye_r,face_y,cx+dx+eye_r,face_y],fill=(25,25,25),width=max(3,int(5*s)))
        else:
            d.ellipse([cx+dx-eye_r,face_y-eye_r,cx+dx+eye_r,face_y+eye_r],fill=(25,25,25))
            d.ellipse([cx+dx-3*s,face_y-5*s,cx+dx+3*s,face_y+1*s],fill='white')
    brow=(-12 if expr%3==0 else 4)*s
    d.line([cx-42*s,face_y-28*s+brow,cx-14*s,face_y-34*s],fill=(40,30,25),width=max(3,int(6*s)))
    d.line([cx+14*s,face_y-34*s,cx+42*s,face_y-28*s+brow],fill=(40,30,25),width=max(3,int(6*s)))
    # Mulut membuka-menutup mengikuti amplitudo suara dialog (lip-sync).
    if active:
        mh=(5+26*max(0.0,min(1.0,mouth)))*s; mw=(12+8*mouth)*s
        d.ellipse([cx-mw,face_y+40*s-mh/2,cx+mw,face_y+40*s+mh/2],fill=(120,35,35))
        if mouth>0.25:
            d.ellipse([cx-mw*0.55,face_y+40*s+mh*0.08,cx+mw*0.55,face_y+40*s+mh*0.42],fill=(244,114,182))
    else:
        d.arc([cx-26*s,face_y+14*s,cx+26*s,face_y+54*s],15,165,fill=(90,35,35),width=max(3,int(6*s)))
    for dx in (-48,48):
        d.ellipse([cx+(dx-13)*s,face_y+16*s,cx+(dx+13)*s,face_y+36*s],fill=(244,114,182,120))
    # Penanda pembicara: cukup ukuran/bounce + balon dialog, tanpa oval.

_BG_CACHE={}
def _leaf(d, x, y, size, angle, col):
    import math as _m
    pts=[]
    for a, r in ((0,1.0),(0.7,0.45),(1.5,0.55),(2.4,0.4),(3.14,0.15),(3.9,0.4),(4.7,0.55),(5.6,0.45)):
        pts.append((x+_m.cos(angle+a)*size*r, y+_m.sin(angle+a)*size*r*0.55))
    d.polygon(pts, fill=col)
    d.line([x, y, x+_m.cos(angle)*size, y+_m.sin(angle)*size*0.55],
           fill=(0,0,0,60), width=max(2,int(size*0.04)))

def _background():
    """Latar ilustrasi berlapis sesuai lokasi cerita (bukan rak generik):
    hutan tropis + jalan setapak tanah untuk cerita hutan/lembah,
    desa/kebun/luar-ruang untuk lokasi lain. Deterministik per ukuran."""
    key=(W,H,BG_KIND)
    if key in _BG_CACHE: return _BG_CACHE[key]
    import random
    from PIL import Image, ImageDraw
    rng=random.Random(20261222 + W + H)
    vertical=H>W
    forest = BG_KIND in ("hutan-setapak", "kebun")
    img=Image.new('RGB',(W,H),(214,232,200) if forest else (186,230,253))
    d=ImageDraw.Draw(img,'RGBA')
    top=(238,244,205) if forest else (186,230,253)
    bot=(120,160,105) if forest else (150,205,235)
    for y in range(H):
        t=y/H; d.line([(0,y),(W,y)],fill=tuple(int(top[i]+(bot[i]-top[i])*t) for i in range(3)))
    horizon=int(H*0.62)
    # pohon jauh berlapis (siluet makin gelap ke depan)
    for layer, (col, base, hmin, hmax) in enumerate([
            ((150,185,145), horizon, 0.30, 0.52),
            ((105,155,105), int(H*0.70), 0.36, 0.62),
            ((70,125,75), int(H*0.78), 0.42, 0.72)]):
        for i in range(9-layer):
            x=int(W*(i+rng.uniform(0.05,0.9))/max(1,8-layer))
            th=int(H*rng.uniform(hmin,hmax)); tw=max(10,int(W*rng.uniform(0.02,0.045)))
            d.rectangle([x-tw//2,base-th,x+tw//2,base],fill=col+(255,))
            for j in range(5):
                _leaf(d,x+rng.uniform(-tw*2.2,tw*2.2),base-th+rng.uniform(-30,60),
                      rng.uniform(46,96)*(W/720),rng.uniform(0,6.28),col+(235,))
    # tanah + jalan setapak perspektif ke tengah
    d.rectangle([0,horizon,W,H],fill=(96,140,78) if forest else (110,175,95))
    path_top=int(W*0.5); pw_top=int(W*0.07); pw_bot=int(W*0.42)
    d.polygon([(path_top-pw_top,horizon),(path_top+pw_top,horizon),
               (path_top+pw_bot,H),(path_top-pw_bot,H)],fill=(216,190,145))
    d.polygon([(path_top-pw_top,horizon),(path_top,H),(path_top-pw_bot,H)],fill=(198,170,125))
    for i in range(46):  # batu & tekstur tanah di setapak
        t=rng.random(); y=int(horizon+(H-horizon)*t)
        half=int(pw_top+(pw_bot-pw_top)*t)
        x=path_top+rng.randint(-half,half); r=max(3,int(16*t)+3)
        d.ellipse([x-r,y-r//2,x+r,y+r//2],fill=(168,150,120,200))
    for i in range(90):  # rumput
        x=rng.randint(0,W); y=rng.randint(horizon,H)
        if abs(x-path_top) < pw_top+(pw_bot-pw_top)*((y-horizon)/max(1,H-horizon)):
            continue
        g=rng.randint(12,34)
        d.line([x,y,x+rng.randint(-6,6),y-g],fill=(52,120,58,220),width=3)
    # batang pohon besar kiri-kanan (bingkai hutan seperti referensi)
    for side in (-1,1):
        for k in range(3):
            bx=int(W*(0.5+side*(0.34+k*0.11)))
            bw=int(W*(0.075-k*0.014))
            lean=int(side*W*0.05)
            d.polygon([(bx-bw,H),(bx-bw+lean,0),(bx+bw+lean,0),(bx+bw,H)],fill=(112,78,50))
            d.polygon([(bx,H),(bx+lean,0),(bx+bw+lean,0),(bx+bw,H)],fill=(88,60,38))
            for yy in range(0,H,max(46,H//16)):
                xx=bx+int(lean*(1-yy/H))
                d.arc([xx-bw,yy,xx+bw,yy+44],10,170,fill=(70,48,30,170),width=4)
            for j in range(6):
                _leaf(d,bx+lean+rng.uniform(-70,70),rng.uniform(0,H*0.30),
                      rng.uniform(70,130)*(W/720),rng.uniform(0,6.28),
                      (34,110,58,240) if j%2 else (52,140,70,240))
    # semak & daun besar foreground bawah
    for i in range(26):
        x=int(W*rng.uniform(-0.05,1.05)); y=int(H*rng.uniform(0.80,1.02))
        if abs(x-path_top)<pw_bot*0.72 and y<H*0.94: continue
        _leaf(d,x,y,rng.uniform(70,150)*(W/720),rng.uniform(-2.6,-0.4),
              (28,105,52,245) if i%2 else (66,150,76,245))
    if BG_KIND=="desa":
        for hx,scale in ((int(W*0.14),1.0),(int(W*0.84),0.85)):
            hy=horizon
            d.rectangle([hx-70*scale,hy-90*scale,hx+70*scale,hy],fill=(238,224,196))
            d.polygon([(hx-88*scale,hy-88*scale),(hx,hy-150*scale),(hx+88*scale,hy-88*scale)],fill=(160,82,48))
            d.rectangle([hx-20*scale,hy-58*scale,hx+20*scale,hy],fill=(110,72,40))
    _BG_CACHE[key]=img; return img

def extract_reference_urls(pipeline):
    """URL gambar referensi dari catatan pipeline (blok GAMBAR REFERENSI)."""
    text = (pipeline.get("notes") or "") + "\n" + (pipeline.get("idea") or "")
    urls = re.findall(r"https?://\S+?\.(?:jpg|jpeg|png|webp)(?:\?\S*)?", text, re.I)
    seen = []
    for u in urls:
        u = u.rstrip(").,")
        if u not in seen:
            seen.append(u)
    return seen[:6]


def load_reference_images(urls):
    import io
    import urllib.request
    from PIL import Image
    imgs = []
    for u in urls:
        req = urllib.request.Request(u, headers={"User-Agent": "CreatorOS-Renderer"})
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        imgs.append(img)
    return imgs


REF_LAYER_CACHE = {}
# Amplitudo gerak tiap lapis (px sepanjang satu adegan). QC memeriksa
# metadata ini: lapis depan wajib bergerak lebih jauh dari latar,
# kalau tidak itu gerak kamera datar, bukan 2.5D parallax.
PARALLAX_AMPLITUDES = {"latar": 16, "subjek": 34, "depan": 64}


def _cover_to(src, tw, th, zoom=1.0, focus_y=0.5):
    from PIL import Image
    scale = max(tw / src.width, th / src.height) * zoom
    nw, nh = max(tw, int(src.width * scale)), max(th, int(src.height * scale))
    resized = src.resize((nw, nh), Image.LANCZOS)
    x0 = (nw - tw) // 2
    y0 = int((nh - th) * max(0.0, min(1.0, focus_y)))
    return resized.crop((x0, y0, x0 + tw, y0 + th))


def _reference_layers(idx):
    """Pecah gambar referensi jadi 3 lapis 2.5D (pilihan Rio cara 2,
    gratis di server): latar blur/digelapkan, subjek tengah tajam
    dengan tepi feather, elemen depan (tepi kiri/kanan/atas/bawah
    gambar itu sendiri). Tiap lapis digeser beda kecepatan/arah
    sehingga ada kedalaman, bukan satu gambar digeser datar."""
    from PIL import Image, ImageDraw, ImageEnhance, ImageFilter
    key = (idx % len(REF_IMAGES), W, H)
    if key in REF_LAYER_CACHE:
        return REF_LAYER_CACHE[key]
    src = REF_IMAGES[key[0]]
    margin = 96
    tw, th = W + margin * 2, H + margin * 2
    # Lapis latar: lebih zoom, blur + sedikit gelap = kedalaman.
    bg = _cover_to(src, tw, th, zoom=1.16, focus_y=0.42)
    bg = bg.filter(ImageFilter.GaussianBlur(7))
    bg = ImageEnhance.Brightness(bg).enhance(0.84)
    bg = ImageEnhance.Color(bg).enhance(0.92)
    # Lapis subjek: tajam, mask elips feather di tengah (wajah/tokoh).
    subject = _cover_to(src, tw, th, zoom=1.04, focus_y=0.44).convert("RGBA")
    mask = Image.new("L", (tw, th), 0)
    md = ImageDraw.Draw(mask)
    md.ellipse([tw * 0.02, th * 0.10, tw * 0.98, th * 0.99], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(46))
    subject.putalpha(mask)
    # Lapis depan: strip tepi gambar (daun/pohon/tanah terdekat)
    # dengan gradasi alpha, digeser paling cepat berlawanan arah.
    fg_src = _cover_to(src, tw, th, zoom=1.10, focus_y=0.46).convert("RGBA")
    fg_mask = Image.new("L", (tw, th), 0)
    px = fg_mask.load()
    side, top, bottom = int(tw * 0.13), int(th * 0.10), int(th * 0.80)
    for y in range(th):
        row = 0
        if y < top:
            row = int(255 * (1 - y / top))
        elif y > bottom:
            row = int(200 * min(1.0, (y - bottom) / (th * 0.08)))
        for x in range(tw):
            a = row
            if x < side:
                a = max(a, int(255 * (1 - x / side)))
            elif x > tw - side:
                a = max(a, int(255 * (1 - (tw - x) / side)))
            if a:
                px[x, y] = a
    fg_mask = fg_mask.filter(ImageFilter.GaussianBlur(18))
    fg_src.putalpha(fg_mask)
    layers = {"margin": margin, "bg": bg, "subject": subject, "fg": fg_src}
    REF_LAYER_CACHE[key] = layers
    return layers


def _reference_base(idx, progress=0.0, t=0.0):
    """Komposit 2.5D satu frame: latar lambat searah, subjek
    bernapas (skala halus) + bergoyang berlawanan, lapis depan
    paling cepat. Partikel debu/daun kecil melayang di depan."""
    from PIL import Image, ImageDraw
    layers = _reference_layers(idx)
    margin = layers["margin"]
    p = max(0.0, min(1.0, progress))
    direction = 1 if idx % 2 == 0 else -1
    sweep = (p - 0.5) * direction
    img = Image.new("RGB", (W, H))
    # Latar: geser lambat searah sweep.
    img.paste(layers["bg"], (-margin + int(sweep * PARALLAX_AMPLITUDES["latar"]),
                             -margin + int((p - 0.5) * 10)))
    # Subjek: napas (skala 1.000-1.014, periode ~4 dtk) + goyang.
    breath = 1.0 + 0.007 + 0.007 * math.sin(t * 1.6)
    subj = layers["subject"]
    sw, sh = int(subj.width * breath), int(subj.height * breath)
    subj_r = subj.resize((sw, sh), Image.BILINEAR)
    sx = (W - sw) // 2 + int(-sweep * PARALLAX_AMPLITUDES["subjek"]
                             + math.sin(t * 0.8) * 5)
    sy = (H - sh) // 2 + int(math.sin(t * 1.6) * 4 - (p - 0.5) * 12)
    img.paste(subj_r, (sx, sy), subj_r)
    # Depan: geser tercepat berlawanan arah + ayun halus.
    fg = layers["fg"]
    img.paste(fg, (-margin + int(-sweep * PARALLAX_AMPLITUDES["depan"]),
                   -margin + int(math.sin(t * 1.1) * 3)), fg)
    # Partikel melayang (debu cahaya/daun kecil), sangat halus.
    d = ImageDraw.Draw(img, "RGBA")
    for i in range(26):
        seed = (i * 137.5) % 1.0
        x = (seed * W + t * (6 + i % 5 * 3)) % W
        y = ((i * 89.3) % H + math.sin(t * 0.7 + i) * 14) % H
        r = 1.5 + (i % 3)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 244, 200, 52))
    return img


def draw_reference_frame(idx, total, scene, progress=0.0, t=0.0, blend=0.0):
    """Adegan dari gambar referensi Rio: animasi 2.5D parallax
    (latar/subjek/depan beda kecepatan, subjek bernapas-bergoyang),
    transisi crossfade mulus antar gambar referensi, balon dialog
    di zona atas tidak menutupi wajah, tanpa teks internal.
    Jujur: mulut karakter di gambar tidak lip-sync persis dialog."""
    from PIL import Image, ImageDraw, ImageFont
    img = _reference_base(idx, progress, t)
    if blend > 0 and idx > 0 and len(REF_IMAGES) > 1:
        prev = _reference_base(idx - 1, 1.0, t)
        img = Image.blend(prev, img, max(0.0, min(1.0, blend)))
    d = ImageDraw.Draw(img, "RGBA")
    vertical = H > W
    speaker = str(scene["speaker"]).title()
    text = scene["text"]
    for fsize, wrap_w in ((31, 27), (27, 31), (23, 36)):
        f_sub = ImageFont.truetype(FONT_BOLD, fsize if vertical else fsize - 2)
        wrapped = "\n".join(textwrap.wrap(text, width=wrap_w if vertical else wrap_w + 16))
        bbox = d.multiline_textbbox((0, 0), wrapped, font=f_sub, spacing=6, align="center")
        if bbox[3] - bbox[1] <= H * 0.20 or fsize == 23:
            break
    th = bbox[3] - bbox[1]
    bw = min(W - 64, (bbox[2] - bbox[0]) + 52)
    bx = (W - bw) // 2
    by = int(H * 0.035) if vertical else 30
    d.rounded_rectangle([bx, by, bx + bw, by + th + 40], 24,
                        fill=(255, 255, 255, 245), outline=char_color(speaker), width=5)
    d.multiline_text((W // 2, by + 19), wrapped, font=f_sub,
                     fill=(15, 23, 42), anchor="ma", align="center", spacing=6)
    # Label pembicara kecil di bawah, tidak menutupi wajah.
    if speaker != "Narator" and not PRODUCT_AD:
        f_name = ImageFont.truetype(FONT_BOLD, 24 if vertical else 22)
        label = " ".join(speaker.upper().split())[:18]
        tw = d.textlength(label, font=f_name)
        ly = H - 108
        d.rounded_rectangle([W // 2 - tw / 2 - 12, ly, W // 2 + tw / 2 + 12, ly + 38],
                            12, fill=(15, 23, 42, 205))
        d.text((W // 2, ly + 19), label, font=f_name, fill="white", anchor="mm")
    d.rounded_rectangle([48, H - 34, W - 48, H - 24], 5, fill=(255, 255, 255, 90))
    d.rounded_rectangle([48, H - 34, 48 + int((W - 96) * (idx + 1) / max(1, total)), H - 24],
                        5, fill=(15, 118, 110, 255))
    return img

def parse_product_ad(pipeline):
    """Data formulir Iklan Produk dari catatan pipeline (blok DATA
    IKLAN PRODUK). {} bila bukan gaya iklan-produk."""
    if (pipeline.get("style") or "") != "iklan-produk":
        return {}
    text = pipeline.get("notes") or ""
    def field(label):
        m = re.search(rf"-\s*{re.escape(label)}:\s*(.+)", text)
        v = m.group(1).strip() if m else ""
        return "" if v.startswith("(tidak diisi)") else v
    benefits = [b.strip() for b in field("Keunggulan").split(";") if b.strip()]
    return {
        "name": field("Nama produk"),
        "price_promo": field("Harga/promo"),
        "benefits": benefits[:5],
        "target_audience": field("Target penonton"),
        "cta": field("CTA"),
        "presenter_voice": ("wanita" if "wanita" in field("Suara presenter").lower()
                            else "pria"),
    }


def draw_product_ad_overlay(img, idx, total):
    """Overlay iklan terbaca: kartu bawah nama produk + harga/promo
    di semua adegan, kartu CTA besar di adegan terakhir. Teks hanya
    dari formulir Rio, bukan teks internal."""
    if not PRODUCT_AD.get("name"):
        return img
    from PIL import ImageDraw, ImageFont
    d = ImageDraw.Draw(img, "RGBA")
    vertical = H > W
    margin = 36 if vertical else 44
    card_h = 140 if vertical else 108
    y1 = H - 52
    y0 = y1 - card_h
    d.rounded_rectangle([margin, y0, W - margin, y1], 22,
                        fill=(15, 23, 42, 232))
    # Label iklan kecil.
    f_tag = ImageFont.truetype(FONT_BOLD, 19)
    d.rounded_rectangle([margin + 18, y0 + 14, margin + 92, y0 + 44], 9,
                        fill=(217, 119, 6, 255))
    d.text((margin + 55, y0 + 29), "IKLAN", font=f_tag, fill="white", anchor="mm")
    # Nama produk (maks 2 baris).
    f_name = ImageFont.truetype(FONT_BOLD, 28 if vertical else 26)
    name = PRODUCT_AD["name"]
    lines = textwrap.wrap(name, width=24 if vertical else 34)[:2]
    d.multiline_text((margin + 18, y0 + 52), "\n".join(lines), font=f_name,
                     fill="white", spacing=2)
    # Harga/promo sebagai pil kanan, terbaca besar.
    price = PRODUCT_AD.get("price_promo") or ""
    if price:
        f_price = ImageFont.truetype(FONT_BOLD, 27 if vertical else 25)
        plines = textwrap.wrap(price, width=16 if vertical else 22)[:2]
        pw = max(d.textlength(x, font=f_price) for x in plines) + 36
        ph = 34 * len(plines) + 18
        px1, py0 = W - margin - 16, y0 + (card_h - ph) // 2
        d.rounded_rectangle([px1 - pw, py0, px1, py0 + ph], 16,
                            fill=(15, 118, 110, 255))
        d.multiline_text((px1 - pw / 2, py0 + ph / 2), "\n".join(plines),
                         font=f_price, fill="white", anchor="mm",
                         align="center", spacing=2)
    # CTA besar di adegan terakhir.
    if idx == total - 1 and PRODUCT_AD.get("cta"):
        f_cta = ImageFont.truetype(FONT_BOLD, 34 if vertical else 30)
        clines = textwrap.wrap(PRODUCT_AD["cta"], width=26 if vertical else 40)[:3]
        bbox = d.multiline_textbbox((0, 0), "\n".join(clines), font=f_cta, spacing=5)
        ch = (bbox[3] - bbox[1]) + 44
        cy1 = y0 - 22
        cy0 = cy1 - ch
        d.rounded_rectangle([margin, cy0, W - margin, cy1], 22,
                            fill=(217, 119, 6, 245))
        d.multiline_text((W // 2, cy0 + ch / 2), "\n".join(clines),
                         font=f_cta, fill="white", anchor="mm",
                         align="center", spacing=5)
    return img


def draw_scene(path, idx, total, scene, characters, title, t=0.0, mouth=0.0):
    img=draw_frame(idx,total,scene,characters,title,t,mouth)
    img.save(path,quality=92)

def draw_frame(idx, total, scene, characters, title, t=0.0, mouth=0.0):
    from PIL import Image, ImageDraw, ImageFont
    vertical = H > W
    img = _background().copy()
    d = ImageDraw.Draw(img, 'RGBA')
    f_name=ImageFont.truetype(FONT_BOLD,24 if vertical else 22)
    speaker=str(scene['speaker']).title()
    # Judul internal tidak pernah digambar. Judul publik bersih pun
    # tidak jadi banner: frame bersih seperti referensi Rio.
    _ = clean_public_title(title) if title else ""
    cast=list(dict.fromkeys(str(c).title() for c in characters
                            if str(c).title()!='Narator'))
    # Tokoh berspek cerita (mis. 5 anak) tampil bersama berjalan;
    # pembicara paling depan/besar, yang lain di belakangnya.
    spec_cast=[n for n in SPECS if not SPECS[n].get("elder")]
    if len(spec_cast)>=4:
        cast=list(dict.fromkeys([speaker]+[c for c in cast if c!=speaker]
                                +[n for n in spec_cast if n not in cast]))[:5]
    else:
        cast=cast[:3] or [speaker]
        if speaker!='Narator' and speaker not in cast:
            cast=(cast+[speaker])[-3:]
    base_y=int(H*(0.66 if vertical else 0.62))
    if len(cast)==1:
        positions=[(W//2,base_y,1.18 if vertical else 0.92)]
    elif len(cast)==2:
        positions=[(int(W*0.32),base_y,0.98),(int(W*0.68),base_y,0.98)]
    elif len(cast)==3:
        positions=[(int(W*0.20),base_y+16,0.86),(int(W*0.50),base_y-6,1.08),(int(W*0.80),base_y+16,0.86)]
    else:
        xs=[0.16,0.34,0.50,0.67,0.84][:len(cast)]
        positions=[(int(W*x),base_y+(26 if i%2 else -4),0.80 if i%2 else 0.94)
                   for i,x in enumerate(xs)]
    # Pembicara ke posisi tengah-depan, urutan lain dipertahankan.
    if speaker in cast and len(cast)>1:
        mid=len(cast)//2
        cast.remove(speaker); cast.insert(mid,speaker)
    active_cx=W//2
    for ci,(name,(cx,cy,sc)) in enumerate(zip(cast,positions)):
        active=(name==speaker)
        if active: active_cx=cx
        draw_character(d,name,cx,cy,sc*(1.10 if active else 0.94),idx+(0 if active else 1),active,
                       t=t,mouth=mouth if active else 0.0,phase=ci*1.7)
        label=' '.join(str(name).upper().split())[:18]
        tw=d.textlength(label,font=f_name)
        ly=min(H-64,cy+222*sc)
        d.rounded_rectangle([cx-tw/2-12,ly,cx+tw/2+12,ly+38],12,fill=(15,23,42,205))
        d.text((cx,ly+19),label,font=f_name,fill='white',anchor='mm')
    # Balon dialog di zona atas, jauh dari wajah (kepala mulai ~0.50H).
    text=scene['text']
    for fsize,wrap_w in ((31,27),(27,31),(23,36)):
        f_sub=ImageFont.truetype(FONT_BOLD,fsize if vertical else fsize-2)
        wrapped="\n".join(textwrap.wrap(text,width=wrap_w if vertical else wrap_w+16))
        bbox=d.multiline_textbbox((0,0),wrapped,font=f_sub,spacing=6,align='center')
        if bbox[3]-bbox[1] <= H*0.20 or fsize==23:
            break
    th=bbox[3]-bbox[1]; bw=min(W-64,(bbox[2]-bbox[0])+52)
    bx=(W-bw)//2; by=int(H*0.035) if vertical else 30
    d.rounded_rectangle([bx,by,bx+bw,by+th+40],24,fill=(255,255,255,245),outline=char_color(speaker),width=5)
    tail_y=min(by+th+40+30,int(H*0.34))
    d.polygon([(active_cx-16,by+th+38),(active_cx+16,by+th+38),(active_cx,tail_y)],fill=(255,255,255,245))
    d.multiline_text((W//2,by+19),wrapped,font=f_sub,fill=(15,23,42),anchor='ma',align='center',spacing=6)
    # Progress bar tipis di bawah.
    d.rounded_rectangle([48,H-34,W-48,H-24],5,fill=(255,255,255,90))
    d.rounded_rectangle([48,H-34,48+int((W-96)*(idx+1)/max(1,total)),H-24],5,fill=(15,118,110,255))
    return img

# Suara manusia dewasa natural Bahasa Indonesia. Rio 28 Des 2026:
# suara iklan terdengar karakter/anime/binatang karena gTTS digeser
# pitch-nya per karakter. Sekarang edge-tts Ardi (pria) / Gadis
# (wanita) TANPA geser pitch; gTTS hanya cadangan tanpa pitch-shift.
PRESENTER_VOICES = {"pria": "id-ID-ArdiNeural", "wanita": "id-ID-GadisNeural"}
VOICE_VARIANTS = {
    "pria": ("id-ID-ArdiNeural", "+0%"),
    "wanita": ("id-ID-GadisNeural", "+0%"),
    "pria-santai": ("id-ID-ArdiNeural", "-8%"),
    "wanita-ceria": ("id-ID-GadisNeural", "+8%"),
    "pria-semangat": ("id-ID-ArdiNeural", "+8%"),
}
def voice_profile(name, characters):
    """(voice, pitch, rate) manusia dewasa natural sesuai pilihan Rio;
    pitch selalu +0Hz agar tidak terdengar kartun/anime."""
    if VOICE_CHOICE in VOICE_VARIANTS:
        voice, rate = VOICE_VARIANTS[VOICE_CHOICE]
        return (voice, "+0Hz", rate)
    cast=[c for c in characters if c!="Narator"]
    idx=cast.index(name) if name in cast else 0
    voice=PRESENTER_VOICES["pria" if idx % 2 == 0 else "wanita"]
    return (voice, "+0Hz", "+0%")

def presenter_profile():
    if VOICE_CHOICE in VOICE_VARIANTS:
        voice, rate = VOICE_VARIANTS[VOICE_CHOICE]
        return (voice, "+0Hz", rate)
    gender=(PRODUCT_AD.get("presenter_voice") or "pria").lower()
    return (PRESENTER_VOICES.get(gender, PRESENTER_VOICES["pria"]), "+0Hz", "+0%")

async def tts_character(text, out, profile):
    # Edge-tts kadang menutup koneksi sebelum audio (1006) dari IP VPS:
    # coba ulang 3x dengan batas waktu, jangan menggantung render.
    import edge_tts
    voice,pitch,rate=profile
    last=None
    for attempt in range(3):
        try:
            await asyncio.wait_for(
                edge_tts.Communicate(text,voice,rate=rate,pitch=pitch).save(out),
                timeout=45)
            if os.path.getsize(out) > 1000:
                return
            raise RuntimeError("audio edge-tts kosong")
        except Exception as e:
            last=e
            await asyncio.sleep(2 * (attempt + 1))
    raise last

def amplitude_envelope(wav_path, fps=24):
    """RMS per frame dari wav mono 16k untuk lip-sync mulut."""
    import struct
    raw=subprocess.run(["ffmpeg","-v","quiet","-i",wav_path,"-ac","1","-ar","16000",
                        "-f","s16le","-"],capture_output=True).stdout
    n=len(raw)//2
    if not n: return []
    samples=struct.unpack("<%dh"%n, raw[:n*2])
    per=max(1,int(16000/fps)); env=[]
    for i in range(0,n,per):
        chunk=samples[i:i+per]
        rms=math.sqrt(sum(x*x for x in chunk)/len(chunk))/32768.0
        env.append(min(1.0, rms*4.2))
    # Haluskan agar mulut tidak bergetar kasar.
    return [sum(env[max(0,i-1):i+2])/len(env[max(0,i-1):i+2]) for i in range(len(env))]

def make_dialogue(scenes, characters, tmp, pad=0.30):
    """TTS per dialog dengan suara khas tiap karakter.

    Kembalikan (voice_wav, [durasi], [envelope_per_adegan], sumber).
    Tanpa narator tunggal bila naskah berdialog.
    """
    have_edge=have_gtts=False
    try:
        import edge_tts  # noqa
        have_edge=True
    except ImportError:
        pass
    try:
        from gtts import gTTS  # noqa
        have_gtts=True
    except ImportError:
        pass
    if not have_edge and not have_gtts:
        durs=[max(3.2,len(x["text"])/14.0) for x in scenes]
        return None,durs,[[0.5]*int(d*24) for d in durs],"tanpa-suara"
    presenter = bool(PRODUCT_AD)
    if presenter:
        prof = presenter_profile()
        source = f"edge-tts-presenter-natural-{VOICE_CHOICE}-{prof[0]}" if have_edge else "gtts-natural-tanpa-pitch"
    else:
        source = f"edge-tts-natural-{VOICE_CHOICE}-per-karakter" if have_edge else "gtts-natural-tanpa-pitch"
    parts,durations,envelopes=[],[],[]
    for i,scene in enumerate(scenes):
        profile=presenter_profile() if presenter else voice_profile(scene["speaker"],characters)
        raw=os.path.join(tmp,f"dlg-{i}.mp3")
        try:
            if have_edge:
                asyncio.run(tts_character(scene["text"],raw,profile))
            else:
                from gtts import gTTS
                gTTS(scene["text"],lang="id").save(raw)
        except Exception:
            if have_gtts:
                # Cadangan tetap suara manusia natural, tanpa geser pitch.
                from gtts import gTTS
                gTTS(scene["text"],lang="id").save(raw)
                source="gtts-natural-tanpa-pitch"
            else:
                durs=[max(3.2,len(x["text"])/14.0) for x in scenes]
                return None,durs,[[0.5]*int(d*24) for d in durs],"tanpa-suara"
        padded=os.path.join(tmp,f"dlg-pad-{i}.wav")
        # Tanpa geser pitch: pitch-shift membuat suara terdengar kartun.
        af=f"apad=pad_dur={pad:.2f}"
        run(["ffmpeg","-y","-i",raw,"-af",af,"-ar","44100","-ac","2",padded])
        dur,*_=probe(padded)
        durations.append(dur)
        envelopes.append(amplitude_envelope(padded))
        parts.append(padded)
    list_path=os.path.join(tmp,"dlg-list.txt")
    with open(list_path,"w") as f:
        for pth in parts: f.write(f"file '{pth}'\n")
    voice=os.path.join(tmp,"voice.wav")
    run(["ffmpeg","-y","-f","concat","-safe","0","-i",list_path,"-c:a","pcm_s16le",voice])
    return voice,durations,envelopes,source

async def tts_one(text, out):
    import edge_tts
    comm = edge_tts.Communicate(text, "id-ID-ArdiNeural", rate="+0%", pitch="+0Hz")
    await comm.save(out)


def make_narration(lines, tmp):
    """Kembalikan (path_audio_gabungan, [durasi_per_baris], sumber).

    Urutan: edge-tts natural, lalu gTTS, lalu tanpa narasi
    (teks besar + musik, dilabeli jujur di metadata video).
    """
    source = None
    try:
        import edge_tts  # noqa: F401
        source = "edge-tts-natural id-ID-ArdiNeural"
    except ImportError:
        try:
            from gtts import gTTS  # noqa: F401
            source = "gtts-natural-tanpa-pitch"
        except ImportError:
            return None, [max(3.2, len(t) / 14.0) for t in lines], "tanpa-narasi"
    parts, durations = [], []
    for i, text in enumerate(lines):
        p = os.path.join(tmp, f"voice-{i}.mp3")
        try:
            if source.startswith("gtts"):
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


def render(scenes, tmp, out_mp4, title="", min_seconds=0):
    characters=[]
    for x in scenes:
        if x["speaker"] not in characters: characters.append(x["speaker"])
    # Pacing: dialog pendek tidak boleh menghasilkan video di bawah
    # rentang format (kasus 25,67 dtk untuk Shorts 30-60 dtk). Jeda
    # napas antar dialog diperpanjang secukupnya, bukan teks diulang.
    est = sum(max(1.2, len(x["text"]) / 18.0) + 0.30 for x in scenes)
    pad = 0.30
    if PRODUCT_AD and est > 52:
        pad = 0.12  # iklan 30-60 dtk: jeda rapat agar tidak lewat format
    if min_seconds and est < min_seconds and scenes:
        pad = min(1.25, 0.30 + (min_seconds + 3.5 - est) / len(scenes))
    voice, durations, envelopes, voice_source = make_dialogue(
        scenes, characters, tmp, pad=pad)
    total = sum(durations)
    if min_seconds and durations and total < min_seconds + 0.6:
        # Estimasi teks bisa meleset dari durasi TTS nyata (kasus iklan
        # sepatu 28 Des 2026: hasil 29,9x dtk ditolak QC format 30-60).
        # Tahan adegan terakhir (CTA) lebih lama + pad audio suaranya
        # sampai total aman di atas batas bawah format.
        extra = (min_seconds + 0.6) - total
        durations[-1] += extra
        if envelopes:
            envelopes[-1] = list(envelopes[-1]) + [0.0] * int(extra * 24)
        if voice:
            padded_voice = os.path.join(tmp, "voice-min-duration.wav")
            run(["ffmpeg", "-y", "-i", voice, "-af",
                 f"apad=pad_dur={extra:.2f}", "-ar", "44100", "-ac", "2",
                 padded_voice])
            voice = padded_voice
        total = sum(durations)
    fps=24
    silent=os.path.join(tmp,"silent.mp4")
    proc=subprocess.Popen(
        ["ffmpeg","-y","-f","image2pipe","-framerate",str(fps),"-i","-",
         "-an","-c:v","libx264","-preset","veryfast","-crf","24",
         # Cap bitrate: video panjang 8-9 menit harus tetap di bawah
         # batas upload storage 50 MB (render Kebun Sayur Ibu 21 Des
         # 2026 gagal 413 Payload too large tanpa cap ini).
         "-b:v","520k","-maxrate","560k","-bufsize","1120k",
         "-pix_fmt","yuv420p","-r",str(fps),silent],
        stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    import io
    elapsed=0.0
    for i,(scene,dur,env) in enumerate(zip(scenes,durations,envelopes)):
        frames=max(1,int(dur*fps))
        for f in range(frames):
            mouth=env[min(f,len(env)-1)] if env else 0.0
            if REF_IMAGES:
                # Crossfade 0,45 dtk pertama bila gambar referensi berganti.
                blend=(f/(0.45*fps)) if (i>0 and len(REF_IMAGES)>1
                        and f<0.45*fps) else 0.0
                img=draw_reference_frame(i,len(scenes),scene,
                                         progress=f/max(1,frames-1),
                                         t=elapsed+f/fps, blend=blend)
            else:
                img=draw_frame(i,len(scenes),scene,characters,title,t=f/fps,mouth=mouth)
            img=draw_product_ad_overlay(img,i,len(scenes))
            buf=io.BytesIO(); img.save(buf,format="JPEG",quality=88)
            proc.stdin.write(buf.getvalue())
        elapsed+=dur
    proc.stdin.close(); proc.wait()
    if proc.returncode!=0:
        raise RuntimeError("ffmpeg render animasi gagal")
    music = make_music(tmp, total)
    if voice:
        run(["ffmpeg", "-y", "-i", silent, "-i", voice, "-i", music,
             "-filter_complex",
             "[1:a]volume=1.0[v];[2:a]volume=0.35[m];"
             "[v][m]amix=inputs=2:duration=first:dropout_transition=0,"
             "alimiter=limit=0.95[a]",
             "-map", "0:v", "-map", "[a]", "-c:v", "copy",
             "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2",
             "-movflags", "+faststart", "-shortest", out_mp4])
    else:
        run(["ffmpeg", "-y", "-i", silent, "-i", music,
             "-map", "0:v", "-map", "1:a", "-c:v", "copy",
             "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart",
             "-shortest", out_mp4])
    return voice_source


MAX_UPLOAD_BYTES = 45 * 1024 * 1024


def compress_if_needed(local_path):
    """Video panjang 8-9 menit bisa melewati batas unggah storage
    (413 EntityTooLarge pada 61,6 MB). Kompres ulang di tempat sampai
    di bawah batas aman, dimensi/durasi/audio dipertahankan."""
    if os.path.getsize(local_path) <= MAX_UPLOAD_BYTES:
        return local_path
    tmp_out = local_path + ".compressed.mp4"
    run(["ffmpeg", "-y", "-v", "error", "-i", local_path,
         "-c:v", "libx264", "-preset", "medium", "-crf", "29",
         "-pix_fmt", "yuv420p", "-r", "24",
         "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2",
         "-movflags", "+faststart", tmp_out])
    if os.path.getsize(tmp_out) > MAX_UPLOAD_BYTES:
        # Masih terlalu besar: satu putaran lagi lebih agresif.
        tmp_out2 = local_path + ".compressed2.mp4"
        run(["ffmpeg", "-y", "-v", "error", "-i", tmp_out,
             "-c:v", "libx264", "-preset", "medium", "-crf", "32",
             "-pix_fmt", "yuv420p", "-r", "24",
             "-c:a", "aac", "-b:a", "80k", "-ar", "44100", "-ac", "2",
             "-movflags", "+faststart", tmp_out2])
        os.replace(tmp_out2, tmp_out)
    os.replace(tmp_out, local_path)
    return local_path


def upload_public(local_path, storage_path):
    with open(local_path, "rb") as f:
        raw = f.read()
    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    import media_storage
    if media_storage.configured():
        # Hybrid: MP4 render ke storage VPS Rio, bukan egress Supabase.
        return media_storage.upload(
            "clips", storage_path, raw, "video/mp4"), len(raw)
    if hasattr(queue, "request_raw"):
        # Worker VPS: upload langsung dengan kredensial environment.
        request = queue.request_raw
    else:
        # Cadangan Muse: request mentah video-clipper (surrogate sama).
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import importlib.util
        spec = importlib.util.spec_from_file_location(
            "video_clipper", os.path.join(
                os.path.dirname(os.path.abspath(__file__)),
                "video-clipper.py"))
        vc = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(vc)
        request = vc.request
    request("POST", f"{BASE}/storage/v1/object/clips/{storage_path}",
            raw=raw, content_type="video/mp4", upsert=True)
    # Verifikasi objek benar-benar ada di bucket clips dengan ukuran sama,
    # supaya path yang tercatat di draft/library tidak pernah menunjuk
    # file yang tidak ada (penyebab frame-extract 404).
    import time as _time
    _, body = request("GET", f"{BASE}/storage/v1/object/clips/{storage_path}"
                             f"?verify={int(_time.time())}")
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
    render_base = os.environ.get("CREATOROS_RENDER_DIR")
    out_dir = out_dir or (
        os.path.join(render_base, slug(pipeline["idea"])) if render_base
        else os.path.expanduser(
            f"~/workspace/pipeline-video-{slug(pipeline['idea'])}"))
    os.makedirs(out_dir, exist_ok=True)
    global W, H, REF_IMAGES, PRODUCT_AD, VOICE_CHOICE
    REF_IMAGES = []
    PRODUCT_AD = parse_product_ad(pipeline)
    _vm = re.search(r"PILIHAN SUARA:\s*([a-z-]+)", pipeline.get("notes") or "")
    VOICE_CHOICE = (_vm.group(1) if _vm else
                    (PRODUCT_AD.get("presenter_voice") or "pria") if PRODUCT_AD
                    else "campuran")
    fmt = (pipeline.get("format") or "").lower()
    W, H = (1280, 720) if "horizontal" in fmt else (720, 1280)
    kids_meta = None
    if (pipeline.get("style") or "") == "lagu-anak-2d":
        # Gaya Lagu Anak 2D: renderer khusus, karakter Nara/Bimo
        # konsisten, lirik tahap 3 divalidasi ketat sebelum render;
        # lirik ngawur gagal jujur di sini, tidak diteruskan.
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import kids_song
        W, H = 1280, 720
        version = "v1-lagu-anak-2d"
        out_mp4 = os.path.join(out_dir, f"{slug(pipeline['idea'])}-{version}.mp4")
        with tempfile.TemporaryDirectory() as tmp:
            kids_meta = kids_song.render_kids_song(
                script, tmp, out_mp4, clean_public_title(pipeline["idea"]) or pipeline["idea"][:80])
        lines = kids_meta["lyrics"]
        voice_source = kids_meta["voice_source"]
    else:
        scenes = parse_scenes(script)
        if PRODUCT_AD:
            scenes = scenes[:9]  # iklan ringkas: hook..CTA
        lines = [x["text"] for x in scenes]
        global SPECS, BG_KIND
        SPECS = parse_character_specs(pipeline["idea"] + "\n" + (script or ""))
        BG_KIND = detect_background(pipeline["idea"] + "\n" + (script or ""))
        _BG_CACHE.clear()
        if len(lines) < 3:
            raise SystemExit("Naskah tahap 3 tidak punya baris narasi yang bisa dirender.")
        ref_urls = extract_reference_urls(pipeline)
        REF_IMAGES = load_reference_images(ref_urls) if ref_urls else []
        if ref_urls and not REF_IMAGES:
            raise SystemExit("Gambar referensi ada tetapi gagal dimuat; "
                             "render dihentikan, tidak diganti karakter generik.")
        version = ("v2-iklan-produk-2p5d-parallax-suara-manusia-natural" if PRODUCT_AD and REF_IMAGES else
                   "v2-iklan-produk-2d-suara-manusia-natural" if PRODUCT_AD else
                   "v5-gambar-referensi-2p5d-parallax" if REF_IMAGES else
                   "v4-animasi-berbicara-suara-manusia-natural" if H > W else
                   "v4-animasi-berbicara-horizontal-suara-manusia-natural")
        out_mp4 = os.path.join(out_dir, f"{slug(pipeline['idea'])}-{version}.mp4")
        with tempfile.TemporaryDirectory() as tmp:
            fmt_low = (pipeline.get("format") or "").lower()
            min_seconds = 30 if "30-60" in fmt_low else 0
            voice_source = render(scenes, tmp, out_mp4,
                                  clean_public_title(pipeline["idea"]),
                                  min_seconds=min_seconds)
    compress_if_needed(out_mp4)
    duration, width, height, has_audio = probe(out_mp4)
    if kids_meta and not (120 <= duration <= 180 and (width, height) == (1280, 720)
                          and has_audio):
        raise SystemExit(
            f"Hasil lagu anak tidak memenuhi standar: {duration:.1f} dtk "
            f"{width}x{height} audio={has_audio}; wajib 120-180 dtk "
            "1280x720 beraudio. Kembalikan ke Agen Produksi.")
    if PRODUCT_AD and "30-60" in (pipeline.get("format") or "") and not (28 <= duration <= 68):
        raise SystemExit(
            f"Hasil iklan produk {duration:.1f} dtk di luar format 30-60 detik; "
            "kembalikan ke Agen Script untuk memadatkan dialog.")
    storage_path = f"{pipeline['user_id']}/pipeline/{pipeline_id}-{version}.mp4"
    public_url, size = upload_public(out_mp4, storage_path)
    video = {
        "public_url": public_url, "storage_bucket": "clips",
        "storage_path": storage_path, "size_bytes": size,
        "duration_seconds": round(duration, 2), "width": width, "height": height,
        "has_audio": has_audio, "scene_count": len(lines),
        "voice_source": voice_source,
        "visual_source": (
            ("iklan-produk-gambar-referensi-rio-animasi-2p5d-parallax" if REF_IMAGES
             else "iklan-produk-animasi-vektor-2d-karakter-bergerak-lipsync")
            if PRODUCT_AD else
            ("gambar-referensi-rio-animasi-2p5d-parallax" if REF_IMAGES
             else "animasi-vektor-2d-ilustrasi-detail-karakter-bergerak-lipsync")),
        "product_ad": ({**PRODUCT_AD,
                        "price_on_frame": bool(PRODUCT_AD.get("price_promo")),
                        "cta_on_frame": bool(PRODUCT_AD.get("cta")),
                        "photo_count": len(REF_IMAGES)} if PRODUCT_AD else None),
        "reference_image_count": len(REF_IMAGES),
        "reference_images": extract_reference_urls(pipeline),
        "frame_title": clean_public_title(pipeline["idea"]),
        "internal_text_on_frame": False,
        "background": BG_KIND,
        "character_specs": {k: {kk: vv for kk, vv in v.items()
                                if kk in ("desc", "ponytail", "female", "elder", "staff")}
                            for k, v in SPECS.items()},
        "parallax_layers": 3 if REF_IMAGES else 0,
        "parallax_amplitudes_px": PARALLAX_AMPLITUDES if REF_IMAGES else {},
        "animation": (("iklan produk: foto produk Rio dianimasikan 2.5D parallax gratis, "
                       "overlay nama/harga/CTA dari formulir; mulut di foto tidak lip-sync"
                       if REF_IMAGES else
                       "iklan produk: karakter 2D bergerak lip-sync, overlay nama/harga/CTA dari formulir")
                      if PRODUCT_AD else
                      "gambar referensi Rio dianimasikan 2.5D parallax gratis di server: "
                      "latar blur lambat, subjek bernapas-bergoyang, elemen depan cepat, "
                      "transisi crossfade antar gambar, balon dialog per karakter; "
                      "mulut tidak lip-sync persis dialog"
                      if REF_IMAGES else
                      "karakter bergerak, mata berkedip, tangan/daun bergerak, mulut lip-sync amplitudo dialog"),
        "format": pipeline.get("format"),
        "characters": (kids_meta["characters"] if kids_meta
                       else sorted({x["speaker"] for x in scenes})),
        "music_source": "musik-orisinal-generate-ffmpeg",
        "rendered_by": "creatoros-pipeline-render",
    }
    if kids_meta:
        video.update({
            "visual_source": kids_meta["visual_source"],
            "animation": kids_meta["animation"],
            "music_source": kids_meta["music_source"],
            "verses": kids_meta["verses"],
            "lyrics": kids_meta["lyrics"],
        })
    title = clean_public_title(pipeline["idea"]) or slug(pipeline["idea"])[:80]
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
