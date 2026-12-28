import { supabase } from './supabase-client';
import {
  cleanPublicTitle,
  renderedVideoMeetsStandard,
  videoStyleById,
  voiceChoiceById,
} from './video-standard.mjs';
import { DEFAULT_VIDEO_MODEL_ID } from './video-models.mjs';
import { withTextProviderParams } from './text-provider';
import { PIPELINE_STAGES, buildStagePrompt, stageByNo } from './video-pipeline-engine.mjs';
import { agentRoleByStage } from './agent-orchestration.mjs';
import { sendContentToPublishing, type ContentItem } from './content';
import { extractTikTokCaption } from './tiktok-caption.mjs';

/**
 * Pipeline Video 9 tahap (alur Rio 17 Des 2026).
 * Tahap teks jalan lewat antrean ai_studio_jobs provider VPS Murah yang
 * dipantau Muse; scripts/pipeline-worker.py menyinkronkan hasil job ke
 * tahap dan memajukan tahap berikutnya. Gerbang approval Rio di tahap 3
 * (konsep+script), tahap 7 (hasil akhir), dan publish (tahap 8).
 * Tidak ada yang terbit tanpa approval final Rio.
 */

export type PipelineStatus =
  | 'running' | 'waiting_approval' | 'ready_to_publish'
  | 'published' | 'rejected' | 'failed' | 'done';

export type StageStatus =
  | 'waiting' | 'queued' | 'running' | 'done' | 'failed'
  | 'waiting_approval' | 'approved' | 'rejected' | 'manual';

export interface VideoPipeline {
  id: string;
  user_id: string;
  idea: string;
  notes: string | null;
  format: string;
  style: string;
  video_model: string | null;
  platforms: string[];
  status: PipelineStatus;
  current_stage: number;
  publish_at: string | null;
  content_item_id: string | null;
  publishing_draft_id: string | null;
  parent_pipeline_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PipelineStage {
  id: string;
  pipeline_id: string;
  user_id: string;
  stage_no: number;
  stage_key: string;
  title: string;
  status: StageStatus;
  job_id: string | null;
  result_text: string | null;
  handoff: Record<string, unknown>;
  return_count: number;
  provider: Record<string, unknown>;
  revision_note: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentMessage {
  id: string;
  pipeline_id: string;
  user_id: string;
  from_stage: number | null;
  to_stage: number | null;
  from_agent: string;
  to_agent: string;
  kind: 'dispatch' | 'handoff' | 'return' | 'approval';
  summary: string;
  payload: Record<string, unknown>;
  status: 'accepted' | 'returned' | 'pending';
  created_at: string;
}

export const AGENT_MESSAGE_KIND_LABEL: Record<AgentMessage['kind'], string> = {
  dispatch: 'Kirim konteks',
  handoff: 'Handoff diterima',
  return: 'Dikembalikan untuk dilengkapi',
  approval: 'Keputusan Rio',
};

export const PIPELINE_STATUS_LABEL: Record<PipelineStatus, string> = {
  running: 'Berjalan',
  waiting_approval: 'Menunggu approval kamu',
  ready_to_publish: 'Siap publish (menunggu keputusanmu)',
  published: 'Sudah terbit',
  rejected: 'Ditolak/dihentikan',
  failed: 'Gagal',
  done: 'Selesai',
};

export const STAGE_STATUS_LABEL: Record<StageStatus, string> = {
  waiting: 'Menunggu',
  queued: 'Di antrean',
  running: 'Berjalan',
  done: 'Selesai',
  failed: 'Gagal',
  waiting_approval: 'Menunggu approval kamu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  manual: 'Menunggu keputusan Rio',
};

async function currentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('Kamu harus login dulu.');
  return data.user.id;
}

export async function listPipelines(limit = 30): Promise<VideoPipeline[]> {
  const { data, error } = await supabase
    .from('video_pipelines')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Gagal membaca pipeline: ${error.message}`);
  return (data ?? []) as VideoPipeline[];
}

export async function listStages(pipelineId: string): Promise<PipelineStage[]> {
  const { data, error } = await supabase
    .from('video_pipeline_stages')
    .select('*')
    .eq('pipeline_id', pipelineId)
    .order('stage_no', { ascending: true });
  if (error) throw new Error(`Gagal membaca tahap pipeline: ${error.message}`);
  return (data ?? []) as PipelineStage[];
}

export async function listAgentMessages(pipelineId: string): Promise<AgentMessage[]> {
  const { data, error } = await supabase
    .from('agent_messages')
    .select('*')
    .eq('pipeline_id', pipelineId)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Gagal membaca log antaragen: ${error.message}`);
  return (data ?? []) as AgentMessage[];
}

