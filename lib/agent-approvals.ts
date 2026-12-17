import { supabase } from './supabase-client';
import { rollSuggestedPublishAt } from './automation-engine.mjs';
import { presetByKey } from './agent-presets';
import { sendContentToPublishing, type ContentItem } from './content';
import { runAgent } from './automation-executor';
import type { AgentRunRow } from './automation';

/**
 * Kotak approval agen AI.
 *
 * Run agen preset (config.approval = true) yang selesai menjadi draft
 * pending di agent_approvals — tidak ada yang diterbitkan otomatis.
 * Rio memutuskan dari menu Agen AI:
 * - Setujui: draft masuk Content (status draft) + Publishing (status
 *   draft). Pilihan "pakai usulan jam" hanya mengisi scheduled_at kedua
 *   draft ke usulan berikutnya; file video belum ada jadi tidak ada yang
 *   terbit sendiri.
 * - Minta revisi: catatan wajib, agen dijalankan ulang dengan catatan +
 *   draft sebelumnya sebagai konteks; hasilnya draft approval baru.
 * - Tolak: status rejected, tidak masuk Content.
 */

export type AgentApprovalStatus = 'pending' | 'approved' | 'rejected' | 'revision_requested';

export interface AgentApprovalRow {
  id: string;
  user_id: string;
  agent_id: string | null;
  agent_run_id: string | null;
  preset_key: string | null;
  title: string;
  body: string;
  suggested_publish_at: string | null;
  status: AgentApprovalStatus;
  revision_note: string | null;
  content_item_id: string | null;
  publishing_draft_id: string | null;
  provider: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export async function fetchPendingApprovals(limit = 50): Promise<AgentApprovalRow[]> {
  const { data, error } = await supabase
    .from('agent_approvals')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Gagal membaca kotak approval: ${error.message}`);
  return (data ?? []) as AgentApprovalRow[];
}

export type ApproveMode = 'draft' | 'suggested';

export interface ApproveResult {
  approval: AgentApprovalRow;
  contentItemId: string;
  publishingDraftId: string;
  scheduledAt: string | null;
}

/**
 * Setujui draft: buat content_items draft (idempotent lewat tag penanda
 * approval, jadi klik/percobaan ulang tidak menggandakan), kirim ke
 * Publishing sebagai draft, lalu tandai approval approved + ids.
 */
export async function approveApproval(
  approval: AgentApprovalRow,
  mode: ApproveMode,
): Promise<ApproveResult> {
  if (approval.status === 'approved' && approval.content_item_id && approval.publishing_draft_id) {
    return {
      approval,
      contentItemId: approval.content_item_id,
      publishingDraftId: approval.publishing_draft_id,
      scheduledAt: null,
    };
  }
  if (approval.status !== 'pending') {
    throw new Error(`Draft ini sudah berstatus "${approval.status}" dan tidak bisa disetujui lagi.`);
  }

  const scheduledAt =
    mode === 'suggested' ? rollSuggestedPublishAt(approval.suggested_publish_at) : null;
  const marker = `agent-approval:${approval.id}`;
  const preset = presetByKey(approval.preset_key);
  const tags = [...new Set([...(preset?.tags ?? ['agen-ai']), marker])];

  // Pakai ulang content dari percobaan sebelumnya bila ada (idempotent).
  const { data: existing } = await supabase
    .from('content_items')
    .select('*')
    .eq('user_id', approval.user_id)
    .contains('tags', [marker])
    .limit(1)
    .maybeSingle();

  let item = existing as ContentItem | null;
  if (!item) {
    const { data, error } = await supabase
      .from('content_items')
      .insert({
        user_id: approval.user_id,
        title: approval.title,
        description: approval.body,
        content_type: 'video',
        status: 'draft',
        visibility: 'private',
        tags,
        scheduled_at: scheduledAt,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new Error(`Gagal menyimpan draft ke Content: ${error?.message ?? 'tidak ada data'}`);
    }
    item = data as ContentItem;
  } else if (scheduledAt && item.scheduled_at !== scheduledAt) {
    const { data } = await supabase
      .from('content_items')
      .update({ scheduled_at: scheduledAt })
      .eq('id', item.id)
      .select('*')
      .single();
    if (data) item = data as ContentItem;
  }

  const { draftId } = await sendContentToPublishing(item);
  if (scheduledAt) {
    // sendContentToPublishing mengisi jadwal dari content item; pastikan
    // draft publishing yang dipakai ulang juga membawa usulan jam ini.
    await supabase
      .from('publishing_drafts')
      .update({ scheduled: true, scheduled_at: scheduledAt, status: 'draft' })
      .eq('id', draftId)
      .neq('status', 'published');
  }

  const { data: updated, error: updateError } = await supabase
    .from('agent_approvals')
    .update({
      status: 'approved',
      content_item_id: item.id,
      publishing_draft_id: draftId,
    })
    .eq('id', approval.id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (updateError) throw new Error(`Draft tersimpan tetapi status approval gagal diperbarui: ${updateError.message}`);

  return {
    approval: (updated as AgentApprovalRow | null) ?? {
      ...approval,
      status: 'approved',
      content_item_id: item.id,
      publishing_draft_id: draftId,
    },
    contentItemId: item.id,
    publishingDraftId: draftId,
    scheduledAt,
  };
}

/** Tolak draft: tidak masuk Content/Publishing. */
export async function rejectApproval(approval: AgentApprovalRow): Promise<AgentApprovalRow> {
  const { data, error } = await supabase
    .from('agent_approvals')
    .update({ status: 'rejected' })
    .eq('id', approval.id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (error) throw new Error(`Gagal menolak draft: ${error.message}`);
  if (!data) throw new Error('Draft ini sudah diputuskan sebelumnya; muat ulang daftar approval.');
  return data as AgentApprovalRow;
}

/**
 * Minta revisi: catatan wajib. Approval ditandai revision_requested lalu
 * agen dijalankan ulang membawa catatan + isi draft sebelumnya; run baru
 * itu menghasilkan draft approval pending baru saat selesai.
 */
export async function requestRevision(
  approval: AgentApprovalRow,
  note: string,
): Promise<{ approval: AgentApprovalRow; run: AgentRunRow }> {
  const revisionNote = note.trim();
  if (!revisionNote) throw new Error('Catatan revisi wajib diisi agar agen tahu apa yang harus diubah.');
  if (!approval.agent_id) {
    throw new Error('Draft ini tidak terhubung ke agen, jadi revisi tidak bisa dijalankan ulang otomatis.');
  }
  const { data, error } = await supabase
    .from('agent_approvals')
    .update({ status: 'revision_requested', revision_note: revisionNote })
    .eq('id', approval.id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (error) throw new Error(`Gagal mencatat permintaan revisi: ${error.message}`);
  if (!data) throw new Error('Draft ini sudah diputuskan sebelumnya; muat ulang daftar approval.');

  const run = await runAgent(approval.agent_id, {
    source: 'revision',
    revisionNote,
    previousDraft: `JUDUL: ${approval.title}\n\n${approval.body}`,
    revisionOfApprovalId: approval.id,
  });
  return { approval: data as AgentApprovalRow, run };
}
