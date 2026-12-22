import { supabase } from './supabase-client';
import {
  fetchPendingApprovals,
  type AgentApprovalRow,
} from './agent-approvals';
import type { PipelineStage, VideoPipeline } from './video-pipeline';
import { cleanPublicTitle } from './video-standard.mjs';

/**
 * Kotak masuk Approval terpadu (menu Approval tersendiri).
 *
 * Satu sumber kebenaran yang sama dengan menu asal — tidak ada salinan:
 * - Draft agen: agent_approvals status pending (menu Agen AI).
 * - Gerbang pipeline: video_pipeline_stages status waiting_approval
 *   (tahap 3 script, tahap 7 final) di menu Pipeline Video.
 * - Siap publish: video_pipelines status ready_to_publish, menunggu
 *   keputusan publish Rio.
 * Keputusan dari menu Approval memakai fungsi yang sama persis dengan
 * menu asal (lib/agent-approvals, lib/video-pipeline), jadi status di
 * kedua tempat selalu berubah bersamaan.
 */

export type ApprovalItemKind = 'agent' | 'pipeline-gate' | 'publish';

export interface ApprovalVideoFile {
  public_url: string;
  duration_seconds?: number;
  width?: number;
  height?: number;
  size_bytes?: number;
  voice_source?: string;
}

export interface ApprovalInboxItem {
  /** Kunci unik lintas jenis, mis. "agent:<id>" / "stage:<id>" / "publish:<id>". */
  key: string;
  kind: ApprovalItemKind;
  title: string;
  /** Sumber: nama agen / "Pipeline Video · Tahap 3 Script & Storyboard". */
  source: string;
  body: string;
  provider: Record<string, unknown> | null;
  suggestedAt: string | null;
  createdAt: string;
  /** Tautan ke menu asal. */
  originHref: string;
  originLabel: string;
  approval?: AgentApprovalRow;
  pipeline?: VideoPipeline;
  stage?: PipelineStage;
  /** File MP4 hasil render tahap produksi, untuk review hasil akhir. */
  video?: ApprovalVideoFile | null;
}

export const APPROVAL_KIND_LABEL: Record<ApprovalItemKind, string> = {
  agent: 'Draft agen',
  'pipeline-gate': 'Gerbang pipeline',
  publish: 'Siap publish',
};

async function agentNames(): Promise<Map<string, string>> {
  const { data } = await supabase.from('ai_agents').select('id, name');
  return new Map((data ?? []).map((a) => [a.id as string, a.name as string]));
}

