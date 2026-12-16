/*
# Reconcile duplicate table definitions; add SEO tables, asset columns, buckets

Audit 2026-12-16, P0-5 + P0-6 (+ addendum "upload aset rusak").

Several tables were defined twice with `CREATE TABLE IF NOT EXISTS`, so the
second definition was silently ignored and columns the app code uses never
existed. This migration unions both shapes with idempotent
`ADD COLUMN IF NOT EXISTS` statements, so it is safe on the live database
(where the first definition won) and on a fresh replay:

- ai_prompts: 20260719010246 shape (title/content/category/variables/
  favorite/is_builtin) + 20260719150942 shape used by Thumbnail Studio
  (prompt/model/style/result_url/storage_path/is_favorite/metadata).
  `builtin` (queried by the AI Studio sidebar as `.eq('builtin', false)`)
  is added as a generated column mirroring `is_builtin`.
  `favorite`/`is_favorite` are kept in sync by a trigger because both
  spellings are written by different screens.
- workflows: 20260719000732 shape (trigger/actions/enabled, used by
  lib/automation.ts) + 20260720090000 shape (status/trigger_type/version;
  `status` is also referenced by idx_workflows_status).
- workflow_versions: 20260720032652 shape (version_number/name/trigger/
  actions/change_note, used by lib/automation.ts) + 20260720090000 shape
  (version/snapshot). Also restores the UPDATE/DELETE policies that
  20260720090000 dropped without recreating (lib/automation.ts
  deleteVersion() was denied by RLS).
- trending_videos_cache: adds `view_velocity` from the second definition
  (upserted by the trending page). NOTE: frontend cache writes are still
  denied by RLS (no INSERT/UPDATE policy, shared cache) -- audit P1-18,
  move the write into the youtube-trending Edge Function instead of
  opening the shared cache to every authenticated user.

New objects the code already uses but no migration created (P0-6):
- Tables seo_saved_content (seo-studio/descriptions save) and
  seo_saved_keywords (seo-studio/keywords save), owner-scoped RLS.
- Storage buckets assets / avatars / thumbnails (public, because the code
  serves them via getPublicUrl) with owner-folder policies. The folder
  checks also accept the prefixed paths the code actually uploads to:
  assets: "<uid>/..." and "videos|audios/<uid>/..." (lib/video-tools.ts),
  avatars: "avatars/<uid>/..." (settings page),
  thumbnails: "ab-test/<uid>/..." (lib/video-tools.ts).
  SELECT is owner-folder only, so the buckets cannot be listed by others;
  public object URLs keep working without a SELECT policy.
  `ON CONFLICT DO NOTHING`: if a bucket was already created manually on the
  live project, its current public/private setting is left untouched.
- assets columns used by asset-library / editor / B-Roll uploads:
  size, metadata, tags, mime_type, favorite, used_count, duration
  (category/storage_path/thumbnail_url/is_favorite/is_deleted/updated_at
  are re-asserted). `url` becomes nullable because the thumbnail editor
  saves drafts with url = null when the preview upload fails.
  `size`/`size_bytes` and `favorite`/`is_favorite` are kept in sync by a
  trigger because different screens write different spellings.

No data is dropped. Safe to run more than once.
*/

-- ============================================================
-- 1. ai_prompts -- union of both definitions
-- ============================================================
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT 'Untitled Prompt';
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS content text NOT NULL DEFAULT '';
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'custom';
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS variables jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS favorite boolean NOT NULL DEFAULT false;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS is_builtin boolean NOT NULL DEFAULT false;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS prompt text NOT NULL DEFAULT '';
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS model text NOT NULL DEFAULT 'gpt-image';
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS style text;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS result_url text;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS storage_path text;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS is_favorite boolean NOT NULL DEFAULT false;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS metadata jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- Sidebar queries `.eq('builtin', false)`; mirror is_builtin, never written.
ALTER TABLE public.ai_prompts
  ADD COLUMN IF NOT EXISTS builtin boolean GENERATED ALWAYS AS (is_builtin) STORED;

