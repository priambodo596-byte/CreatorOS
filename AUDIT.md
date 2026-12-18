# Audit CreatorOS — 16 Desember 2026

Audit menyeluruh: janji README vs implementasi nyata, bug, dan keamanan dasar.
Metode: baca kode (app/, lib/, components/, hooks/, supabase/functions/, supabase/migrations/),
jalankan `npm run typecheck`, `npm run lint`, `npm run build`, dan smoke-test server
produksi lokal. Database live dan dashboard Supabase **tidak** diperiksa, jadi status
deploy Edge Functions, `verify_jwt`, dan isi tabel live belum terverifikasi.
Tidak ada kode yang diubah oleh audit ini; tidak ada commit/push.

## Ringkasan eksekutif

Fondasinya lebih bagus dari dugaan: typecheck bersih, build sukses, semua route utama
ter-render, RLS aktif di semua 50 tabel, tidak ada secret ter-hardcode, dan jalur YouTube
(OAuth, sync, analytics, research, publishing) adalah kode nyata yang memanggil Google API.
Masalahnya ada di tiga lapis:

1. **Keamanan Edge Functions** — beberapa fungsi service-role percaya identitas dari body
   request tanpa verifikasi JWT. Ini satu-satunya lubang yang bisa dieksploitasi orang lain.
2. **Fitur "AI" sebagian besar belum ada** — Edge Function `ai-studio` adalah stub 501,
   tidak ada panggilan OpenAI/Gemini/ElevenLabs/HeyGen di mana pun; beberapa metrik
   (viral score, CTR, health status, eksekusi workflow) dihasilkan `Math.random()`.
3. **Database tidak bisa dibangun ulang dari kosong** — migrasi kedua gagal di project
   baru, dan migrasi duplikat membuat beberapa skema diam-diam tidak pernah diterapkan,
   yang mematahkan fitur nyata.

## Hasil verifikasi yang dijalankan

| Pemeriksaan | Hasil |
|---|---|
| `npm run typecheck` | ✅ bersih |
| `npm run lint` | ⚠️ 57 warning, semua `@next/next/no-img-element` (`<img>`), 0 error |
| `npm run build` | ✅ sukses; semua route statis (○), First Load JS bersama 79,8 kB |
| Smoke-test server lokal | ✅ 22 route utama balas 200 (`/`, auth, dashboard, ai-studio, ai-chat, video-studio, clipper, thumbnail-studio, seo-studio, content, calendar, analytics, automation, integrations, research, settings, publishing, projects, tasks, assets, help); route tak dikenal 404 |
| Log server | ⚠️ `metadata.metadataBase` belum diset (OG image pakai localhost) |
| Supabase auth health (dari sesi sebelumnya) | ✅ HTTP 200 dengan `.env.local` saat ini |

Catatan: smoke-test hanya membuktikan halaman ter-render. Karena semua halaman statis dan
guard dashboard hanya di client, 200 di `/dashboard` tanpa login itu normal untuk pola ini;
perilaku setelah login dan panggilan Edge Function belum terverifikasi live (fungsi belum
ter-deploy dari repo ini / secrets belum diset).

## Klasifikasi fitur: README vs nyata

Legenda: **Nyata** = UI → lib → Supabase/Edge Function yang ada dan memanggil API asli ·
**Sebagian** = campuran nyata + simulasi · **UI saja** = tampilan tanpa backend ·
**Dummy** = data/metrik palsu disajikan sebagai nyata · **Rusak** = panggilan ke
tabel/kolom/fungsi yang tidak ada · **Belum ada**.

| Area (janji README) | Status | Bukti ringkas |
|---|---|---|
| Auth (Supabase Auth) | Nyata | `lib/auth-context.tsx:45-53` signInWithPassword/signUp asli. Guard hanya client (`app/dashboard/layout.tsx:18-32`), tanpa `middleware.ts`; sign-up tanpa `emailRedirectTo`; tidak ada forgot password / OAuth login |
| Dashboard (analytics YouTube real-time, workspace summary, AI usage, traffic/retention) | Sebagian | `app/dashboard/page.tsx` pakai `useYouTubeData` + `useDashboardSummary` (data Supabase nyata bila channel tersambung & ter-sync). "Real-time" sebenarnya data hasil sync; AI usage/storage perlu dicek sumbernya |
| AI Studio (chat, script, storyboard, hook, CTA, rewrite, translate) | **Antrean pribadi (16 Des 2026)** | Permintaan masuk tabel `ai_studio_jobs` (migrasi `20261216092000`) dan dikerjakan Muse secara pribadi via `scripts/ai-studio-jobs.mjs`; UI menampilkan status jujur "menunggu dikerjakan Muse" + hasil saat done. Bukan AI provider; siap diganti Composio Platform saat launching. Simulasi chat/streaming palsu dihapus. `/dashboard/ai-chat` redirect ke `ai-studio?mode=chat` |
| Video Studio — editor/scene editor | Sebagian/UI | Halaman ada, sebagian CRUD `video_projects`/`video_clips`; bukan timeline editor penuh seperti janji README. Import Google Drive/Dropbox/Screen Recording = toast "Coming soon" (`video-studio/page.tsx:1075-1099`) |
| Video Studio — AI Clipper | **Dummy metrik** | Clip duration, viral score, CTR, retention, SEO score, faceTracking/autoZoom dari `Math.random()` (`clipper/page.tsx:371-520`) disajikan sebagai analisis AI |
| Video Studio — Analyzer / Hook Analyzer | Sebagian/dummy | Speaking speed acak (`analyzer/page.tsx:318`), stage durasi acak; sebagian analisis heuristik lokal |
| Video Studio — Subtitles | Sebagian | `video-tools` action `subtitles` ada di Edge Function; kualitas/akurasi belum terverifikasi |
| Video Studio — Voice Over | **Dummy** | `video-tools` action `voiceover` mengembalikan nada sine-wave placeholder sebagai WAV base64, bukan TTS |
| Video Studio — B-Roll / Music Library | UI/sebagian | Halaman ada; tidak ada integrasi library stok nyata yang terverifikasi |
| Video Studio — Viral Finder / Trending | Nyata (kode) | `youtube-trending` memanggil YouTube Data API asli; tapi upsert cache `view_velocity` rusak (kolom tak ada, lihat P0-5) dan frontend insert cache ditolak RLS |
| Thumbnail Studio — AI Generator | **Dummy/sebagian** | `thumbnail-tools` mengembalikan foto stok Pexels hardcoded (`index.ts:154-161`), bukan generate AI. Insert `ai_prompts` rusak (skema duplikat) |
| Thumbnail Studio — Editor/Brand Kit/Asset Library/Templates/A-B | Sebagian | CRUD Supabase nyata di sebagian halaman; preview template dipilih `Math.random()` dari daftar tetap; bucket `thumbnails` yang dipakai `lib/video-tools.ts:139` tidak ada migrasinya |
| SEO Studio — Title/Description/Tags/Hashtag/Chapters | Sebagian (template) | `seo-tools` Edge Function nyata tapi isinya variasi template string (`generateTitleVariations`, `generateTagVariations`), bukan AI. Beberapa halaman fetch langsung ke fungsi itu |
| SEO Studio — Keyword Research | Nyata (kode) | `youtube-keywords` memanggil YouTube API; tapi "save keyword" rusak: tabel `seo_saved_keywords` tidak ada migrasi |
| SEO Studio — simpan deskripsi | **Rusak** | `descriptions/page.tsx:200` insert ke `seo_saved_content` yang tidak ada di migrasi |
| SEO Studio — Analytics | Sebagian | Halaman ada; sumber data perlu verifikasi live |
| Content Management (calendar, draft/scheduled/published/archived, categories, tags, playlists, trash) | Nyata (CRUD) | `lib/content.ts` 26 query Supabase; 10 halaman content. Playlists = playlist internal, bukan manajemen playlist YouTube seperti janji README |
| Calendar / Projects / Tasks | Nyata (CRUD) | Query Supabase langsung di halaman; tabel `calendar_events`, `projects`, `tasks` ada |
| Publishing (upload ke YouTube, download) | Nyata (kode), belum bisa jalan | `youtube-publish`/`youtube-download` memanggil Google API asli, tapi scope OAuth belum ada `youtube.upload` sehingga publish ditolak Google; keamanan lihat P0-1 |
| Analytics (overview, revenue, audience, retention) | Sebagian | Overview pakai `useYouTubeData`; revenue/audience/retention bergantung data `youtube_analytics_daily` hasil sync + Analytics API. Belum terverifikasi live; "revenue" butuh scope monetisasi yang tidak diminta OAuth |
| Research (competitors, keywords, viral score) | Nyata (kode) sebagian | `lib/youtube-research.ts` → `youtube-competitor`/`youtube-keywords` API asli; viral score heuristik lokal |
| Automation — Workflow Builder | **Dummy eksekusi** | CRUD workflow nyata (`lib/automation.ts` 53 query), tapi "Run" hanya `setTimeout` 2–3 detik lalu semua node "success" dengan durasi `Math.random()` (`automation/page.tsx:852-866`) lalu disimpan sebagai execution nyata. Bukan drag-and-drop engine 23+ node seperti README; `workflow_nodes`/`workflow_edges` tak pernah dipakai kode |
| Automation — AI Agents | UI/sebagian | Tabel `ai_agents`/`agent_runs` ada; tidak ada eksekusi agent nyata (AI backend stub) |
| Automation — Scheduled Jobs | UI/sebagian | Tabel `scheduled_jobs` ada; tidak ada cron runner yang menjalankan job |
| Automation — Integrations Center | Sebagian | Tab YouTube nyata (OAuth/sync/disconnect, baru diperbaiki sesi sebelumnya); 8 tab lain UI framework badge "Backend belum ada" — jujur, tapi janji README (Google, AI Providers, Social, n8n/Zapier, Discord/Telegram, Developer API) belum ada |
| Automation — Webhooks | Sebagian | CRUD + generate secret nyata; tidak ada pengiriman webhook keluar yang terverifikasi. Secret terbaca frontend via `select('*')` |
| Automation — API / health | **Dummy** | Health status `Math.random() > 0.25 ? 'healthy' : 'degraded'` (`automation/api/page.tsx:471`) |
| Automation — Activity Logs | Sebagian | Tabel `activity_logs`/`audit_logs` ada; cakupan pencatatan belum terverifikasi |
| Assets / Brand | Sebagian/rusak | CRUD `assets` nyata, tapi bucket `assets` yang dipakai upload (`assets/page.tsx:74`) tidak dibuat migrasi (yang ada `creatoros-assets`) |
| Settings — profil/avatar | Rusak sebagian | Upload avatar ke bucket `avatars` (`settings/page.tsx:308`) yang tidak ada migrasinya |
| Settings — API Keys | Sebagian | Generate + simpan hash SHA-256 + prefix sudah benar (`lib/automation.ts:781-801`); tapi tidak ada Developer API (REST/GraphQL) yang memvalidasi key itu. Halaman settings lain generate key pakai `Math.random()` (`settings/page.tsx:219`) — entropi lemah |
| Settings — Team | UI/sebagian | `team_members` owner-only di RLS, jadi tidak benar-benar berbagi workspace antar-user |
| Settings — Storage | Sebagian | Monitoring dari tabel/bucket; akurasi belum terverifikasi |
| Help | Nyata (dokumentasi) | Teks FAQ statis, memang bukan data |
| Landing page | Nyata (marketing) | Preview dashboard mock memang disengaja (`components/landing/landing-hero.tsx:85`) |

## Temuan keamanan & database (ringkas)

Yang sudah benar: 50 tabel semuanya RLS aktif dengan pola per-user
(`auth.uid() = user_id`), tidak ada policy anon/public di tabel, tidak ada secret
ter-hardcode (grep pola JWT/`sk-`/`AIza`/`GOCSPX-`/private key bersih), service-role
hanya di 7 Edge Function, `.env.local` ter-gitignore dan tidak ter-track, `api_keys`
hanya menyimpan hash.

Yang bermasalah dirinci di daftar prioritas di bawah.

---

## Daftar perbaikan terprioritas

