# CreatorOS AI

**All-in-One Creator Studio** — A creator workspace to manage, optimize, and automate a content workflow. Built with Next.js and Supabase.

> **Status saat ini (Desember 2026): dipakai pribadi dulu, belum launching.**
> CreatorOS saat ini alat pribadi pemiliknya; AI Studio dikerjakan Muse
> lewat antrean (lihat di bawah), bukan AI provider instan. Rencana
> launching/menjual menyusul setelah fondasi dan integrasinya lengkap.
> README ini membedakan fitur yang sudah nyata dari yang belum ada —
> daftar "belum ada" bukan fitur tersembunyi, memang belum dibangun.
> Audit lengkapnya ada di `AUDIT.md`.

![CreatorOS AI](https://img.shields.io/badge/Status-Personal%20use-yellow)
![Next.js](https://img.shields.io/badge/Next.js-13.5-black)
![Supabase](https://img.shields.io/badge/Supabase-FFD700)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6)

---

## 🚀 Features

### 📊 Dashboard

- YouTube channel analytics (views, subscribers, watch time) dari data
  hasil sync terakhir ke Supabase — **bukan real-time**; angka berubah
  setelah sync dijalankan, bukan streaming langsung dari YouTube
- Workspace summary (projects, draft/scheduled/published content)
- Storage monitoring
- Traffic sources & retention charts (dari data sync/analytics yang tersedia)

### 🤖 AI Studio

> **Status saat ini (pribadi dulu):** AI Studio adalah antrean permintaan
> pribadi, bukan AI provider instan. Permintaan dari UI masuk tabel
> `ai_studio_jobs` dan dikerjakan Muse (agen pribadi pemilik) lewat
> `scripts/ai-studio-jobs.mjs`; UI menampilkan status jujur "menunggu
> dikerjakan Muse" dan hasil saat selesai. Pilihan model di UI hanya label
> preferensi. Saat launching untuk dijual, sisi pekerja diganti integrasi
> Composio Platform / AI provider di belakang antrean yang sama.

- **AI Chat** — Antrean permintaan chat untuk Muse
- **Script Generator** — Minta script video lewat antrean
- **Storyboard Generator** — Minta storyboard scene-by-scene lewat antrean
- **Hook Generator** — Minta variasi hook lewat antrean
- **CTA Generator** — Minta variasi CTA lewat antrean
- **Script Rewrite** — Minta rewrite script lewat antrean
- **Script Translation** — Minta terjemahan script lewat antrean

### 🎬 Video Studio

- **Video Editor** — Timeline editor nyata: tambah klip dari library
  bersama (boleh dari video berbeda), trim awal/akhir per klip (detik
  atau dari playhead), urutkan/hapus, pilih aspek output (ikuti klip
  pertama / 9:16 / 16:9), lalu **Export** masuk antrean `ai_studio_jobs`;
  worker Muse (`scripts/video-worker.py video-editor-export`, ffmpeg)
  menggabungnya jadi satu MP4 (kanvas seragam maks 1080 sisi panjang,
  30 fps, audio stereo), hasil tampil di halaman editor + masuk Asset
  Library > Exports dan library video bersama. Preview memakai signed
  URL bucket privat; file chunked >40 MB dipreview lewat proxy MP4
  ringan (sisi panjang maks 854) yang dibuat worker server
  `scripts/preview-proxy-worker.py` sekali dan disimpan privat,
  export tetap memakai file asli. Video YouTube tanpa file di library tidak bisa masuk
  timeline. Belum ada: transisi/efek/crop/subtitle di timeline, analisis
  isi video & AI Suggest.
- **AI Clipper** — Upload video milikmu (dengan pernyataan hak) ke bucket
  privat `videos`, masuk antrean `ai_studio_jobs`; worker Muse
  (`scripts/video-clipper.py`, ffmpeg) mendeteksi scene cut + loudness,
  memotong 3 klip vertikal 9:16 ke bucket publik `clips`, dan hasilnya
  tampil sebagai player di halaman Clipper. Skor = sinyal terukur, bukan
  prediksi viral. Link YouTube hanya analisis metadata, tidak diunduh.
  Saat launching, worker Muse diganti provider/Composio Platform di
  belakang antrean yang sama tanpa mengubah UI.
- **Viral Finder** — Discover trending video patterns
- **Hook Analyzer** — Analyze and optimize hooks
- **Scene Editor** — Deteksi adegan ffmpeg nyata, pilih/urutkan adegan, ekspor gabungannya jadi MP4 lewat antrean
- **Subtitles & Captions** — Auto-generated subtitles
- **Voice Over** — Belum ada TTS/AI voiceover nyata
- **B-Roll Library** — Aset yang diupload sendiri (belum ada library stok)
- **Music Library** — Aset yang diupload sendiri (belum ada library stok)
- **Import dari Google Drive / Dropbox / Screen Recording** — **Coming
  soon**: tombolnya ada dan menampilkan toast "Coming soon", integrasinya
  belum dibangun (menunggu keputusan, bukan fitur yang sudah jalan)

### 🖼️ Thumbnail Studio

- **Thumbnail Generator** — Belum ada image generation AI
- **Thumbnail Editor** — Advanced image editor
- **A/B Testing** — UI varian thumbnail (belum A/B test sungguhan di YouTube)
- **Brand Kit** — Manage brand assets and colors
- **Asset Library** — Organized asset management

### 🔍 SEO Studio

- **SEO Optimizer** — Full video SEO optimization
- **Title/Tags Generator** — Variasi template string, bukan AI
- **Description/Hashtag/Chapters Generator** — Sebagian belum berfungsi
  penuh; lihat `AUDIT.md`
- **Keyword Research** — YouTube keyword analysis
- **SEO Analytics** — Track SEO performance

### 📝 Content Management

- **Content Calendar** — Visual content scheduling
- **Draft/Scheduled/Published/Archived** — Full lifecycle management
- **Categories & Tags** — Content organization
- **Playlists** — Playlist internal CreatorOS untuk mengelompokkan
  konten sendiri; **bukan** manajemen playlist YouTube (playlist YouTube
  hasil sync hanya dibaca, tidak diubah dari sini)
- **Trash** — Soft delete with restore

### 📈 Analytics

- **Overview** — Channel performance dashboard dari data hasil sync
- **Revenue** — **Belum bisa menampilkan revenue asli**: butuh scope
  monetisasi YouTube (`yt-analytics-monetary.readonly`) yang saat ini
  tidak diminta saat OAuth (scope sekarang: `youtube.readonly`,
  `yt-analytics.readonly`, `youtube.upload`). Angka revenue apa pun di UI
  sebelum scope itu ditambah + user reconnect adalah estimasi, bukan data
  monetisasi YouTube.
- **Audience** — Demographics & behavior (sejauh data Analytics API tersedia)
- **Retention** — Audience retention analysis (sejauh data sync tersedia)

### 🔄 Automation

- **Workflow Builder** — executor nyata pribadi: langkah AI masuk antrean
  Muse, webhook/HTTP POST sungguhan, delay maks 60 detik; langkah
  video/voice/thumbnail/upload/email/condition/loop gagal dengan alasan jelas
- **AI Agents** — Run/terjadwal lewat antrean Muse (tipe
  thumbnail/shorts/publishing belum didukung, gagal jelas)
- **Scheduled Jobs** — dijalankan worker Muse (cron ±2 menit) saat jatuh
  tempo atau Run Now; target satu workflow atau agent
- **Integrations Center** — YouTube nyata; tab lain belum ada backend-nya
- **Webhooks** — pengiriman event workflow/agent/job nyata lewat Edge
  Function `automation-webhook` (HMAC, anti-SSRF); lihat
  `scripts/README-automation-worker.md`
- **Activity Logs** — Audit trail for all actions

### 🔗 Integrations

Yang sudah nyata hanya YouTube dan Supabase Storage. Sisanya **belum ada**
(UI Integrations Center menampilkannya dengan badge backend belum ada):

- **YouTube** — OAuth, Data API v3, Analytics API (scope lihat Analytics
  di atas; publish butuh scope `youtube.upload`, user lama harus reconnect)
- **Storage** — Supabase Storage
- **Google Drive / Calendar** — belum ada (import cloud = Coming soon)
- **AI Providers** (OpenAI, Gemini, HeyGen, ElevenLabs, dll) — belum ada;
  AI Studio saat ini antrean pribadi yang dikerjakan Muse
- **Social Media** (TikTok, Instagram, Facebook, X/Twitter, LinkedIn,
  Pinterest) — belum ada
- **Automation eksternal** (n8n, Make, Zapier, Pabbly, IFTTT) — belum ada
- **Notifications** (Discord, Telegram, Slack, Email, Firebase) — belum ada
- **Developer API** (REST/GraphQL) — belum ada; API key bisa dibuat dan
  disimpan sebagai hash, tetapi belum ada API yang memvalidasi/memakainya

### 👥 Team & Settings

- **Team** — UI dan tabel `team_members` ada, tetapi RLS-nya owner-only:
  workspace **belum benar-benar berbagi data antar-user** dan undangan
  belum memberi akses. Anggap fitur team belum ada sampai sharing
  workspace dibangun.
- **API Keys** — Key bisa dibuat; yang disimpan hash SHA-256 + prefix.
  Belum ada Developer API yang memvalidasi key tersebut (lihat Integrations).
- **Audit Logs** — Tabel log ada; cakupan pencatatannya belum lengkap
- **Storage Management** — Usage monitoring

---

## 🛠️ Tech Stack

| Category           | Technology                                       |
| ------------------ | ------------------------------------------------ |
| **Framework**      | Next.js 13.5.1 (App Router) + React 18.2         |
| **Language**       | TypeScript                                       |
| **Database**       | Supabase (PostgreSQL)                            |
| **Auth**           | Supabase Auth                                    |
| **Storage**        | Supabase Storage                                 |
| **Edge Functions** | Supabase Edge Functions (Deno)                   |
| **Styling**        | Tailwind CSS                                     |
| **UI Components**  | shadcn/ui                                        |
| **Animations**     | Framer Motion                                    |
| **Charts**         | Recharts                                         |
| **Icons**          | Lucide React                                     |
| **AI**             | Antrean pribadi Muse (`ai_studio_jobs`); belum ada AI provider |
| **YouTube API**    | YouTube Data API v3, YouTube Analytics API       |

---

## 📦 Project Structure

```
CreatorOS/
├── app/
│   ├── auth/                    # Authentication pages
│   ├── dashboard/              # Main dashboard (App Router)
│   │   ├── ai-studio/          # AI Studio module
│   │   ├── analytics/          # Analytics module
│   │   ├── assets/             # Media library
│   │   ├── automation/         # Workflow automation
│   │   ├── calendar/           # Content calendar
│   │   ├── content/            # Content management
│   │   ├── help/               # Help & support
│   │   ├── projects/           # Project management
│   │   ├── publishing/         # Publishing tools
│   │   ├── research/           # Research tools
│   │   ├── seo-studio/         # SEO optimization
│   │   ├── settings/           # Settings
│   │   ├── tasks/              # Task management
│   │   ├── thumbnail-studio/   # Thumbnail creation
│   │   └── video-studio/       # Video editing
├── components/
│   ├── ui/                     # shadcn/ui components
│   ├── dashboard/              # Dashboard components
│   ├── ai-studio/              # AI Studio components
│   ├── landing/                # Landing page components
│   └── youtube/                # YouTube integration components
├── lib/
│   ├── supabase-client.ts      # Supabase client config
│   ├── auth-context.tsx        # Auth provider
│   ├── nav-config.ts           # Sidebar navigation config
│   ├── youtube.ts              # YouTube API service layer
│   ├── automation.ts           # Automation service layer
│   ├── content.ts              # Content management service
│   ├── dashboard.ts            # Dashboard data service
│   └── ...                     # Other service modules
├── hooks/
│   ├── use-youtube-data.ts     # YouTube data hooks
│   ├── use-youtube-sync.ts     # Sync state hooks
│   ├── use-dashboard-summary.ts
│   ├── use-content-list.ts
│   ├── use-new-video-wizard.ts
│   ├── use-supabase-query.ts
│   ├── use-video-upload.ts
│   └── use-toast.ts            # Toast notifications
├── scripts/
│   ├── ai-studio-jobs.mjs      # Pekerja antrean AI Studio (Muse)
│   └── README-ai-studio-jobs.md
├── supabase/
│   ├── config.toml             # verify_jwt eksplisit per Edge Function
│   ├── functions/              # 13 Edge Functions (Deno)
│   │   ├── _shared/cors.ts     # CORS bersama (ALLOWED_ORIGINS)
│   │   ├── youtube-oauth/      # YouTube OAuth flow
│   │   ├── youtube-sync/       # YouTube data sync
│   │   ├── youtube-analytics/  # Analytics reports
│   │   ├── youtube-keywords/   # Keyword research
│   │   ├── youtube-trending/   # Trending videos + tulis cache
│   │   ├── youtube-competitor/ # Competitor analysis
│   │   ├── youtube-publish/    # Upload/publish ke YouTube
│   │   ├── youtube-download/   # Belum didukung (501 jujur)
│   │   ├── ai-studio/          # Enqueue job antrean Muse (202)
│   │   ├── seo-tools/          # SEO template tools
│   │   ├── thumbnail-tools/    # Thumbnail tools
│   │   ├── video-tools/        # Video tools
│   │   └── video-upload/       # Signed upload video
│   └── migrations/             # Database migrations
├── AUDIT.md                    # Audit fitur/keamanan + status perbaikan
└── TODO.md
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** 18+
- **npm** or **yarn**
- **Supabase** account (free tier works)
- **Google Cloud Console** project (for YouTube API)

### Installation

```bash
# Clone the repository
git clone https://github.com/priambodo596-byte/CreatorOS.git
cd CreatorOS

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local
```

### Environment Variables

Frontend (`.env.local`, contoh lengkap di `.env.example`) hanya butuh:

```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

Sisanya adalah **Supabase Edge Function secrets**, bukan env frontend —
set dengan `supabase secrets set ...`, jangan taruh di `.env.local` dan
jangan commit:

| Secret | Dipakai untuk |
| --- | --- |
| `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` (atau `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) | OAuth YouTube di Edge Functions |
| `YOUTUBE_REDIRECT_URI` | Callback OAuth; harus persis sama dengan Authorized redirect URI di Google Cloud Console |
| `YOUTUBE_API_KEY` | Fallback YouTube Data API (trending/keywords/competitor) bila user belum connect channel; function tetap wajib login |
| `ALLOWED_ORIGINS` | Daftar origin frontend yang diizinkan CORS Edge Functions, dipisah koma. Belum diset = fallback `*` untuk dev/pribadi; wajib diset sebelum launching publik |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Biasanya tersedia otomatis di Edge Functions |

Tidak ada env AI provider yang dipakai kode saat ini (tidak ada
`OPENAI_API_KEY`/`GEMINI_API_KEY`/`ELEVENLABS_API_KEY`/
`NEXT_PUBLIC_GOOGLE_CLIENT_ID`); AI Studio berjalan lewat antrean Muse.

### Database Setup

```bash
# Run Supabase migrations
supabase migration up
```

### Development

```bash
# Start development server
npm run dev

# Start Supabase edge functions locally
supabase functions serve
```

### Build

```bash
npm run build
npm start
```

---

## 🧩 Key Architecture Decisions

### Authentication

- **Supabase Auth** handles session management (email/password, termasuk
  forgot/reset password; guard dashboard saat ini di client, sesi disimpan
  supabase-js di localStorage — belum ada middleware/cookie session)
- YouTube OAuth flow via Supabase Edge Functions with offline token refresh
- Token YouTube hanya terbaca service-role (column privileges); enkripsi
  token at-rest belum ada

### YouTube Integration

- OAuth 2.0 with refresh token rotation
- Full sync pipeline: channels → videos → playlists → comments → analytics
- Rate limiting with exponential backoff (3 retries)
- Daily analytics aggregated in `youtube_analytics_daily` table

### Automation

- Workflow builder UI + CRUD workflow/version/execution di Supabase
- Executor pribadi nyata (`lib/automation-executor.ts` +
  `scripts/automation-worker.mjs` di cron Muse ±2 menit + Edge Function
  `automation-webhook`): langkah AI diantrekan ke `ai_studio_jobs`
  (`params.feature="automation"`) dan execution tetap `running` sampai
  Muse selesai; webhook POST sungguhan; langkah tak didukung gagal jelas.
  Prasyarat deploy: migration `20261216140000_automation_executor.sql`,
  deploy Edge Function, lalu aktifkan worker — urutan dan batas jujurnya di
  `scripts/README-automation-worker.md`

### Security

- Row-Level Security (RLS) on Supabase tables
- Service role key used only in edge functions (never exposed to client)
- Edge Functions memverifikasi JWT user (`auth.getUser`) dan mengambil
  userId dari token, bukan dari body request; CORS dibatasi lewat
  `ALLOWED_ORIGINS` (fallback `*` bila belum diset)
- API keys disimpan sebagai hash SHA-256 (bukan terenkripsi; memang tidak
  perlu bisa dibaca balik), tetapi belum ada API yang memvalidasinya
- Bucket storage saat ini publik: listing anon sudah dicabut, tetapi siapa
  pun yang tahu URL persis file tetap bisa mengunduhnya. Private bucket +
  signed URL adalah keputusan terpisah sebelum launching

---

## 🔄 Database Schema

Key tables (managed via Supabase migrations):

| Table                     | Purpose                         |
| ------------------------- | ------------------------------- |
| `youtube_connections`     | OAuth tokens per user           |
| `youtube_channels`        | Synced channel data             |
| `youtube_videos`          | Video metadata & stats          |
| `youtube_playlists`       | Playlist data                   |
| `youtube_comments`        | Comment threads                 |
| `youtube_analytics_daily` | Daily analytics                 |
| `youtube_sync_logs`       | Sync job history                |
| `workflows`               | Automation workflow definitions |
| `workflow_versions`       | Version snapshots               |
| `workflow_executions`     | Execution history               |
| `scheduled_jobs`          | Cron job scheduling             |
| `activity_logs`           | Global audit trail              |
| `content_items`           | Content management              |
| `projects`                | Project management              |
| `api_keys`                | Developer API keys              |
| `team_members`            | Team management                 |

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

---

## 📄 License

This project is licensed under the MIT License.

---

## 🙏 Acknowledgments

- [Next.js](https://nextjs.org/)
- [Supabase](https://supabase.com/)
- [shadcn/ui](https://ui.shadcn.com/)
- [Framer Motion](https://www.framer.com/motion/)
- [Recharts](https://recharts.org/)
- [Lucide Icons](https://lucide.dev/)
- [Tailwind CSS](https://tailwindcss.com/)