-- Backfill the two spellings of the prompt text from each other.
UPDATE public.ai_prompts SET content = prompt
WHERE (content IS NULL OR content = '') AND prompt IS NOT NULL AND prompt <> '';
UPDATE public.ai_prompts SET prompt = content
WHERE (prompt IS NULL OR prompt = '') AND content IS NOT NULL AND content <> '';
UPDATE public.ai_prompts
SET favorite = (favorite OR is_favorite),
    is_favorite = (favorite OR is_favorite)
WHERE favorite IS DISTINCT FROM is_favorite;

CREATE OR REPLACE FUNCTION public.sync_ai_prompts_favorite()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.favorite := COALESCE(NEW.favorite, false) OR COALESCE(NEW.is_favorite, false);
    NEW.is_favorite := NEW.favorite;
  ELSIF NEW.favorite IS DISTINCT FROM OLD.favorite THEN
    NEW.is_favorite := NEW.favorite;
  ELSIF NEW.is_favorite IS DISTINCT FROM OLD.is_favorite THEN
    NEW.favorite := NEW.is_favorite;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_ai_prompts_favorite ON public.ai_prompts;
CREATE TRIGGER trg_sync_ai_prompts_favorite
  BEFORE INSERT OR UPDATE ON public.ai_prompts
  FOR EACH ROW EXECUTE FUNCTION public.sync_ai_prompts_favorite();

ALTER TABLE public.ai_prompts ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 2. workflows -- union of both definitions
-- ============================================================
ALTER TABLE public.workflows ADD COLUMN IF NOT EXISTS trigger jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.workflows ADD COLUMN IF NOT EXISTS actions jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.workflows ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.workflows ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft';
ALTER TABLE public.workflows ADD COLUMN IF NOT EXISTS trigger_type text NOT NULL DEFAULT 'manual';
ALTER TABLE public.workflows ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_workflows_status ON public.workflows(status);

ALTER TABLE public.workflows ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 3. workflow_versions -- union of both definitions
-- ============================================================
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS version_number integer NOT NULL DEFAULT 1;
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT '';
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS description text DEFAULT '';
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS trigger jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS actions jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS change_note text;
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS version integer;
ALTER TABLE public.workflow_versions ADD COLUMN IF NOT EXISTS snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.workflow_versions SET version = version_number WHERE version IS NULL;
ALTER TABLE public.workflow_versions ALTER COLUMN version SET DEFAULT 1;
ALTER TABLE public.workflow_versions ALTER COLUMN version SET NOT NULL;

ALTER TABLE public.workflow_versions ENABLE ROW LEVEL SECURITY;

-- 20260720090000 dropped these two policies and only recreated
-- SELECT/INSERT, so deleteVersion() was denied. Restore owner CRUD.
DROP POLICY IF EXISTS "select_own_workflow_versions" ON public.workflow_versions;
CREATE POLICY "select_own_workflow_versions" ON public.workflow_versions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_workflow_versions" ON public.workflow_versions;
CREATE POLICY "insert_own_workflow_versions" ON public.workflow_versions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_workflow_versions" ON public.workflow_versions;
CREATE POLICY "update_own_workflow_versions" ON public.workflow_versions FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_workflow_versions" ON public.workflow_versions;
CREATE POLICY "delete_own_workflow_versions" ON public.workflow_versions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- 4. trending_videos_cache -- column from the second definition
-- ============================================================
ALTER TABLE public.trending_videos_cache
  ADD COLUMN IF NOT EXISTS view_velocity numeric DEFAULT 0;

ALTER TABLE public.trending_videos_cache ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 5. SEO saved tables (used by code, never migrated)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.seo_saved_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  content_type text NOT NULL DEFAULT 'description',
  title text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  seo_score numeric,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Guards in case the table was created manually with a partial shape.
ALTER TABLE public.seo_saved_content ADD COLUMN IF NOT EXISTS content_type text NOT NULL DEFAULT 'description';
ALTER TABLE public.seo_saved_content ADD COLUMN IF NOT EXISTS title text NOT NULL DEFAULT '';
ALTER TABLE public.seo_saved_content ADD COLUMN IF NOT EXISTS content text NOT NULL DEFAULT '';
ALTER TABLE public.seo_saved_content ADD COLUMN IF NOT EXISTS seo_score numeric;
ALTER TABLE public.seo_saved_content ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.seo_saved_content ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.seo_saved_content ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_seo_saved_content_user_created
  ON public.seo_saved_content(user_id, created_at DESC);

