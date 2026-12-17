# Executor Automation — cara Muse menjalankannya (worker cron)

CreatorOS untuk pribadi Rio dulu. Automation sekarang punya executor nyata
dengan batas yang jujur:

- **Langkah YouTube Research** (`youtube_research`, config
  `keyword`/`topic`, `region` default `ID`, `category` ID/nama kategori,
  `limit` 1-25, `source` auto/trending/keywords) mengambil metadata YouTube
  **nyata**. Dari browser: Edge Function `youtube-trending` +
  `youtube-keywords` dengan JWT user (keyword menyaring video trending yang
  relevan + saran keyword). Dari worker ini: baris terbaru
  `trending_videos_cache` (filter `country`/`category_id`, keyword disaring
  dari judul/channel — cache tidak punya kolom deskripsi), karena Edge
  Function riset mewajibkan JWT user dan worker hanya memegang service-role
  key. Cache kosong/tidak relevan = langkah **gagal jujur** dengan pesan
  jalankan riset dari halaman Research/Trending dulu. Hasil langkah adalah
  teks terstruktur (judul, channel, views/likes/comments, tanggal terbit,
  durasi, URL, waktu ambil, cakupan; views/hari dilabeli hitungan, tanpa
  skor viral) yang diteruskan ke langkah AI berikutnya.
- **Langkah AI riset** — `research_analysis` (analisis pola, wajib ada
  konteks riset), `content_ideas` (minimal 3 ide orisinal; Muse
  diinstruksikan menyimpan ke Content/`content_items` draft dan
  mengembalikan JSON `ideas` + `saved_content_ids`, executor menyimpan
  sendiri bila ids kosong), `hook_titles` (hook + judul orisinal). Prompt
  melarang mengunduh/menyalin/meniru persis video pihak ketiga dan
  mengarang metrik; konteks channel Pridev (pejuang rupiah + drama chat
  fiksi).
- **Langkah AI** (research, script, storyboard, SEO, subtitle dari naskah,
  agent research/script/competitor/SEO/analytics/recommendation) masuk
  antrean `ai_studio_jobs` dengan `params.feature = "automation"` dan
  dikerjakan **Muse** pada cron antrean yang sama (±2 menit). Execution /
  agent run tetap `running` sampai hasil AI masuk, lalu dilanjutkan.
- **Langkah Webhook/HTTP** mengirim POST/PUT/PATCH/DELETE/GET sungguhan.
  Dari browser lewat Edge Function `automation-webhook` (bertanda tangan
  HMAC `X-CreatorOS-Signature` bila webhook punya secret, tanpa CORS);
  dari worker ini langsung server-side dengan tanda tangan yang sama.
  Host privat/lokal, kredensial di URL, dan port selain 80/443/8080/8443
  ditolak (SSRF). Redirect tidak diikuti. Timeout 10 detik.
- **Delay** menunggu sungguhan, maks 60 detik per langkah.
- **Notification / Save Output** hanya mencatat ke Activity Logs (bukan
  push/email/tabel bebas) dan labelnya mengatakan itu.
- **Belum didukung** — generate thumbnail/voice/video, upload
  Supabase/YouTube, schedule publish, condition, loop, email, Slack,
  Discord, Telegram, agent thumbnail/shorts/publishing: eksekusi **gagal**
  dengan alasan jelas, bukan sukses palsu.
- Event `workflow/agent/job .completed/.failed` dikirim ke webhook aktif
  yang berlangganan. `video.published`/`thumbnail.generated` belum
  dipancarkan.
- Retry otomatis tidak dijalankan: `retry_count`/`max_retries` hanya
  catatan, agar langkah webhook/AI tidak terulang tanpa persetujuan Rio.
- Eksekusi bersifat at-least-once: crash setelah POST webhook tetapi
  sebelum hasil langkah tersimpan bisa membuat POST terulang saat resume.

Semantik langkah ada di `lib/automation-engine.mjs`, dipakai bersama oleh
adapter browser (`lib/automation-executor.ts`) dan worker ini.

## Prasyarat (urutan deploy)

1. Jalankan migration `supabase/migrations/20261216140000_automation_executor.sql`
   di Supabase Rio (idempotent; menambah kolom lock/result/updated_at +
   index + grant, tanpa tabel baru).
