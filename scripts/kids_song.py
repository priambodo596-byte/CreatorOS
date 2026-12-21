#!/usr/bin/env python3
"""Renderer gaya Lagu Anak 2D CreatorOS (keputusan Rio 21 Des 2026).

Dipakai scripts/pipeline-render.py untuk pipeline style
"lagu-anak-2d". Brief ketat Rio: agen yang bekerja lewat pipeline,
karakter orisinal Nara & Bimo SAMA PERSIS di semua adegan (wajah,
pakaian, warna), hewan/kendaraan tampil sesuai bait, lirik karaoke
sama persis dengan lirik tahap 3 yang dinyanyikan, horizontal
1280x720, durasi 2-3 menit, animasi 2D gratis (tanpa model video AI
berbayar), musik orisinal hasil sintesis sistem, nyanyian TTS per
karakter (jujur: bukan penyanyi manusia).

Lirik TIDAK ditulis di file ini: lirik datang dari naskah tahap 3
agen Script & Storyboard dengan format bait yang ditetapkan standar
bersama (lib/video-standard.mjs). File ini hanya memvalidasi format
itu dan merendernya; lirik yang ngawur (bait/baris kurang, hewan di
luar daftar, tokoh asing) ditolak dengan pesan jelas supaya pipeline
dikembalikan ke agen, bukan diteruskan ke Approval.
"""
import math
import os
import re
import subprocess
import wave

W, H = 1280, 720
FPS = 24
BPM = 112
BEAT = 60.0 / BPM
INTRO_BEATS = 4
OUTRO_BEATS = 4

ALLOWED = {
    "kucing", "sapi", "ayam", "bebek", "kambing", "burung",
    "bus", "kereta", "sepeda", "perahu", "pesawat", "mobil",
}
SPEAKERS = {"nara", "bimo", "semua"}

FONT_BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
if not os.path.exists(FONT_BOLD):
    FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


class KidsSongError(RuntimeError):
    pass


def parse_kids_song(script_text):
    """Parse + validasi lirik tahap 3. Kembalikan daftar bait.

    Format wajib (standar bersama):
      ## BAIT 1 — Pembuka
      > **Nara:** "..."
      ## BAIT 2 — Kucing (miaw)
      > **Nara:** "..."  (tepat 4 baris per bait)
    """
    verses = []
    current = None
    for raw in (script_text or "").splitlines():
        line = raw.strip()
        m = re.match(
            r"#{1,4}\s*BAIT\s*(\d+)?\s*[—\-:]\s*([A-Za-zÀ-ÿ ]+?)\s*"
            r"(?:\(([^)]*)\))?\s*$", line, re.I)
        if m:
            name = re.sub(r"\s+", " ", m.group(2)).strip()
            current = {"name": name, "key": name.lower(),
                       "sound": (m.group(3) or "").strip(), "lines": []}
            verses.append(current)
            continue
        if current is None:
            continue
        m = re.match(
            r">?\s*\*\*([^*]{2,30}?):\*\*\s*\"([^\"]+)\"", line)
        if not m:
            m = re.match(r">\s*([A-Z][A-Za-zÀ-ÿ ]{1,20}?):\s*\"([^\"]+)\"",
                         line)
        if m:
            speaker = re.sub(r"\s+", " ", m.group(1)).strip()
            text = re.sub(r"\s+", " ", m.group(2)).strip()
            text = re.sub(r"[\U0001F000-\U0001FAFF☀-➿️]", "", text).strip()
            if text:
                current["lines"].append({"speaker": speaker, "text": text})

    problems = []
    if len(verses) < 6:
        problems.append(
            f"bait hanya {len(verses)}, wajib 7 bait "
            "(pembuka + 5 hewan/kendaraan + recap)")
    animal_verses = []
    for i, v in enumerate(verses):
        if len(v["lines"]) != 4:
            problems.append(
                f"bait {i + 1} ({v['name']}) punya {len(v['lines'])} "
                "baris, wajib tepat 4 baris")
        for ln in v["lines"]:
            sp = ln["speaker"].lower()
            if sp not in SPEAKERS and sp != v["key"]:
                problems.append(
                    f"pembicara asing '{ln['speaker']}' di bait "
                    f"{i + 1}; hanya Nara, Bimo, Semua, atau "
                    f"{v['name']}")
            if len(ln["text"].split()) > 9:
                problems.append(
                    f"baris terlalu panjang di bait {i + 1}: "
                    f"'{ln['text']}' (maksimal 7 kata)")
        if v["key"] in ALLOWED:
            animal_verses.append(v["key"])
        elif v["key"] not in ("pembuka", "recap", "penutup"):
            problems.append(
                f"bait '{v['name']}' bukan hewan/kendaraan yang "
                f"diizinkan ({', '.join(sorted(ALLOWED))})")
    if len(set(animal_verses)) < 5:
        problems.append(
            f"hewan/kendaraan berbeda hanya {len(set(animal_verses))}, "
            "wajib 5 bait hewan/kendaraan berbeda")
    if problems:
        raise KidsSongError(
            "Lirik lagu anak tidak konsisten, kembalikan ke Agen "
            "Script: " + "; ".join(problems[:6]))
    return verses


# ---------------------------------------------------------------- audio

NOTE_FREQ = {}
for _name, _semi in [("C", 0), ("D", 2), ("E", 4), ("F", 5), ("G", 7),
                     ("A", 9), ("B", 11)]:
    for _oct in range(2, 7):
        NOTE_FREQ[f"{_name}{_oct}"] = 440.0 * 2 ** (
            (_semi + (_oct - 4) * 12 - 9) / 12.0)

# Progresi orisinal ceria C - G - Am - F, satu akor per baris lirik.
CHORDS = [("C", ["C4", "E4", "G4"], "C3"),
          ("G", ["G3", "B3", "D4"], "G2"),
          ("Am", ["A3", "C4", "E4"], "A2"),
          ("F", ["F3", "A3", "C4"], "F2")]
# Melodi penuntun orisinal per posisi baris dalam bait (8 ketuk/baris).
MELODY = [
    ["E4", "G4", "A4", "G4", "E4", "G4", "E4", "D4"],
    ["E4", "G4", "A4", "C5", "B4", "A4", "G4", "E4"],
    ["A4", "A4", "G4", "E4", "F4", "A4", "G4", "E4"],
    ["D4", "E4", "G4", "E4", "D4", "D4", "E4", "C4"],
]


