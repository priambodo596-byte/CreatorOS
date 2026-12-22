import { supabase } from './supabase-client';
import { VIDEO_STANDARD } from './video-standard.mjs';
import { withTextProviderParams } from './text-provider';

/**
 * AI Studio personal job queue.
 *
 * CreatorOS is personal-first: submitting an AI Studio request inserts a
 * `pending` row into `ai_studio_jobs`. Text jobs are tagged for the VPS
 * Murah text provider (lib/text-provider.ts); Muse's queue checker
 * (±2 minutes) runs them through that provider and writes result + model
 * + token usage back to the same row, falling back to Muse working the
 * job personally when the provider fails. Heavy/video jobs keep their
 * dedicated Muse workers. The UI polls the row for status.
 *
 * When CreatorOS launches for sale, the worker side can be swapped for a
 * Composio Platform / provider integration; this enqueue/read shape stays.
 */

export type AIStudioJobKind =
  | 'chat'
  | 'script'
  | 'storyboard'
  | 'hook'
  | 'cta'
  | 'rewrite'
  | 'translate';

export type AIStudioJobStatus = 'pending' | 'in_progress' | 'done' | 'failed';

export interface AIStudioJob {
  id: string;
  user_id: string;
  kind: AIStudioJobKind;
  prompt: string;
  params: Record<string, unknown>;
  status: AIStudioJobStatus;
  result_text: string | null;
  result: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export const AI_STUDIO_JOB_STATUS_LABEL: Record<AIStudioJobStatus, string> = {
  pending: 'Menunggu antrean',
  in_progress: 'Sedang dikerjakan',
  done: 'Selesai',
  failed: 'Gagal',
};

/** Map a StudioMode id to the queue kind (mode "hooks" -> kind "hook"). */
export function jobKindForMode(mode: string): AIStudioJobKind {
  return mode === 'hooks' ? 'hook' : (mode as AIStudioJobKind);
}

const JOB_COLUMNS =
  'id, user_id, kind, prompt, params, status, result_text, result, error_message, created_at, updated_at, started_at, completed_at';

export async function enqueueAIStudioJob(input: {
  kind: AIStudioJobKind;
  prompt: string;
  params?: Record<string, unknown>;
  // Job latar (mis. preview proxy) tidak membuka modal proses global.
  silent?: boolean;
}): Promise<AIStudioJob> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    throw new Error('Kamu harus login dulu untuk mengirim permintaan AI Studio.');
  }

  const { data, error } = await supabase
    .from('ai_studio_jobs')
    .insert({
      user_id: userData.user.id,
      kind: input.kind,
      prompt: ['script','storyboard'].includes(input.kind)
        ? `${input.prompt}\n\n${VIDEO_STANDARD}`
        : input.prompt,
      params: withTextProviderParams(input.kind, input.params ?? {}),
      status: 'pending',
    })
    .select(JOB_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(
      `Gagal memasukkan permintaan ke antrean AI Studio: ${error?.message ?? 'tidak ada data'}. ` +
        'Pastikan migrasi ai_studio_jobs sudah dijalankan di Supabase.',
    );
  }
  const job = data as AIStudioJob;
  // Open the global process modal so the user sees Muse working.
  if (typeof window !== 'undefined' && !input.silent) {
    window.dispatchEvent(new CustomEvent('creatoros:job-process', { detail: job }));
  }
  return job;
}

export async function getAIStudioJob(id: string): Promise<AIStudioJob | null> {
  const { data, error } = await supabase
    .from('ai_studio_jobs')
    .select(JOB_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Gagal membaca status pekerjaan: ${error.message}`);
  return (data as AIStudioJob | null) ?? null;
}

export async function listAIStudioJobs(
  kind?: AIStudioJobKind,
  limit = 20,
  feature?: string | string[],
): Promise<AIStudioJob[]> {
  let query = supabase
    .from('ai_studio_jobs')
    .select(JOB_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (kind) query = query.eq('kind', kind);
  // Feature pages (AI Clipper, Video Analyzer, ...) enqueue kind="chat" jobs
  // tagged params.feature; filtering here is what makes a finished result
  // show up on the page that requested it.
  const features = (Array.isArray(feature) ? feature : feature ? [feature] : []).filter(Boolean);
  if (features.length === 1) {
    query = query.eq('params->>feature', features[0]);
  } else if (features.length > 1) {
    query = query.in('params->>feature', features);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(`Gagal membaca antrean AI Studio: ${error.message}`);
  }
  return (data ?? []) as AIStudioJob[];
}
