-- Diagnostik callback Facebook OAuth: membuktikan percobaan sampai
-- ke CreatorOS atau berhenti di dialog Meta. Tanpa token/secret/code.
CREATE TABLE IF NOT EXISTS public.facebook_oauth_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  stage text NOT NULL,
  config_id text,
  redirect_uri text,
  error_code text,
  error_message text,
  pages_count integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.facebook_oauth_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.facebook_oauth_attempts FROM PUBLIC;
REVOKE ALL ON TABLE public.facebook_oauth_attempts FROM anon;
REVOKE ALL ON TABLE public.facebook_oauth_attempts FROM authenticated;
GRANT ALL ON TABLE public.facebook_oauth_attempts TO service_role;
CREATE INDEX IF NOT EXISTS facebook_oauth_attempts_user_created_idx
  ON public.facebook_oauth_attempts (user_id, created_at DESC);
COMMENT ON TABLE public.facebook_oauth_attempts IS
  'Facebook OAuth diagnostic stages; service_role only, never stores token/secret/code.';