Estimasi usaha kasar untuk satu developer yang sudah kenal kode ini.

### P0 — menghalangi pakai / berbahaya

1. **Edge Functions service-role percaya identitas dari body (IDOR/impersonasi).**
   `youtube-publish/index.ts:337-373` (cukup `draftId` orang lain → upload ke channel
   korban), `youtube-download/index.ts:96-113`, `youtube-sync/index.ts:490-495`
   (`userId` dari payload), `youtube-oauth/index.ts:83-86,146` (token bisa ditempel ke
   akun lain), `youtube-trending/index.ts:215-225`. Anon key publik lolos `verify_jwt`
   platform, jadi itu tidak menolong. Perbaikan: ambil user dari `auth.getUser()` header
   Authorization (pola benar sudah ada di `video-upload`, `seo-tools`,
   `thumbnail-tools`, `video-tools`), cek kepemilikan draft, jangan terima `userId`
   dari body. **Usaha: 0,5–1 hari.**
2. **`youtube-analytics` men-decode JWT tanpa verifikasi tanda tangan**
   (`index.ts:191-215`, hanya `atob()` ambil `sub`). Aman hanya jika `verify_jwt=true`;
   tidak ada `supabase/config.toml` di repo untuk memastikannya. Ganti `auth.getUser()`
   dan commit `config.toml` dengan `verify_jwt` eksplisit per function. **Usaha: 1–2 jam.**
3. **Token OAuth YouTube plaintext dan terbaca frontend.**
   `access_token`/`refresh_token` kolom text biasa
   (`20260716035413...sql:81-82`; komentar "encrypted at app level" tidak terbukti di
   kode), policy SELECT memberi pemilik semua kolom. Pola sama:
   `api_integrations.credentials`, `webhooks.secret` via `select('*')`
   (`lib/automation.ts:530,621`). Perbaikan: cabut SELECT kolom token dari role
   `authenticated` (view/column privileges/tabel terpisah), enkripsi at-rest.
   Sekalian tambah scope `youtube.upload` (+ reconnect) agar publish bisa jalan, dan
   ganti redirect URI default yang masih domain bolt.host lama
   (`youtube-oauth/index.ts`). **Usaha: 0,5 hari.**
4. **Migrasi gagal di database kosong.**
   `20260716045646...sql:6-8` me-REVOKE `public.rls_auto_enable()` yang tidak pernah
   dibuat migrasi mana pun → `supabase migration up` berhenti di file kedua di project
   baru. Bungkus `IF EXISTS` atau buat fungsinya. **Usaha: <1 jam + uji replay.**
5. **Migrasi duplikat, skema kedua diam-diam terabaikan** (semua `IF NOT EXISTS`):
   `ai_prompts` (insert Thumbnail Studio `prompt`/`result_url` ditolak; query sidebar
   `.eq('builtin', false)` padahal kolom `is_builtin`), `workflows`,
   `workflow_versions`, `trending_videos_cache` (upsert `view_velocity` gagal).
   Satukan skema, tulis migrasi koreksi untuk DB live. **Usaha: 0,5–1 hari.**
6. **Tabel & bucket dipakai kode tapi tidak ada migrasinya.**
   Tabel `seo_saved_content`, `seo_saved_keywords`; bucket `assets`, `avatars`,
   `thumbnails` (migrasi hanya membuat `creatoros-assets`, `clips`, `videos`).
   Fitur save SEO, upload aset/avatar/thumbnail gagal di project hasil migrasi.
   Tambah migrasi atau arahkan kode ke bucket yang ada. **Usaha: 2–4 jam.**
7. **AI Studio/AI Chat tidak berfungsi sama sekali.** *(Ditangani 16 Des 2026
   sebagai antrean pribadi: lihat Status perbaikan di bawah. Provider AI untuk
   launching/jualan tetap keputusan nanti, jalur Composio Platform.)*
   `supabase/functions/ai-studio/index.ts` stub 501 untuk 6 action; tidak ada provider
   AI terhubung. Ini fitur inti janji README. Putuskan provider (Gemini/OpenAI/dll),
   implementasikan + secrets + rate limit, atau turunkan janji UI/README.
   **Usaha: 1–3 hari tergantung provider & kuota.**

### P1 — fitur belum sesuai janji

8. **Metrik palsu disajikan sebagai analisis AI:** viral score/CTR/retention/SEO score
   clipper (`clipper/page.tsx:371-520`), speaking speed analyzer, health status
   automation API, preview template acak. Ganti dengan perhitungan nyata atau label
   jujur "estimasi/simulasi". **Usaha: 0,5–2 hari.**
9. **Eksekusi workflow & scheduled jobs pura-pura:** Run = delay + semua node sukses
   acak, disimpan sebagai execution; tidak ada cron runner. Implementasikan executor
   minimal (node nyata satu per satu) atau tandai sebagai simulasi. **Usaha: 2–5 hari.**
10. **Voiceover placeholder sine-wave** (`video-tools`) dan **thumbnail "AI" = foto
    stok Pexels hardcoded** (`thumbnail-tools:154-161`), **SEO generator = template
    string** (`seo-tools`). Sambungkan provider nyata (TTS, image gen, LLM) atau
    relabel jujur. **Usaha: 1–3 hari per fitur.**
11. **Integrations selain YouTube belum ada** (Google Drive/Calendar, AI providers,
    TikTok/IG/FB/X, n8n/Make/Zapier, Discord/Telegram/Slack, Developer API
    REST/GraphQL) padahal README mencantumkannya sebagai fitur. UI saat ini sudah
    jujur (badge backend belum ada); README yang perlu diturunkan atau backend dibangun
    bertahap. **Usaha: per integrasi 0,5–3 hari.**
12. **Storage bucket publik + policy anon bisa listing.**
    `creatoros-assets` & `clips` public; policy `read_public_creatoros_assets`
    (`20260720023724...sql:56-60`) mengizinkan anon me-list isi bucket, berlawanan
    dengan komentarnya. Hapus policy, pertimbangkan private + signed URL.
    **Usaha: 2–4 jam.**
13. **CORS `*` di 13 Edge Function; beberapa tanpa auth** (`youtube-competitor`,
    `youtube-keywords`, `youtube-trending` fallback `YOUTUBE_API_KEY` server tanpa
    auth user → kuota bisa dibakar orang). Tambah auth + batasi origin.
    **Usaha: 0,5 hari.**
14. **Auth belum lengkap:** guard hanya client (tanpa middleware), sign-up tanpa
    `emailRedirectTo` (user terpental bila konfirmasi email aktif), password min 6,
    tidak ada forgot/reset password. **Usaha: 0,5 hari.**
15. **Team tidak berbagi data** (RLS `team_members` owner-only) dan **API key tidak
    bisa dipakai** (tidak ada API yang memvalidasinya); generate key di
    `settings/page.tsx:219` pakai `Math.random()`. **Usaha: 1–3 hari.**
16. **Playlists content ≠ playlist YouTube**, **revenue analytics** butuh scope yang
    tidak diminta, **"real-time" dashboard** sebenarnya data sync. Selaraskan janji
    atau implementasikan. **Usaha: bervariasi.**