ALTER TABLE public.seo_saved_content ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_seo_saved_content" ON public.seo_saved_content;
CREATE POLICY "select_own_seo_saved_content" ON public.seo_saved_content FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_seo_saved_content" ON public.seo_saved_content;
CREATE POLICY "insert_own_seo_saved_content" ON public.seo_saved_content FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_seo_saved_content" ON public.seo_saved_content;
CREATE POLICY "update_own_seo_saved_content" ON public.seo_saved_content FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_seo_saved_content" ON public.seo_saved_content;
CREATE POLICY "delete_own_seo_saved_content" ON public.seo_saved_content FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.seo_saved_keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  keyword text NOT NULL,
  search_volume bigint NOT NULL DEFAULT 0,
  competition text,
  cpc numeric,
  trend_direction text,
  opportunity_score numeric,
  country text,
  language text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS search_volume bigint NOT NULL DEFAULT 0;
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS competition text;
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS cpc numeric;
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS trend_direction text;
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS opportunity_score numeric;
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS country text;
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS language text;
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.seo_saved_keywords ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_seo_saved_keywords_user_created
  ON public.seo_saved_keywords(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_seo_saved_keywords_user_keyword
  ON public.seo_saved_keywords(user_id, keyword);

ALTER TABLE public.seo_saved_keywords ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_seo_saved_keywords" ON public.seo_saved_keywords;
CREATE POLICY "select_own_seo_saved_keywords" ON public.seo_saved_keywords FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_seo_saved_keywords" ON public.seo_saved_keywords;
CREATE POLICY "insert_own_seo_saved_keywords" ON public.seo_saved_keywords FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_seo_saved_keywords" ON public.seo_saved_keywords;
CREATE POLICY "update_own_seo_saved_keywords" ON public.seo_saved_keywords FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_seo_saved_keywords" ON public.seo_saved_keywords;
CREATE POLICY "delete_own_seo_saved_keywords" ON public.seo_saved_keywords FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ============================================================
-- 6. assets -- columns used by uploads that never existed
-- ============================================================
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS size bigint NOT NULL DEFAULT 0;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS mime_type text;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS favorite boolean NOT NULL DEFAULT false;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS used_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS duration double precision;
-- Re-asserted from 20260720032652 in case the live table skipped them:
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general';
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS storage_path text;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS thumbnail_url text;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS is_favorite boolean NOT NULL DEFAULT false;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- Thumbnail editor saves drafts with url = null when preview upload fails.
ALTER TABLE public.assets ALTER COLUMN url DROP NOT NULL;

UPDATE public.assets SET size = size_bytes WHERE size = 0 AND COALESCE(size_bytes, 0) <> 0;
UPDATE public.assets SET size_bytes = size WHERE COALESCE(size_bytes, 0) = 0 AND size <> 0;
UPDATE public.assets
SET favorite = (favorite OR is_favorite),
    is_favorite = (favorite OR is_favorite)
WHERE favorite IS DISTINCT FROM is_favorite;

CREATE OR REPLACE FUNCTION public.sync_assets_aliases()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.size, 0) = 0 AND COALESCE(NEW.size_bytes, 0) <> 0 THEN
      NEW.size := NEW.size_bytes;
    ELSIF COALESCE(NEW.size_bytes, 0) = 0 AND COALESCE(NEW.size, 0) <> 0 THEN
      NEW.size_bytes := NEW.size;
    END IF;
    NEW.favorite := COALESCE(NEW.favorite, false) OR COALESCE(NEW.is_favorite, false);
    NEW.is_favorite := NEW.favorite;
  ELSE
    IF NEW.size IS DISTINCT FROM OLD.size THEN
      NEW.size_bytes := NEW.size;
    ELSIF NEW.size_bytes IS DISTINCT FROM OLD.size_bytes THEN
      NEW.size := NEW.size_bytes;
    END IF;
    IF NEW.favorite IS DISTINCT FROM OLD.favorite THEN
      NEW.is_favorite := NEW.favorite;
    ELSIF NEW.is_favorite IS DISTINCT FROM OLD.is_favorite THEN
      NEW.favorite := NEW.is_favorite;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_assets_aliases ON public.assets;
