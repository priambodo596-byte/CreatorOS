-- Pengelolaan pengguna untuk pemilik CreatorOS.
-- - Trigger di auth.users mencatat setiap pendaftaran baru ke
--   owner_signup_notifications (badge sidebar + email ke admin@).
-- - owner_settings: saklar pemberitahuan email ke pemilik.
--   Ini BUKAN otomatisasi email ke pengguna (sambutan dsb tetap
--   nonaktif sesuai keputusan Rio); ini pemberitahuan ke pemilik.
-- Semua tabel service_role only; browser lewat Edge Function
-- owner-users setelah cek allowlist landing_editors.

CREATE TABLE IF NOT EXISTS public.owner_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

INSERT INTO public.owner_settings (key, value)
VALUES ('notify_new_user_email', '{"enabled": true}'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.owner_signup_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  email text NOT NULL,
  source text NOT NULL DEFAULT 'signup'
    CHECK (source IN ('signup', 'existing')),
  signed_up_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz,
  email_sent_at timestamptz,
  email_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_owner_signup_notifications_unseen
  ON public.owner_signup_notifications (seen_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_owner_signup_notifications_pending_email
  ON public.owner_signup_notifications (email_sent_at, created_at);

ALTER TABLE public.owner_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_signup_notifications ENABLE ROW LEVEL SECURITY;
-- Tanpa policy: anon/authenticated ditolak, service_role saja.

CREATE OR REPLACE FUNCTION public.owner_notify_new_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.owner_signup_notifications
    (user_id, email, source, signed_up_at)
  VALUES (NEW.id, COALESCE(NEW.email, ''), 'signup', NEW.created_at);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Jangan pernah menggagalkan pendaftaran pengguna.
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_owner_notify ON auth.users;
CREATE TRIGGER on_auth_user_created_owner_notify
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.owner_notify_new_signup();

-- Pengguna yang sudah terdaftar sebelum fitur ini: catat sebagai
-- sudah dilihat dan tidak diemail, supaya badge hanya menghitung
-- pendaftar baru sesudah fitur dipasang.
INSERT INTO public.owner_signup_notifications
  (user_id, email, source, signed_up_at, seen_at, email_sent_at)
SELECT u.id, COALESCE(u.email, ''), 'existing', u.created_at, now(), now()
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.owner_signup_notifications n
  WHERE n.user_id = u.id
);
