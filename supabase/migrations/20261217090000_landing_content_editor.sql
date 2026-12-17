/*
# Editor halaman utama: landing_content + landing_editors

Konten halaman awal (judul, subjudul, tombol, daftar fitur, CTA) pindah
dari kode statis ke satu baris JSON di landing_content supaya Rio bisa
mengubahnya dari dashboard (Sistem > Pengaturan > Halaman Utama) tanpa
deploy ulang. Halaman utama membaca baris ini dengan anon key; bila
baris kosong/gagal, halaman memakai konten bawaan di
lib/landing-content.ts (identik dengan seed di bawah).

Keamanan:
- landing_content: publik (anon + authenticated) hanya SELECT.
  INSERT/UPDATE hanya untuk email yang terdaftar di landing_editors.
  Sign-up CreatorOS terbuka, jadi "authenticated" saja tidak cukup —
  akun baru tidak boleh bisa mengubah halaman utama.
- landing_editors: user terautentikasi hanya bisa membaca baris
  emailnya sendiri (untuk UI menampilkan status izin dengan jujur).
  Tidak ada policy tulis untuk browser; daftar editor dikelola lewat
  SQL/service-role saja.
- Seed editor: rio@creatoros.local (pemilik workspace).

Idempotent: CREATE TABLE IF NOT EXISTS, policy di-drop dulu sebelum
dibuat ulang, seed ON CONFLICT DO NOTHING supaya menjalankan ulang
migrasi tidak menimpa suntingan Rio.
*/

CREATE TABLE IF NOT EXISTS public.landing_content (
  id integer PRIMARY KEY CHECK (id = 1),
  content jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.landing_editors (
  email text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.landing_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landing_editors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS landing_content_public_read ON public.landing_content;
CREATE POLICY landing_content_public_read
  ON public.landing_content
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS landing_content_editor_insert ON public.landing_content;
CREATE POLICY landing_content_editor_insert
  ON public.landing_content
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.landing_editors e
      WHERE e.email = (auth.jwt() ->> 'email')
    )
  );

DROP POLICY IF EXISTS landing_content_editor_update ON public.landing_content;
CREATE POLICY landing_content_editor_update
  ON public.landing_content
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.landing_editors e
      WHERE e.email = (auth.jwt() ->> 'email')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.landing_editors e
      WHERE e.email = (auth.jwt() ->> 'email')
    )
  );

DROP POLICY IF EXISTS landing_editors_read_own ON public.landing_editors;
CREATE POLICY landing_editors_read_own
  ON public.landing_editors
  FOR SELECT
  TO authenticated
  USING (email = (auth.jwt() ->> 'email'));

GRANT SELECT ON TABLE public.landing_content TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.landing_content TO authenticated;
GRANT SELECT ON TABLE public.landing_editors TO authenticated;

INSERT INTO public.landing_editors (email)
VALUES ('rio@creatoros.local')
ON CONFLICT (email) DO NOTHING;

-- Seed = konten halaman utama yang tampil sebelum editor ini ada,
-- persis sama, supaya tidak ada perubahan visual sebelum Rio mengedit.
INSERT INTO public.landing_content (id, content)
VALUES (
  1,
  '{
    "eyebrow": "Workspace pribadi kreator YouTube",
    "title": "Satu workspace untuk mengelola channel YouTube-mu.",
    "subtitle": "CreatorOS menyatukan riset tren, antrean AI Studio yang dikerjakan Muse, editor video dan clipper, transkripsi subtitle, Upload Center, analytics channel, dan automation — tanpa berpindah-pindah alat untuk satu video.",
    "note": "Workspace pribadi, bukan layanan publik — tidak ada paket berbayar atau langganan di sini.",
    "primaryButton": { "label": "Masuk ke workspace", "href": "/auth/sign-in" },
    "secondaryButton": { "label": "Buat akun", "href": "/auth/sign-up" },
    "featuresTitle": "Fitur yang benar-benar ada",
    "featuresIntro": "Setiap fitur di samping sudah berjalan di dashboard dan dipakai untuk mengelola channel. Tidak ada fitur pajangan: yang belum ada tidak ditulis di sini.",
    "features": [
      { "icon": "TrendingUp", "title": "Riset tren YouTube", "description": "Lihat topik yang sedang naik, riset kata kunci, dan analisis channel lain, lalu olah hasilnya menjadi ide video dan hook." },
      { "icon": "ListChecks", "title": "AI Studio", "description": "Kirim pekerjaan seperti script, hook, judul, atau deskripsi ke antrean. Pekerjaan dikerjakan Muse dan hasilnya muncul kembali di halaman fitur tempat kamu memintanya, lengkap dengan statusnya." },
      { "icon": "Scissors", "title": "Video Editor & AI Clipper", "description": "Susun video di timeline editor, atau potong video milikmu sendiri menjadi klip vertikal pendek dari momen-momen terbaiknya." },
      { "icon": "Captions", "title": "Transkripsi & subtitle", "description": "Ubah suara di video menjadi teks dan file subtitle SRT/VTT berbahasa Indonesia yang siap dipakai." },
      { "icon": "Upload", "title": "Upload Center", "description": "Unggah video ke YouTube dari satu tempat: judul, deskripsi, thumbnail, dan subtitle diatur sebelum video diterbitkan." },
      { "icon": "BarChart3", "title": "Analytics channel", "description": "Pantau performa channel Pridev yang terhubung — subscriber, penayangan, dan video — dari data hasil sinkronisasi YouTube." },
      { "icon": "Workflow", "title": "Automation", "description": "Rangkai langkah-langkah berulang menjadi workflow, misalnya mengirim pekerjaan ke AI Studio atau memanggil webhook, dan lihat hasil setiap langkahnya." }
    ],
    "ctaTitle": "Lanjutkan pekerjaan channel-mu di dashboard.",
    "ctaDescription": "Masuk dengan akunmu untuk membuka riset, antrean AI Studio, editor video, dan analytics dalam satu tempat.",
    "ctaPrimaryButton": { "label": "Masuk", "href": "/auth/sign-in" },
    "ctaSecondaryButton": { "label": "Buat akun", "href": "/auth/sign-up" }
  }'::jsonb
)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE public.landing_content IS
  'Satu baris (id=1) konten halaman utama CreatorOS, diedit dari dashboard Sistem > Pengaturan > Halaman Utama. Publik hanya membaca.';
COMMENT ON TABLE public.landing_editors IS
  'Allowlist email yang boleh mengubah landing_content. Dikelola lewat SQL/service-role, bukan dari browser.';
