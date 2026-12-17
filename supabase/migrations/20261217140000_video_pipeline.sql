/*
# Pipeline Video 9 tahap: video_pipelines + video_pipeline_stages

Alur Rio (17 Des 2026): ide video -> riset -> strategi -> script/
storyboard (gerbang approval) -> aset -> produksi -> QC -> optimasi
media sosial (gerbang approval final) -> publishing (hanya setelah
approval final) -> analitik -> siklus berikutnya.

- Tahap teks jalan lewat antrean ai_studio_jobs (provider VPS Murah,
  dipantau Muse); job_id menautkan tahap ke job-nya.
- RLS: user hanya CRUD baris miliknya; anon ditolak; service-role
  (worker Muse) melewati RLS.
- Replayable: IF NOT EXISTS, policy/trigger di-drop sebelum dibuat ulang.
*/

CREATE TABLE IF NOT EXISTS public.video_pipelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  idea text NOT NULL,
  notes text,
  format text NOT NULL DEFAULT 'Shorts/Reels vertikal 30-60 detik',
  platforms text[] NOT NULL DEFAULT ARRAY['youtube', 'facebook', 'instagram'],
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'waiting_approval', 'ready_to_publish', 'published', 'rejected', 'failed', 'done')),
  current_stage int NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 9),
  publish_at timestamptz,
  content_item_id uuid REFERENCES public.content_items (id) ON DELETE SET NULL,
  publishing_draft_id uuid REFERENCES public.publishing_drafts (id) ON DELETE SET NULL,
  parent_pipeline_id uuid REFERENCES public.video_pipelines (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.video_pipeline_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_id uuid NOT NULL REFERENCES public.video_pipelines (id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  stage_no int NOT NULL CHECK (stage_no BETWEEN 1 AND 9),
  stage_key text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'waiting_approval', 'approved', 'rejected', 'manual')),
  job_id uuid REFERENCES public.ai_studio_jobs (id) ON DELETE SET NULL,
  result_text text,
  provider jsonb NOT NULL DEFAULT '{}'::jsonb,
  revision_note text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pipeline_id, stage_no)
);

CREATE INDEX IF NOT EXISTS video_pipelines_user_status_idx
  ON public.video_pipelines (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS video_pipeline_stages_pipeline_idx
  ON public.video_pipeline_stages (pipeline_id, stage_no);
CREATE INDEX IF NOT EXISTS video_pipeline_stages_job_idx
  ON public.video_pipeline_stages (job_id);

CREATE OR REPLACE FUNCTION public.set_video_pipeline_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS video_pipelines_set_updated_at ON public.video_pipelines;
CREATE TRIGGER video_pipelines_set_updated_at
  BEFORE UPDATE ON public.video_pipelines
  FOR EACH ROW EXECUTE FUNCTION public.set_video_pipeline_updated_at();

DROP TRIGGER IF EXISTS video_pipeline_stages_set_updated_at ON public.video_pipeline_stages;
CREATE TRIGGER video_pipeline_stages_set_updated_at
  BEFORE UPDATE ON public.video_pipeline_stages
  FOR EACH ROW EXECUTE FUNCTION public.set_video_pipeline_updated_at();

ALTER TABLE public.video_pipelines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_pipeline_stages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.video_pipelines FROM anon;
REVOKE ALL ON public.video_pipeline_stages FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.video_pipelines TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.video_pipeline_stages TO authenticated;
GRANT ALL ON public.video_pipelines TO service_role;
GRANT ALL ON public.video_pipeline_stages TO service_role;

DROP POLICY IF EXISTS video_pipelines_own ON public.video_pipelines;
CREATE POLICY video_pipelines_own ON public.video_pipelines
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS video_pipeline_stages_own ON public.video_pipeline_stages;
CREATE POLICY video_pipeline_stages_own ON public.video_pipeline_stages
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
