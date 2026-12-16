# Lapisan Provider CreatorOS — status & pilihan untuk keputusan Rio

Dicek 2026-12-16. **Belum ada provider yang didaftarkan atau dibayar.**
Harga di bawah kisaran publik dari halaman harga vendor (lewat ringkasan
pihak ketiga yang mengutipnya, sumber di bawah); cek lagi sebelum membeli.

## Status sekarang (jujur)

| Kemampuan | Provider terhubung | Pengganti sementara | Batas nyata mesin Muse |
|---|---|---|---|
| TTS / Voice Over | Belum | Antrean Muse (naskah + preferensi) | Tidak ada TTS lokal (tanpa espeak/piper/pyttsx3) → audio belum bisa dibuat |
| Transkripsi / Subtitles | **AssemblyAI terhubung, key terverifikasi 2026-12-16** | Worker `scripts/transcription-worker.py` via antrean Muse | Tidak ada Whisper/Vosk lokal; tanpa key job gagal jujur, tidak dikarang |
| Gambar / Thumbnail | Belum | Antrean Muse + `scripts/thumbnail-worker.py` | Render lokal nyata PIL/ffmpeg 1280×720 (frame video/gradien + teks hook), disimpan otomatis ke assets; bukan AI image generator |
| Render video | Belum | Antrean Muse + ffmpeg lokal | Clipper/scene/thumbnail jalan lokal; render template skala besar belum ada |

Mesin Muse terverifikasi 2026-12-16: `ffmpeg/ffprobe 8.1.2`, `PIL 10.2.0`,
font DejaVu/Liberation/Noto. Tidak ditemukan: espeak, piper, whisper,
faster-whisper, vosk, torch, pyttsx3.

## Cara mengisi nanti (tanpa ubah UI fitur)

1. Jalankan migration `20261216130000_provider_capability_config.sql`
   (menambah `capability`, `model`, `base_url`, `config` ke
   `ai_provider_keys`; `api_key` tetap write-only untuk browser).
2. Rio membuat akun provider sendiri, lalu kunci dimasukkan lewat jalur
   aman (Integrations Center → AI Providers, atau secure entry Muse) —
   jangan pernah lewat chat. Isi `provider` (mis. `elevenlabs`),
   `capability` (`tts`/`transcription`/`image`/`render`), `model`, dan
   `config` non-rahasia (voice id, bahasa, kualitas).
3. UI Voice Over/Subtitles/Thumbnail membaca konfigurasi itu lewat
   `lib/providers.ts` dan statusnya berubah sendiri dari "Belum
   terhubung" menjadi "Kunci tersimpan — belum terverifikasi".
4. Untuk transkripsi langkah itu sudah selesai: worker AssemblyAI nyata
   (upload audio -> transcript Universal-2 bahasa Indonesia -> SRT/VTT ->
   assets). Sisa: Rio memasukkan API key lewat kartu aman Muse
   (koneksi custom.assemblyai), lalu satu job uji nyata. TTS/gambar/render
   masih menunggu jalur API + keputusan Rio.

## Pilihan provider berbayar (untuk personal)

### TTS (Voice Over)

| Provider | Kisaran harga publik | Cocok personal? |
|---|---|---|
| ElevenLabs | Free 10rb kredit; Starter $6/bln 30rb kredit ≈30 mnt (lisensi komersial); Creator $22/bln 121rb kredit. API $0,04–0,08/1.000 karakter | **Paling cocok** untuk suara Indonesia natural + cloning; mulai Starter saja |
| OpenAI TTS | gpt-4o-mini-tts ≈$0,015/mnt; tts-1 $15/1jt karakter. Model lama dijadwalkan mati 2027-01-06 | Murah per menit, tapi pilihan suara terbatas dan model sedang transisi |
| Deepgram Aura | $0,015–0,045/1.000 karakter pay-as-you-go | Murah, tapi fokus bahasa Inggris |

### Transkripsi (Subtitles)

| Provider | Kisaran harga publik | Cocok personal? |
|---|---|---|
| AssemblyAI Universal-2 | $0,15/jam audio, 99 bahasa, $50 kredit gratis | **Paling cocok**: termurah + bahasa Indonesia + kredit gratis lama habisnya untuk volume pribadi |
| Deepgram Nova-3 | $0,0043/mnt file ≈$0,26/jam, $200 kredit gratis | Kredit gratis terbesar; multilingual $0,0052/mnt |
| OpenAI gpt-transcribe | $0,0045/mnt ≈$0,27/jam | Praktis bila sudah punya kunci OpenAI untuk hal lain |

### Gambar (Thumbnail AI)

| Provider | Kisaran harga publik | Cocok personal? |
|---|---|---|
| fal.ai FLUX schnell | $0,003/megapiksel; dev $0,025; pro $0,04 | **Paling cocok**: pay-as-you-go, per thumbnail < Rp1.000 di schnell |
| Replicate FLUX schnell | $0,003/gambar; dev $0,025; pro $0,04 | Setara fal; pilih salah satu saja |
| OpenAI gpt-image-1-mini | ≈$0,005–0,036/gambar 1024px | Bagus untuk teks di gambar, sedikit lebih mahal |

Catatan: render lokal Muse sudah menghasilkan thumbnail nyata gratis;
provider gambar baru perlu bila Rio mau latar ilustrasi AI, bukan
frame/gradien.

### Render video

| Provider | Kisaran harga publik | Cocok personal? |
|---|---|---|
| Shotstack | Pay-as-you-go $10/50 mnt ($0,20/mnt, berlaku 12 bln); Starter $39/bln 250 mnt | Satu-satunya yang masuk akal personal, itu pun nanti |
| Creatomate | Essential $54/bln 2.000 kredit; tanpa pay-as-you-go | Terlalu mahal untuk volume pribadi saat ini |
| ffmpeg lokal (sekarang) | Gratis | **Cukup untuk sekarang** (clipper/scene/thumbnail) |

## Rekomendasi urutan (keputusan tetap di Rio)

1. Transkripsi: **AssemblyAI dipilih Rio 2026-12-16**, jalur worker sudah
   terpasang dan teruji gagal-jujur tanpa key; tinggal Rio membuat akun
   AssemblyAI dan memasukkan API key lewat kartu aman Muse.
2. TTS bila voiceover rutin: ElevenLabs Starter $6/bln.
3. Gambar/render: tunda; render lokal + ffmpeg menutup kebutuhan pribadi.

## Sumber harga (diakses 2026-12-16)

- ElevenLabs: https://startupcredits.fyi/blog/elevenlabs-pricing/ ·
  https://voxtested.com/guides/elevenlabs-pricing-explained/
- OpenAI: https://oceanlab.in/pricing/openai ·
  https://www.whateverfi.com/voice-providers/openai/
- AssemblyAI: https://www.assemblyai.com/blog/speech-to-text-api-pricing
- Deepgram: https://devshot.co/blog/deepgram-pricing
- fal/Replicate: https://apiscout.dev/guides/fal-ai-vs-replicate-vs-modal-2026 ·
  https://dev.to/viswaretas_kotra/falai-vs-replicate-which-is-better-for-running-image-and-video-models-kpj
- Shotstack: https://shotstack.io/pricing/
- Creatomate: https://creatomate.com/pricing