2. Deploy Edge Function `automation-webhook`
   (`supabase functions deploy automation-webhook`). Tanpa ini, pengiriman
   webhook dari browser jatuh ke fetch langsung (tanpa tanda tangan, bisa
   gagal CORS) dan dicatat apa adanya; worker tetap bisa mengirim signed.
3. Deploy frontend (Netlify) agar tombol Run aktif.
4. Aktifkan worker ini di cron Muse yang sama dengan antrean AI Studio
   (±2 menit). **Sebelum mengaktifkan**, periksa `list` di bawah: job
   `queued` lama yang waktunya sudah lewat akan benar-benar dijalankan
   (termasuk POST webhook-nya), dan job tanpa target workflow/agent akan
   ditandai gagal dengan alasan jelas.
5. Environment (jangan pernah di-commit atau dikirim lewat chat; Rio
   menyediakannya lewat jalur aman):

   ```bash
   export SUPABASE_URL="https://<project-ref>.supabase.co"
   export SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
   ```

   `SUPABASE_URL` boleh kosong bila `NEXT_PUBLIC_SUPABASE_URL` ada di
   `.env.local` (nilai publik). Service-role key melewati RLS, perlakukan
   seperti kata sandi master database. Script gagal dengan pesan jelas
   bila env belum ada. Catatan: helper connector
   `custom.supabase-creatoros` saat ini hanya menyentuh `ai_studio_jobs`;
   worker ini butuh service-role key lewat environment proses cron.

## Perintah

```bash
# Lihat yang menunggu/jatuh tempo tanpa mengubah apa pun (JSON):
node scripts/automation-worker.mjs list

# Dry-run yang sama lewat jalur run:
node scripts/automation-worker.mjs run --dry-run

# Satu putaran worker (yang dijalankan cron ±2 menit):
node scripts/automation-worker.mjs run

# Batasi jumlah per kategori (default 20, maks 100):
node scripts/automation-worker.mjs run --limit 5
```

Satu putaran `run` berurutan: (1) lanjutkan execution/agent run yang
menunggu hasil AI, (2) finalkan scheduled job yang anaknya sudah selesai,
(3) jalankan scheduled job jatuh tempo, (4) jalankan agent jatuh tempo
(`next_run_at <= now`, schedule bukan manual). Output JSON
`{ processed: [{kind, id, status}], errors: [...] }`. Execution yang
gagal secara sah tercatat di database dan bukan error worker (exit 0);
error tak terduga exit 1 setelah kategori lain tetap diproses.

Urutan dengan antrean AI Studio dalam satu cron yang sama tidak kritis:
job AI automation yang baru diantrekan worker akan terlihat oleh
`ai-studio-jobs.mjs list` pada putaran yang sama/berikutnya, dan hasilnya
dipakai worker automation pada putaran berikutnya. Menjalankan
`automation-worker.mjs run` **setelah** memproses antrean AI Studio membuat
execution selesai satu putaran lebih cepat.

## Cara membaca status

- `workflow_executions.status`: `pending` → `running` (termasuk menunggu
  Muse) → `completed` (= succeeded) / `failed`. Detail per langkah di
  `node_results` (entri `queued` = menunggu `ai_studio_job_id`), ringkasan
  di `result`, snapshot definisi yang dijalankan di `trigger_data`.
- `agent_runs.status`: sama; hasil AI di `result.result_text`, log jujur di
  `logs`. Agent `progress` hanya 0 saat menunggu dan 100 saat selesai.
- `scheduled_jobs.status`: `queued` → `running` (termasuk menunggu anaknya)
  → `completed`/`failed`/`cancelled`; `result` memuat
  `workflow_execution_id`/`agent_run_id` + ringkasan.
- Klaim runner memakai `lock_token`/`locked_at` (basi setelah 2 menit)
  agar browser dan worker tidak melanjutkan execution yang sama dua kali.

## Uji E2E yang disarankan setelah deploy

1. `node scripts/automation-worker.mjs list` — pastikan tidak ada job lama
   jatuh tempo yang tidak diinginkan; batalkan dulu bila ada.
