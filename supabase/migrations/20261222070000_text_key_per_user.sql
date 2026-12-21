-- Aturan Rio 2026-12-22: setiap member CreatorOS membeli saldo sendiri
-- di vpsmurah.co.id dan memakai API key teks miliknya sendiri.
-- text_model_keys menjadi per pengguna: PK (user_id, provider).
-- Baris lama milik Rio dipetakan dari updated_by ke auth.users;
-- baris tanpa pemilik jelas dihapus agar tidak ada kunci bersama.
ALTER TABLE public.text_model_keys
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;

UPDATE public.text_model_keys k
SET user_id = u.id
FROM auth.users u
WHERE k.user_id IS NULL AND lower(u.email) = lower(k.updated_by);

DELETE FROM public.text_model_keys WHERE user_id IS NULL;

ALTER TABLE public.text_model_keys ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.text_model_keys DROP CONSTRAINT IF EXISTS text_model_keys_pkey;
ALTER TABLE public.text_model_keys
  ADD CONSTRAINT text_model_keys_pkey PRIMARY KEY (user_id, provider);

COMMENT ON TABLE public.text_model_keys IS
  'API key teks VPS Murah per pengguna, terenkripsi AES-GCM, service_role only, tidak pernah dibaca browser. Setiap member memakai saldo dan key miliknya sendiri.';
