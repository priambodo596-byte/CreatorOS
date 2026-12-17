/*
# Kotak approval agen AI: agent_approvals

Agen preset siap pakai (config.approval = true) tidak pernah menerbitkan
apa pun otomatis. Run yang selesai menjadi satu baris agent_approvals
berstatus pending; Rio menyetujui / minta revisi / menolak dari menu
Agen AI. Setujui membuat content_items draft + publishing_drafts draft
(tetap draft, file video belum ada), revisi menjalankan ulang agen dengan
catatan Rio, tolak tidak masuk Content.

- agent_run_id UNIQUE = dedupe: browser executor dan worker cron tidak
  bisa membuat dua draft approval dari run yang sama.
- RLS: user hanya bisa CRUD baris miliknya sendiri. anon tidak diberi
  grant sama sekali (ditolak), service-role (worker Muse) melewati RLS.

Replayable: CREATE TABLE/INDEX IF NOT EXISTS, policy di-drop dulu
sebelum dibuat ulang, trigger di-drop dulu sebelum dibuat ulang.
*/

CREATE TABLE IF NOT EXISTS public.agent_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  agent_id uuid REFERENCES public.ai_agents (id) ON DELETE SET NULL,
  agent_run_id uuid UNIQUE REFERENCES public.agent_runs (id) ON DELETE CASCADE,
  preset_key text,
  title text NOT NULL,
  body text NOT NULL,
  suggested_publish_at timestamptz,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'revision_requested')),
  revision_note text,
  content_item_id uuid REFERENCES public.content_items (id) ON DELETE SET NULL,
  publishing_draft_id uuid REFERENCES public.publishing_drafts (id) ON DELETE SET NULL,
  provider jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_approvals_user_status_idx
  ON public.agent_approvals (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_approvals_agent_idx
  ON public.agent_approvals (agent_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.set_agent_approvals_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS agent_approvals_set_updated_at ON public.agent_approvals;
CREATE TRIGGER agent_approvals_set_updated_at
  BEFORE UPDATE ON public.agent_approvals
  FOR EACH ROW
  EXECUTE FUNCTION public.set_agent_approvals_updated_at();

ALTER TABLE public.agent_approvals ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.agent_approvals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_approvals TO authenticated;
GRANT ALL ON public.agent_approvals TO service_role;

DROP POLICY IF EXISTS agent_approvals_select_own ON public.agent_approvals;
CREATE POLICY agent_approvals_select_own
  ON public.agent_approvals
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS agent_approvals_insert_own ON public.agent_approvals;
CREATE POLICY agent_approvals_insert_own
  ON public.agent_approvals
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS agent_approvals_update_own ON public.agent_approvals;
CREATE POLICY agent_approvals_update_own
  ON public.agent_approvals
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS agent_approvals_delete_own ON public.agent_approvals;
CREATE POLICY agent_approvals_delete_own
  ON public.agent_approvals
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());