2. Workflow uji: Research Topic (topic terisi) → Webhook ke endpoint uji
   milik Rio (mis. webhook.site) → Run dari UI. Execution `running`,
   `ai_studio_jobs` baru ber-`params.feature="automation"`; proses antrean
   AI Studio; putaran worker berikutnya menyelesaikan execution dan POST
   webhook terkirim; riwayat eksekusi menampilkan hasil AI.
3. Workflow dengan langkah Generate Video → Run → execution `failed`
   dengan alasan belum didukung (bukan sukses).
4. Agent research manual → Run → hasil tampil di History setelah antrean
   AI diproses. Agent thumbnail → Run → `failed` jelas.
5. Scheduled job terhubung workflow, waktu 1 menit ke depan → worker
   menjalankannya tanpa UI dibuka; job tanpa target → `failed` jelas.
6. Webhook berlangganan `workflow.completed` + secret → terima POST
   bertanda tangan; verifikasi HMAC SHA-256 atas body mentah.

## Contoh workflow riset → analisis → ide → hook

1. **YouTube Research** (`youtube_research`) — config:
   `{ "keyword": "pejuang rupiah", "region": "ID", "category": "24", "limit": "10" }`
   (kategori boleh dikosongkan; `source` default `auto`).
2. **Research Analysis** (`research_analysis`) — config:
   `{ "focus": "pola hook dan durasi Shorts pekerja" }` (boleh kosong).
3. **Content Ideas** (`content_ideas`) — config: `{ "count": "5" }`
   (minimum 3; ide tersimpan draft di Content).
4. **Hook & Titles** (`hook_titles`) — config: `{ "count": "10" }`.

Run dari browser mengambil data live; run terjadwal/worker memakai
`trending_videos_cache` terbaru, jadi segarkan dulu lewat halaman
Research/Trending bila cache kosong atau keyword belum pernah diriset.
Catatan: daftar node di halaman Automation (`app/dashboard/automation/page.tsx`)
perlu entri untuk empat tipe baru ini agar bisa dipilih dari UI; executor
sudah mengenalnya (workflow yang dibuat lewat API/DB langsung jalan).

## Agen siap pakai + kotak approval (2026-12-17)

- 5 preset agen (`lib/agent-presets-data.mjs`, dipasang dari tombol
  "Pasang agen siap pakai" di menu Agen AI atau
  `node scripts/install-agent-presets.mjs --email <email>` dengan env
  service-role): Riset Tren (kualitas, `daily@06:00`), Script & Hook
  (kualitas, manual), Konten Harian Pejuang Rupiah (murah,
  `daily@05:30`), Cerita Chat (kualitas, `daily@17:30`), Analitik
  Channel (kualitas, `weekly@1 07:00` Senin). Semua
  `config.approval = true`.
- Jadwal agen mendukung `daily@HH:MM` dan `weekly@D HH:MM` zona WIB
  (D 0=Minggu..6=Sabtu) selain format interval lama
  (`lib/automation-engine.mjs` `nextRunAt`/`scheduleLabel`). Agen
  manual/paused/stopped tidak dijalankan sweep jatuh tempo, di browser
  maupun worker ini.
- Job teks yang diantrekan worker membawa routing provider VPS Murah
  yang sama dengan browser (termasuk tier eksplisit preset), jadi agen
  terjadwal benar-benar dikerjakan provider, bukan hanya run dari
  halaman yang terbuka.
- Run agen approval yang selesai menjadi draft pending di
  `agent_approvals` (migrasi `20261217130000`, dedupe `agent_run_id`
  unik; parse `JUDUL:`/`USULAN_JAM:` + meta provider model/token).
  Tidak ada publish/schedule publish otomatis: Rio menyetujui (masuk
  Content + Publishing sebagai draft, opsional usulan jam mengisi
  `scheduled_at` draft), minta revisi (catatan wajib, run baru membawa
  catatan + draft lama), atau menolak dari menu Agen AI.
- Output `run` memuat `approvals_created` + `pending_approvals`
  (count + agent_name/title) untuk laporan WhatsApp cron; perintah
  tambahan: `approvals`, `run-agent <agent-id>`,
  `advance-run <agent-run-id>`. Worker juga backfill draft approval
  untuk run approval completed yang belum punya draft.
