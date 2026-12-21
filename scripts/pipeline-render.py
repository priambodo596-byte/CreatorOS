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

CHAR_COLORS=[(249,115,22),(34,197,94),(14,165,233),(236,72,153),(234,179,8),(168,85,247),(239,68,68),(20,184,166)]
def char_color(name):
    return CHAR_COLORS[sum(name.encode())%len(CHAR_COLORS)]

def draw_character(d, name, cx, cy, scale, expr, active, t=0.0, mouth=0.0, phase=0.0):
    """Karakter ilustrasi vektor orisinal, konsisten per nama tokoh."""
    col=char_color(name); low=name.lower(); s=scale
    # Animasi hidup: badan bergoyang, memantul saat berbicara.
    bounce = abs(math.sin(t*7.0+phase))*(14 if active else 5)*s
    sway = math.sin(t*2.6+phase)*(10 if active else 5)*s
    cx = cx + sway; cy = cy - bounce
    # bayangan + kaki/lengan
    d.ellipse([cx-70*s,cy+150*s,cx+70*s,cy+178*s],fill=(0,0,0,70))
    arm_y=cy+40*s
    wave=math.sin(t*9.0+phase)*(46 if active else 14)*s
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
    else:  # tokoh manusia generik
        d.rounded_rectangle([cx-62*s,cy+25*s,cx+62*s,cy+165*s],int(30*s),fill=col,outline=(0,0,0,80))
        d.ellipse([cx-58*s,cy-118*s,cx+58*s,cy+8*s],fill=(255,205,160),outline=(120,72,40))
        d.pieslice([cx-60*s,cy-128*s,cx+60*s,cy-18*s],180,360,fill=(55,38,28))
        face_y=cy-48*s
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
        mh=(6+44*max(0.0,min(1.0,mouth)))*s; mw=(15+13*mouth)*s
        d.ellipse([cx-mw,face_y+40*s-mh/2,cx+mw,face_y+40*s+mh/2],fill=(120,35,35))
        if mouth>0.25:
            d.ellipse([cx-mw*0.55,face_y+40*s+mh*0.08,cx+mw*0.55,face_y+40*s+mh*0.42],fill=(244,114,182))
    else:
        d.arc([cx-26*s,face_y+14*s,cx+26*s,face_y+54*s],15,165,fill=(90,35,35),width=max(3,int(6*s)))
    for dx in (-48,48):
        d.ellipse([cx+(dx-13)*s,face_y+16*s,cx+(dx+13)*s,face_y+36*s],fill=(244,114,182,120))
    if active:
        d.ellipse([cx-118*s,cy-190*s,cx+118*s,cy+190*s],outline=(255,255,255,190),width=max(3,int(5*s)))

_BG_CACHE={}
def _background():
    if (W,H) in _BG_CACHE: return _BG_CACHE[(W,H)]
    from PIL import Image, ImageDraw
    vertical=H>W
    img=Image.new('RGB',(W,H),(186,230,253)); d=ImageDraw.Draw(img,'RGBA')
    for y in range(H):
        t=y/H; d.line([(0,y),(W,y)],fill=(int(186-70*t),int(230-80*t),int(253-60*t)))
    shelf_ys=[int(H*0.30),int(H*0.52),int(H*0.74)] if vertical else [int(H*0.42),int(H*0.72)]
    for sy in shelf_ys:
        d.rounded_rectangle([int(W*0.05),sy,int(W*0.95),sy+18],8,fill=(255,255,255,210),outline=(100,160,190))
    for i in range(7):
        x=int(W*(0.10+i*0.13)); sy=shelf_ys[i%len(shelf_ys)]
        d.rounded_rectangle([x,sy-58,x+44,sy],10,fill=CHAR_COLORS[i%len(CHAR_COLORS)]+(190,))
    d.rectangle([0,int(H*0.86),W,H],fill=(71,85,105,255))
    _BG_CACHE[(W,H)]=img; return img

def draw_scene(path, idx, total, scene, characters, title, t=0.0, mouth=0.0):
    img=draw_frame(idx,total,scene,characters,title,t,mouth)
    img.save(path,quality=92)

def draw_frame(idx, total, scene, characters, title, t=0.0, mouth=0.0):
    from PIL import Image, ImageDraw, ImageFont
    vertical = H > W
    img = _background().copy()
    d = ImageDraw.Draw(img, 'RGBA')
    f_title=ImageFont.truetype(FONT_BOLD,30 if vertical else 28)
    f_name=ImageFont.truetype(FONT_BOLD,27)
    f_sub=ImageFont.truetype(FONT_BOLD,31 if vertical else 30)
    d.rounded_rectangle([28,26,W-28,82],18,fill=(15,23,42,190))
    # Judul bisa berisi teks riset panjang: ambil baris pertama saja dan
    # potong sebelum diukur, supaya loop textlength tidak O(n^2) per frame.
    tt=' '.join(str(title).splitlines()[0].strip(' #*').upper().split())[:70] if str(title).strip() else '';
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
    for ci,(name,(cx,cy,sc)) in enumerate(zip(cast,positions)):
        active=(name==speaker)
        draw_character(d,name,cx,cy,sc*(1.12 if active else 0.92),idx+(0 if active else 1),active,
                       t=t,mouth=mouth if active else 0.0,phase=ci*1.7)
        label=' '.join(str(name).upper().split())[:18]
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
    return img