17. **Env & dokumentasi tidak sinkron:** README mencantumkan
    `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `OPENAI_API_KEY`, `GEMINI_API_KEY`,
    `ELEVENLABS_API_KEY` yang tidak dipakai kode, dan tidak menyebut secret Edge
    Function (`YOUTUBE_CLIENT_ID/SECRET`, `YOUTUBE_REDIRECT_URI`, `YOUTUBE_API_KEY`);
    `.env.example` belum ter-commit sehingga instruksi README gagal di clone segar,
    dan belum menyebut `YOUTUBE_API_KEY`. **Usaha: 1–2 jam.**
18. **Insert cache trending dari frontend ditolak RLS** (`trending_videos_cache` tanpa
    policy INSERT/UPDATE; `trending/page.tsx:386`). Pindahkan tulis ke Edge Function.
    **Usaha: 1–2 jam.**
19. **README mengklaim Next.js 14** padahal `package.json` Next 13.5.1 + React 18.2;
    struktur folder `config/` di README tidak ada. Upgrade atau koreksi README.
    **Usaha: koreksi 15 menit; upgrade 0,5–2 hari.**
20. **Import cloud "Coming soon"** (Drive/Dropbox/screen recording) di Video Studio.
    **Usaha: per sumber 0,5–2 hari.**
21. **Tabel tak terpakai** `workflow_nodes`, `workflow_edges`, `youtube_analytics`
    (digantikan `youtube_analytics_daily`) — hapus atau pakai, agar skema tidak
    membingungkan. **Usaha: 1–2 jam.**

### P2 — poles

22. 57 warning lint `<img>` → `next/image` bertahap. **Usaha: 0,5 hari.**
23. `metadata.metadataBase` belum diset; OG image salah di produksi. **Usaha: <1 jam.**
24. `lint_output.txt` (298 baris output error Windows) ter-commit di root repo; hapus +
    gitignore. File migrasi bernama ganda (`..._table.sql.sql`, prefix dobel) dan
    `20260719150915` yang isinya 100% komentar — rapikan. **Usaha: <1 jam.**
25. `console.*` 25 di frontend, 94 di Edge Functions (mencatat userId/channel ID,
    prefix client ID, panjang secret). Kurangi untuk produksi. **Usaha: 2–4 jam.**
26. Tidak ada security headers (CSP dll) di `next.config.js`/`netlify.toml`.
    **Usaha: 1–2 jam.**
27. Fungsi trigger `set_updated_at_uploaded_videos` belum `search_path` tetap;
    `content_activities`/`workflow_edges` tanpa policy UPDATE (cek disengaja atau
    tidak). **Usaha: <1 jam.**
28. Satu `dangerouslySetInnerHTML` (`studio-right-sidebar.tsx:498`) hanya teks statis
    — risiko rendah, catat saja.
29. Semua halaman statis, bundle per halaman 180–220 kB First Load; pertimbangkan
    code-splitting halaman studio besar. **Usaha: 0,5–1 hari.**

## Rekomendasi urutan perbaikan

1. **Tutup lubang keamanan dulu** (P0-1, P0-2, P0-3, P1-12, P1-13) sebelum deploy
   publik / connect channel asli. Ini yang bisa merugikan Rio dan user lain.
2. **Bereskan database** (P0-4, P0-5, P0-6, P1-18): replay migrasi dari kosong harus
   berhasil, lalu uji di project Supabase Rio.
3. **Deploy Edge Functions + secrets, uji YouTube end-to-end** untuk channel Pridev
   (connect → sync → analytics → publish dengan scope upload). Ini jalur nilai
   tercepat karena kodenya sudah nyata.
4. **Putuskan AI provider dan hidupkan `ai-studio`** (P0-7), lalu ganti generator
   template/placeholder (P1-10) memakai provider yang sama.
5. **Jujurkan metrik simulasi** (P1-8, P1-9): label estimasi atau hitung nyata,
   supaya Rio tidak mengambil keputusan konten dari angka acak.
6. **Selaraskan README/env** (P1-11, P1-17, P1-19) dan poles P2 sambil jalan.

## Addendum — temuan rinci klasifikasi fitur

Bagian ini melengkapi tabel di atas dengan bukti file yang lebih spesifik.

### Dummy/simulasi disajikan sebagai nyata
- **AI Chat adalah template simulasi**: `generateSimulatedResponse()`
  (`app/dashboard/ai-studio/page.tsx:578-589`) + streaming pura-pura `setInterval`
  (`:151`), lalu disimpan ke DB seolah jawaban AI. Daftar model GPT-4o/Gemini/
  StoryShort/HeyGen hardcoded (`lib/ai-studio-models.ts:14-56`); pilihan model dan
  temperature tidak dikirim ke mana pun. Generate/Continue non-chat hanya `setTimeout`.
  AI Copilot global: textarea + Send tanpa handler
  (`components/dashboard/ai-copilot.tsx:52-63`). Route `ai-chat` dan
  `ai-studio/{script,hooks,cta,rewrite,storyboard,translate}` hanya redirect 5 baris.
- **Eksekusi automation semuanya simulasi yang menulis sukses ke DB**: Run workflow
  (delay + node sukses acak), AI Agent run (progress +10 sampai 100), Scheduled Jobs
  Run Now (selesai 2 detik, tidak ada cron), Test webhook (tidak mengirim HTTP,
  langsung `last_status: success, 200`), Test connection (health `Math.random()`).
  Katalog 23 node hanya label + form config, tidak ada executor per node.
- **Thumbnail "AI"** = 4 foto stok Pexels tetap + skor CTR/visual/SEO dari hash judul;
  analyze/A-B test CTR dan face/eye detection dari hash URL, gambar tidak pernah
  dilihat (`supabase/functions/thumbnail-tools:153-293`). AI Prompts memakai satu foto
  placeholder yang sama untuk semua prompt.
- **Voiceover** = WAV nada sine 440Hz; **subtitle** = 8 kalimat template generik;
  voice clone simulasi 2 detik lalu toast sukses.
- **Analisis video/hook/scene/clipper**: emosi, objek, retention, CTR, fitur AI dari
  `Math.random`/heuristik judul, sebagian disimpan ke `video_analyses`/`hook_analyses`
  sebagai hasil analisis. Export clipper tidak memotong video; yang diupload file
  sumber utuh.
- **Revenue** = estimasi RPM karangan $3/1k views (padahal sync mengambil
  `estimatedRevenue` asli tapi tidak ditampilkan); **Retention** = kurva sintetis
  `exp(-kt)`; label "CTR" top-videos sebenarnya like/view. Demografi umur/gender
  tidak ada di UI meski action `demographics` ada di Edge Function.
- **Toast sukses tanpa kerja**: upload/fetch/export Video Studio & Scene Editor,
  publish di New Video Wizard (`components/dashboard/new-video-wizard.tsx:1760-1768`),
  "Invitation sent" team tanpa email terkirim dan tanpa mekanisme accept/akses
  workspace, rekomendasi AI B-Roll/Music hardcoded, billing angka hardcoded +
  tombol Upgrade mati, tab Settings Workspace/Models/Notifications tanpa persistensi.
- **Tombol mati**: AI Copilot send, panel AI Studio (copy/regenerate/continue/
  attach/mic/save), dashboard Last-30-days/Quick-Generate, publishing
  Generate-AI-Thumbnail/end-screen, topbar bell/copilot, avatar topbar foto Pexels
  hardcoded.
- Skor turunan Research (search volume, difficulty, trend/virality) adalah rumus
  lokal dari data YouTube asli — wajar sebagai estimasi, tapi UI tidak melabelinya.

### Rusak (pasti gagal saat dipakai)
- **SEO Descriptions/Hashtags/Chapters rusak total**: memanggil action
  `description`/`hashtags`/`chapters` yang tidak ada di `seo-tools` (hanya
  `generate-titles`/`generate-tags`) → selalu 400 Unknown action. SEO Analytics query
  kolom `created_at` yang tidak ada di `seo_analytics_cache` (adanya `cached_at`) dan
  tidak ada kode yang menulis tabel itu.
- **`youtube-download` rusak**: fetch halaman watch lalu menyimpan HTML sebagai
  `.mp4` ke Storage, sehingga alur download→publish menghasilkan file korup.
- **Upload aset rusak berlapis**: bucket `assets`/`thumbnails`/`avatars` tidak dibuat
  migrasi, ditambah insert kolom `size`/`metadata`/`tags` yang tidak ada di tabel
  `assets` (editor thumbnail, asset-library, B-Roll/Music). Preview editor yang
  disimpan hanya background kosong tanpa layer; layer gambar tidak ikut terexport.
  Jalur brand kit yang benar memakai bucket `creatoros-assets`.
- **API key versi tab Settings** memakai `Math.random()` dan `key_hash: btoa(rawKey)`
  — bukan hash, bisa dibalik (`app/dashboard/settings/page.tsx:219-223`). Halaman API
  Keys khusus sudah benar (SHA-256).
- **Publish/schedule di Content** hanya mengubah status DB lokal, tidak menerbitkan
  ke YouTube; `publishing/schedule` hanya daftar baca-saja.
- Fallback diam-diam: `lib/supabase-client.ts` placeholder bila env kosong sehingga
  aplikasi tampak jalan tapi semua query gagal; beberapa load menelan error.

### Belum ada sama sekali vs README
Semua provider AI, editor video timeline/render, transkripsi, TTS, stock B-roll/music
library (yang ada hanya aset upload sendiri), A/B testing thumbnail sungguhan,
scheduler/cron, executor workflow/agent, pengiriman webhook, integrasi
sosial/automation/notifikasi selain YouTube, Google Drive/Calendar, REST/GraphQL
Developer API (`app/api/` tidak ada), billing, Google login, reset password.

---

## Status perbaikan P0 — 16 Desember 2026

- ✅ **P0-1 selesai (kode):** semua Edge Function service-role memverifikasi JWT via
  `auth.getUser()`, userId hanya dari token, ownership draft dicek; body tidak lagi
  jadi sumber identitas. Frontend mengirim session access token. Perlu deploy ulang.
- ✅ **P0-2 selesai (kode):** decode JWT manual di `youtube-analytics` dihapus;
  `supabase/config.toml` baru dengan `verify_jwt=true` untuk 13 function.
- ✅ **P0-3 sebagian besar selesai:** scope `youtube.upload` ditambah (user lama wajib
  reconnect), redirect URI env-driven tanpa fallback bolt.host, migrasi column
  privileges membuat token hanya terbaca service-role. **Sisa:** enkripsi token
  at-rest; `api_integrations.credentials`/`webhooks.secret` masih terbaca pemilik
  sampai frontend diganti explicit column list.
- ✅ **P0-4 selesai:** migrasi REVOKE dibuat aman bila fungsi tak ada; replay 23/23
  migrasi dari kosong sukses di Postgres lokal tertanam (stub auth/storage ala
  Supabase, bukan Supabase asli).
- ✅ **P0-5 selesai:** skema duplikat ai_prompts/workflows/workflow_versions/
  trending_videos_cache disatukan via migrasi koreksi idempoten.
- ✅ **P0-6 selesai:** tabel seo_saved_content/seo_saved_keywords, bucket
  assets/avatars/thumbnails, dan kolom assets size/metadata/tags ditambah migrasi.
- ✅ **youtube-download korup dihentikan:** kini 501 jujur "belum didukung" setelah
  auth+ownership, tidak menyimpan HTML sebagai .mp4. File korup lama di Storage
  perlu dibersihkan manual.
- ✅ **P0-7 ditangani sebagai antrean pribadi (16 Des 2026):** Rio memutuskan
  CreatorOS untuk pribadi dulu, Muse yang menjalankan AI Studio, launching/
  jualan nanti. Migrasi `20261216092000_ai_studio_jobs_queue.sql` membuat tabel
  `ai_studio_jobs` (kind chat/script/storyboard/hook/cta/rewrite/translate,
  status pending/in_progress/done/failed, RLS per-user, indeks status+created_at).
  UI AI Studio/AI Chat tidak lagi simulasi: kirim permintaan = job pending,
  status jujur "menunggu dikerjakan Muse", daftar pekerjaan + hasil/error
  ditampilkan; pilihan model dilabeli preferensi, bukan yang menjalankan.
  `scripts/ai-studio-jobs.mjs` (+ README) adalah jalur Muse memproses antrean
  (list/claim/complete/fail, service-role dari env). Edge Function `ai-studio`
  tidak lagi stub 501: wajib JWT, memasukkan job ke antrean, balas 202 jujur.
  Belum di-deploy/dijalankan di Supabase live: Rio perlu menjalankan migrasi
  baru dan menyediakan service-role key lewat jalur aman saat Muse memproses.
  Provider AI/Composio Platform untuk launching tetap pekerjaan nanti.
- Verifikasi: typecheck bersih, lint hanya warning `<img>` lama, build sukses,
  smoke-test route utama 200. Belum di-deploy ke Supabase live; database live Rio
  belum diubah.

## Status perbaikan P1 — 16 Desember 2026

Prinsip: fitur jujur. Yang bisa nyata dibuat nyata; yang belum bisa dilabeli
"belum tersedia / dikerjakan Muse via antrean AI Studio". Tidak ada simulasi
pengganti. Belum commit/push; Supabase live belum disentuh — migrasi baru dan
redeploy Edge Function masih langkah manual Rio.

- ✅ **P1-8 metrik palsu selesai:** clipper/analyzer/hook-analyzer hanya metadata
  nyata atau antrean Muse (skor viral/CTR/retention/emosi/speaking-speed acak
  dihapus, tidak lagi disimpan ke DB); health automation tidak lagi `Math.random`;
  preview template tidak lagi foto stok acak; revenue memakai `estimatedRevenue`
  asli sync (nol = "belum tersedia", bukan RPM karangan), kurva retention sintetis
  dihapus, "CTR" like/view diganti nama Like Rate, skor Research dilabeli estimasi
  heuristik lokal dari data YouTube asli.
- ✅ **P1-9 eksekusi pura-pura selesai (jujur, executor belum dibangun):** Run
  workflow/agent/scheduled-jobs dinonaktifkan berlabel "executor/cron belum
  tersedia", tidak ada lagi execution sukses palsu ditulis ke DB; riwayat lama
  dilabeli mungkin simulasi. Test webhook kini POST sungguhan dari browser
  (timeout 10 dtk, status asli dicatat; terbatas CORS). Pengiriman event otomatis
  menunggu executor.
- ✅ **P1-10 placeholder selesai (jujur):** voiceover sine/subtitle template/voice
  clone dan thumbnail "AI" foto stok + skor hash dihapus; `video-tools` dan
  `thumbnail-tools` membalas 501 jujur, UI mengantrekan ke Muse. SEO generator
  dilabeli template lokal bukan AI. Provider TTS/transkripsi/image-gen = keputusan
  launching nanti.
- ✅ **SEO rusak diperbaiki:** action `description`/`hashtags`/`chapters` kini ada
  di `seo-tools` (template lokal berlabel; chapters hanya dari timestamp nyata
  deskripsi video, tidak mengarang waktu; metrik hashtag karangan dihapus). SEO
  Analytics query `cached_at` + empty-state jujur (belum ada penulis cache).
- ✅ **Settings API key diperbaiki:** `crypto.getRandomValues` + hash SHA-256
  (bukan `Math.random`/`btoa`); dilabeli Developer API belum ada, key belum bisa
  dipakai. Billing/Upgrade dan tab tanpa persistensi dilabeli/dinonaktifkan.
- ✅ **Publish/schedule Content jujur:** status internal CreatorOS, bukan terbit ke
  YouTube; publishing/schedule read-only berlabel. Publishing nyata diperbaiki:
  draft disimpan sebelum publish, jadwal memaksa private + validasi waktu.
- ✅ **Kolom sensitif ditutup (kode + migrasi, belum diterapkan):** frontend explicit
  column list tanpa `api_integrations.credentials`/`webhooks.secret`/`api_keys.key_hash`;
  migrasi `20261216100000` mencabut SELECT kolom itu dari authenticated/anon
  (write-only, service-role full). Urutan aman: deploy frontend dulu, baru migrasi.
- ✅ **P1-12 storage:** migrasi `20261216101000` mencabut policy anon listing
  `creatoros-assets`/`clips`, SELECT authenticated owner-only. Bucket tetap publik
  agar URL tersimpan tidak patah — private + signed URL menunggu keputusan.
- ✅ **P1-13 CORS:** helper `_shared/cors.ts` di 13 Edge Function membaca secret
  `ALLOWED_ORIGINS`; belum diset = fallback `*` terdokumentasi, wajib diset sebelum
  launching. Auth JWT P0 terverifikasi di semua function.
- ✅ **P1-14 auth sebagian besar:** forgot/reset password nyata, `emailRedirectTo`,
  min password 8, konfirmasi email jujur. Middleware guard menunggu migrasi sesi
  cookie (`@supabase/ssr`); guard client tetap.
- ✅ **P1-11/15/16/17/19 README & env diselaraskan:** Next 13.5.1, integrasi selain
  YouTube belum ada, playlist internal, revenue butuh scope monetisasi, dashboard
  data sync bukan real-time, Team belum berbagi, API key belum ada API-nya, env
  tak terpakai dihapus, `YOUTUBE_API_KEY` + `ALLOWED_ORIGINS` didokumentasikan.
- ✅ **P1-18 trending cache:** upsert dipindah server-side ke `youtube-trending`
  (service-role setelah auth); frontend hanya membaca.
- ⏳ **P1-20 import cloud** tetap "Coming soon" jujur, menunggu keputusan pembangunan.
- ⏳ **P1-21 tabel tak terpakai** (`workflow_nodes`, `workflow_edges`,
  `youtube_analytics`) terverifikasi tidak dipakai kode, sengaja tidak di-drop
  sebelum cek isi data live.
- ✅ **Tombol mati/toast palsu dibersihkan** di area yang diaudit: AI Copilot kini
  mengantrekan chat ke Muse, bell/avatar/billing/upgrade/team-invite jujur,
  wizard menyimpan draft (tidak klaim publish), thumbnail wizard mengantrekan
  konsep ke Muse.
- Verifikasi: typecheck bersih, lint 52 warning `<img>` lama 0 error, build sukses,
  smoke-test 20 route utama 200, grep `Math.random` sisa hanya ID/nama file/boundary
  dan komentar penjelasan, replay migrasi dari kosong 26/26 di Postgres tertanam
  (PGlite + stub Supabase) dan 2 migrasi P1 baru idempoten. Batas: bukan Supabase
  asli; perilaku setelah login dan Edge Function live belum terverifikasi.

### Menunggu keputusan Rio
1. Executor workflow/agent/cron + pengiriman webhook server-side: bangun sekarang
   atau tetap rancangan selama pribadi?
2. Provider nyata TTS/transkripsi/generate gambar/analisis video/render-export,
   dan import cloud Drive/Dropbox: nanti saat launching (Composio Platform) atau
   lebih awal berbayar?
3. Bucket private + signed URL; middleware sesi cookie; drop 3 tabel tak terpakai;
   cleanup data karangan lama di DB (execution/analisis/skor simulasi).
4. SEO Analytics: bangun penulis cache atau hapus halaman. Developer API: bangun
   atau hapus pembuatan key. Kind antrean khusus thumbnail/voiceover/dll vs pola
   `kind:'chat'` + `params.feature` saat ini.
5. Revenue: reconnect dengan scope monetisasi bila `estimatedRevenue` tetap 0.

## Status perbaikan P2 — 16 Desember 2026

Prinsip sama: nyata atau jujur, tanpa simulasi baru. Belum commit/push;
Supabase live belum disentuh — migrasi P2 baru dan redeploy masih langkah
manual Rio bersama migrasi P0/antrean/P1 sebelumnya.

- ✅ **P2-22 warning `<img>` selesai:** 76 pemakaian `<img>` di 37 file diganti
  komponen `components/ui/remote-image.tsx` (pembungkus `next/image`):
  src null/kosong dari database dirender placeholder seukuran className
  (next/image langsung akan melempar error), width/height default hanya
  petunjuk aspect-ratio dan ukuran tampil tetap dari className pemanggil
  (semua pemakaian memang punya kelas w/h/aspect eksplisit).
  `images.unoptimized` tetap aktif karena sumber remote dinamis;
  mengaktifkan optimasi perlu `remotePatterns` per host + keputusan
  biaya/bandwidth. Bonus: 4 error lint lama `react/no-unescaped-entities`
  (revenue, automation/api) dan 44 tombol ikon tanpa label kini ber-
  `aria-label` Bahasa Indonesia. Hasil: `npm run lint` **0 warning,
  0 error** (sebelumnya 52 warning `<img>` + 4 error), eslint langsung ke
  app/components/lib/hooks juga bersih.
- ✅ **P2-23 metadataBase selesai:** `app/layout.tsx` membaca
  `NEXT_PUBLIC_SITE_URL` (didokumentasikan di `.env.example`), fallback
  `http://localhost:3000` untuk lokal; judul/deskripsi OG/Twitter
  diselaraskan jujur (bukan "all powered by AI"), `lang="id"`.
  Rio wajib mengisi domain final saat deploy agar OG URL benar.