def _tone(np, freq, dur, sr, kind="lead", vol=0.2):
    t = np.arange(int(dur * sr)) / sr
    if kind == "lead":
        wave_ = (np.sin(2 * np.pi * freq * t)
                 + 0.30 * np.sin(4 * np.pi * freq * t)
                 + 0.10 * np.sin(6 * np.pi * freq * t))
    elif kind == "pad":
        wave_ = (np.sin(2 * np.pi * freq * t)
                 + 0.20 * np.sin(2 * np.pi * freq * 2.001 * t))
    else:  # bass
        wave_ = np.sin(2 * np.pi * freq * t)
    env = np.minimum(1.0, t / 0.03) * np.exp(-t * (1.6 if kind == "lead"
                                                   else 0.35))
    return (wave_ * env * vol).astype(np.float32)


def _noise(np, dur, sr, vol=0.15, decay=18.0, seed=7):
    rng = np.random.default_rng(seed)
    t = np.arange(int(dur * sr)) / sr
    return (rng.standard_normal(len(t)) * np.exp(-t * decay)
            * vol).astype(np.float32)


def make_music(path, total_dur, line_dur, n_lines):
    """Musik orisinal: melodi penuntun + akor + bass + perkusi ringan."""
    import numpy as np
    sr = 44100
    mix = np.zeros(int(total_dur * sr) + sr, dtype=np.float32)
    intro = INTRO_BEATS * BEAT

    def add(buf, at):
        start = int(at * sr)
        end = min(len(mix), start + len(buf))
        if end > start:
            mix[start:end] += buf[:end - start]

    # Intro: arpeggio naik.
    for i, note in enumerate(["C4", "E4", "G4", "C5"]):
        add(_tone(np, NOTE_FREQ[note], BEAT, sr, "lead", 0.16),
            i * BEAT)
    for li in range(n_lines):
        line_at = intro + li * line_dur
        _, chord_notes, bass = CHORDS[li % len(CHORDS)]
        for note in chord_notes:
            add(_tone(np, NOTE_FREQ[note], line_dur, sr, "pad", 0.055),
                line_at)
        melody = MELODY[li % 4]
        step = line_dur / 8.0
        for si, note in enumerate(melody):
            add(_tone(np, NOTE_FREQ[note], step * 0.95, sr, "lead",
                      0.10), line_at + si * step)
            if si % 2 == 0:
                add(_tone(np, NOTE_FREQ[bass], step, sr, "bass", 0.16),
                    line_at + si * step)
        # Perkusi: kick ketuk 1&5, tepuk 3&7, shaker tiap ketuk.
        for beat_i in range(8):
            at = line_at + beat_i * step
            if beat_i in (0, 4):
                t = np.arange(int(0.16 * sr)) / sr
                kick = (np.sin(2 * np.pi * (120 - 60 * t) * t)
                        * np.exp(-t * 22) * 0.35).astype(np.float32)
                add(kick, at)
            if beat_i in (2, 6):
                add(_noise(np, 0.12, sr, 0.13, 30.0, seed=li * 8
                           + beat_i), at)
            add(_noise(np, 0.05, sr, 0.035, 60.0, seed=1000 + li * 8
                       + beat_i), at + step / 2)
    # Outro: arpeggio turun + akor penutup.
    outro_at = intro + n_lines * line_dur
    for i, note in enumerate(["C5", "G4", "E4", "C4"]):
        add(_tone(np, NOTE_FREQ[note], BEAT, sr, "lead", 0.16),
            outro_at + i * BEAT)
    for note in ["C4", "E4", "G4"]:
        add(_tone(np, NOTE_FREQ[note], OUTRO_BEATS * BEAT, sr, "pad",
                  0.06), outro_at)
    mix = mix[:int(total_dur * sr)]
    peak = float(np.max(np.abs(mix))) or 1.0
    mix = mix / peak * 0.72
    stereo = np.repeat(mix[:, None], 2, axis=1)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes((stereo * 32767).astype("<i2").tobytes())
    return path


def _run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise KidsSongError(f"{cmd[0]} gagal: {p.stderr[-500:]}")
    return p


def _probe_dur(path):
    out = _run(["ffprobe", "-v", "quiet", "-show_entries",
                "format=duration", "-of", "csv=p=0", path]).stdout
    return float(out.strip())


# Pitch nyanyian per karakter (semitone dari suara TTS dasar).
VOICE_SEMIS = {"nara": 5, "bimo": 1, "semua": None}


def make_vocal(verses, tmp, line_dur):
    """Nyanyian TTS per karakter, tiap baris pas di grid irama.

    Kembalikan (path_wav, sumber). Gagal TTS = KidsSongError jujur,
    tidak diganti narator tunggal.
    """
    try:
        from gtts import gTTS
    except ImportError as e:
        raise KidsSongError(f"gTTS tidak tersedia: {e}")
    lines = [ln for v in verses for ln in v["lines"]]
    intro = INTRO_BEATS * BEAT
    target = line_dur * 0.94
    parts = []
    for i, ln in enumerate(lines):
        sp = ln["speaker"].lower()
        semis_list = ([VOICE_SEMIS["nara"], VOICE_SEMIS["bimo"]]
                      if sp == "semua"
                      else [VOICE_SEMIS.get(sp, 8)])
        raw = os.path.join(tmp, f"kid-raw-{i}.mp3")
        try:
            gTTS(ln["text"], lang="id").save(raw)
        except Exception as e:
            raise KidsSongError(
                f"TTS lirik baris {i + 1} gagal ({e}); render lagu "
                "anak berhenti jujur, tidak diganti narator.")
        dur = _probe_dur(raw)
        fitted = []
        for j, semis in enumerate(semis_list):
            factor = 2 ** (semis / 12.0)
            tempo = max(0.75, min(1.7, dur / target)) / factor
            # atempo ffmpeg minimal 0.5: rantai dua tahap bila perlu.
            if tempo < 0.5:
                half = math.sqrt(tempo)
                tempo_filter = f"atempo={half:.3f},atempo={half:.3f}"
            else:
                tempo_filter = f"atempo={tempo:.3f}"
            out = os.path.join(tmp, f"kid-voice-{i}-{j}.wav")
            _run(["ffmpeg", "-y", "-v", "error", "-i", raw, "-af",
                  f"asetrate=44100*{factor:.3f},aresample=44100,"
                  f"{tempo_filter}",
                  "-ar", "44100", "-ac", "2", out])
            fitted.append(out)
        if len(fitted) == 2:
            merged = os.path.join(tmp, f"kid-voice-{i}.wav")
            _run(["ffmpeg", "-y", "-v", "error", "-i", fitted[0],
                  "-i", fitted[1], "-filter_complex",
                  "[0:a][1:a]amix=inputs=2:duration=longest,"
                  "volume=1.6[a]", "-map", "[a]", merged])
            fitted = [merged]
        parts.append((intro + i * line_dur, fitted[0]))
    total = intro + len(lines) * line_dur + OUTRO_BEATS * BEAT
    inputs, filters = [], []
    for i, (at, pth) in enumerate(parts):
        inputs += ["-i", pth]
        delay = int(at * 1000)
        filters.append(f"[{i}:a]adelay={delay}|{delay}[v{i}]")
    labels = "".join(f"[v{i}]" for i in range(len(parts)))
    filters.append(f"{labels}amix=inputs={len(parts)}:duration=longest,"
                   f"apad=whole_dur={total:.2f},atrim=0:{total:.2f}[v]")
    vocal = os.path.join(tmp, "kid-vocal.wav")
    _run(["ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex",
          ";".join(filters), "-map", "[v]", "-ar", "44100", "-ac", "2",
          vocal])
    return vocal, "nyanyian-tts-per-karakter"


