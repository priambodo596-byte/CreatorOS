/*
# Automation executor (personal) — kolom pendukung eksekusi nyata

## Konteks
Executor Automation pribadi (lib/automation-executor.ts di browser +
scripts/automation-worker.mjs yang dijalankan cron Muse ±2 menit) memakai
tabel yang sudah ada: workflows, workflow_executions, ai_agents, agent_runs,
scheduled_jobs, webhooks, activity_logs, dan antrean ai_studio_jobs
(params.feature = 'automation'). Tidak ada tabel baru.

Migration ini hanya menambah yang kurang agar eksekusi jujur dan aman dari
runner ganda (browser + worker bisa melanjutkan execution yang sama):

1. workflow_executions: result (ringkasan hasil), updated_at,
   lock_token/locked_at (klaim runner; lock basi > 2 menit boleh diambil alih).
2. agent_runs: updated_at, lock_token/locked_at.
3. scheduled_jobs: updated_at.
4. Index antrean: executions/runs per status, jobs jatuh tempo, agent
   next_run_at.
5. Trigger updated_at untuk tiga tabel di atas.
6. Grant eksplisit: cabut anon/PUBLIC, beri authenticated (RLS owner-scoped
   yang sudah ada tetap berlaku) dan service_role (worker Muse).

Status memakai kosakata lama yang sudah dipakai UI:
workflow_executions/agent_runs: pending | running | completed | failed
(+ cancelled/stopped warisan), scheduled_jobs: queued | running |
completed | failed | cancelled. "completed" = succeeded. Sengaja TIDAK
ditambah CHECK constraint status: baris lama hasil simulasi versi sebelumnya
bisa memuat nilai lain dan migration tidak boleh gagal karenanya.

Idempotent: aman dijalankan ulang dan di database yang sebagian sudah
terbentuk manual. Jalankan SEBELUM deploy frontend executor + Edge Function
automation-webhook; kode executor tetap toleran bila kolom lock belum ada
(jalan tanpa lock), tetapi worker cron sebaiknya baru diaktifkan setelah
migration ini masuk.
*/

-- ─── Kolom tambahan ──────────────────────────────────────────────────────────
ALTER TABLE public.workflow_executions
  ADD COLUMN IF NOT EXISTS result jsonb;
ALTER TABLE public.workflow_executions
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.workflow_executions
  ADD COLUMN IF NOT EXISTS lock_token text;
ALTER TABLE public.workflow_executions
  ADD COLUMN IF NOT EXISTS locked_at timestamptz;

ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS lock_token text;
ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS locked_at timestamptz;

ALTER TABLE public.scheduled_jobs
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- ─── Index antrean executor ──────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_workflow_executions_status_created
  ON public.workflow_executions (status, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_runs_status_created
  ON public.agent_runs (status, created_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_status_scheduled_for
  ON public.scheduled_jobs (status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_ai_agents_next_run_at
  ON public.ai_agents (next_run_at);
CREATE INDEX IF NOT EXISTS idx_webhooks_user_active
  ON public.webhooks (user_id, is_active);

-- ─── Trigger updated_at ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_automation_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workflow_executions_updated_at ON public.workflow_executions;
CREATE TRIGGER trg_workflow_executions_updated_at
  BEFORE UPDATE ON public.workflow_executions
  FOR EACH ROW EXECUTE FUNCTION public.set_automation_updated_at();

DROP TRIGGER IF EXISTS trg_agent_runs_updated_at ON public.agent_runs;
CREATE TRIGGER trg_agent_runs_updated_at
  BEFORE UPDATE ON public.agent_runs
  FOR EACH ROW EXECUTE FUNCTION public.set_automation_updated_at();

DROP TRIGGER IF EXISTS trg_scheduled_jobs_updated_at ON public.scheduled_jobs;
CREATE TRIGGER trg_scheduled_jobs_updated_at
  BEFORE UPDATE ON public.scheduled_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_automation_updated_at();

-- ─── Grant eksplisit (RLS owner-scoped tetap jadi gerbangnya) ────────────────
REVOKE ALL ON TABLE public.workflows FROM PUBLIC;
REVOKE ALL ON TABLE public.workflows FROM anon;
REVOKE ALL ON TABLE public.workflow_executions FROM PUBLIC;
REVOKE ALL ON TABLE public.workflow_executions FROM anon;
REVOKE ALL ON TABLE public.ai_agents FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_agents FROM anon;
REVOKE ALL ON TABLE public.agent_runs FROM PUBLIC;
REVOKE ALL ON TABLE public.agent_runs FROM anon;
REVOKE ALL ON TABLE public.scheduled_jobs FROM PUBLIC;
REVOKE ALL ON TABLE public.scheduled_jobs FROM anon;
REVOKE ALL ON TABLE public.webhooks FROM PUBLIC;
REVOKE ALL ON TABLE public.webhooks FROM anon;
REVOKE ALL ON TABLE public.activity_logs FROM PUBLIC;
REVOKE ALL ON TABLE public.activity_logs FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workflows TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.workflow_executions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_agents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agent_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scheduled_jobs TO authenticated;
-- webhooks SENGAJA tidak diberi grant tabel ke authenticated: grant tabel
-- akan membuka lagi SELECT kolom secret yang dicabut migration
-- 20261216100000 (column privilege tidak bisa dikurangi dari grant tabel).
-- Grant per-kolom dari migration itu tetap berlaku apa adanya.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.activity_logs TO authenticated;

GRANT ALL ON TABLE public.workflows TO service_role;
GRANT ALL ON TABLE public.workflow_executions TO service_role;
GRANT ALL ON TABLE public.ai_agents TO service_role;
GRANT ALL ON TABLE public.agent_runs TO service_role;
GRANT ALL ON TABLE public.scheduled_jobs TO service_role;
GRANT ALL ON TABLE public.webhooks TO service_role;
GRANT ALL ON TABLE public.activity_logs TO service_role;

-- Catatan: kolom webhooks.secret tetap write-only untuk authenticated
-- (column privileges dari migration 20261216100000 tidak disentuh di sini).
-- Executor browser tidak pernah membaca secret: pengiriman bertanda tangan
-- dilakukan Edge Function automation-webhook / worker service-role.

COMMENT ON COLUMN public.workflow_executions.result IS
  'Ringkasan hasil executor: { summary, ai_studio_job_ids, webhook_dispatches }. Detail per langkah ada di node_results.';
COMMENT ON COLUMN public.workflow_executions.node_results IS
  'Hasil per langkah aksi berurutan: [{index,node_id,node_type,label,status:completed|queued|failed,ai_studio_job_id,result_text,error,started_at,completed_at}]. Entri queued = menunggu ai_studio_jobs dikerjakan Muse.';
COMMENT ON COLUMN public.workflow_executions.trigger_data IS
  'Snapshot saat Run: { source, workflow_name, trigger, actions, scheduled_job_id? }. Executor menjalankan snapshot ini, bukan definisi workflow terbaru.';
COMMENT ON COLUMN public.workflow_executions.lock_token IS
  'Klaim runner (browser/worker) yang sedang melanjutkan execution; lock lebih tua dari 2 menit boleh diambil alih.';
COMMENT ON COLUMN public.agent_runs.lock_token IS
  'Klaim runner (browser/worker) yang sedang melanjutkan agent run; lock lebih tua dari 2 menit boleh diambil alih.';
COMMENT ON COLUMN public.scheduled_jobs.result IS
  'Hasil executor: { workflow_execution_id | agent_run_id, child_status, summary }.';