- ✅ **P2-24 kebersihan repo sebagian besar:** `lint_output.txt` dihapus +
  masuk `.gitignore`. Nama migrasi lama (prefix/akhiran ganda, satu file
  100% komentar) **sengaja tidak di-rename/dihapus**: Supabase mencatat
  versi terterap dari nama file, rename mengacaukan riwayat migrasi live.
  Alasannya didokumentasikan di `supabase/migrations/README.md`.
- ✅ **P2-25 console selesai:** 45 `console.log` info/diagnostik dihapus dari
  frontend (hooks) dan Edge Functions, termasuk log prefix client ID,
  panjang client secret/refresh token, channel ID, dan storage path;
  sisa `console.error`/`console.warn` operasional dipertahankan tanpa
  potongan kredensial. `console.log` kini 0 di app/components/lib/hooks/
  supabase/functions.
- ✅ **P2-26 security headers selesai:** CSP, `X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, dan `Permissions-Policy`
  di `next.config.js` dan dicerminkan di `netlify.toml` (terverifikasi di
  respons server produksi lokal). CSP masih mengizinkan `https:`/`wss:`
  untuk connect dan `https:` untuk img/media (Supabase + thumbnail remote
  banyak host) serta `'unsafe-inline'` script/style (runtime Next.js);
  persempit ke domain final saat launching.
- ✅ **P2-27 trigger/policy selesai:** migrasi baru idempoten
  `20261216110000_p2_trigger_search_path_policy_notes.sql` memasang
  `search_path = pg_catalog, public` pada
  `set_updated_at_uploaded_videos()` (satu-satunya fungsi trigger yang
  belum) dan mencatat via COMMENT bahwa `content_activities` (log
  append-only, kode hanya insert+select) dan `workflow_edges`
  (delete+insert, menunggu keputusan drop P1-21) sengaja tanpa policy
  UPDATE.
- ✅ **P2-28 dangerouslySetInnerHTML selesai:** saran statis AI Studio kini
  dirender sebagai teks biasa. Satu-satunya yang tersisa adalah
  `components/ui/chart.tsx` (pola shadcn: CSS variabel chart dari config
  kode, bukan input user) — risiko rendah, dipertahankan.
- ⚠️ **P2-29 bundle sebagian:** New Video Wizard (1.936 baris, sebelumnya
  terimpor statis di topbar semua halaman dashboard) kini `next/dynamic`
  ssr:false dan hanya dimuat saat dibuka; `optimizePackageImports`
  lucide-react/recharts/date-fns ditambahkan. Terukur jujur: First Load JS
  praktis tidak berubah (shared 79,8→79,9 kB; /dashboard 313 kB,
  /dashboard/analytics 316 kB — recharts mendominasi halaman analytics).
  Penurunan nyata butuh memecah section chart recharts per halaman atau
  mengganti library chart; itu pekerjaan tersendiri, bukan polesan, dan
  tidak menghalangi pemakaian pribadi.
- Verifikasi: typecheck bersih, lint 0/0, build sukses (warning lama
  `@supabase/realtime-js` critical dependency saja), smoke-test 20 route
  utama 200 + route tak dikenal 404 + security headers hadir, replay
  migrasi dari kosong **27/27** di Postgres tertanam (PGlite + stub
  Supabase) dan migrasi P2 aman dijalankan ulang; `search_path` dan
  COMMENT terkonfirmasi. Batas sama: bukan Supabase asli; perilaku
  setelah login dan Edge Function live belum terverifikasi.

### Kesiapan pakai pribadi setelah deploy manual Rio
Kode siap dipakai pribadi begitu Rio: (1) backup database; (2) deploy
frontend; (3) jalankan migrasi baru P0/antrean/P1/P2 berurutan (frontend
dulu sebelum migrasi kolom sensitif P1); (4) set secrets Edge Function
(`YOUTUBE_CLIENT_ID/SECRET`, `YOUTUBE_REDIRECT_URI` persis Google Cloud
Console, `ALLOWED_ORIGINS`, `NEXT_PUBLIC_SITE_URL` di frontend) dan
redeploy semua Edge Function; (5) reconnect YouTube (scope upload baru)
lalu uji connect → sync → publish Pridev; (6) sediakan service-role key
lewat jalur aman agar Muse memproses antrean AI Studio. Yang tetap
menunggu keputusan Rio tidak berubah dari daftar P1 (executor workflow,
provider berbayar/import cloud, bucket private, middleware cookie, drop
tabel, SEO Analytics/Developer API, scope monetisasi) ditambah optimasi
gambar remote dan pemecahan bundle recharts bila nanti terasa lambat.

- ✅ **Upload + ffmpeg AI Clipper nyata (16 Des 2026):** halaman Clipper
  menerima upload MP4 milik user (pernyataan hak, progress) ke bucket privat
  `videos/<user-id>/`, membuat job `video-clipper` berisi storage path;
  worker `scripts/video-clipper.py` (dijalankan Muse dari antrean) memakai
  ffprobe/ffmpeg: scene cut, loudness per detik, skor sinyal terukur,
  memotong 3 klip vertikal 9:16 ke bucket publik `clips`, menulis
  `video_clips` + hasil job; UI menampilkan player + unduh. Teruji
  end-to-end dengan video orisinal Rio. Worker siap diganti
  provider/Composio Platform saat launching.

## Peta keterhubungan menu (audit menyeluruh 16 Des 2026)

Rio benar: sebelumnya dinyatakan selesai padahal banyak menu belum benar-benar
saling terhubung. Audit per menu + perbaikan dilakukan 16 Des 2026.
Status jujur setelah perbaikan (nyata = jalur kode + data nyata, sebagian =
bekerja tapi terbatas, placeholder = dilabeli belum tersedia, menunggu
keputusan = butuh pilihan Rio/provider):

| Menu | Status | Keterhubungan |
|---|---|---|
| Dashboard | Nyata | YT sync/live, workspace, antrean ai_studio_jobs, upcoming gabungan calendar+content+draft |
| AI Studio/AI Chat | Nyata (antrean Muse) | Hasil per mode, simpan ke Content; model = preferensi |
| Video Editor | Nyata (antrean+ffmpeg) | Library bersama, timeline multi-klip trim/urutan/aspek, export MP4 nyata masuk Exports+library; transisi/efek/analisis belum ada |
| Trending/Viral Finder | Sebagian nyata | Cache trending, kategori numerik, save dedupe ke video_imports |
| Video Analyzer/Hook/Scene | Nyata (antrean+ffmpeg) | Video library bersama, job bawa storage_path |
| AI Clipper | Nyata | Upload chunked, ffmpeg, klip MP4, hasil di halaman |
| Subtitles/Voice Over | Sebagian (antrean) | Pemilih library, job bawa konteks; hasil teks/file dari worker |
| B-Roll/Music | Sebagian | Assets bersama, kategori tertulis, pakai di Clipper/Editor |
| Thumbnail Generator | Sebagian | Job antrean, panel Saved baca assets; simpan otomatis hasil gambar menunggu worker |
| Thumbnail Editor/Brand Kit/Asset Library | Nyata sebagian | Export simpan ke assets/Exports, brand kit apply + default, pakai di editor |
| SEO Studio | Sebagian nyata | Template lokal jujur, hasil -> draft publishing, saved library, keywords kontrak diperbaiki |
| SEO Analytics | Sebagian nyata | Ringkasan metadata youtube_videos; ranking menunggu search terms |
| Content/Calendar/Projects/Tasks | Nyata internal | Content -> Publishing draft, calendar gabungan sumber, tags filter |
| Publishing/Schedule | Nyata | Draft dari content/SEO/upload, guard published, jadwal tampil |
| Analytics | Sebagian nyata | Sync youtube_*, rentang 28 hari jujur, retention berbobot; revenue menunggu scope monetary |
| Automation | Placeholder jujur | CRUD rancangan, belum ada executor/cron (menunggu keputusan) |
| Integrations | Sebagian | YouTube OAuth/sync nyata; lain catatan manual |
| Settings | Sebagian | Profile/API keys persist; workspace/billing/notifications placeholder |
| Research | Sebagian nyata | Data YouTube nyata, label cakupan jujur |

Menunggu keputusan Rio: executor automation, provider berbayar
(TTS/gambar; transkripsi AssemblyAI sudah jalan, render video ffmpeg lokal), scope monetary revenue + reconnect,
Team/Billing/Developer API multi-user, integrasi eksternal berikutnya.

## Sisa menu dikerjakan 16 Des 2026 (Rio: "ya lakukan")

- **Executor Automation nyata**: Run workflow/agent/scheduled job benar-benar
  mengeksekusi langkah yang didukung (AI -> antrean ai_studio_jobs dikerjakan
  Muse, webhook POST nyata via Edge Function automation-webhook dengan HMAC +
  anti-SSRF, delay maks 60 dtk, notify/save = activity log), langkah tak
  didukung gagal jujur. Worker cron `scripts/automation-worker-run.py run`
  jalan di cron antrean 2 menit yang sama. Migration
  20261216140000_automation_executor dijalankan ke live. Uji end-to-end:
  workflow riset -> execution completed dengan hasil AI tersimpan.
- **Thumbnail Generator simpan-otomatis**: worker
  `scripts/thumbnail-worker.py` merender gambar 1280x720 lokal (frame video
  upload / gradien + teks hook, label "Render lokal Muse"), menyimpan ke
  bucket assets + baris assets, tampil di Saved Thumbnails dan Asset Library.
  Uji end-to-end job 7119d3e6 done, gambar HTTP 200.
- **Lapisan provider**: katalog kemampuan TTS/transkripsi/gambar/render
  (`lib/providers.ts`, `docs/providers.md`), status jujur "belum terhubung" di
  UI, migration 20261216130000_provider_capability_config dijalankan ke live.
  Tidak ada langganan/pembayaran. Mesin worker tidak punya TTS/transkripsi
  lokal; antrean Muse pengganti sementara sebatas naskah. Pilihan berbayar
  untuk keputusan Rio ada di docs/providers.md (rekomendasi: AssemblyAI
  transkripsi, ElevenLabs TTS).
- **YouTube scope monetary**: scope yt-analytics-monetary.readonly ditambah,
  youtube-oauth/sync/analytics di-deploy ulang, tombol "Reconnect YouTube
  (izin pendapatan)" di Revenue + Integrations. Koneksi lama utuh sampai
  consent baru berhasil. Menunggu klik consent Rio sendiri; Revenue bisa
  tetap $0 bila channel belum YPP/monetisasi.

## Transkripsi AssemblyAI disiapkan 16 Des 2026 (Rio memilih AssemblyAI)

- **Worker nyata** `scripts/transcription-worker.py`: job
  feature=subtitles/transcription dengan storage_path -> unduh file upload
  Rio (termasuk chunked) -> ekstrak audio mono 16 kHz ffmpeg -> AssemblyAI
  POST /v2/upload + /v2/transcript (speech_models universal-2,
  language_code id bawaan, speaker_labels dari UI) -> poll -> GET srt/vtt
  -> simpan transkrip .txt + .srt + .vtt ke bucket assets
  (<user>/subtitles/<job>.*) + baris assets kategori subtitles -> job done
  dengan result.transcript. Halaman Subtitles menampilkan transkrip +
  tombol Unduh SRT/VTT/TXT; bahasa bawaan Indonesia.
- **Key**: jalur utama koneksi aman Muse `custom.assemblyai`
  (header authorization tanpa Bearer, host api.assemblyai.com saja);
  fallback env/secret `ASSEMBLYAI_API_KEY` untuk worker server-side nanti.
  Key belum terpasang di mana pun (dicek: tidak ada koneksi AssemblyAI,
  secret Supabase tidak memuat ASSEMBLYAI_API_KEY). Tanpa key job gagal
  jujur "API key AssemblyAI belum terpasang" — teruji end-to-end job
  cdc70949 (kamu-bukan-malas.mp4) failed dengan pesan itu, tanpa transkrip
  palsu. Ekstraksi audio teruji lokal (586.228 byte MP3 dari video itu).
- **Rute antrean**: cron cek-antrean 2 menit diperbarui mengarahkan job
  subtitles/transcription ke worker ini. Begitu Rio memasukkan key lewat
  kartu aman, job berikutnya langsung mentranskrip; uji otomatis pertama
  adalah job Subtitles berikutnya (mis. kamu-bukan-malas.mp4 lagi).
- Belum ada langganan/pembayaran; akun AssemblyAI dibuat Rio sendiri
  (kredit gratis awal), key tidak pernah lewat chat.
- **Update hari yang sama**: Rio memasukkan API key lewat secure entry
  (koneksi custom.assemblyai, doc di
  ~/workspace/custom-connectors/custom.assemblyai/CONNECTOR.md), key
  terverifikasi diterima (GET /v2/transcript 200). Uji end-to-end nyata
  job fa01d465 untuk kamu-bukan-malas.mp4: done, transkrip Indonesia
  157 kata akurat, SRT 1.824 byte + VTT + TXT tersimpan di assets kategori
  subtitles dan tampil di halaman Subtitles dengan tombol unduh.

## Unduh & Simpan Video YouTube (milik sendiri/berlisensi) — 2026-12-16

- **UI nyata** Video Studio > Unduh & Simpan Video
  (`/dashboard/video-studio/download`): daftar video channel terhubung dari
  `youtube_videos` tersinkron dengan tombol Unduh & Simpan (video private
  dinonaktifkan, yang sudah di library ditandai), plus form tempel URL
  dengan checkbox pernyataan "video ini milik saya / saya punya hak
  mengunduh dan menyimpannya" yang wajib dicentang dan tercatat di job.
  Panel hasil/antrean + modal proses sama seperti fitur lain;
  `result.download` dirender di job-queue (thumbnail, durasi, ukuran,
  resolusi, tautan sumber).
- **Worker nyata** `scripts/youtube-download-worker.py`: job
  feature=youtube-download-own -> gerbang hak ditegakkan di worker (video
  milik channel terhubung, diverifikasi ke youtube_connections +
  youtube_videos + metadata yt-dlp, ATAU rights_confirmed + pernyataan
  tercatat; selain itu failed jujur tanpa mengunduh) -> yt-dlp (venv
  workspace `~/workspace/tools/yt-dlp-venv`, fallback player_client
  android_vr karena IP mesin kena bot-check klien web; tanpa cookies)
  unduh MP4 terbaik maks 1080p/500 MB -> bucket privat `videos/<user>/`
  (chunked 40 MB di atas 40 MB, pola sama dengan upload browser) ->
  baris `video_imports` source=youtube + `assets` kategori
  youtube-downloads dengan metadata sumber/channel/dasar hak -> job done.
  Video langsung muncul di library bersama (Clipper/Analyzer/Hook/Scene/
  Subtitles). Video private/terbatas/live gagal jujur, tanpa bypass.
- **Batas hak cipta**: video berhak cipta pihak ketiga tidak diunduh untuk
  disimpan/re-upload/klip. Uji penolakan job 1312c823 (video pihak ketiga
  tanpa pernyataan hak): failed dengan penjelasan, tidak ada unduhan.
- **Bukti end-to-end**: job f6e6fd7d video Pridev "#programer"
  (J8G-LuK6n_c, 22 detik) done: MP4 576x1024, 2.317.518 byte tersimpan di
  bucket videos, video_imports 5c3b8169 + assets d80acf32 terverifikasi,
  rights_basis=own_channel.
- **Rute antrean**: cron cek-antrean 2 menit diperbarui mengarahkan job
  youtube-download-own ke worker ini; batas tetapnya menyebut worker ini
  satu-satunya jalur unduh YouTube.

## Upload Center publish nyata — 2026-12-16

- **Bukti publish end-to-end**: draft 42fd5930 dari file library
  `kamu-bukan-malas.mp4` diterbitkan lewat Edge Function youtube-publish ke
  Pridev sebagai video publik `jmasMmb1yJ8`
  (https://www.youtube.com/watch?v=jmasMmb1yJ8), judul/deskripsi/tag yang
  disetujui Rio + baris pengungkapan AI. Sebelum publish diverifikasi video
  itu belum ada di channel (sync + daftar publik) agar tidak dobel; hanya
  1 video diterbitkan. Setelah sync (33 baris video), video tampil di
  CreatorOS dengan category_id 22 dan default_language id.
- **Bug alur yang diperbaiki**: (1) kategori draft diabaikan (hardcoded 28)
  -> pemetaan nama kategori ke ID YouTube, default People & Blogs;
  (2) defaultLanguage berupa nama bahasa ("English") yang ditolak YouTube
  -> pemetaan ke kode BCP-47, UI default Indonesian; (3) tidak ada guard
  server anti-publish-ulang -> 409 untuk draft published + klaim atomik
  draft/ready/failed -> publishing (teruji: publish ulang ditolak 409);
  (4) file chunked ".parts" belum digabung -> youtube-publish menggabungkan
  potongan berurutan sebelum upload; (5) upload multipart -> resumable;
  scheduled dipaksa private sesuai syarat publishAt; judul >100 ditolak
  jujur; tag dibersihkan dari "#".
- **Upload Center terhubung library**: langkah Upload kini menampilkan
  video library bersama (video_imports) untuk dijadikan draft tanpa upload
  ulang; upload file baru lewat uploadVideoToLibrary (chunked >40 MB,
  tercatat di video_imports) menggantikan jalur lama yang mengklaim 2 GB
  padahal batas global Supabase 50 MiB/file; batas jujur UI 500 MB.
- **Jalur worker internal**: youtube-publish dan youtube-sync menerima
  pemanggil service-role (Muse, worker pribadi Rio; gateway verify_jwt
  memverifikasi tanda tangan, klaim role=service_role) agar antrean bisa
  publish/sync untuk pemilik draft/akun. JWT user biasa tetap hanya bisa
  menyentuh draft/akunnya sendiri.
- Catatan: sync analytics masih error 400 dari YouTube Analytics API
  (sudah ada sebelum pekerjaan ini); video/channel sync sendiri sukses.

## Upload Center: semua fitur diaktifkan (2026-12-16)

- **Inventarisasi**: Upload (file chunked + library), Processing, Thumbnail,
  Details, SEO (tag/hashtag), Playlist, Visibility/Schedule, Publish,
  draft simpan/edit/hapus, riwayat draft, halaman Schedule.
- **Diaktifkan**: Processing nyata lewat antrean (frame-extract 4 kandidat
  frame via ffmpeg, subtitle AssemblyAI, render thumbnail); Thumbnail
  upload manual + Saved Thumbnails + kandidat frame + render antrean, dan
  `thumbnails.set` diperbaiki (upload media mentah; cara lama FormData
  selalu gagal diam-diam); Details lengkap (made for kids, pengungkapan AI
  `containsSyntheticMedia`, lisensi, embeddable, statistik publik,
  notifikasi subscriber); Playlist dipilih/dibuat dan ditambahkan setelah
  publish (`playlistItems.insert`/`playlists.insert`); subtitle SRT/VTT
  dari Asset Library/upload/AssemblyAI di-upload via `captions.insert`;
  tombol "Terapkan ke video terbit" untuk thumbnail/playlist/subtitle
  tanpa publish ulang; status extras per item ditampilkan jujur di UI dan
  disimpan di `metadata.publish_details`; halaman Schedule bisa
  membatalkan jadwal draft. Pilihan extras disimpan di
  `publishing_drafts.metadata` (tanpa migrasi baru).
- **Scope**: `youtube.force-ssl` ditambahkan ke OAuth (playlist + captions).
  Token Rio saat ini belum punya scope itu (sudah termasuk monetary):
  playlist/subtitle gagal 403 jujur sampai Rio reconnect YouTube di
  Integrations (consent ulang), lalu klik Terapkan di Upload Center.
- **Bukti uji**: apply-extras pada video terbit `jmasMmb1yJ8`: thumbnail
  custom "KAMU BUKAN MALAS!" berhasil terpasang di YouTube; playlist
  "film" dan subtitle SRT AssemblyAI ditolak 403 insufficient scopes
  (sesuai prediksi, tercatat di publish_details). Job frame-extract
  b1ed82a1 done dengan 4 frame. Draft uji jadwal dibuat lalu dibatalkan
  dan dihapus; tidak ada video publik baru, privasi video Rio tidak diubah.
- **Tetap tidak bisa via API**: end screen/cards (YouTube Data API tidak
  menyediakannya) — dilabeli jujur + tautan YouTube Studio editor.
  Facebook/Instagram tidak ada jalur publish dari Upload Center (khusus
  YouTube), dinyatakan di UI.
- Verifikasi: tsc bersih, eslint file publishing bersih (error lint lama
  di lib/automation-engine.d.mts bukan dari pekerjaan ini), build sukses,
  Edge Function youtube-publish + youtube-oauth ACTIVE, Netlify ready dan
  bundle baru terverifikasi live di /dashboard/publishing (200).

## Pengolahan hasil riset (2026-12-16)

- **Diagnosis**: Research/Trending/Viral Finder/Keyword/Competitor
  menampilkan metadata YouTube nyata (Edge Function youtube-trending/
  keywords/competitor + trending_videos_cache) tetapi berhenti sebagai
  daftar angka; tidak ada jalur antrean/pengolahan dari halaman-halaman itu,
  dan langkah Automation research_topic hanya prompt teks tanpa data live.
- **Pengolahan per item** (lib/research-processing.ts +
  components/research/research-actions.tsx): Analisis pola
  (research-pattern), Buat ide konten (research-ideas, minimal 3 ide,
  worker menyimpan ke Content + result JSON ideas/saved_content_ids),
  Hook orisinal (research-hook, result JSON hooks, bisa kirim ke draft
  Publishing dari panel hasil), Simpan ke riset (bookmark draft Content
  content_type=research + catatan). Terpasang di Research, Trending,
  Viral Finder, Research Keywords, SEO Keywords, Competitors; panel
  "Hasil olah riset dari Muse" di halaman asal; label cakupan + waktu
  ambil per item. Metadata pihak ketiga hanya analisis pola; tidak
  diunduh/diklip/ditiru; skor heuristik dilabeli estimasi.
- **Automation**: langkah youtube_research mengambil metadata nyata
  (browser: Edge Function trending+keywords JWT user; worker: cache
  trending terbaru, gagal jujur bila kosong/tidak relevan), hasilnya
  diteruskan ke research_analysis -> content_ideas -> hook_titles.
  Executor menyimpan ide ke Content sendiri bila worker belum menyimpan.
  Empat tipe langkah baru bisa dipilih di UI Automation.
- **Bukti uji live**: workflow "Riset tren YouTube -> analisis -> ide"
  (region US, keyword Christmas; cache ID belum terisi) mengambil 3 video
  tren nyata dari cache 2026-12-16, analisis pola selesai, 3 ide orisinal
  tersimpan draft di Content, execution completed. Job research-ideas
  Rio dari Viral Finder juga selesai dengan 3 ide tersimpan. Total 6 ide
  draft bertag riset terverifikasi di content_items.
- Verifikasi: tsc bersih, next lint bersih (.eslintignore untuk
  *.d.mts), build sukses, Netlify ready, bundle research-pattern
  terverifikasi live, halaman research/trending/automation/content 200.

## Video Editor timeline export nyata — 2026-12-16

- **Diagnosis (audit menu berikutnya)**: Video Editor
  (`app/dashboard/video-studio/page.tsx`) timeline-nya satu klip utuh
  tanpa trim/multi-klip, `handleExport` hanya toast "Export belum
  tersedia", 10 tool toolbar disabled, undo/redo dead code, daftar
  asset Import/Cloud tidak bisa diklik, drag&drop tanpa `onDrop`,
  preview upload rusak (bucket privat `videos` tanpa signed URL),
  Properties metadata tak pernah terisi.
- **Implementasi UI**: state `clips[]` timeline — tambah klip dari
  library bersama (tombol + di Recent/Favorite, tombol "Tambah video
  ini", upload baru langsung masuk timeline; asset Import/Cloud kini
  bisa diklik dan asset video tersimpan bisa masuk timeline), trim
  awal/akhir per klip (input detik + tombol Trim dari playhead),
  reorder naik/turun, hapus, label klip, total durasi, batang timeline
  proporsional, aspek output ikuti klip pertama/9:16/16:9, undo/redo
  nyata untuk operasi klip. Preview nyata via signed URL bucket
  `videos` (chunked dinyatakan jujur tidak bisa dipreview). Guard:
  hanya klip berfile tersimpan; video YouTube tanpa file ditolak
  jujur; checkbox hak untuk upload dan export. Toolbar hanya berisi
  tool yang berfungsi (Tambah/Trim/Naik/Turun/Hapus); Crop/Transition/
  Effects/Subtitle dll dihapus, bukan ditampilkan mati. Drive/Dropbox/
  Screen Recording/AI Suggest tetap berlabel belum tersedia.
  Properties hanya menampilkan data yang diketahui.
- **Export nyata**: tombol Export enqueue job `video-editor-export`
  (`params.clips[]` konteks library per klip + trim, `params.output`);
  modal progres + panel hasil editor menampilkan feature
  `video-studio-shorts` dan `video-editor-export` (label di
  job-process; aspek player hasil mengikuti `result.export`).
  `videoJobParams` kini membaca `metadata.storage_bucket` sehingga
  hasil ekspor (bucket `clips`) bisa dipakai ulang sebagai sumber.
- **Worker** `video_editor_export` di `scripts/video-worker.py`
  (dispatch subcommand + bare-id; routing cron antrean 2 menit
  ditambah baris `video-editor-export` dan `frame-extract` yang belum
  ada): unduh per klip satu-satu (chunked digabung+diverifikasi, file
  sumber dibersihkan), trim + normalisasi penuh ke kanvas target sama
  (scale+pad, setsar=1, fps=30, yuv420p, audio aresample 44100 stereo,
  klip bisu diberi `anullsrc`), concat demuxer setelah encode seragam,
  faststart, sisi panjang maks 1080, crf 23, hasil >50 MiB gagal jujur
  sebelum upload. Upload bucket `clips` path berbasis job-id (upsert),
  registrasi idempoten per `metadata.job_id` ke `video_clips` +
  `assets` category=exports + `video_imports` (tanpa migrasi). Handler
  menghormati hasil `claim()` dan semua kegagalan termasuk SystemExit
  ditulis `fail()` — tidak menggantung `in_progress` seperti handler
  lama. Catatan lapangan: filter PostgREST `metadata->>job_id` wajib
  percent-encoded, tanpa itu koneksi diputus proxy (terbukti di uji
  pertama, job tertandai failed jujur, lalu diperbaiki).
- **Bukti uji end-to-end nyata**: job `c65b3ce8` timeline 2 klip dari
  dua video library Rio beda resolusi (`kamu-bukan-malas.mp4`
  1080x1920 trim 2–7 dtk + `#programer` 576x1024 trim 3–8 dtk, aspek
  ikuti klip pertama) done: MP4 10,02 dtk, 608x1080, 30 fps, H264+AAC
  stereo 44100, 1.468.588 byte, public_url HTTP 200 (ffprobe file
  unduhan), terdaftar assets `e8a0dd8d` (exports) + video_imports
  `7959ea5a` + video_clips; rerun job yang sama tidak menduplikasi
  registrasi (tetap 1 baris tiap tabel). Job `7a673503` klip bisu
  640x360 aspek 16:9 done: MP4 3,02 dtk 1080x608 dengan trek audio
  AAC stereo senyap. Hasil uji berlabel jelas dan ditinggalkan di
  library/Exports.