CREATE TRIGGER trg_sync_assets_aliases
  BEFORE INSERT OR UPDATE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.sync_assets_aliases();

ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 7. Storage buckets used by code: assets / avatars / thumbnails
-- ============================================================
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('assets', 'assets', true),
  ('avatars', 'avatars', true),
  ('thumbnails', 'thumbnails', true)
ON CONFLICT (id) DO NOTHING;

-- assets: "<uid>/..." plus "videos/<uid>/..." / "audios/<uid>/..."
DROP POLICY IF EXISTS "bucket_assets_select_own" ON storage.objects;
CREATE POLICY "bucket_assets_select_own" ON storage.objects FOR SELECT
  TO authenticated USING (
    bucket_id = 'assets' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] IN ('videos', 'audios')
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_assets_insert_own" ON storage.objects;
CREATE POLICY "bucket_assets_insert_own" ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (
    bucket_id = 'assets' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] IN ('videos', 'audios')
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_assets_update_own" ON storage.objects;
CREATE POLICY "bucket_assets_update_own" ON storage.objects FOR UPDATE
  TO authenticated USING (
    bucket_id = 'assets' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] IN ('videos', 'audios')
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  ) WITH CHECK (
    bucket_id = 'assets' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] IN ('videos', 'audios')
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_assets_delete_own" ON storage.objects;
CREATE POLICY "bucket_assets_delete_own" ON storage.objects FOR DELETE
  TO authenticated USING (
    bucket_id = 'assets' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] IN ('videos', 'audios')
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );

-- avatars: "<uid>/..." plus "avatars/<uid>/..." (settings page path)
DROP POLICY IF EXISTS "bucket_avatars_select_own" ON storage.objects;
CREATE POLICY "bucket_avatars_select_own" ON storage.objects FOR SELECT
  TO authenticated USING (
    bucket_id = 'avatars' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'avatars'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_avatars_insert_own" ON storage.objects;
CREATE POLICY "bucket_avatars_insert_own" ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (
    bucket_id = 'avatars' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'avatars'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_avatars_update_own" ON storage.objects;
CREATE POLICY "bucket_avatars_update_own" ON storage.objects FOR UPDATE
  TO authenticated USING (
    bucket_id = 'avatars' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'avatars'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  ) WITH CHECK (
    bucket_id = 'avatars' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'avatars'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_avatars_delete_own" ON storage.objects;
CREATE POLICY "bucket_avatars_delete_own" ON storage.objects FOR DELETE
  TO authenticated USING (
    bucket_id = 'avatars' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'avatars'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );

-- thumbnails: "<uid>/..." plus "ab-test/<uid>/..." (lib/video-tools.ts)
DROP POLICY IF EXISTS "bucket_thumbnails_select_own" ON storage.objects;
CREATE POLICY "bucket_thumbnails_select_own" ON storage.objects FOR SELECT
  TO authenticated USING (
    bucket_id = 'thumbnails' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'ab-test'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_thumbnails_insert_own" ON storage.objects;
CREATE POLICY "bucket_thumbnails_insert_own" ON storage.objects FOR INSERT
  TO authenticated WITH CHECK (
    bucket_id = 'thumbnails' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'ab-test'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_thumbnails_update_own" ON storage.objects;
CREATE POLICY "bucket_thumbnails_update_own" ON storage.objects FOR UPDATE
  TO authenticated USING (
    bucket_id = 'thumbnails' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'ab-test'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  ) WITH CHECK (
    bucket_id = 'thumbnails' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'ab-test'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
DROP POLICY IF EXISTS "bucket_thumbnails_delete_own" ON storage.objects;
CREATE POLICY "bucket_thumbnails_delete_own" ON storage.objects FOR DELETE
  TO authenticated USING (
    bucket_id = 'thumbnails' AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR ((storage.foldername(name))[1] = 'ab-test'
          AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );
