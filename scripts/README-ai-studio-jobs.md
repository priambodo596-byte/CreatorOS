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