# Suara berbeda per karakter: voice + pitch + rate khas tiap tokoh.
VOICE_PROFILES=[
    ("id-ID-ArdiNeural","+18Hz","+6%"),
    ("id-ID-GadisNeural","-12Hz","-2%"),
    ("id-ID-ArdiNeural","-28Hz","-6%"),
    ("id-ID-GadisNeural","+30Hz","+10%"),
    ("id-ID-ArdiNeural","+42Hz","+12%"),
    ("id-ID-GadisNeural","-30Hz","-8%"),
]
def voice_profile(name, characters):
    cast=[c for c in characters if c!="Narator"]
    idx=cast.index(name) if name in cast else 0
    return VOICE_PROFILES[idx % len(VOICE_PROFILES)]

async def tts_character(text, out, profile):
    import edge_tts
    voice,pitch,rate=profile
    await edge_tts.Communicate(text,voice,rate=rate,pitch=pitch).save(out)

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

def make_dialogue(scenes, characters, tmp):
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
    source="gtts-pitch-per-karakter" if have_gtts else "edge-tts-per-karakter"
    parts,durations,envelopes=[],[],[]
    for i,scene in enumerate(scenes):
        profile=voice_profile(scene["speaker"],characters)
        raw=os.path.join(tmp,f"dlg-{i}.mp3")
        try:
            if have_gtts:
                from gtts import gTTS
                gTTS(scene["text"],lang="id").save(raw)
            else:
                asyncio.run(tts_character(scene["text"],raw,profile))
        except Exception:
            durs=[max(3.2,len(x["text"])/14.0) for x in scenes]
            return None,durs,[[0.5]*int(d*24) for d in durs],"tanpa-suara"
        padded=os.path.join(tmp,f"dlg-pad-{i}.wav")
        if not have_gtts:
            af="apad=pad_dur=0.30"
        else:
            # Geser pitch gTTS per karakter agar suara tokoh berbeda.
            cast=[c for c in characters if c!='Narator']; ci=cast.index(scene['speaker']) if scene['speaker'] in cast else 0; semis=[4,-2,-5,7,9,-7][ci%6]
            factor=2**(semis/12.0)
            af=f"asetrate=44100*{factor:.3f},aresample=44100,atempo={1/factor:.3f},apad=pad_dur=0.30"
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
    characters=[]
    for x in scenes:
        if x["speaker"] not in characters: characters.append(x["speaker"])
    voice, durations, envelopes, voice_source = make_dialogue(scenes, characters, tmp)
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
    for i,(scene,dur,env) in enumerate(zip(scenes,durations,envelopes)):
        frames=max(1,int(dur*fps))
        for f in range(frames):
            mouth=env[min(f,len(env)-1)] if env else 0.0
            img=draw_frame(i,len(scenes),scene,characters,title,t=f/fps,mouth=mouth)
            buf=io.BytesIO(); img.save(buf,format="JPEG",quality=88)
            proc.stdin.write(buf.getvalue())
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
    _, body = request("GET", f"{BASE}/storage/v1/object/clips/{storage_path}")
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
    global W, H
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
                script, tmp, out_mp4, pipeline["idea"])
        lines = kids_meta["lyrics"]
        voice_source = kids_meta["voice_source"]
    else:
        scenes = parse_scenes(script)
        lines = [x["text"] for x in scenes]
        if len(lines) < 3:
            raise SystemExit("Naskah tahap 3 tidak punya baris narasi yang bisa dirender.")
        version = "v3-animasi-berbicara" if H > W else "v3-animasi-berbicara-horizontal"
        out_mp4 = os.path.join(out_dir, f"{slug(pipeline['idea'])}-{version}.mp4")
        with tempfile.TemporaryDirectory() as tmp:
            voice_source = render(scenes, tmp, out_mp4, pipeline["idea"])
    compress_if_needed(out_mp4)
    duration, width, height, has_audio = probe(out_mp4)
    if kids_meta and not (120 <= duration <= 180 and (width, height) == (1280, 720)
                          and has_audio):
        raise SystemExit(
            f"Hasil lagu anak tidak memenuhi standar: {duration:.1f} dtk "
            f"{width}x{height} audio={has_audio}; wajib 120-180 dtk "
            "1280x720 beraudio. Kembalikan ke Agen Produksi.")
    storage_path = f"{pipeline['user_id']}/pipeline/{pipeline_id}-{version}.mp4"
    public_url, size = upload_public(out_mp4, storage_path)
    video = {
        "public_url": public_url, "storage_bucket": "clips",
        "storage_path": storage_path, "size_bytes": size,
        "duration_seconds": round(duration, 2), "width": width, "height": height,
        "has_audio": has_audio, "scene_count": len(lines),
        "voice_source": voice_source,
        "visual_source": "animasi-vektor-2d-karakter-bergerak-lipsync",
        "animation": "karakter bergerak, mata berkedip, tangan/daun bergerak, mulut lip-sync amplitudo dialog",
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
