# Antrean AI Studio — cara Muse memprosesnya

CreatorOS untuk pribadi Rio dulu. AI Studio **tidak** memanggil AI provider:
permintaan dari UI (chat, script, storyboard, hook, CTA, rewrite, translate)
masuk sebagai baris `pending` di tabel `ai_studio_jobs`, lalu **Muse**
(agen pribadi Rio) yang mengerjakannya dan menulis hasil kembali ke baris itu.
UI menampilkan status jujur: "Menunggu dikerjakan Muse" → "Sedang dikerjakan
Muse" → "Selesai"/"Gagal" beserta hasilnya.

Nanti saat launching untuk dijual, sisi pekerja ini bisa diganti integrasi
Composio Platform / AI provider tanpa mengubah bentuk tabel dan UI antrean.

## Prasyarat

- Migrasi `supabase/migrations/20261216092000_ai_studio_jobs_queue.sql` sudah
  dijalankan di Supabase Rio.
- Environment (jangan pernah di-commit atau dikirim lewat chat; Rio
  menyediakannya lewat jalur aman):

  ```bash
  export SUPABASE_URL="https://<project-ref>.supabase.co"
  export SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
  ```

  Service-role key melewati RLS, jadi perlakukan seperti kata sandi master
  database. Script gagal dengan pesan jelas bila env belum ada.

## Alur kerja Muse

```bash
# 1. Lihat pekerjaan yang menunggu (JSON: id, kind, prompt, params, ...)
node scripts/ai-studio-jobs.mjs list

# 2. Ambil satu pekerjaan (pending -> in_progress). Gagal bila sudah diambil.
node scripts/ai-studio-jobs.mjs claim <job-id>

# 3. Kerjakan permintaannya, simpan hasil sebagai Markdown, lalu selesaikan:
node scripts/ai-studio-jobs.mjs complete <job-id> --file hasil.md
#    atau: node scripts/ai-studio-jobs.mjs complete <job-id> --stdin < hasil.md
#    hasil terstruktur opsional: --json-file hasil.json

# 4. Bila tidak bisa dikerjakan, tandai gagal dengan alasan yang jelas:
node scripts/ai-studio-jobs.mjs fail <job-id> --message "alasan"
```

Catatan:

- `params` berisi parameter permintaan (bahasa, tone, audience, durasi,
  `modelPreference`, `conversation_id`, dll). `modelPreference` hanya label
  preferensi gaya dari UI — yang mengerjakan tetap Muse.
- Tulis hasil yang siap pakai Rio (mis. script lengkap, daftar hook) di
  `result_text`; gunakan `--json-file` hanya bila hasil terstruktur membantu.
- Jangan mengarang status: klaim dulu sebelum mengerjakan, selesaikan hanya
  setelah hasil benar-benar ditulis.

## Worker khusus per fitur

Job dengan `params.feature` tertentu dikerjakan worker lokal, bukan teks
bebas. Cron antrean (tiap 2 menit) memilih berdasarkan feature:

```bash
# Thumbnail Generator: render lokal 1280x720 (frame video bila
# params.storage_path ada, selain itu gradien + teks hook), upload ke
# bucket assets, insert baris assets (category=thumbnails) sehingga
# muncul di Saved Thumbnails + Asset Library, job result berisi URL.
# Label jujur: render lokal Muse, bukan AI image generator.
python3 scripts/thumbnail-worker.py --list-pending   # job thumbnail menunggu
python3 scripts/thumbnail-worker.py <job-id>

# Uji render tanpa database/storage:
python3 scripts/thumbnail-worker.py --render-only \
  --title "Judul Video" --hook "TEKS HOOK" --category Finance \
  --out /tmp/thumbnail.jpg
```

Worker lain: `scripts/video-clipper.py` (video-clipper),
`scripts/video-worker.py` (hook-analyzer/scene-detect/scene-export/
video-editor-export/frame-extract). Job `video-editor-export` membawa
`params.clips[]` (konteks library per klip + trim start/end) dan
`params.output.aspect` (source|9:16|16:9); worker menormalisasi semua
klip ke satu kanvas, menggabungnya jadi MP4, upload ke bucket `clips`,
mendaftarkan hasil ke `video_clips` + `assets` (category=exports) +
`video_imports` (idempoten per job), dan menandai job done/failed
sendiri — termasuk kegagalan SystemExit, tidak menggantung.

## Provider berbayar (belum terhubung)

TTS/gambar belum punya provider terhubung (transkripsi via AssemblyAI,
render video via worker ffmpeg lokal Muse); antrean
Muse adalah pengganti sementara dengan batas sarana mesin yang dinyatakan
di UI (`lib/providers.ts`). Konfigurasi nanti diisi di `ai_provider_keys`
(`capability`/`model`/`config`, migration `20261216130000`) tanpa mengubah
UI fitur. Pilihan + harga untuk keputusan Rio: `docs/providers.md`.

Catatan: job dengan `params.feature = "automation"` berasal dari executor
Automation (langkah AI workflow/agent). Kerjakan seperti job lain; hasilmu
dipakai `scripts/automation-worker.mjs` untuk melanjutkan execution-nya.
Lihat `scripts/README-automation-worker.md`.
