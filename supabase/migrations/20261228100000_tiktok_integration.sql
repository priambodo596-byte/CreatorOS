-- Integrasi TikTok (Login Kit + Content Posting API), diminta Rio
-- 2026-12-28. Client key adalah identifier (boleh ditampilkan ke
-- pemilik); client secret dan token user tersimpan terenkripsi
-- AES-GCM server-side dan tidak pernah kembali ke browser.
-- Semua tabel deny-all untuk anon/authenticated; hanya service_role
-- (Edge Function tiktok-oauth) yang membaca/menulis, pola sama
-- facebook_app_secret. Status tampil lewat Edge Function.
CREATE TABLE IF NOT EXISTS public.tiktok_app_credentials (
  id integer PRIMARY KEY CHECK (id = 1),
  client_key text NOT NULL,
  client_secret_enc jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
ALTER TABLE public.tiktok_app_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tiktok_app_credentials FROM PUBLIC;
REVOKE ALL ON TABLE public.tiktok_app_credentials FROM anon;
REVOKE ALL ON TABLE public.tiktok_app_credentials FROM authenticated;
GRANT ALL ON TABLE public.tiktok_app_credentials TO service_role;
COMMENT ON TABLE public.tiktok_app_credentials IS
  'TikTok app client key + encrypted client secret; service_role only, secret never readable by browser.';

CREATE TABLE IF NOT EXISTS public.tiktok_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  open_id text,
  display_name text,
  avatar_url text,
  scopes text,
  status text NOT NULL DEFAULT 'connected',
  access_token_enc jsonb,
  refresh_token_enc jsonb,
  token_expires_at timestamptz,
  refresh_expires_at timestamptz,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tiktok_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tiktok_connections FROM PUBLIC;
REVOKE ALL ON TABLE public.tiktok_connections FROM anon;
REVOKE ALL ON TABLE public.tiktok_connections FROM authenticated;
GRANT ALL ON TABLE public.tiktok_connections TO service_role;
COMMENT ON TABLE public.tiktok_connections IS
  'TikTok OAuth connection; tokens encrypted, service_role only, never readable by browser.';

-- Riwayat upload TikTok (draft inbox / direct post) supaya status
-- terlihat di Pusat Integrasi dan Pusat Upload. Publish hanya atas
-- tombol eksplisit Rio; tidak ada jalur otomatis.
CREATE TABLE IF NOT EXISTS public.tiktok_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  publish_id text,
  mode text NOT NULL CHECK (mode IN ('draft', 'direct')),
  title text,
  privacy_level text,
  status text NOT NULL DEFAULT 'PROCESSING_UPLOAD',
  error_message text,
  video_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tiktok_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tiktok_uploads FROM PUBLIC;
REVOKE ALL ON TABLE public.tiktok_uploads FROM anon;
REVOKE ALL ON TABLE public.tiktok_uploads FROM authenticated;
GRANT ALL ON TABLE public.tiktok_uploads TO service_role;
CREATE INDEX IF NOT EXISTS tiktok_uploads_user_created_idx
  ON public.tiktok_uploads (user_id, created_at DESC);
COMMENT ON TABLE public.tiktok_uploads IS
  'TikTok upload history (draft/direct) with publish status; service_role only.';