/** Catat komunikasi antaragen; kegagalan log tidak menggagalkan alur. */
export async function logAgentMessage(input: {
  pipelineId: string;
  userId: string;
  fromStage: number | null;
  toStage: number | null;
  kind: AgentMessage['kind'];
  summary: string;
  payload?: Record<string, unknown>;
  status?: AgentMessage['status'];
}): Promise<void> {
  const name = (stage: number | null) =>
    stage === null || stage === 0 ? 'Rio' : agentRoleByStage(stage)?.agent ?? `Tahap ${stage}`;
  await supabase.from('agent_messages').insert({
    pipeline_id: input.pipelineId,
    user_id: input.userId,
    from_stage: input.fromStage,
    to_stage: input.toStage,
    from_agent: name(input.fromStage),
    to_agent: name(input.toStage),
    kind: input.kind,
    summary: input.summary,
    payload: input.payload ?? {},
    status: input.status ?? 'accepted',
  });
}

/** Antrekan job teks untuk satu tahap dan tandai tahap queued. */
export async function enqueueStageJob(
  pipeline: VideoPipeline,
  stageNo: number,
  revisionNote?: string,
): Promise<void> {
  const def = stageByNo(stageNo);
  if (!def || !def.tier) throw new Error(`Tahap ${stageNo} bukan tahap teks otomatis.`);
  const stages = await listStages(pipeline.id);
  const previous = stages
    .filter((s) => s.stage_no < stageNo && s.result_text)
    .map((s) => ({ no: s.stage_no, title: s.title, result: s.result_text, handoff: s.handoff }));
  const stage5Video = (stages.find((s) => s.stage_no === 5)?.provider as
    | Record<string, unknown>
    | undefined)?.video as Record<string, unknown> | undefined;
  // Tahap 9 Agen Analitik: snapshot monitoring channel nyata dari
  // agen server (Edge Function agent-worker) disuntikkan ke prompt.
  let analyticsContext: string | undefined;
  if (stageNo === 9) {
    const { data } = await supabase.functions.invoke('agent-worker', {
      body: { action: 'channelAnalytics' },
    });
    if (typeof data?.snapshot === 'string') analyticsContext = data.snapshot;
  }
  const prompt = buildStagePrompt(stageNo, {
    analyticsContext,
    idea: pipeline.idea,
    notes: pipeline.notes ?? undefined,
    format: pipeline.format,
    style: pipeline.style,
    videoModel: pipeline.video_model ?? undefined,
    platforms: pipeline.platforms,
    previous,
    revisionNote,
    videoEvidence:
      stageNo >= 6 && stage5Video ? JSON.stringify(stage5Video) : undefined,
  });
  const params = withTextProviderParams('script', {
    feature: 'pipeline-video',
    pipeline_id: pipeline.id,
    pipeline_stage: stageNo,
    tier: def.tier,
  });
  const { data: job, error } = await supabase
    .from('ai_studio_jobs')
    .insert({
      user_id: pipeline.user_id,
      kind: 'script',
      prompt,
      params,
      status: 'pending',
    })
    .select('id')
    .single();
  if (error || !job) throw new Error(`Gagal mengantrekan tahap ${stageNo}: ${error?.message ?? ''}`);
  const { error: stageError } = await supabase
    .from('video_pipeline_stages')
    .update({
      status: 'queued',
      job_id: job.id,
      error_message: null,
      revision_note: revisionNote ?? null,
    })
    .eq('pipeline_id', pipeline.id)
    .eq('stage_no', stageNo);
  if (stageError) throw new Error(`Job terantre tetapi tahap gagal ditandai: ${stageError.message}`);
  await supabase
    .from('video_pipelines')
    .update({ status: 'running', current_stage: stageNo })
    .eq('id', pipeline.id);
  await logAgentMessage({
    pipelineId: pipeline.id,
    userId: pipeline.user_id,
    fromStage: revisionNote ? 0 : stageNo > 1 ? stageNo - 1 : 0,
    toStage: stageNo,
    kind: revisionNote ? 'return' : 'dispatch',
    summary: revisionNote
      ? `Revisi diminta: ${revisionNote}`
      : `Konteks terstruktur dikirim ke ${agentRoleByStage(stageNo)?.agent ?? def.title} (ide, format, platform, handoff tahap sebelumnya).`,
    payload: { job_id: job.id, revision_note: revisionNote ?? null },
    status: revisionNote ? 'returned' : 'accepted',
  });
}