- **Deploy terdokumentasi**: `scripts/deploy-netlify.py` mereproduksi
  zip statis yang selama ini tidak terdokumentasi (HTML+RSC prerender
  `.next/server/app`, `_next/static`, `public`, `404.html`, `_headers`
  dari netlify.toml), deploy via helper konektor custom.netlify, poll
  sampai ready, verifikasi HTTP 200 + string fitur di bundle live.
- **Verifikasi**: typecheck bersih, lint 0/0, build sukses, deploy
  Netlify ready, halaman editor/scene-editor/exports/root HTTP 200,
  string `video-editor-export` ada di chunk live halaman editor,
  header CSP tetap terkirim.
- **Sisa jujur**: belum ada transisi/efek/crop/teks/subtitle di
  timeline, belum ada analisis isi video/AI Suggest, preview chunked
  tidak tersedia, Drive/Dropbox/Screen Recording belum terhubung,
  ekspor dibatasi 20 klip dan hasil maks 50 MB per file.

## Standar responsive semua device — 2026-12-16

Rio menegaskan CreatorOS **wajib responsive untuk semua jenis device**.
Ini syarat tetap untuk setiap menu/fitur berikutnya, bukan poles akhir.

- **Lebar uji wajib:** 320, 360, 393 (Vivo V27e Rio), 430, 768, 1024,
  1280, 1440 px. Kriteria: tidak ada scroll horizontal di level halaman
  (`scrollWidth <= innerWidth`), tidak ada teks/tombol terpotong atau
  tumpang tindih, target sentuh utama minimal ±40–44px di ponsel,
  modal muat layar kecil dan bisa di-scroll, tabel/tab/timeline lebar
  scroll di dalam wadahnya sendiri.
