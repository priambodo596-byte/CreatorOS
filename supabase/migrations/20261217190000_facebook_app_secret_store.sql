-- App Secret Meta ditempel Rio dari HP lewat CreatorOS (dashboard
-- Supabase terlalu kecil di HP). Nilai hanya hidup server-side:
-- tabel ini deny-all untuk anon/authenticated (RLS aktif, tanpa
-- policy, semua privilege dicabut); hanya service_role (Edge
-- Function) yang bisa membaca/menulis. Browser tidak pernah
-- menerima nilai secret kembali, hanya status terpasang/tidak.
CREATE TABLE IF NOT EXISTS public.facebook_app_secret (
  id integer PRIMARY KEY CHECK (id = 1),
  app_secret text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
ALTER TABLE public.facebook_app_secret ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.facebook_app_secret FROM PUBLIC;
REVOKE ALL ON TABLE public.facebook_app_secret FROM anon;
REVOKE ALL ON TABLE public.facebook_app_secret FROM authenticated;
GRANT ALL ON TABLE public.facebook_app_secret TO service_role;
COMMENT ON TABLE public.facebook_app_secret IS
  'Meta App Secret ditempel admin dari CreatorOS; service_role only, never readable by browser.';

-- Allowlist email yang boleh menempel/menghapus App Secret dari UI.
-- Sign-up CreatorOS terbuka, jadi authenticated saja tidak cukup.
-- Sama seperti tabel secret: deny-all untuk browser, dikelola
-- lewat SQL/service-role saja, dicek di Edge Function.
CREATE TABLE IF NOT EXISTS public.facebook_secret_admins (
  email text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.facebook_secret_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.facebook_secret_admins FROM PUBLIC;
REVOKE ALL ON TABLE public.facebook_secret_admins FROM anon;
REVOKE ALL ON TABLE public.facebook_secret_admins FROM authenticated;
GRANT ALL ON TABLE public.facebook_secret_admins TO service_role;
INSERT INTO public.facebook_secret_admins (email)
VALUES ('rio@creatoros.local')
ON CONFLICT (email) DO NOTHING;
COMMENT ON TABLE public.facebook_secret_admins IS
  'Allowlist email yang boleh mengelola Meta App Secret dari CreatorOS. Service_role only.';
