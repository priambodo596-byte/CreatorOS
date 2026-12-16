/*
# AI Studio personal job queue (ai_studio_jobs)

CreatorOS is personal-first: AI Studio requests from the UI are queued here
and worked by Muse (Rio's personal agent) via scripts/ai-studio-jobs.mjs
using the service-role key. There is no AI provider behind AI Studio yet;
when CreatorOS launches for sale, the worker side can be swapped for a
Composio Platform / provider integration without changing this table shape.

Idempotent: safe to re-run. RLS is owner-scoped; the frontend (authenticated)
can insert/select/update/delete only its own jobs. The service role bypasses
RLS to list pending jobs across the (single) owner and write results.
*/

CREATE TABLE IF NOT EXISTS public.ai_studio_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('chat', 'script', 'storyboard', 'hook', 'cta', 'rewrite', 'translate')),
  prompt text NOT NULL DEFAULT '',
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done', 'failed')),
  result_text text,
  result jsonb,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz
);

-- In case an earlier partial version of the table exists, add any missing
-- columns so re-running this migration converges on the shape above.
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS prompt text NOT NULL DEFAULT '';
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS params jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS result_text text;
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS result jsonb;
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS error_message text;
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE public.ai_studio_jobs ADD COLUMN IF NOT EXISTS completed_at timestamptz;

ALTER TABLE public.ai_studio_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ai_studio_jobs FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_studio_jobs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_studio_jobs TO authenticated;
GRANT ALL ON TABLE public.ai_studio_jobs TO service_role;

DROP POLICY IF EXISTS "select_own_ai_studio_jobs" ON public.ai_studio_jobs;
CREATE POLICY "select_own_ai_studio_jobs" ON public.ai_studio_jobs
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_ai_studio_jobs" ON public.ai_studio_jobs;
CREATE POLICY "insert_own_ai_studio_jobs" ON public.ai_studio_jobs
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_ai_studio_jobs" ON public.ai_studio_jobs;
CREATE POLICY "update_own_ai_studio_jobs" ON public.ai_studio_jobs
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_ai_studio_jobs" ON public.ai_studio_jobs;
CREATE POLICY "delete_own_ai_studio_jobs" ON public.ai_studio_jobs
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_status_created_at
  ON public.ai_studio_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_studio_jobs_user_created_at
  ON public.ai_studio_jobs (user_id, created_at DESC);

-- Keep updated_at fresh on every change (frontend edits and worker updates).
CREATE OR REPLACE FUNCTION public.set_ai_studio_jobs_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_studio_jobs_updated_at ON public.ai_studio_jobs;
CREATE TRIGGER trg_ai_studio_jobs_updated_at
  BEFORE UPDATE ON public.ai_studio_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_ai_studio_jobs_updated_at();

COMMENT ON TABLE public.ai_studio_jobs IS
  'AI Studio personal job queue: UI inserts pending jobs, Muse works them via service role (scripts/ai-studio-jobs.mjs). No AI provider yet; swap worker for Composio Platform at launch.';
COMMENT ON COLUMN public.ai_studio_jobs.kind IS
  'chat | script | storyboard | hook | cta | rewrite | translate';
COMMENT ON COLUMN public.ai_studio_jobs.params IS
  'Request parameters as JSON (language, tone, audience, model preference, conversation_id, ...). Model is a preference label only; Muse does the work.';
COMMENT ON COLUMN public.ai_studio_jobs.result_text IS
  'Plain-text/Markdown result written by the worker when status = done.';
COMMENT ON COLUMN public.ai_studio_jobs.result IS
  'Optional structured JSON result written by the worker.';