- **Shell:** sidebar penuh mulai `lg` (drawer hamburger di bawahnya,
  termasuk tablet) agar breakpoint halaman tidak tertipu lebar sidebar.
  Konten `min-w-0`, `overflow-x-clip` global, media `max-width:100%`.
- **Komponen bersama yang menjaga standar:** Dialog/AlertDialog
  `w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto`,
  TabsList bisa digeser horizontal, input/select/textarea `text-base`
  di ponsel (anti auto-zoom iOS) dan tinggi sentuh 44px, dropdown/
  popover dibatasi viewport, toast di atas (tidak bertabrakan FAB),
  badge progres job tidak keluar layar.
- **Pola halaman:** root `p-4 md:p-6 lg:p-8`, grid mulai 1 kolom,
  panel editor (AI Studio, Video Editor, Thumbnail Editor) default
  tertutup/drawer di bawah `xl` dan canvas thumbnail diskalakan ke
  lebar kontainer dengan drag Pointer Events (sentuh), tabel keyword
  jadi kartu di `<md`, aksi hover-only selalu terlihat di sentuh.
- **Bukti uji 2026-12-16:** headless Chromium (Playwright) login akun
  uji, 248 pengukuran: semua 77 rute di 360px dan 1280px, plus 15 rute
  kunci di 320/393/430/768/1024/1440px — **0 overflow horizontal**.
  Screenshot kunci 360/1280 diperiksa visual (Dashboard, Video Editor,
  AI Studio, Upload Center, landing, sign-in). Catatan jujur: akun uji
  datanya kosong, jadi tabel/kartu berisi data Rio yang sangat panjang
  hanya terverifikasi dari kode (truncate/min-w-0/wadah scroll), bukan
  dari data live-nya.

## Standar desain profesional — 2026-12-16

Rio menegaskan tampilan CreatorOS harus **profesional, bukan hasil
generate AI/template**. Ini syarat tetap setiap menu/fitur berikutnya,
bersama standar responsive di atas.

- **Arah desain:** netral graphite/zinc, satu aksen teal tua
  (`#0f766e`), tema terang default (gelap via class `.dark`), border
  halus, shadow sangat tipis, radius konsisten (card `rounded-lg`,
  kontrol `rounded-md`), ikon Lucide seragam, tipografi hierarkis
  (Inter + Space Grotesk untuk judul).
- **Dilarang:** gradien ungu-biru/dekoratif, glassmorphism, glow/blur
  dekoratif, emoji sebagai ikon UI, statistik/testimoni/pricing palsu,
  klaim provider AI yang tidak dipakai, copy marketing generik,
  tombol mati. Kelas warisan `.glass`/`.gradient-text`/`.neon-glow`
  sudah dinetralkan isinya dan dibersihkan dari halaman; jangan
  dipakai lagi di kode baru — pakai token semantik (`bg-card`,
  `border-border`, `bg-primary`, `text-muted-foreground`) dan status
  semantik redup (success/warning/destructive/info).