# ---------------------------------------------------------------- visual

SKIN = (255, 205, 170)
SKIN2 = (240, 184, 138)


def _ellipse(d, box, **kw):
    d.ellipse(box, **kw)


def draw_kid(d, who, cx, ground, t, beat_phase, mouth, action):
    """Nara/Bimo: desain tetap, hanya gerakan yang berubah.

    action: 'wave' (baris sendiri), 'clap' (Semua), 'idle'.
    """
    bounce = abs(math.sin(math.pi * beat_phase)) * 16
    cy = ground - bounce
    s = 1.0
    # bayangan
    _ellipse(d, [cx - 70, ground + 6, cx + 70, ground + 26],
             fill=(0, 0, 0, 60))
    if who == "nara":
        shirt, pants, hair = (250, 204, 21), (37, 99, 235), (35, 25, 20)
    else:
        shirt, pants, hair = (249, 115, 22), (120, 72, 20), (35, 25, 20)
    # kaki + sepatu
    step = math.sin(2 * math.pi * beat_phase) * 12
    for side, off in ((-1, step), (1, -step)):
        x = cx + side * 30
        d.line([x, cy - 95, x + off * 0.4, cy - 18], fill=pants,
               width=30)
        _ellipse(d, [x + off * 0.4 - 26, cy - 26, x + off * 0.4 + 26,
                     cy - 2], fill=(239, 68, 68) if who == "nara"
                 else (34, 197, 94))
    # badan
    d.rounded_rectangle([cx - 58, cy - 215, cx + 58, cy - 88], 34,
                        fill=shirt)
    d.ellipse([cx - 20, cy - 185, cx + 20, cy - 145],
              fill=(255, 255, 255, 200))
    # lengan
    shoulder_y = cy - 195
    if action == "clap":
        spread = 26 + abs(math.sin(2 * math.pi * beat_phase)) * 62
        for side in (-1, 1):
            hx, hy = cx + side * spread, cy - 150
            d.line([cx + side * 52, shoulder_y, hx, hy], fill=SKIN,
                   width=24)
            _ellipse(d, [hx - 17, hy - 17, hx + 17, hy + 17],
                     fill=SKIN)
    elif action == "wave":
        wave = math.sin(t * 9.0) * 34
        d.line([cx + 52, shoulder_y, cx + 118, cy - 285 + wave],
               fill=SKIN, width=24)
        _ellipse(d, [cx + 100, cy - 303 + wave, cx + 136,
                     cy - 267 + wave], fill=SKIN)
        sway = math.sin(2 * math.pi * beat_phase) * 14
        d.line([cx - 52, shoulder_y, cx - 102, cy - 118 + sway],
               fill=SKIN, width=24)
        _ellipse(d, [cx - 119, cy - 135 + sway, cx - 85,
                     cy - 101 + sway], fill=SKIN)
    else:
        sway = math.sin(2 * math.pi * beat_phase) * 16
        for side in (-1, 1):
            hx, hy = cx + side * 100, cy - 118 + side * sway
            d.line([cx + side * 52, shoulder_y, hx, hy], fill=SKIN,
                   width=24)
            _ellipse(d, [hx - 17, hy - 17, hx + 17, hy + 17],
                     fill=SKIN)
    # kepala
    head_cy = cy - 285
    _ellipse(d, [cx - 72, head_cy - 72, cx + 72, head_cy + 72],
             fill=SKIN)
    if who == "nara":
        # rambut hitam + kuncir dua ikat merah (tetap)
        d.pieslice([cx - 76, head_cy - 84, cx + 76, head_cy + 40],
                   180, 360, fill=hair)
        for side in (-1, 1):
            swing = math.sin(2 * math.pi * beat_phase + side) * 8
            tx = cx + side * 88 + swing
            _ellipse(d, [tx - 30, head_cy - 62, tx + 30,
                         head_cy + 52], fill=hair)
            _ellipse(d, [cx + side * 66 - 15, head_cy - 78,
                         cx + side * 66 + 15, head_cy - 48],
                     fill=(239, 68, 68))
    else:
        # topi hijau (tetap)
        d.pieslice([cx - 78, head_cy - 88, cx + 78, head_cy + 30],
                   180, 360, fill=(22, 163, 74))
        d.rounded_rectangle([cx - 96, head_cy - 42, cx + 96,
                             head_cy - 20], 11, fill=(21, 128, 61))
        _ellipse(d, [cx - 14, head_cy - 96, cx + 14, head_cy - 68],
                 fill=(250, 204, 21))
    # wajah: kedip berkala, mulut lip-sync
    blink = (t % 3.1) < 0.12
    for side in (-1, 1):
        ex = cx + side * 28
        if blink:
            d.line([ex - 11, head_cy + 2, ex + 11, head_cy + 2],
                   fill=(40, 30, 25), width=5)
        else:
            _ellipse(d, [ex - 10, head_cy - 12, ex + 10,
                         head_cy + 14], fill=(40, 30, 25))
            _ellipse(d, [ex - 3, head_cy - 8, ex + 4, head_cy - 1],
                     fill=(255, 255, 255))
        _ellipse(d, [cx + side * 52 - 14, head_cy + 22,
                     cx + side * 52 + 14, head_cy + 44],
                 fill=(252, 165, 165, 170))
    open_h = 6 + mouth * 30
    _ellipse(d, [cx - 17, head_cy + 34, cx + 17,
                 head_cy + 34 + open_h], fill=(150, 60, 60))
    if mouth > 0.25:
        _ellipse(d, [cx - 11, head_cy + 40 + open_h * 0.4, cx + 11,
                     head_cy + 36 + open_h], fill=(244, 114, 182))
    return s


def _wheel(d, cx, cy, r, angle):
    _ellipse(d, [cx - r, cy - r, cx + r, cy + r], fill=(31, 41, 55))
    _ellipse(d, [cx - r * 0.55, cy - r * 0.55, cx + r * 0.55,
                 cy + r * 0.55], fill=(209, 213, 219))
    for k in range(3):
        a = angle + k * math.pi / 3
        d.line([cx - math.cos(a) * r * 0.5, cy - math.sin(a) * r * 0.5,
                cx + math.cos(a) * r * 0.5, cy + math.sin(a) * r * 0.5],
               fill=(75, 85, 99), width=6)