export interface ProductAdInput {
  name: string;
  /** Link produk sumber data (bila diisi dari link marketplace). */
  sourceUrl?: string;
  pricePromo?: string;
  benefits: string[];
  targetAudience?: string;
  cta: string;
  /** Suara presenter manusia dewasa natural. */
  presenterVoice?: 'pria' | 'wanita';
}

export async function createPipeline(input: {
  idea: string;
  notes?: string;
  format: string;
  style?: string;
  videoModel?: string;
  platforms: string[];
  parentPipelineId?: string;
  /** Gambar referensi unggahan Rio (sudah di Asset Library). */
  referenceImages?: { url: string; name: string; assetId?: string }[];
  /** Formulir preset Iklan Produk (wajib bila style iklan-produk). */
  productAd?: ProductAdInput;
  /** Pilihan suara manusia dewasa natural untuk semua gaya. */
  voiceChoice?: string;
}): Promise<VideoPipeline> {
  const style = videoStyleById(input.style);
  const userId = await currentUserId();
  const ad = input.productAd;
  if (style.id === 'iklan-produk') {
    if (!ad?.name.trim()) throw new Error('Nama produk wajib diisi untuk Iklan Produk.');
    if (!ad.benefits.map((b) => b.trim()).filter(Boolean).length)
      throw new Error('Keunggulan produk wajib diisi minimal satu poin.');
    if (!ad.cta.trim()) throw new Error('CTA wajib diisi untuk Iklan Produk.');
  }
  const voiceChoice = voiceChoiceById(
    input.voiceChoice ??
      (style.id === 'iklan-produk' ? ad?.presenterVoice ?? 'pria' : 'campuran'),
  );
  const idea = input.idea.trim() ||
    (style.id === 'iklan-produk' && ad ? `Iklan produk: ${ad.name.trim()}` : '');
  if (!idea) throw new Error('Ide video wajib diisi.');
  const { data, error } = await supabase
    .from('video_pipelines')
    .insert({
      user_id: userId,
      idea,
      notes: [
        `PILIHAN SUARA: ${voiceChoice.id} — ${voiceChoice.label} (suara manusia dewasa natural, tanpa geser pitch kartun)`,
        ...(style.id === 'iklan-produk' && ad
          ? [[
              'DATA IKLAN PRODUK (dari formulir Rio, jangan diubah):',
              `- Nama produk: ${ad.name.trim()}`,
              `- Harga/promo: ${ad.pricePromo?.trim() || '(tidak diisi)'}`,
              `- Keunggulan: ${ad.benefits.map((b) => b.trim()).filter(Boolean).slice(0, 5).join('; ')}`,
              `- Target penonton: ${ad.targetAudience?.trim() || '(tidak diisi)'}`,
              `- CTA: ${ad.cta.trim()}`,
              `- Suara presenter: ${ad.presenterVoice === 'wanita' ? 'Wanita dewasa natural (id-ID-GadisNeural)' : 'Pria dewasa natural (id-ID-ArdiNeural)'}`,
              ...(ad.sourceUrl?.trim() ? [`- Link produk: ${ad.sourceUrl.trim()}`] : []),
              `- Foto produk: ${input.referenceImages?.length ? `${input.referenceImages.length} gambar referensi terlampir, wajib jadi dasar visual konsisten` : 'tidak ada, pakai karakter 2D bergerak'}`,
            ].join('\n')]
          : []),
        input.notes?.trim(),
        ...(input.referenceImages?.length
          ? [
              (style.id === 'iklan-produk' ? 'FOTO PRODUK Rio (gambar referensi, wajib jadi dasar visual adegan dan produk konsisten, ' : 'GAMBAR REFERENSI Rio (wajib jadi dasar visual adegan, ') +
                'jangan gambar ulang karakter generik):\n' +
                input.referenceImages.map((r) => `- ${r.url}`).join('\n'),
            ]
          : []),
      ]
        .filter(Boolean)
        .join('\n\n') || null,
      format: style.format ?? input.format,
      style: style.id,
      video_model: style.requiresVideoModel
        ? input.videoModel ?? DEFAULT_VIDEO_MODEL_ID
        : null,
      platforms: input.platforms,
      parent_pipeline_id: input.parentPipelineId ?? null,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(`Gagal membuat pipeline: ${error?.message ?? ''}`);
  const pipeline = data as VideoPipeline;
  const { error: stagesError } = await supabase.from('video_pipeline_stages').insert(
    PIPELINE_STAGES.map((s) => ({
      pipeline_id: pipeline.id,
      user_id: userId,
      stage_no: s.no,
      stage_key: s.key,
      title: s.title,
      status: s.no === 8 ? 'manual' : 'waiting',
    })),
  );
  if (stagesError) throw new Error(`Pipeline dibuat tetapi tahap gagal: ${stagesError.message}`);
  // Tautkan gambar referensi di Asset Library ke pipeline ini.
  for (const ref of input.referenceImages ?? []) {
    if (!ref.assetId) continue;
    await supabase
      .from('assets')
      .update({
        metadata: {
          source: 'pipeline-reference-image',
          pipeline_id: pipeline.id,
          role: style.id === 'iklan-produk' ? 'foto-produk' : 'gambar-referensi',
        },
      })
      .eq('id', ref.assetId);
  }
  await enqueueStageJob(pipeline, 1);
  return pipeline;
}

/** Setujui gerbang tahap 3: lanjut tahap 4. */
export async function approveStage(pipeline: VideoPipeline, stageNo: number): Promise<void> {
  const { error } = await supabase
    .from('video_pipeline_stages')
    .update({ status: 'approved' })
    .eq('pipeline_id', pipeline.id)
    .eq('stage_no', stageNo)
    .eq('status', 'waiting_approval');
  if (error) throw new Error(`Gagal menyetujui tahap: ${error.message}`);
  await logAgentMessage({
    pipelineId: pipeline.id,
    userId: pipeline.user_id,
    fromStage: 0,
    toStage: stageNo + 1,
    kind: 'approval',
    summary: `Rio menyetujui tahap ${stageNo}, lanjut ke ${agentRoleByStage(stageNo + 1)?.agent ?? 'tahap berikutnya'}.`,
  });
  if (stageNo < 7) {
    await enqueueStageJob(pipeline, stageNo + 1);
  }
}

/**
 * Approval final tahap 7: buat draft Content + Publishing (tetap draft),
 * pipeline siap publish menunggu keputusan/jadwal Rio. Tidak menerbitkan.
 */
export async function approveFinal(
  pipeline: VideoPipeline,
  publishAt: string | null,
): Promise<{ contentItemId: string; publishingDraftId: string }> {
  const stages = await listStages(pipeline.id);
  const opt = stages.find((s) => s.stage_no === 7);
  const script = stages.find((s) => s.stage_no === 3);
  const renderedVideo = stages
    .map((s) => (s.provider as Record<string, any> | undefined)?.video)
    .find((v) => v?.public_url);
  if (!renderedVideo) {
    throw new Error(
      'File video MP4 belum jadi. Approval final dibuka setelah render selesai dan videonya bisa diputar di menu Approval.',
    );
  }
  if (!renderedVideoMeetsStandard(renderedVideo, pipeline.style)) {
    throw new Error(
      videoStyleById(pipeline.style).id === 'iklan-produk'
        ? 'Video iklan belum memenuhi standar Iklan Produk (nama/harga/CTA harus tampil terbaca, foto produk konsisten 2.5D bila ada, tanpa teks internal). Minta Agen Produksi render ulang sebelum approval final.'
        : videoStyleById(pipeline.style).id === 'vegetable-world'
        ? 'Video belum memenuhi standar Vegetable World (harus hasil model video AI terpilih, karakter konsisten bergerak alami, tanpa dialog/dubbing). Sambungkan model video di Pengaturan > Model AI dan minta Agen Produksi render ulang sebelum approval final.'
        : 'Video hasil render belum memenuhi standar karakter bergerak + lip-sync + suara per karakter (masih gaya lama: gambar diam/narator tunggal). Minta Agen Produksi render ulang sebelum approval final.',
    );
  }
  const fmt = (pipeline.format || '').toLowerCase();
  const vw = Number(renderedVideo.width || 0);
  const vh = Number(renderedVideo.height || 0);
  if (fmt.includes('vertikal') && !(vh > vw)) {
    throw new Error(
      `Video hasil render ${vw}x${vh} masih horizontal, padahal format terpilih vertikal. Minta Agen Produksi render ulang vertikal 720x1280 sebelum approval final.`,
    );
  }
  if (fmt.includes('horizontal') && !(vw > vh)) {
    throw new Error(
      `Video hasil render ${vw}x${vh} masih vertikal, padahal format terpilih horizontal. Minta Agen Produksi render ulang horizontal 1280x720 sebelum approval final.`,
    );
  }
  const marker = `video-pipeline:${pipeline.id}`;
  const { data: existing } = await supabase
    .from('content_items')
    .select('*')
    .eq('user_id', pipeline.user_id)
    .contains('tags', [marker])
    .limit(1)
    .maybeSingle();
  let item = existing as ContentItem | null;
  if (!item) {
    const { data, error } = await supabase
      .from('content_items')
      .insert({
        user_id: pipeline.user_id,
        title: (cleanPublicTitle(pipeline.idea) || 'Video pipeline').slice(0, 200),
        description: [opt?.result_text ?? '', script?.result_text ? `\n\n--- Naskah ---\n${script.result_text}` : '']
          .join('')
          .slice(0, 20000),
        content_type: 'video',
        status: 'draft',
        visibility: 'private',
        tags: ['pipeline-video', marker],
        scheduled_at: publishAt,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(`Gagal menyimpan draft: ${error?.message ?? ''}`);
    item = data as ContentItem;
  }
  const { draftId } = await sendContentToPublishing(item);
  // Lampirkan file video hasil render tahap 5 ke draft, lengkap dengan
  // bucket-nya (render pipeline ada di bucket "clips", bukan "videos").
  // Tanpa bucket ini Upload Center menebak "videos" dan frame-extract
  // gagal 404 padahal file-nya ada.
  const stage5 = stages.find((s) => s.stage_no === 5);
  const video = ((stage5?.provider as Record<string, any> | undefined)?.video
    ?? (opt?.provider as Record<string, any> | undefined)?.video) as
    | { storage_bucket?: string; storage_path?: string; public_url?: string; size_bytes?: number }
    | undefined;
  if (video?.storage_path || pipeline.platforms.includes('tiktok')) {
    const { data: draftRow } = await supabase
      .from('publishing_drafts')
      .select('metadata')
      .eq('id', draftId)
      .maybeSingle();
    await supabase
      .from('publishing_drafts')
      .update({
        video_storage_path: video?.storage_path ?? null,
        video_url: video?.public_url ?? null,
        storage_size: video?.size_bytes ?? null,
        storage_mime: 'video/mp4',
        metadata: {
          ...((draftRow?.metadata as Record<string, unknown>) || {}),
          storage_bucket: video?.storage_bucket || 'clips',
          source: 'video-pipeline',
          pipeline_id: pipeline.id,
          platforms: pipeline.platforms,
          // Caption TikTok dari Agen Optimasi tahap 7, siap di panel
          // TikTok Pusat Upload (kirim tetap tekan + konfirmasi Rio).
          ...(pipeline.platforms.includes('tiktok')
            ? { tiktok_caption: extractTikTokCaption(opt?.result_text) }
            : {}),
        },
      })
      .eq('id', draftId)
      .neq('status', 'published');
  }
  await supabase
    .from('video_pipeline_stages')
    .update({ status: 'approved' })
    .eq('pipeline_id', pipeline.id)
    .eq('stage_no', 7)
    .eq('status', 'waiting_approval');
  await supabase
    .from('video_pipelines')
    .update({
      status: 'ready_to_publish',
      current_stage: 8,
      publish_at: publishAt,
      content_item_id: item.id,
      publishing_draft_id: draftId,
    })
    .eq('id', pipeline.id);
  await logAgentMessage({
    pipelineId: pipeline.id,
    userId: pipeline.user_id,
    fromStage: 0,
    toStage: 8,
    kind: 'approval',
    summary: 'Rio menyetujui final tahap 7; draft Content + Publishing dibuat, publish tetap menunggu keputusan Rio.',
    payload: { content_item_id: item.id, publishing_draft_id: draftId, publish_at: publishAt },
  });
  // Tahap 9 Agen Analitik langsung dikerjakan agen server untuk
  // memonitoring perkembangan channel; kegagalan antre tidak
  // menggagalkan approval final (worker menyapu ready_to_publish).
  await enqueueStageJob(pipeline, 9).catch(() => undefined);
  return { contentItemId: item.id, publishingDraftId: draftId };
}

export async function reviseStage(
  pipeline: VideoPipeline,
  stageNo: number,
  note: string,
): Promise<void> {
  if (!note.trim()) throw new Error('Catatan revisi wajib diisi.');
  await enqueueStageJob(pipeline, stageNo, note.trim());
}

export async function rejectPipeline(pipeline: VideoPipeline): Promise<void> {
  await supabase
    .from('video_pipelines')
    .update({ status: 'rejected' })
    .eq('id', pipeline.id);
}

/** Jalankan tahap 9 analitik (setelah publish atau manual dari UI). */
export async function runAnalyticsStage(pipeline: VideoPipeline): Promise<void> {
  await enqueueStageJob(pipeline, 9);
}

/** Siklus berikutnya: pipeline baru dari rekomendasi tahap 9, tetap approval Rio. */
export async function nextCycle(pipeline: VideoPipeline): Promise<VideoPipeline> {
  const stages = await listStages(pipeline.id);
  const analytics = stages.find((s) => s.stage_no === 9);
  return createPipeline({
    idea: `Siklus berikutnya dari: ${pipeline.idea}`,
    notes: analytics?.result_text
      ? `Rekomendasi analitik siklus sebelumnya:\n${analytics.result_text.slice(0, 3000)}`
      : 'Lanjutan dari pipeline sebelumnya.',
    format: pipeline.format,
    platforms: pipeline.platforms,
    parentPipelineId: pipeline.id,
  });
}
