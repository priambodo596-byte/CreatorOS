-- Menu Pengaturan > Email: konfigurasi SMTP CreatorOS
-- (mail.creatoros.biz.id, akun halo@ / admin@creatoros.biz.id).
--
-- Keamanan mengikuti pola facebook_app_secret:
-- - Tabel deny-all untuk anon/authenticated (RLS aktif, tanpa policy,
--   semua privilege dicabut); hanya service_role (Edge Function
--   email-settings) yang bisa membaca/menulis.
-- - Kata sandi SMTP disimpan terenkripsi AES-GCM (ciphertext + IV,
--   base64). Kunci enkripsi hidup sebagai secret Edge Function
--   EMAIL_SETTINGS_ENCRYPTION_KEY, tidak pernah masuk database/browser.
-- - Browser hanya menerima status "kata sandi tersimpan/tidak",
--   tidak pernah nilai kata sandi.
-- - Siapa yang boleh baca/ubah dicek di Edge Function terhadap
--   allowlist landing_editors (rio@creatoros.local), karena sign-up
--   CreatorOS terbuka sehingga authenticated saja tidak cukup.
-- - Riwayat tes kirim terakhir (waktu, tujuan, status, pesan awam)
--   disimpan di baris yang sama untuk ditampilkan di halaman Email.

CREATE TABLE IF NOT EXISTS public.email_settings (
  id integer PRIMARY KEY CHECK (id = 1),
  host text NOT NULL DEFAULT 'mail.creatoros.biz.id',
  port integer NOT NULL DEFAULT 587 CHECK (port BETWEEN 1 AND 65535),
  security text NOT NULL DEFAULT 'starttls'
    CHECK (security IN ('starttls', 'tls')),
  username text NOT NULL DEFAULT 'halo@creatoros.biz.id',
  password_ciphertext text,
  password_iv text,
  from_name text NOT NULL DEFAULT 'CreatorOS',
  from_address text NOT NULL DEFAULT 'halo@creatoros.biz.id',
  test_recipient text,
  last_test_at timestamptz,
  last_test_to text,
  last_test_status text CHECK (last_test_status IN ('sukses', 'gagal')),
  last_test_message text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_settings FROM PUBLIC;
REVOKE ALL ON TABLE public.email_settings FROM anon;
REVOKE ALL ON TABLE public.email_settings FROM authenticated;
GRANT ALL ON TABLE public.email_settings TO service_role;

-- Seed baris bawaan supaya halaman Email langsung menampilkan
-- konfigurasi awal yang benar; kata sandi kosong sampai Rio mengisinya.
INSERT INTO public.email_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE public.email_settings IS
  'Konfigurasi SMTP CreatorOS; kata sandi terenkripsi AES-GCM, service_role only, tidak pernah dibaca browser.';