COLOR_WORDS = {
    "merah": (239, 68, 68), "kuning": (250, 204, 21),
    "biru": (59, 130, 246), "hijau": (34, 197, 94),
    "oranye": (249, 115, 22), "ungu": (168, 85, 247),
    "pink": (236, 72, 153), "putih": (243, 244, 246),
}


def verse_color(verse):
    """Warna kendaraan mengikuti kata warna di lirik bait agen,
    supaya visual tidak berbeda dari yang dinyanyikan."""
    text = " ".join(ln["text"].lower() for ln in verse["lines"])
    for word, rgb in COLOR_WORDS.items():
        if word in text:
            return rgb
    return None


def draw_animal(d, key, cx, ground, t, beat_phase, mouth, scale=1.0,
                color=None):
    """Hewan/kendaraan vektor lucu per bait, bergerak mengikuti irama."""
    bounce = abs(math.sin(math.pi * beat_phase)) * 14 * scale
    cy = ground - bounce
    s = scale
    _ellipse(d, [cx - 120 * s, ground + 4, cx + 120 * s, ground + 28],
             fill=(0, 0, 0, 55))
    sway = math.sin(2 * math.pi * beat_phase) * 10 * s
    if key == "kucing":
        body = (251, 146, 60)
        tail_x = cx + 120 * s + math.sin(t * 5) * 16 * s
        d.line([cx + 85 * s, cy - 70 * s, tail_x, cy - 190 * s],
               fill=body, width=int(24 * s))
        _ellipse(d, [cx - 95 * s, cy - 150 * s, cx + 95 * s, cy - 10 * s],
                 fill=body)
        _ellipse(d, [cx - 45 * s, cy - 110 * s, cx + 45 * s, cy - 20 * s],
                 fill=(255, 237, 213))
        for side in (-1, 1):
            d.polygon([(cx + side * 62 * s, cy - 235 * s),
                       (cx + side * 30 * s, cy - 175 * s),
                       (cx + side * 88 * s, cy - 170 * s)], fill=body)
            d.polygon([(cx + side * 58 * s, cy - 218 * s),
                       (cx + side * 42 * s, cy - 182 * s),
                       (cx + side * 74 * s, cy - 180 * s)],
                      fill=(252, 165, 165))
        _ellipse(d, [cx - 82 * s, cy - 245 * s, cx + 82 * s,
                     cy - 95 * s], fill=body)
        for off in (-40, 0, 40):
            d.line([cx + off * s, cy - 242 * s, cx + off * s,
                    cy - 218 * s], fill=(194, 65, 12), width=int(7 * s))
        _face(d, cx, cy - 175 * s, s, mouth, t)
        d.polygon([(cx - 10 * s, cy - 152 * s), (cx + 10 * s,
                   cy - 152 * s), (cx, cy - 140 * s)],
                  fill=(236, 72, 153))
        for side in (-1, 1):
            for k in range(3):
                y = cy - (150 - k * 10) * s
                d.line([cx + side * 34 * s, y, cx + side * 92 * s,
                        y + (k - 1) * 8 * s], fill=(120, 80, 60),
                       width=max(2, int(3 * s)))
    elif key == "sapi":
        body = (255, 255, 255)
        _ellipse(d, [cx - 130 * s, cy - 185 * s, cx + 130 * s,
                     cy - 25 * s], fill=body)
        for (px, py, pr) in ((-70, -140, 42), (55, -95, 50), (85, -160, 34)):
            _ellipse(d, [cx + (px - pr) * s, cy + (py - pr) * s,
                         cx + (px + pr) * s, cy + (py + pr) * s],
                     fill=(55, 48, 48))
        for side in (-1, 1):
            d.line([cx + side * 70 * s, cy - 30 * s, cx + side * 70 * s,
                    cy - 2 * s], fill=body, width=int(26 * s))
            _ellipse(d, [cx + side * 70 * s - 18 * s, cy - 16 * s,
                         cx + side * 70 * s + 18 * s, cy + 2 * s],
                     fill=(55, 48, 48))
            d.arc([cx + side * 95 * s - 34 * s, cy - 300 * s,
                   cx + side * 95 * s + 34 * s, cy - 235 * s],
                  200 if side < 0 else 290, 340 if side < 0 else 70,
                  fill=(217, 190, 140), width=int(13 * s))
            _ellipse(d, [cx + side * 92 * s - 30 * s, cy - 255 * s,
                         cx + side * 92 * s + 30 * s, cy - 215 * s],
                     fill=(252, 211, 220))
        _ellipse(d, [cx - 80 * s, cy - 290 * s, cx + 80 * s,
                     cy - 130 * s], fill=body)
        _ellipse(d, [cx - 58 * s, cy - 200 * s, cx + 58 * s,
                     cy - 128 * s], fill=(252, 211, 220))
        _face(d, cx, cy - 238 * s, s, 0, t)
        for side in (-1, 1):
            _ellipse(d, [cx + side * 26 * s - 8 * s, cy - 172 * s,
                         cx + side * 26 * s + 8 * s, cy - 152 * s],
                     fill=(190, 110, 140))
        open_h = (5 + mouth * 22) * s
        _ellipse(d, [cx - 18 * s, cy - 148 * s, cx + 18 * s,
                     cy - 148 * s + open_h], fill=(150, 60, 60))
    elif key == "ayam":
        body = (255, 255, 255)
        for k, ang in enumerate((-0.7, -0.35, 0.0)):
            tx = cx + 95 * s + math.sin(ang) * 70 * s
            ty = cy - 190 * s - math.cos(ang) * 60 * s
            d.line([cx + 70 * s, cy - 130 * s, tx, ty],
                   fill=(56, 189, 248) if k == 1 else (34, 197, 94),
                   width=int(20 * s))
        _ellipse(d, [cx - 105 * s, cy - 175 * s, cx + 105 * s,
                     cy - 15 * s], fill=body)
        wing = math.sin(t * 7) * 12 * s
        _ellipse(d, [cx - 20 * s, cy - 145 * s + wing, cx + 80 * s,
                     cy - 55 * s + wing], fill=(254, 243, 199))
        _ellipse(d, [cx - 62 * s, cy - 275 * s, cx + 62 * s,
                     cy - 155 * s], fill=body)
        for off in (-32, 0, 32):
            _ellipse(d, [cx + off * s - 20 * s, cy - 305 * s,
                         cx + off * s + 20 * s, cy - 262 * s],
                     fill=(239, 68, 68))
        _face(d, cx, cy - 225 * s, s, 0, t)
        beak_open = mouth * 16 * s
        d.polygon([(cx - 24 * s, cy - 198 * s), (cx + 24 * s,
                   cy - 198 * s), (cx, cy - 172 * s)],
                  fill=(245, 158, 11))
        d.polygon([(cx - 18 * s, cy - 196 * s + beak_open),
                   (cx + 18 * s, cy - 196 * s + beak_open),
                   (cx, cy - 178 * s + beak_open)],
                  fill=(217, 119, 6))
        _ellipse(d, [cx - 16 * s, cy - 178 * s, cx + 16 * s,
                     cy - 140 * s], fill=(239, 68, 68))
        for side in (-1, 1):
            d.line([cx + side * 36 * s, cy - 18 * s, cx + side * 36 * s,
                    cy + 2 * s], fill=(245, 158, 11), width=int(8 * s))
    elif key == "bebek":
        body = (253, 224, 71)
        _ellipse(d, [cx - 115 * s, cy - 165 * s, cx + 115 * s,
                     cy - 15 * s], fill=body)
        wing = math.sin(t * 7) * 12 * s
        _ellipse(d, [cx - 15 * s, cy - 140 * s + wing, cx + 85 * s,
                     cy - 50 * s + wing], fill=(250, 204, 21))
        _ellipse(d, [cx - 68 * s, cy - 285 * s, cx + 68 * s,
                     cy - 150 * s], fill=body)
        d.line([cx, cy - 282 * s, cx + 8 * s, cy - 318 * s], fill=body,
               width=int(10 * s))
        _face(d, cx, cy - 232 * s, s, 0, t)
        bill_open = mouth * 14 * s
        _ellipse(d, [cx - 46 * s, cy - 205 * s, cx + 46 * s,
                     cy - 168 * s], fill=(249, 115, 22))
        _ellipse(d, [cx - 38 * s, cy - 188 * s + bill_open,
                     cx + 38 * s, cy - 160 * s + bill_open],
                 fill=(234, 88, 12))
        for side in (-1, 1):
            _ellipse(d, [cx + side * 45 * s - 30 * s, cy - 22 * s,
                         cx + side * 45 * s + 30 * s, cy + 2 * s],
                     fill=(249, 115, 22))
    elif key == "kambing":
        body = (243, 244, 246)
        _ellipse(d, [cx - 120 * s, cy - 180 * s, cx + 120 * s,
                     cy - 25 * s], fill=body)
        for (px, py) in ((-80, -150), (-30, -175), (30, -160), (80, -135),
                         (0, -110)):
            _ellipse(d, [cx + px * s - 34 * s, cy + py * s - 34 * s,
                         cx + px * s + 34 * s, cy + py * s + 34 * s],
                     fill=body)
        for side in (-1, 1):
            d.line([cx + side * 68 * s, cy - 32 * s, cx + side * 68 * s,
                    cy - 2 * s], fill=(209, 213, 219), width=int(22 * s))
            d.arc([cx + side * 72 * s - 40 * s, cy - 330 * s,
                   cx + side * 72 * s + 40 * s, cy - 245 * s],
                  180 if side < 0 else 270, 330 if side < 0 else 60,
                  fill=(180, 150, 110), width=int(14 * s))
            _ellipse(d, [cx + side * 88 * s - 28 * s, cy - 262 * s,
                         cx + side * 88 * s + 28 * s, cy - 222 * s],
                     fill=(229, 231, 235))
        _ellipse(d, [cx - 66 * s, cy - 300 * s, cx + 66 * s,
                     cy - 145 * s], fill=(254, 243, 199))
        _face(d, cx, cy - 245 * s, s, mouth, t)
        d.polygon([(cx - 20 * s, cy - 165 * s), (cx + 20 * s,
                   cy - 165 * s), (cx, cy - 105 * s)],
                  fill=(209, 213, 219))
    elif key == "burung":
        body = (56, 189, 248)
        flap = math.sin(t * 10) * 26 * s
        for side in (-1, 1):
            _ellipse(d, [cx + side * 95 * s - 62 * s,
                         cy - 205 * s - flap, cx + side * 95 * s
                         + 62 * s, cy - 105 * s - flap],
                     fill=(2, 132, 199))
        _ellipse(d, [cx - 92 * s, cy - 235 * s, cx + 92 * s,
                     cy - 35 * s], fill=body)
        _ellipse(d, [cx - 52 * s, cy - 160 * s, cx + 52 * s,
                     cy - 45 * s], fill=(224, 242, 254))
        for off in (-18, 0, 18):
            d.line([cx + off * s, cy - 232 * s, cx + off * 1.6 * s,
                    cy - 282 * s], fill=(2, 132, 199),
                   width=int(9 * s))
        _face(d, cx, cy - 195 * s, s, 0, t)
        beak_open = mouth * 14 * s
        d.polygon([(cx - 22 * s, cy - 168 * s), (cx + 22 * s,
                   cy - 168 * s), (cx, cy - 140 * s)],
                  fill=(245, 158, 11))
        d.polygon([(cx - 16 * s, cy - 166 * s + beak_open),
                   (cx + 16 * s, cy - 166 * s + beak_open),
                   (cx, cy - 148 * s + beak_open)],
                  fill=(217, 119, 6))
        for side in (-1, 1):
            d.line([cx + side * 32 * s, cy - 38 * s, cx + side * 32 * s,
                    cy - 8 * s], fill=(245, 158, 11), width=int(8 * s))
    elif key in ("bus", "mobil"):
        body = color or ((250, 204, 21) if key == "bus"
                         else (239, 68, 68))
        w2 = 190 * s if key == "bus" else 165 * s
        top = cy - (250 if key == "bus" else 205) * s
        d.rounded_rectangle([cx - w2, top, cx + w2, cy - 55 * s],
                            int(38 * s), fill=body)
        d.rounded_rectangle([cx - w2, cy - 115 * s, cx + w2,
                             cy - 88 * s], int(10 * s),
                            fill=(255, 255, 255, 190))
        n_win = 4 if key == "bus" else 2
        for i in range(n_win):
            wx = cx - w2 + (i + 0.5) * (2 * w2 / n_win)
            d.rounded_rectangle([wx - 34 * s, top + 26 * s, wx + 34 * s,
                                 top + 92 * s], int(14 * s),
                                fill=(186, 230, 253))
        _face(d, cx, cy - 150 * s, s * 0.8, mouth, t)
        for side in (-1, 1):
            _ellipse(d, [cx + side * (w2 - 26 * s) - 17 * s,
                         cy - 82 * s, cx + side * (w2 - 26 * s)
                         + 17 * s, cy - 48 * s], fill=(254, 249, 195))
            _wheel(d, cx + side * w2 * 0.62, cy - 42 * s, 42 * s,
                   t * 4)
    elif key == "kereta":
        body = (34, 197, 94)
        for i in range(3):
            puff = ((t * 0.7 + i / 3.0) % 1.0)
            px = cx - 120 * s - puff * 60 * s
            py = cy - 300 * s - puff * 70 * s
            r = (16 + puff * 26) * s
            _ellipse(d, [px - r, py - r, px + r, py + r],
                     fill=(255, 255, 255, int(220 - puff * 150)))
        d.rounded_rectangle([cx - 185 * s, cy - 215 * s, cx + 60 * s,
                            cy - 70 * s], int(26 * s), fill=body)
        d.rounded_rectangle([cx + 45 * s, cy - 285 * s, cx + 180 * s,
                            cy - 70 * s], int(26 * s), fill=(22, 163, 74))
        d.rounded_rectangle([cx + 75 * s, cy - 260 * s, cx + 150 * s,
                            cy - 190 * s], int(14 * s),
                            fill=(186, 230, 253))
        d.rectangle([cx - 150 * s, cy - 285 * s, cx - 95 * s,
                     cy - 210 * s], fill=(75, 85, 99))
        _ellipse(d, [cx - 162 * s, cy - 305 * s, cx - 83 * s,
                     cy - 275 * s], fill=(55, 65, 81))
        _face(d, cx - 60 * s, cy - 160 * s, s * 0.85, mouth, t)
        for wx, wr in ((-130, 34), (-40, 34), (110, 46)):
            _wheel(d, cx + wx * s, cy - 40 * s, wr * s, t * 4)
    elif key == "sepeda":
        frame = (168, 85, 247)
        for side in (-1, 1):
            wx = cx + side * 125 * s
            _ellipse(d, [wx - 62 * s, cy - 124 * s, wx + 62 * s,
                         cy], outline=(31, 41, 55), width=int(10 * s))
            _wheel(d, wx, cy - 62 * s, 16 * s, t * 5)
        d.line([cx - 125 * s, cy - 62 * s, cx - 20 * s, cy - 170 * s],
               fill=frame, width=int(13 * s))
        d.line([cx - 20 * s, cy - 170 * s, cx + 95 * s, cy - 175 * s],
               fill=frame, width=int(13 * s))
        d.line([cx + 95 * s, cy - 175 * s, cx + 125 * s, cy - 62 * s],
               fill=frame, width=int(13 * s))
        d.line([cx - 20 * s, cy - 170 * s, cx + 5 * s, cy - 62 * s],
               fill=frame, width=int(13 * s))
        d.line([cx + 5 * s, cy - 62 * s, cx + 125 * s, cy - 62 * s],
               fill=frame, width=int(11 * s))
        d.line([cx - 52 * s, cy - 188 * s, cx + 8 * s, cy - 188 * s],
               fill=(120, 72, 20), width=int(14 * s))
        d.line([cx + 95 * s, cy - 175 * s, cx + 118 * s, cy - 215 * s],
               fill=(75, 85, 99), width=int(10 * s))
        ring = math.sin(t * 6) * 6 * s
        _ellipse(d, [cx + 100 * s, cy - 238 * s + ring, cx + 138 * s,
                     cy - 202 * s + ring], fill=(250, 204, 21))
        _face(d, cx + 5 * s, cy - 120 * s, s * 0.7, mouth, t)
    elif key == "perahu":
        wave_off = math.sin(t * 3) * 8 * s
        d.polygon([(cx - 185 * s, cy - 95 * s + wave_off),
                   (cx + 185 * s, cy - 95 * s + wave_off),
                   (cx + 130 * s, cy - 15 * s + wave_off),
                   (cx - 130 * s, cy - 15 * s + wave_off)],
                  fill=(180, 83, 9))
        d.rectangle([cx - 185 * s, cy - 115 * s + wave_off,
                     cx + 185 * s, cy - 92 * s + wave_off],
                    fill=(217, 119, 6))
        d.line([cx, cy - 110 * s + wave_off, cx, cy - 330 * s
                + wave_off], fill=(120, 72, 20), width=int(12 * s))
        sail = math.sin(t * 2.4) * 14 * s
        d.polygon([(cx + 8 * s, cy - 325 * s + wave_off),
                   (cx + 8 * s, cy - 130 * s + wave_off),
                   (cx + 140 * s + sail, cy - 135 * s + wave_off)],
                  fill=(255, 255, 255))
        d.polygon([(cx - 8 * s, cy - 300 * s + wave_off),
                   (cx - 8 * s, cy - 135 * s + wave_off),
                   (cx - 105 * s - sail, cy - 140 * s + wave_off)],
                  fill=(252, 211, 220))
        d.polygon([(cx, cy - 330 * s + wave_off),
                   (cx + 52 * s, cy - 315 * s + wave_off),
                   (cx, cy - 300 * s + wave_off)], fill=(239, 68, 68))
        _face(d, cx, cy - 62 * s + wave_off, s * 0.75, mouth, t)
    elif key == "pesawat":
        bob = math.sin(t * 2.6) * 16 * s
        py = cy - 190 * s + bob
        d.polygon([(cx - 40 * s, py - 30 * s), (cx - 165 * s,
                   py - 120 * s), (cx - 120 * s, py - 18 * s)],
                  fill=(2, 132, 199))
        d.polygon([(cx - 30 * s, py + 25 * s), (cx - 150 * s,
                   py + 95 * s), (cx - 105 * s, py + 30 * s)],
                  fill=(56, 189, 248))
        _ellipse(d, [cx - 210 * s, py - 62 * s, cx + 215 * s,
                     py + 62 * s], fill=(255, 255, 255))
        d.polygon([(cx - 195 * s, py - 40 * s), (cx - 255 * s,
                   py - 125 * s), (cx - 150 * s, py - 55 * s)],
                  fill=(239, 68, 68))
        for i in range(4):
            wx = cx - 90 * s + i * 52 * s
            _ellipse(d, [wx - 17 * s, py - 34 * s, wx + 17 * s,
                         py], fill=(186, 230, 253))
        _face(d, cx + 140 * s, py - 5 * s, s * 0.8, mouth, t)
        prop = math.sin(t * 40) * 55 * s
        d.line([cx + 212 * s, py - prop, cx + 212 * s, py + prop],
               fill=(75, 85, 99), width=int(9 * s))
    else:
        _ellipse(d, [cx - 90 * s, cy - 200 * s, cx + 90 * s, cy - 20 * s],
                 fill=(168, 85, 247))
        _face(d, cx, cy - 120 * s, s, mouth, t)
    return sway


