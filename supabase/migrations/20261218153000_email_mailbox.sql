-- Kotak Email CreatorOS: akun mail, template, dan log kirim.
--
-- Keamanan mengikuti pola email_settings:
-- - Semua tabel deny-all untuk anon/authenticated (RLS aktif, tanpa
--   policy, semua privilege dicabut); hanya service_role (Edge Function
--   email-mailbox) yang bisa membaca/menulis.
-- - Kata sandi akun mail disimpan terenkripsi AES-GCM (ciphertext + IV,
--   base64). Kunci enkripsi hidup sebagai secret Edge Function
--   EMAIL_SETTINGS_ENCRYPTION_KEY, tidak pernah masuk database/browser.
-- - Browser hanya menerima status "kata sandi tersimpan/tidak",
--   tidak pernah nilai kata sandi.
-- - Siapa yang boleh memakai kotak email dicek di Edge Function
--   terhadap allowlist landing_editors.

CREATE TABLE IF NOT EXISTS public.email_accounts (
  address text PRIMARY KEY
    CHECK (address IN ('halo@creatoros.biz.id', 'admin@creatoros.biz.id')),
  display_name text NOT NULL DEFAULT 'CreatorOS',
  reply_to text,
  signature text,
  password_ciphertext text,
  password_iv text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  subject text NOT NULL DEFAULT '',
  body_html text NOT NULL DEFAULT '',
  body_text text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.email_sent_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_address text NOT NULL,
  to_addresses text NOT NULL,
  subject text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('sukses', 'gagal')),
  message text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  sent_by text
);

ALTER TABLE public.email_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_accounts FROM PUBLIC;
REVOKE ALL ON TABLE public.email_accounts FROM anon;
REVOKE ALL ON TABLE public.email_accounts FROM authenticated;
GRANT ALL ON TABLE public.email_accounts TO service_role;

ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_templates FROM PUBLIC;
REVOKE ALL ON TABLE public.email_templates FROM anon;
REVOKE ALL ON TABLE public.email_templates FROM authenticated;
GRANT ALL ON TABLE public.email_templates TO service_role;

ALTER TABLE public.email_sent_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_sent_log FROM PUBLIC;
REVOKE ALL ON TABLE public.email_sent_log FROM anon;
REVOKE ALL ON TABLE public.email_sent_log FROM authenticated;
GRANT ALL ON TABLE public.email_sent_log TO service_role;

-- Seed kedua akun supaya Kotak Email langsung menampilkan akun yang
-- benar; kata sandi kosong sampai di-provision/disimpan admin.
INSERT INTO public.email_accounts (address, display_name)
VALUES
  ('halo@creatoros.biz.id', 'CreatorOS'),
  ('admin@creatoros.biz.id', 'CreatorOS Admin')
ON CONFLICT (address) DO NOTHING;

COMMENT ON TABLE public.email_accounts IS
  'Akun mail CreatorOS; kata sandi terenkripsi AES-GCM, service_role only, tidak pernah dibaca browser.';
COMMENT ON TABLE public.email_templates IS
  'Template email Kotak Email CreatorOS; service_role only, diakses lewat Edge Function email-mailbox.';
COMMENT ON TABLE public.email_sent_log IS
  'Log pengiriman Kotak Email CreatorOS; service_role only, diakses lewat Edge Function email-mailbox.';
