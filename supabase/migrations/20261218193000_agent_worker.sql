-- Worker agen server CreatorOS (Rio, 2026-12-18): job teks agen
-- dikerjakan worker selalu-nyala di VPS Rio lewat Edge Function
-- agent-worker, tidak lagi menunggu antrean Muse. Muse hanya
-- cadangan/pemantau bila provider gagal.
--
-- - text_model_keys: API key provider teks (VPS Murah) terenkripsi
--   AES-GCM, pola video_model_keys: RLS deny-all untuk
--   anon/authenticated, hanya service_role (Edge Function
--   agent-worker) yang bisa membaca/menulis. Kunci enkripsi secret
--   Edge Function EMAIL_SETTINGS_ENCRYPTION_KEY (dipakai bersama),
--   tidak pernah masuk database/browser. Browser hanya menerima
--   status "key tersimpan/tidak", tidak pernah nilai API key.
--   Siapa yang boleh simpan/hapus dicek di Edge Function terhadap
--   allowlist landing_editors.
-- - agent_worker_status: heartbeat worker agen server (satu baris
--   id=1). Pengguna login boleh membaca statusnya (kartu status di
--   Pengaturan > Model AI); menulis hanya service_role.

CREATE TABLE IF NOT EXISTS public.text_model_keys (
  provider text PRIMARY KEY,
  api_key_ciphertext text,
  api_key_iv text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

ALTER TABLE public.text_model_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.text_model_keys FROM PUBLIC;
REVOKE ALL ON TABLE public.text_model_keys FROM anon;
REVOKE ALL ON TABLE public.text_model_keys FROM authenticated;
GRANT ALL ON TABLE public.text_model_keys TO service_role;

COMMENT ON TABLE public.text_model_keys IS
  'API key provider teks (VPS Murah) terenkripsi AES-GCM, service_role only, tidak pernah dibaca browser.';

CREATE TABLE IF NOT EXISTS public.agent_worker_status (
  id int PRIMARY KEY,
  last_seen_at timestamptz,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.agent_worker_status ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.agent_worker_status FROM PUBLIC;
REVOKE ALL ON TABLE public.agent_worker_status FROM anon;
REVOKE ALL ON TABLE public.agent_worker_status FROM authenticated;
GRANT SELECT ON TABLE public.agent_worker_status TO authenticated;
GRANT ALL ON TABLE public.agent_worker_status TO service_role;

DROP POLICY IF EXISTS "agent_worker_status_authenticated_select"
  ON public.agent_worker_status;
CREATE POLICY "agent_worker_status_authenticated_select"
  ON public.agent_worker_status
  FOR SELECT
  TO authenticated
  USING (true);

COMMENT ON TABLE public.agent_worker_status IS
  'Heartbeat worker agen server CreatorOS (baris id=1); dibaca pengguna login, ditulis service_role saja.';

INSERT INTO public.agent_worker_status (id, last_seen_at, detail)
VALUES (1, NULL, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;