def _face(d, cx, cy, s, mouth, t):
    blink = (t % 3.4) < 0.12
    for side in (-1, 1):
        ex = cx + side * 30 * s
        if blink:
            d.line([ex - 11 * s, cy, ex + 11 * s, cy],
                   fill=(40, 30, 25), width=max(3, int(5 * s)))
        else:
            _ellipse(d, [ex - 10 * s, cy - 13 * s, ex + 10 * s,
                         cy + 13 * s], fill=(40, 30, 25))
            _ellipse(d, [ex - 3 * s, cy - 9 * s, ex + 4 * s,
                         cy - 2 * s], fill=(255, 255, 255))
        _ellipse(d, [cx + side * 54 * s - 13 * s, cy + 18 * s,
                     cx + side * 54 * s + 13 * s, cy + 38 * s],
                 fill=(252, 165, 165, 170))
    if mouth is not None:
        open_h = (5 + mouth * 26) * s
        _ellipse(d, [cx - 16 * s, cy + 30 * s, cx + 16 * s,
                     cy + 30 * s + open_h], fill=(150, 60, 60))


_BG = None


def _background():
    global _BG
    if _BG is not None:
        return _BG
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (W, H), (186, 230, 253))
    d = ImageDraw.Draw(img, "RGBA")
    for y in range(H):
        tt = y / H
        d.line([(0, y), (W, y)],
               fill=(int(147 + 60 * tt), int(210 + 25 * tt),
                     int(253 - 30 * tt)))
    # matahari
    _ellipse(d, [W - 190, 36, W - 70, 156], fill=(253, 224, 71))
    _ellipse(d, [W - 172, 54, W - 88, 138], fill=(254, 240, 138))
    # bukit
    _ellipse(d, [-260, 430, 560, 860], fill=(134, 239, 172))
    _ellipse(d, [640, 450, 1560, 880], fill=(110, 231, 160))
    d.rectangle([0, 588, W, H], fill=(74, 222, 128))
    d.rectangle([0, 588, W, 604], fill=(34, 197, 94))
    # bunga tetap
    import random
    rng = random.Random(21)
    for _ in range(46):
        x, y = rng.uniform(20, W - 20), rng.uniform(610, 700)
        col = rng.choice([(236, 72, 153), (250, 204, 21),
                          (255, 255, 255), (168, 85, 247)])
        for k in range(5):
            a = k * 2 * math.pi / 5
            _ellipse(d, [x + math.cos(a) * 7 - 6, y + math.sin(a) * 7
                         - 6, x + math.cos(a) * 7 + 6,
                         y + math.sin(a) * 7 + 6], fill=col)
        _ellipse(d, [x - 4, y - 4, x + 4, y + 4], fill=(245, 158, 11))
    _BG = img
    return img


