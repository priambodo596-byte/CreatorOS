-- Facebook Login for Business (aplikasi tipe Business) mewajibkan
-- configuration_id dari dashboard Meta; parameter scope bebas ditolak
-- Meta dengan halaman kesalahan generik. Config ID bukan secret, tapi
-- disimpan server-side bersama App Secret agar hanya admin yang mengubah.
ALTER TABLE public.facebook_app_secret
  ADD COLUMN IF NOT EXISTS login_config_id text;
COMMENT ON COLUMN public.facebook_app_secret.login_config_id IS
  'Configuration ID Facebook Login for Business (bukan secret); auth-url memakainya menggantikan scope.';
