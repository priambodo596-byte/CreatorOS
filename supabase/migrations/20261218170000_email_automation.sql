-- Otomatisasi email CreatorOS: aturan + antrean/riwayat.
-- Semua tabel service_role only; browser lewat Edge Function
-- email-mailbox setelah cek allowlist admin.
-- Aturan bawaan TIDAK aktif: Rio harus menyetujui dan mengaktifkan
-- sendiri di Kotak Email > Otomatisasi.

CREATE TABLE IF NOT EXISTS public.email_automation_rules (
  key text PRIMARY KEY,
  name text NOT NULL,
  trigger_type text NOT NULL,
  description text NOT NULL DEFAULT '',
  template_id uuid REFERENCES public.email_templates(id) ON DELETE SET NULL,
  template_name text NOT NULL,
  sender text NOT NULL DEFAULT 'halo@creatoros.biz.id'
    CHECK (sender IN ('halo@creatoros.biz.id', 'admin@creatoros.biz.id')),
  delay_minutes integer NOT NULL DEFAULT 0 CHECK (delay_minutes >= 0 AND delay_minutes <= 43200),
  enabled boolean NOT NULL DEFAULT false,
  available boolean NOT NULL DEFAULT true,
  unavailable_reason text,
  approved_at timestamptz,
  approved_by text,
  last_run_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.email_automation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_key text NOT NULL REFERENCES public.email_automation_rules(key) ON DELETE CASCADE,
  recipient text NOT NULL,
  recipient_name text NOT NULL DEFAULT '',
  variables jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_type text NOT NULL DEFAULT 'manual',
  source_id text,
  dedupe_key text NOT NULL UNIQUE,
  scheduled_for timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_automation_jobs_due
  ON public.email_automation_jobs (status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_email_automation_jobs_rule
  ON public.email_automation_jobs (rule_key, created_at DESC);

ALTER TABLE public.email_automation_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_automation_rules FROM PUBLIC;
REVOKE ALL ON TABLE public.email_automation_rules FROM anon;
REVOKE ALL ON TABLE public.email_automation_rules FROM authenticated;
GRANT ALL ON TABLE public.email_automation_rules TO service_role;

ALTER TABLE public.email_automation_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_automation_jobs FROM PUBLIC;
REVOKE ALL ON TABLE public.email_automation_jobs FROM anon;
REVOKE ALL ON TABLE public.email_automation_jobs FROM authenticated;
GRANT ALL ON TABLE public.email_automation_jobs TO service_role;

INSERT INTO public.email_automation_rules
  (key, name, trigger_type, description, template_name, sender, delay_minutes, available, unavailable_reason)
VALUES
  ('welcome', 'Sambutan pengguna baru', 'user_signup',
   'Dikirim setelah pengguna baru berhasil daftar di CreatorOS.',
   'Sambutan Pengguna Baru', 'halo@creatoros.biz.id', 0, true, NULL),
  ('verification', 'Verifikasi email', 'auth_confirmation',
   'Email konfirmasi pendaftaran dari Supabase Auth.',
   'Verifikasi Email', 'halo@creatoros.biz.id', 0, false,
   'Belum aktif: konfirmasi email Supabase Auth saat ini dimatikan (akun langsung aktif) dan SMTP/template Auth belum disinkronkan ke mail CreatorOS. Template siap, tetapi mengaktifkan aturan ini saja tidak mengubah email Auth.'),
  ('password_reset', 'Reset kata sandi', 'auth_recovery',
   'Email tautan reset kata sandi dari Supabase Auth.',
   'Reset Kata Sandi', 'halo@creatoros.biz.id', 0, false,
   'Belum aktif sebagai template CreatorOS: tautan reset dibuat dan dikirim Supabase Auth, sedangkan SMTP/template Auth belum disinkronkan ke mail CreatorOS. Template siap untuk disinkronkan.'),
  ('meeting_reminder', 'Pengingat meeting', 'scheduled_meeting',
   'Dikirim sebelum jadwal meeting yang dicatat di tab Otomatisasi.',
   'Pengingat Meeting', 'halo@creatoros.biz.id', 60, true, NULL),
  ('offer_followup', 'Follow-up penawaran', 'offer_sent',
   'Dikirim beberapa hari setelah email Penawaran Kerja Sama Brand terkirim dari Kotak Email.',
   'Follow-up Penawaran Kerja Sama', 'halo@creatoros.biz.id', 4320, true, NULL),
  ('payment_reminder', 'Pengingat pembayaran', 'invoice_due',
   'Dikirim sebelum jatuh tempo invoice yang dicatat di tab Otomatisasi.',
   'Pengingat Pembayaran', 'admin@creatoros.biz.id', 4320, true, NULL)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  trigger_type = EXCLUDED.trigger_type,
  description = EXCLUDED.description,
  available = EXCLUDED.available,
  unavailable_reason = EXCLUDED.unavailable_reason,
  updated_at = now();

-- Hubungkan ke template yang sudah terpasang bila ada.
UPDATE public.email_automation_rules r
SET template_id = t.id
FROM public.email_templates t
WHERE lower(t.name) = lower(r.template_name)
  AND r.template_id IS NULL;

-- Pemicu nyata sambutan: baris pengguna baru di auth.users.
-- Hanya mengantre bila aturan aktif dan sudah disetujui Rio.
CREATE OR REPLACE FUNCTION public.queue_welcome_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rule public.email_automation_rules%ROWTYPE;
  display_name text;
BEGIN
  IF NEW.email IS NULL OR btrim(NEW.email) = '' THEN
    RETURN NEW;
  END IF;
  SELECT * INTO rule
  FROM public.email_automation_rules
  WHERE key = 'welcome' AND enabled = true AND approved_at IS NOT NULL;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  display_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    split_part(NEW.email, '@', 1)
  );
  INSERT INTO public.email_automation_jobs
    (rule_key, recipient, recipient_name, variables, source_type, source_id, dedupe_key, scheduled_for)
  VALUES
    ('welcome', lower(NEW.email), display_name,
     jsonb_build_object('nama', display_name),
     'auth_user', NEW.id::text, 'welcome:' || NEW.id::text,
     now() + make_interval(mins => rule.delay_minutes))
  ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Kegagalan antre email tidak boleh menggagalkan pendaftaran.
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS creatoros_welcome_email ON auth.users;
CREATE TRIGGER creatoros_welcome_email
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.queue_welcome_email();

COMMENT ON TABLE public.email_automation_rules IS
  'Aturan otomatisasi email CreatorOS; service_role only, aktif hanya setelah approval Rio.';
COMMENT ON TABLE public.email_automation_jobs IS
  'Antrean dan riwayat email otomatis CreatorOS; service_role only.';
