/*
# Orkestrasi antaragen: log komunikasi agent_messages

Setiap agen pipeline punya peran per tahap dan berkomunikasi lewat
kontrak handoff terstruktur. Tabel ini mencatat siapa mengirim apa
ke siapa: dispatch (konteks dikirim), handoff (hasil diterima agen
berikutnya), return (dikembalikan karena tidak lengkap/salah),
approval (keputusan Rio). Terlihat di UI Pipeline Video.

- video_pipeline_stages.handoff: blok handoff terstruktur tahap itu.
- video_pipeline_stages.return_count: berapa kali dikembalikan agen
  berikutnya sebelum diterima (maksimal 2 pengembalian otomatis).
- RLS: user hanya CRUD baris miliknya; anon ditolak; service-role
  (worker Muse) melewati RLS. Replayable.
*/

CREATE TABLE IF NOT EXISTS public.agent_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pipeline_id uuid NOT NULL REFERENCES public.video_pipelines (id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  from_stage int CHECK (from_stage BETWEEN 0 AND 9),
  to_stage int CHECK (to_stage BETWEEN 0 AND 9),
  from_agent text NOT NULL,
  to_agent text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('dispatch', 'handoff', 'return', 'approval')),
  summary text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'accepted'
    CHECK (status IN ('accepted', 'returned', 'pending')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_messages_pipeline_idx
  ON public.agent_messages (pipeline_id, created_at ASC);

ALTER TABLE public.video_pipeline_stages
  ADD COLUMN IF NOT EXISTS handoff jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.video_pipeline_stages
  ADD COLUMN IF NOT EXISTS return_count int NOT NULL DEFAULT 0;

ALTER TABLE public.agent_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.agent_messages FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_messages TO authenticated;
GRANT ALL ON public.agent_messages TO service_role;

DROP POLICY IF EXISTS agent_messages_own ON public.agent_messages;
CREATE POLICY agent_messages_own ON public.agent_messages
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
