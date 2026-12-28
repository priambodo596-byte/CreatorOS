-- Mode app TikTok Sandbox/Production, diminta Rio 2026-12-28 setelah
-- app production lulus review: peringatan panel hanya untuk pasangan
-- mode/key yang tidak cocok. Mode tersimpan di kredensial dan di
-- koneksi, supaya ganti key/mode memutus koneksi lama (token Sandbox
-- tidak berlaku untuk key Production dan sebaliknya).
ALTER TABLE public.tiktok_app_credentials
  ADD COLUMN IF NOT EXISTS mode text
  CHECK (mode IN ('sandbox', 'production'));
UPDATE public.tiktok_app_credentials
SET mode = CASE WHEN client_key LIKE 'sb%' THEN 'sandbox' ELSE 'production' END
WHERE mode IS NULL;

ALTER TABLE public.tiktok_connections
  ADD COLUMN IF NOT EXISTS app_mode text
  CHECK (app_mode IN ('sandbox', 'production'));
UPDATE public.tiktok_connections c
SET app_mode = cred.mode
FROM public.tiktok_app_credentials cred
WHERE cred.id = 1 AND c.app_mode IS NULL;
