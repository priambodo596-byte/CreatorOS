-- Navtab Pengaturan > Model AI: kategori Model Video AI (Vegetable World).
--
-- Keamanan mengikuti pola email_settings / facebook_app_secret:
-- - Tabel deny-all untuk anon/authenticated (RLS aktif, tanpa policy,
--   semua privilege dicabut); hanya service_role (Edge Function
--   video-model-settings) yang bisa membaca/menulis.
-- - API key provider video disimpan terenkripsi AES-GCM (ciphertext +
--   IV, base64). Kunci enkripsi secret Edge Function
--   EMAIL_SETTINGS_ENCRYPTION_KEY (dipakai bersama), tidak pernah
--   masuk database/browser.
-- - Browser hanya menerima status "key tersimpan/tidak" + model
--   terpilih, tidak pernah nilai API key.
-- - Siapa yang boleh baca/ubah dicek di Edge Function terhadap
--   allowlist landing_editors (rio@creatoros.local).
-- - Pipeline gaya yang butuh model video AI (vegetable-world)
--   menyimpan gaya + model terpilih di video_pipelines.

CREATE TABLE IF NOT EXISTS public.video_model_keys (
  provider text PRIMARY KEY,
  api_key_ciphertext text,
  api_key_iv text,
  selected_model text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.video_model_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.video_model_keys FROM PUBLIC;
REVOKE ALL ON TABLE public.video_model_keys FROM anon;
REVOKE ALL ON TABLE public.video_model_keys FROM authenticated;
GRANT ALL ON TABLE public.video_model_keys TO service_role;

COMMENT ON TABLE public.video_model_keys IS
  'API key provider model video AI terenkripsi AES-GCM, service_role only, tidak pernah dibaca browser.';

ALTER TABLE public.video_pipelines
  ADD COLUMN IF NOT EXISTS style text NOT NULL DEFAULT 'karakter-2d',
  ADD COLUMN IF NOT EXISTS video_model text;