export async function fetchApprovalInbox(): Promise<ApprovalInboxItem[]> {
  const [approvals, names, stagesRes, publishRes] = await Promise.all([
    fetchPendingApprovals(100),
    agentNames(),
    supabase
      .from('video_pipeline_stages')
      .select('*, video_pipelines!inner(*)')
      .eq('status', 'waiting_approval')
      .order('updated_at', { ascending: false })
      .limit(100),
    supabase
      .from('video_pipelines')
      .select('*')
      .eq('status', 'ready_to_publish')
      .order('updated_at', { ascending: false })
      .limit(100),
  ]);
  if (stagesRes.error) {
    throw new Error(`Gagal membaca gerbang pipeline: ${stagesRes.error.message}`);
  }
  if (publishRes.error) {
    throw new Error(`Gagal membaca item siap publish: ${publishRes.error.message}`);
  }

  // File video hasil render per pipeline, agar review hasil akhir di menu
  // Approval memuat MP4 yang bisa diputar, bukan hanya teks optimasi.
  const pipelineIds = [
    ...new Set([
      ...((stagesRes.data ?? []) as Array<Record<string, unknown>>).map(
        (r) => (r.video_pipelines as VideoPipeline).id,
      ),
      ...((publishRes.data ?? []) as VideoPipeline[]).map((p) => p.id),
    ]),
  ];
  const videoByPipeline = new Map<string, ApprovalVideoFile>();
  if (pipelineIds.length) {
    const { data: videoStages } = await supabase
      .from('video_pipeline_stages')
      .select('pipeline_id, provider')
      .in('pipeline_id', pipelineIds);
    for (const row of videoStages ?? []) {
      const video = (row.provider as { video?: ApprovalVideoFile } | null)?.video;
      if (video?.public_url) {
        videoByPipeline.set(row.pipeline_id as string, video);
      }
    }
  }

  const items: ApprovalInboxItem[] = approvals.map((approval) => ({
    key: `agent:${approval.id}`,
    kind: 'agent',
    title: approval.title,
    source: approval.agent_id
      ? names.get(approval.agent_id) ?? 'Agen AI'
      : 'Agen AI',
    body: approval.body,
    provider: approval.provider ?? null,
    suggestedAt: approval.suggested_publish_at,
    createdAt: approval.created_at,
    originHref: '/dashboard/automation/agent',
    originLabel: 'Menu Agen AI',
    approval,
  }));

  for (const row of stagesRes.data ?? []) {
    const { video_pipelines: pipeline, ...stage } = row as Record<string, unknown> & {
      video_pipelines: VideoPipeline;
    };
    const stageRow = stage as unknown as PipelineStage;
    items.push({
      key: `stage:${stageRow.id}`,
      kind: 'pipeline-gate',
      title: cleanPublicTitle(pipeline.idea) || 'Video pipeline',
      source: `Pipeline Video · Tahap ${stageRow.stage_no} ${stageRow.title}`,
      body: stageRow.result_text ?? '(hasil tahap belum ada teksnya)',
      provider: stageRow.provider ?? null,
      suggestedAt: pipeline.publish_at,
      createdAt: stageRow.updated_at,
      originHref: `/dashboard/automation/pipeline?id=${pipeline.id}`,
      originLabel: 'Menu Pipeline Video',
      pipeline,
      stage: stageRow,
      video: videoByPipeline.get(pipeline.id) ?? null,
    });
  }

  for (const pipeline of (publishRes.data ?? []) as VideoPipeline[]) {
    items.push({
      key: `publish:${pipeline.id}`,
      kind: 'publish',
      title: cleanPublicTitle(pipeline.idea) || 'Video pipeline',
      source: 'Pipeline Video · Siap publish',
      body:
        'Approval final sudah kamu setujui dan draft Content + Publishing sudah dibuat. ' +
        'Video belum terbit — keputusan publish dan jadwalnya tetap di tanganmu lewat Upload Center.',
      provider: null,
      suggestedAt: pipeline.publish_at,
      createdAt: pipeline.updated_at,
      originHref: '/dashboard/publishing',
      originLabel: 'Upload Center',
      pipeline,
      video: videoByPipeline.get(pipeline.id) ?? null,
    });
  }

  return items;
}

/** Jumlah menunggu untuk badge sidebar (polling ringan, hitung saja). */
export async function countPendingApprovals(): Promise<number> {
  const [agent, stages, publish] = await Promise.all([
    supabase
      .from('agent_approvals')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    supabase
      .from('video_pipeline_stages')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'waiting_approval'),
    supabase
      .from('video_pipelines')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'ready_to_publish'),
  ]);
  return (agent.count ?? 0) + (stages.count ?? 0) + (publish.count ?? 0);
}

export interface ApprovalDecision {
  key: string;
  title: string;
  source: string;
  decision: string;
  decidedAt: string;
}

/** Riwayat keputusan terakhir: draft agen yang sudah diputuskan + log approval pipeline. */
export async function fetchRecentDecisions(limit = 15): Promise<ApprovalDecision[]> {
  const [approvalsRes, messagesRes, names] = await Promise.all([
    supabase
      .from('agent_approvals')
      .select('*')
      .neq('status', 'pending')
      .order('updated_at', { ascending: false })
      .limit(limit),
    supabase
      .from('agent_messages')
      .select('*')
      .eq('kind', 'approval')
      .order('created_at', { ascending: false })
      .limit(limit),
    agentNames(),
  ]);

  const statusLabel: Record<string, string> = {
    approved: 'Disetujui',
    rejected: 'Ditolak',
    revision_requested: 'Diminta revisi',
  };

  const decisions: ApprovalDecision[] = [];
  for (const row of (approvalsRes.data ?? []) as AgentApprovalRow[]) {
    decisions.push({
      key: `agent:${row.id}`,
      title: row.title,
      source: row.agent_id ? names.get(row.agent_id) ?? 'Agen AI' : 'Agen AI',
      decision: statusLabel[row.status] ?? row.status,
      decidedAt: row.updated_at,
    });
  }
  for (const msg of messagesRes.data ?? []) {
    decisions.push({
      key: `msg:${msg.id}`,
      title: msg.summary as string,
      source: 'Pipeline Video',
      decision: 'Keputusan Rio',
      decidedAt: msg.created_at as string,
    });
  }
  return decisions
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))
    .slice(0, limit);
}