- **Bahasa:** UI Bahasa Indonesia natural; istilah lazim boleh tetap
  Inggris (Dashboard, Upload Center, Thumbnail, Playlist). Data
  selalu nyata; yang belum tersedia dilabeli jujur "Belum tersedia"
  dengan alasan singkat. AI Studio dilabeli antrean Muse, bukan
  model/provider eksternal.
- **Landing:** jujur workspace pribadi, tanpa angka dummy; pengguna
  yang sudah login membuka `/` diarahkan ke `/dashboard`.
- **UX wajib:** loading skeleton, empty state dengan aksi berikutnya,
  error yang bisa ditindaklanjuti, konfirmasi destruktif, toast
  konsisten, fokus keyboard terlihat, kontras cukup, target sentuh
  ponsel ±44px.
- **Bukti rombak 2026-12-16:** typecheck/lint/build bersih; uji
  responsive ulang 250 pengukuran (80 rute di 360/1280px + 15 rute
  kunci di 320/393/430/768/1024/1440px) 0 overflow horizontal;
  screenshot landing/sign-in/Dashboard/Proyek/Video Editor/Upload
  Center/AI Studio/Research di 360+1280px di
  `~/workspace/creatoros-ui-screenshots/`; grep bundle live bersih
  dari 2.4M/184K/GPT-4o/Claude 3.5/Watch Demo. Catatan jujur: browser
  uji lokal tidak bisa menjangkau Supabase (proxy), jadi sebagian
  screenshot dashboard menampilkan empty/error state akun uji, bukan
  data Rio; logika data tidak diubah dalam rombak ini.
- **Editor halaman utama (2026-12-17):** konten landing (judul,
  subjudul, tombol, daftar fitur, CTA) tersimpan di tabel
  `landing_content` (migrasi 20261217090000, seed identik konten
  sebelumnya) dan diedit dari dashboard Sistem > Pengaturan >
  Halaman Utama dengan pratinjau, validasi, reset ke bawaan.
  Publik hanya membaca; menulis hanya email di `landing_editors`
  (seed rio@creatoros.local) karena sign-up terbuka. Halaman utama
  membaca Supabase client-side dengan fallback konten bawaan
  (`lib/landing-content.ts`), redirect login dan guard callback
  OAuth YouTube tidak berubah. Bukti uji akun test sementara
  (dihapus sesudahnya): ubah judul lewat editor -> tampil di
  halaman utama logout 1280+360px -> dikembalikan, 0 overflow.
- **Sidebar (2026-12-17):** scrollbar selalu terlihat
  (`.sidebar-scroll`, gutter stabil), menu aktif highlight teal
  tegas termasuk sub-halaman dan auto-scroll ke posisi terlihat,
  desktop + drawer mobile. Catatan: Tailwind 3.3.3 tidak
  menghasilkan utilitas `h-dvh`, shell dashboard memakai
  `h-[100dvh]`; sebelum ini sidebar tidak pernah terbatasi
  tingginya.

## Agen AI siap pakai + kotak approval — 2026-12-17

Rio ingin pekerjaan berjalan otomatis dan ia tinggal approval. Sekarang
menu **Agen AI** punya 5 preset siap pakai (tombol "Pasang agen siap
pakai", dedupe `config.preset_key`; terpasang juga untuk akun Rio
rio@creatoros.local): Agen Riset Tren (kualitas, setiap hari 06.00
WIB), Agen Script & Hook (kualitas, manual), Agen Konten Harian
Pejuang Rupiah (murah, setiap hari 05.30 WIB), Agen Cerita Chat
(kualitas, setiap hari 17.30 WIB; fiksi orisinal, disclosure fiksi
hanya di caption, cliffhanger tanpa janji tanggal lanjutan), Agen
Analitik Channel (kualitas, setiap Senin 07.00 WIB; jujur bila angka
tidak tersedia). Prompt tiap preset mewajibkan keluaran `JUDUL:` +
`USULAN_JAM: HH:MM WIB` + isi draft lengkap.

- **Jadwal WIB nyata:** `nextRunAt` mendukung `daily@HH:MM` dan
  `weekly@D HH:MM` (UTC+7) selain format interval lama; UI edit jadwal
  per agen (Manual, harian 05.30/06.00/07.00/17.30/19.00, Senin 07.00,
  interval lama) menyimpan `schedule` + `next_run_at`. Agen
  manual/paused/stopped tidak dijalankan sweep jatuh tempo (browser
  reconcile maupun worker cron). Perbaikan penting: job teks yang
  diantrekan worker cron sekarang membawa routing VPS Murah yang sama
  dengan browser (termasuk tier preset), sebelumnya hanya job dari
  halaman terbuka yang bertanda provider.
- **Kotak approval:** tabel `agent_approvals` (migrasi
  `20261217130000_agent_approvals.sql`, replayable, terpasang live;
  RLS own-user CRUD, anon ditolak 401, `agent_run_id` unik = dedupe).
  Run agen approval selesai → draft pending (judul/usulan jam terparse,
  badge model+token) dibuat executor browser DAN worker cron, plus
  backfill worker untuk run completed yang belum punya draft. UI
  "Menunggu approval" di atas daftar agen: jumlah, pratinjau penuh,
  usulan jam, Setujui (pilihan Draft saja / Pakai usulan jam; masuk
  Content + Publishing tetap status draft, file video belum ada jadi
  tidak terbit sendiri — dijelaskan di UI), Minta revisi (catatan
  wajib, run baru membawa catatan + draft lama), Tolak (tidak masuk
  Content). Tidak ada publish/schedule publish otomatis di jalur mana
  pun.
- **Cron:** `cek-antrean-ai-studio-creatoros` (tetap tiap 2 menit)
  diperbarui: agen terjadwal jatuh tempo dijalankan automation-worker,
  draft approval baru dilaporkan ke WhatsApp Rio (jumlah menunggu +
  nama agen + judul), keputusan approval tetap milik Rio.
- **Bukti uji end-to-end live 2026-12-17 ±13.34–13.48 WIB** (akun test
  sementara, dihapus sesudahnya): preset terpasang; agen Konten Harian
  dibuat jatuh tempo → worker `list` menemukannya sebagai due agent →
  worker `run` membuat run terjadwal + job `1252a4c9` (provider
  vpsmurah, tier murah) → text-provider-worker selesai deepseek-v3
  3.128 token → draft pending "Receh di Saku Jaket Sebelum Berangkat
  Kerja" (usulan 06.45 WIB) → Setujui "Pakai usulan jam" lewat UI:
  content `cf4d2186` draft + publishing draft `adb43e07` draft
  terjadwal usulan, tidak terbit. Draft kedua (job `b2dc6b8b`,
  deepseek-v3 2.324 token) → Minta revisi lewat UI dengan catatan →
  run revisi job `8b5cd696` (deepseek-v3 3.422 token) → draft revisi
  pending → Tolak lewat UI; Content/Publishing tetap hanya berisi
  draft yang disetujui. Uji UI menangkap bug nyata
  (`installedPresetKeys is not a function`: webpack me-resolve
  `agent-presets.mjs` sebelum `.ts`; file data di-rename
  `agent-presets-data.mjs`) dan bug insert approval worker (argumen
  REST tertukar) — keduanya diperbaiki dan dibuktikan ulang.
  Screenshot 1280+360 (0 overflow) di
  `~/workspace/creatoros-ui-screenshots/agent-approval-*.png` (build
  lokal identik deploy + data Supabase live via intersepsi CDP, karena
  headless shell tidak bisa egress langsung). Typecheck/lint/build
  bersih; deploy live creatoros-rio-baru terverifikasi HTTP 200 +
  bundle memuat teks approval. Sisa yang perlu Rio atur: tidak ada
  untuk mulai — draft pertama Cerita Chat dijadwalkan hari ini 17.30
  WIB; saldo VPS Murah tetap perlu dijaga agar job teks tidak jatuh
  ke fallback Muse.

### Agen Editor (Quality Control) — 2026-12-17