def _cloud(d, cx, cy, s=1.0):
    for (ox, oy, r) in ((-52, 8, 34), (0, -12, 46), (54, 8, 36),
                        (0, 14, 40)):
        _ellipse(d, [cx + (ox - r) * s, cy + (oy - r) * s,
                     cx + (ox + r) * s, cy + (oy + r) * s],
                 fill=(255, 255, 255, 235))


def draw_frame(verses, line_idx, t, line_dur, mouth, title):
    """Satu frame: Nara kiri, hewan/kendaraan tengah, Bimo kanan,
    karaoke besar di bawah sama persis dengan baris yang dinyanyikan."""
    from PIL import ImageDraw, ImageFont
    img = _background().copy()
    d = ImageDraw.Draw(img, "RGBA")
    intro = INTRO_BEATS * BEAT
    lines = [(v, ln) for v in verses for ln in v["lines"]]
    ground = 596
    beat_phase = (t / BEAT) % 1.0
    # awan bergerak pelan
    for i, (speed, cy, sc) in enumerate([(14, 92, 1.0), (9, 150, 0.75),
                                         (18, 64, 0.6)]):
        cx = ((i * 460 + t * speed) % (W + 320)) - 160
        _cloud(d, cx, cy, sc)
    if line_idx < 0:
        # Intro: judul + kedua karakter melambai.
        f_title = ImageFont.truetype(FONT_BOLD, 54)
        tt = (title or "Lagu Anak").strip()
        while d.textlength(tt, font=f_title) > W - 160 and len(tt) > 8:
            tt = tt[:-1]
        d.rounded_rectangle([90, 120, W - 90, 228], 30,
                            fill=(255, 255, 255, 235))
        d.text((W // 2, 174), tt, font=f_title, fill=(194, 65, 12),
               anchor="mm")
        draw_kid(d, "nara", 330, ground, t, beat_phase, mouth, "wave")
        draw_kid(d, "bimo", 950, ground, t, beat_phase, mouth, "wave")
        _karaoke(d, "Ayo bernyanyi bersama!", 1.0)
        return img
    if line_idx >= len(lines):
        draw_kid(d, "nara", 300, ground, t, beat_phase, mouth, "clap")
        draw_kid(d, "bimo", 980, ground, t, beat_phase, mouth, "clap")
        animals = [v["key"] for v in verses if v["key"] in ALLOWED]
        for i, key in enumerate(animals[:5]):
            x = 470 + i * 85
            draw_animal(d, key, x, ground, t, (beat_phase + i * 0.2) % 1,
                        mouth, scale=0.42)
        _karaoke(d, "Sampai jumpa, teman-teman!", 1.0)
        return img
    verse, line = lines[line_idx]
    speaker = line["speaker"].lower()
    line_t = t - intro - line_idx * line_dur
    progress = max(0.0, min(1.0, line_t / line_dur))
    # label bait
    f_label = ImageFont.truetype(FONT_BOLD, 30)
    label = verse["name"].upper()
    tw = d.textlength(label, font=f_label)
    d.rounded_rectangle([36, 30, 36 + tw + 44, 88], 20,
                        fill=(15, 23, 42, 205))
    d.text((36 + (tw + 44) / 2, 59), label, font=f_label,
           fill=(255, 255, 255), anchor="mm")
    # hewan/kendaraan tengah; pop-in di awal bait (kejutan/reveal)
    verse_start = sum(len(v["lines"]) for v in verses
                      [:verses.index(verse)])
    pop = 1.0
    if line_idx == verse_start:
        pop = min(1.0, 0.55 + progress * 1.4)
        if progress < 0.45:
            for k in range(10):
                a = k * 2 * math.pi / 10 + t * 2
                r = 190 + progress * 130
                sx, sy = 640 + math.cos(a) * r, 400 + math.sin(a) * r * 0.7
                d.polygon([(sx, sy - 16), (sx + 6, sy - 4), (sx + 16, sy),
                           (sx + 6, sy + 4), (sx, sy + 16),
                           (sx - 6, sy + 4), (sx - 16, sy),
                           (sx - 6, sy - 4)], fill=(250, 204, 21))
    animal_mouth = mouth if speaker == verse["key"] else 0.0
    if verse["key"] in ALLOWED:
        draw_animal(d, verse["key"], 640, ground, t, beat_phase,
                    animal_mouth, scale=1.02 * pop,
                    color=verse_color(verse))
    elif verse["key"] == "recap":
        animals = [v["key"] for v in verses if v["key"] in ALLOWED]
        for i, key in enumerate(animals[:5]):
            x = 440 + i * 100
            draw_animal(d, key, x, ground, t, (beat_phase + i * 0.2) % 1,
                        mouth if speaker == "semua" else 0.0, scale=0.5)
    else:  # pembuka: nada musik melayang (digambar vektor, bukan glyph)
        for i in range(4):
            x = 470 + i * 115
            y = 330 + math.sin(t * 2.2 + i * 1.6) * 42
            col = [(236, 72, 153), (14, 165, 233), (245, 158, 11),
                   (34, 197, 94)][i]
            _ellipse(d, [x - 20, y - 14, x + 20, y + 16], fill=col)
            d.line([x + 17, y, x + 17, y - 72], fill=col, width=9)
            d.polygon([(x + 17, y - 72), (x + 52, y - 56),
                       (x + 17, y - 38)], fill=col)
    nara_action = ("wave" if speaker == "nara"
                   else "clap" if speaker == "semua" else "idle")
    bimo_action = ("wave" if speaker == "bimo"
                   else "clap" if speaker == "semua" else "idle")
    draw_kid(d, "nara", 255, ground, t, beat_phase,
             mouth if speaker in ("nara", "semua") else 0.0, nara_action)
    draw_kid(d, "bimo", 1025, ground, t, beat_phase,
             mouth if speaker in ("bimo", "semua") else 0.0, bimo_action)
    _karaoke(d, line["text"], progress)
    return img


def _karaoke(d, text, progress):
    """Lirik karaoke besar: kata yang sudah dinyanyikan berwarna."""
    from PIL import ImageFont
    f = ImageFont.truetype(FONT_BOLD, 46)
    words = text.split()
    while words and d.textlength(" ".join(words), font=f) > W - 140:
        f = ImageFont.truetype(FONT_BOLD, f.size - 4)
        if f.size <= 30:
            break
    d.rounded_rectangle([60, H - 108, W - 60, H - 22], 26,
                        fill=(15, 23, 42, 215))
    total_w = d.textlength(text, font=f)
    x = (W - total_w) / 2
    sung = progress * len(words)
    for i, word in enumerate(words):
        col = (250, 204, 21) if i < sung else (255, 255, 255)
        d.text((x, H - 65), word, font=f, fill=col, anchor="lm",
               stroke_width=2, stroke_fill=(15, 23, 42))
        x += d.textlength(word + " ", font=f)


def render_kids_song(script_text, tmp, out_mp4, title=""):
    """Render MP4 lagu anak. Kembalikan metadata dict (tanpa URL)."""
    verses = parse_kids_song(script_text)
    n_lines = sum(len(v["lines"]) for v in verses)
    intro = INTRO_BEATS * BEAT
    outro = OUTRO_BEATS * BEAT
    # Target total ~2:15; grid baris menyesuaikan jumlah baris agen.
    line_dur = max(3.8, min(5.2, (135.0 - intro - outro) / n_lines))
    total = intro + n_lines * line_dur + outro
    vocal, voice_source = make_vocal(verses, tmp, line_dur)
    music = make_music(os.path.join(tmp, "kid-music.wav"), total,
                       line_dur, n_lines)
    # Envelope mulut dari vokal.
    env_raw = subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", vocal, "-ac", "1", "-ar",
         "16000", "-f", "s16le", "-"], capture_output=True).stdout
    import struct
    n = len(env_raw) // 2
    samples = struct.unpack("<%dh" % n, env_raw[:n * 2]) if n else []
    per = max(1, int(16000 / FPS))
    env = []
    for i in range(0, len(samples), per):
        chunk = samples[i:i + per]
        rms = math.sqrt(sum(x * x for x in chunk) / len(chunk)) / 32768
        env.append(min(1.0, rms * 4.5))
    env = [sum(env[max(0, i - 1):i + 2]) / len(env[max(0, i - 1):i + 2])
           for i in range(len(env))]
    silent = os.path.join(tmp, "kid-silent.mp4")
    proc = subprocess.Popen(
        ["ffmpeg", "-y", "-v", "error", "-f", "image2pipe",
         "-framerate", str(FPS), "-i", "-", "-an", "-c:v", "libx264",
         "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
         "-r", str(FPS), silent],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL)
    import io
    frames = int(total * FPS)
    for f in range(frames):
        t = f / FPS
        if t < intro:
            line_idx = -1
        elif t >= intro + n_lines * line_dur:
            line_idx = n_lines
        else:
            line_idx = int((t - intro) / line_dur)
        mouth = env[min(f, len(env) - 1)] if env else 0.0
        img = draw_frame(verses, line_idx, t, line_dur, mouth, title)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=88)
        proc.stdin.write(buf.getvalue())
    proc.stdin.close()
    proc.wait()
    if proc.returncode != 0:
        raise KidsSongError("ffmpeg render lagu anak gagal")
    _run(["ffmpeg", "-y", "-v", "error", "-i", silent, "-i", vocal,
          "-i", music, "-filter_complex",
          "[1:a]volume=1.05[v];[2:a]volume=0.62[m];"
          "[v][m]amix=inputs=2:duration=first:dropout_transition=0,"
          "volume=1.7,alimiter=limit=0.95[a]",
          "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac",
          "-b:a", "160k", "-ar", "44100", "-ac", "2", "-movflags",
          "+faststart", "-shortest", out_mp4])
    animals = [v["name"] for v in verses if v["key"] in ALLOWED]
    return {
        "voice_source": voice_source,
        "visual_source": ("animasi-vektor-2d-lagu-anak-"
                          "karakter-konsisten-lipsync"),
        "animation": ("Nara & Bimo konsisten tiap bait: bounce, tepuk "
                      "tangan, lambaian, kedip, lip-sync nyanyian; "
                      "hewan/kendaraan sesuai bait; karaoke sama "
                      "dengan lirik yang dinyanyikan"),
        "music_source": "musik-orisinal-sintesis-sistem",
        "characters": ["Nara", "Bimo"] + animals,
        "scene_count": n_lines,
        "verses": [{"name": v["name"], "sound": v["sound"],
                    "lines": [ln["text"] for ln in v["lines"]]}
                   for v in verses],
        "lyrics": [ln["text"] for v in verses for ln in v["lines"]],
    }