Rio menanyakan bagian editor; preset keenam **Agen Editor**
(`preset_key=editor`, tipe baru `content_editing` → job `chat`, tier
kualitas, jadwal bawaan manual) ditambahkan dan terpasang untuk akun
Rio (dedupe preset_key tetap aman). Posisinya di pipeline konten Rio:
tahap **Quality Control (langkah 6)**, setelah produksi dan sebelum
optimasi media sosial. Menjalankannya dari UI membuka dialog tempel
draft (+ catatan opsional); draft masuk run sebagai `input_draft`
(browser executor dan worker cron sama-sama meneruskannya ke
`buildAgentAi`, CLI worker: `run-agent <id> --input-draft-file <path>
[--input-note "..."]`). Prompt mewajibkan: hasil edit siap tayang
tanpa mengubah makna/mengarang fakta, hook 2 detik ditajamkan, caption
panjang (disclosure fiksi hanya di caption untuk cerita chat), 3
pilihan judul + teks thumbnail, bagian berisiko ditandai dengan kutipan
+ perbaikan yang sudah diterapkan, dan catatan perubahan singkat;
format keluaran JUDUL + USULAN_JAM sama, hasil masuk kotak approval,
tidak ada yang terbit otomatis. Bukti uji nyata 2026-12-17 ±13.56 WIB
akun Rio: draft kasar pejuang rupiah (mengandung klaim "dijamin rezeki
besar" dan janji "besok jam 19.00") → job `37117064` selesai via VPS
Murah sonnet-55, 5.633 token → draft approval pending `731f0732`
"Pulang Kerja Capek Banget, Tetap Pejuang Rupiah" (usulan 19.30 WIB,
body 2.816 karakter) dengan kedua risiko ditandai dan diperbaiki di
hasil edit + catatan perubahan; provider metadata terbaca dari
database. Draft uji ini sengaja ditinggal pending agar Rio bisa
melihat/menolaknya sendiri.

### Pipeline Video 9 tahap — 2026-12-17

Alur Rio dibangun sebagai menu **Sistem > Otomasi > Pipeline Video**
(`/dashboard/automation/pipeline`): input ide + catatan + format +
platform, lalu 9 tahap (riset, strategi, script/storyboard, aset,
produksi, QC, optimasi, publishing, analitik) dengan status dan hasil
per tahap. Tabel `video_pipelines` + `video_pipeline_stages` (migrasi
20261217140000, terpasang live, RLS own-user). Tahap teks lewat antrean
VPS Murah; `scripts/pipeline-worker.py` (dipanggil pengecek antrean
2 menit) menyinkronkan hasil dan memajukan tahap. Gerbang approval Rio
di tahap 3, tahap 7, dan publish; approval final membuat draft Content
+ Publishing (tetap draft). Tahap 4/5 menghasilkan paket aset/produksi
dan menandai footage stok/visual AI/video AI/voice-over provider yang
belum terhubung secara jujur; TikTok belum terhubung. Bukti uji contoh
"Teknologi AI yang akan mengubah dunia pendidikan" 2026-12-17: tahap
1-3 selesai (sonnet-55) berhenti di gerbang script, persetujuan uji
melanjutkan tahap 4-7 (deepseek-v3/sonnet-55) sampai berhenti di
gerbang approval final tahap 7; tidak ada yang diterbitkan.

### Orkestrasi antaragen — 2026-12-17

Setiap tahap pipeline kini punya agen berperan resmi
(`lib/agent-orchestration.mjs`: Agen Riset, Strategist, Script &
Storyboard, Aset, Produksi, Editor/QC, Optimasi, Publishing, Analitik)
dengan kontrak masukan/keluaran. Keluaran wajib diakhiri blok
```handoff JSON (keputusan, alasan, untuk_berikutnya, risiko);
`scripts/pipeline-worker.py` memvalidasinya sebelum meneruskan —
hasil tidak lengkap dikembalikan ke agen sebelumnya dengan catatan
(maksimal 2x, `return_count`), bukan dilanjutkan asal. Semua kiriman
tercatat di `agent_messages` (migrasi 20261217150000, terpasang live,
RLS own-user) dan terlihat sebagai Log komunikasi antaragen di UI
Pipeline Video; handoff tampil per tahap. Menu Agen AI menampilkan
peran agen dan peta kemampuan fitur yang bisa dioperasikan AI
(dioperasikan AI / AI siapkan Rio approval / belum bisa, jujur).
Bukti uji pipeline "UJI ORKESTRASI: Alarm pagi pejuang rupiah"
2026-12-17: keluaran tahap 1 yang sengaja tidak lengkap dikembalikan
Agen Strategist dengan alasan, job revisi selesai sonnet-55 3.194
token dengan handoff valid, tahap 2 selesai sonnet-55 6.207 token,
log dispatch→return→handoff→dispatch→handoff→dispatch berurutan;
pipeline uji dihentikan sebelum tahap 3 agar tidak membakar saldo,
tidak ada yang diterbitkan.

### Facebook Page integration — 2026-12-17

Tab Facebook di Pusat Integrasi: status jujur (profil Antonius Prio
terhubung lewat Muse, diperiksa 2026-12-17; Graph API resmi hanya
Page, bukan profil pribadi), langkah aplikasi Meta persis (redirect
URI creatoros-rio-baru, izin pages_show_list/pages_read_engagement/
pages_manage_posts, App ID/Secret lewat entri aman ke secret server).
Backend siap: tabel facebook_connections (migrasi 20261217160000,
token service_role saja), Edge Function facebook-oauth
(status/auth-url/callback/select-page/disconnect) dan
facebook-publish (video Page, jadwal 10 menit-29 hari, disclosure AI
di caption; label AI native tidak bisa lewat API). Publishing langkah
Publikasikan punya panel tujuan Facebook Page (pilih Page, caption,
jadwal, disclosure, konfirmasi Rio). Belum terhubung: secret
FACEBOOK_APP_ID/SECRET belum ada, jadi status configured=false dan
auth-url/publish menolak jujur (terbukti akun uji sementara, dihapus).
Page yang masih dikelola Rio per pemeriksaan 2026-12-17: Gaming SQUAT.

### Standar video bersama — 2026-12-18

Rio menolak hasil pipeline yang karakternya gambar diam dengan dubbing
narator tunggal. Standar permanen CreatorOS, satu sumber di
`lib/video-standard.mjs` dan wajib dipakai semua jalur (preset agen,
Pipeline Video, dialog Video baru, AI Studio script/storyboard,
Editor/QC, gerbang Approval final): format mengikat dimensi (vertikal
720x1280 bawaan Shorts/Reels, horizontal 1280x720); naskah berdialog
berarti animasi vektor 2D karakter BERGERAK (goyang badan, kedip mata,
gerak tangan/daun, karakter aktif bergerak saat dialog), mulut lip-sync
mengikuti amplitudo suara dialog, suara TTS berbeda per karakter tanpa
narator tunggal, teks layar hanya subtitle singkat. QC dan gerbang
approval final wajib menolak render gaya lama (gambar diam, slide teks,
narator tunggal, dimensi salah format) berdasarkan metadata render.
Jujur: animasi vektor 2D lip-sync amplitudo, bukan AI fotorealistik.

### Model Video AI + gaya Vegetable World — 2026-12-18

Rio menunjuk navtab Pengaturan > Model AI sebagai tempat model video
AI. Registry satu sumber di `lib/video-models.mjs` (Seedance 2.5,
Kling 4.0, Veo 3.1 Fast via fal.ai; Runway Gen-4.5; Veo 3.1 langsung)
tampil di navtab itu bersama kategori Model Teks VPS Murah. API key
provider tersimpan terenkripsi AES-GCM server-side (tabel
`video_model_keys`, Edge Function `video-model-settings`, admin
allowlist saja, key tidak pernah kembali ke browser). Harga yang
tampil perkiraan publik USD/detik dicek Des 2026; pembayaran
kartu/USD, QRIS belum terverifikasi; belum ada provider yang dibeli
atau disambungkan. Gaya bernama `vegetable-world` di
`lib/video-standard.mjs`: karakter sayuran konsisten bergerak alami,
tanpa dialog/dubbing/voice over, musik instrumental + SFX, 16:9.
Agen Produksi memilih model dari registry; QC dan gerbang Approval
final menolak hasil di bawah standar gaya terpilih. Tanpa provider
terhubung, pipeline gaya itu berhenti jujur di tahap produksi dengan
pesan menyambungkan model di Pengaturan > Model AI, tidak turun
diam-diam ke vektor 2D.

### AIport QRIS + pilot Vegetable World — 2026-12-18

Rio memilih menyiapkan AIport dulu dan sementara produksi memakai
animasi 2D bergerak bawaan. Provider AIport (agregator pihak ketiga,
top-up QRIS/e-wallet/transfer, sarankan top-up kecil) masuk registry
`lib/video-models.mjs` dan Edge Function `video-model-settings`:
MiniMax H3 Enhanced 720p perkiraan ±Rp950/detik dan Seedance 2.0 Fast
720p perkiraan ±Rp3.230/detik, ditandai cek ulang, status belum
terhubung, formulir API key aman yang sama. Rencana pilot Vegetable
World 30 detik (5 adegan x 6 detik, 16:9, tanpa dialog) siap jalan
begitu API key AIport tersambung, dengan batas biaya pilot
(±Rp28.500 MiniMax / ±Rp96.900 Seedance) dan gerbang approval Rio
sebelum generate berbayar; belum ada yang di-generate, di-top-up, atau
disambungkan. Gaya bawaan `karakter-2d` tetap default produksi;
Vegetable World tidak memaksa provider berbayar sebelum Rio
menyambungkannya dan menyetujui pilot.

### Batas keras video AI berbayar Rp30.000/bulan — 2026-12-18

Rio menyetujui batas keras video AI berbayar maksimal Rp30.000/bulan
selama pemasukan monet belum masuk. Tabel `video_ai_budget_settings`
+ `video_ai_usage` (service_role only), pemakaian klip tes AIport
Rp4.750 tercatat. Pengaturan > Model AI menampilkan batas, terpakai,
sisa, dan formulir ubah batas. Edge Function `video-model-settings`
menolak generate berbayar (402) bila perkiraan biaya melewati sisa
batas dan mencatat pemakaian sesudah generate berhasil; aturan yang
sama masuk prompt Agen Produksi (`VIDEO_AI_BUDGET_RULE`). Bila batas
tercapai agen berhenti jujur dan menawarkan animasi 2D gratis; pilot
Vegetable World tetap butuh persetujuan Rio dan muat di sisa batas.

### 20 template email profesional bawaan — 2026-12-18

Rio meminta 20 template email profesional. Sumber tunggal
`lib/email-templates-default.mjs`: sambutan, verifikasi, reset kata
sandi, undangan kolaborasi, penawaran brand, follow-up, terima kasih,
konfirmasi pesanan, invoice, pengingat pembayaran, fitur baru,
newsletter, webinar/event, konfirmasi + pengingat meeting, testimoni,
survei, maintenance, permintaan maaf gangguan, ucapan hari raya.
Tiap template: subjek, HTML responsif berheader logo CreatorOS +
tanda tangan, versi teks, variabel {{nama}} (otomatis) + variabel
lain yang diisi manual sebelum kirim. Terpasang di tabel
`email_templates` live (dedupe nama, editan Rio tidak ditimpa) lewat
`scripts/install-email-templates-run.py`; UI Kotak Email > Template
punya tombol "Pasang 20 template bawaan" dan tombol Duplikat per
template. Edge Function `email-mailbox` mengganti {{logo}} dengan
logo terkonfigurasi dan tidak membungkus ulang template berpenanda
`data-creatoros-template` (header/tanda tangan tidak dobel).

### Otomatisasi email — 2026-12-18

Kotak Email > tab Otomatisasi: aturan sambutan pengguna baru (trigger
`auth.users`), follow-up 3 hari setelah email Penawaran Kerja Sama
Brand terkirim memakai template itu, pengingat meeting (bawaan 60
menit sebelum jadwal yang dicatat di tab), dan pengingat pembayaran
(bawaan 3 hari sebelum jatuh tempo invoice yang dicatat di tab).
Tabel `email_automation_rules` + `email_automation_jobs`
(service_role only); tiap aturan memilih template dari 20 template
yang sama, pengirim halo@/admin@, dan jeda. Semua aturan bawaan
nonaktif dan hanya jalan setelah Rio menekan Setujui & aktifkan;
antrean jatuh tempo diproses `automation-worker run` (cron 2 menit)
lewat Edge Function `email-mailbox` aksi `automationRun`
(service-role saja), riwayat tampil di tab yang sama. Verifikasi
email dan reset kata sandi dilabeli belum aktif: konfirmasi Auth
dimatikan dan SMTP/template Supabase Auth belum disinkronkan ke mail
CreatorOS, jadi template siap tetapi aturan tidak pura-pura jalan.
Tes sambutan ke Gmail Rio terkirim 2026-12-18 15.39 WIB dan aturan
kembali nonaktif sesudah tes.

### Keamanan header + upgrade Next.js — 2026-12-18

Pemindaian Rio: header D 53/100 (HSTS + COOP hilang, CSP longgar,
versi nginx bocor) dan Next.js 13.5.1 dengan 31 kerentanan dikenal.
Perbaikan live di creatoros.biz.id: Next.js 16.5.3 + React 19.3.1
(eslint flat config, aturan React Compiler baru dimatikan sementara
di eslint.config.mjs karena menandai ~100 pola fetch lama), dependensi
lain dinaikkan dalam major kompatibel. Header di nginx VPS
(~/workspace/creatoros-server/nginx.conf, sinkron next.config.js +
netlify.toml): HSTS 1 tahun includeSubDomains, COOP/CORP same-origin,
server_tokens off (Server: nginx tanpa versi), CSP tanpa
'unsafe-eval' dan connect-src hanya Supabase + Google APIs.
script/style 'unsafe-inline' masih perlu untuk skrip inline hidrasi
ekspor statis + style inline komponen — itu sisa temuan pemindai yang
disengaja. Typecheck/lint/build bersih, halaman kunci HTTP 200 live,
backup versi sebelumnya di /opt/creatoros/site.old.

### Sinkronisasi Pusat Integrasi = Pengaturan + responsif — 2026-12-18

Rio mempertanyakan Pusat Integrasi vs Pengaturan dan UI/UX semua
device. Audit menemukan tab Integrasi di Pengaturan masih hardcode
(OpenAI/Anthropic/dll "belum terhubung", tanpa Facebook/model video/
email/logo) dan tab Provider AI di Pusat Integrasi memakai tabel kunci
manual terpisah dari Pengaturan > Model AI. Perbaikan: satu komponen
`IntegrationStatusGrid` (YouTube, Facebook Page, model teks, model
video + sisa batas, email domain, logo) dirender di kedua menu dari
sumber data yang sama dengan tautan ke pengelola masing-masing; tab
Provider AI memakai VideoModelsPanel yang sama dengan Pengaturan;
Pengaturan mendukung ?tab=models/integrations; badge global boleh
membungkus teks (sebelumnya meluber 8px di menu Agen AI pada 360px);
sumber status lambat diberi batas 8 detik agar kartu lain tetap tampil.
Uji responsif akun sementara (dibersihkan): 29 rute menu utama x
320/360/393/430/768/1024/1280/1440px = 232 pengukuran, 0 gulir
horizontal, navtab Pengaturan 44px dan bisa diketuk di HP.

## Routing teks DeepSeek -> Gemini (2026-12-18)
Keputusan Rio: semua job teks agen/pipeline/AI Studio memakai DeepSeek
murah (`deepseek-v3`) sebagai utama dan Gemini (`gemini-35`) sebagai
cadangan lewat VPS Murah, semua tingkat sama. AIport tidak dipakai untuk
teks lagi (saldo khusus video); worker server tidak lagi jatuh ke teks
AIport bila key VPS Murah belum ditempel, job kembali ke antrean Muse
dengan alasan jujur. Job lama dengan rantai model mahal dipaksa ke rantai
baru oleh worker. Key teks VPS Murah harus ditempel Rio sekali di
Pengaturan > Model AI agar worker server bisa memanggil provider sendiri.
