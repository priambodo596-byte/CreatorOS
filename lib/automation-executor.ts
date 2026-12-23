import { supabase, supabaseUrl, supabaseAnonKey } from './supabase-client';
import {
  AUTOMATION_FEATURE,
  AUTOMATION_LIMITS_NOTE,
  buildAgentAi,
  buildAiStep,
  buildApprovalRow,
  buildNotifyMessage,
  buildResearchStep,
  buildWebhookStep,
  classifyNode,
  contentIdeaRows,
  extractContentIdeas,
  filterRelevantVideos,
  formatResearchResult,
  normalizeResearchVideo,
  researchEmptyError,
  nextRunAt,
  parseDelayMs,
  scheduleLabel,
  summarizeNodeResults,
  validateWebhookUrl,
  type AutomationNodeLike,
} from './automation-engine.mjs';
import { withTextProviderParams } from './text-provider';
import type {
  AgentRunRow,
  AIAgentRow,
  ScheduledJobRow,
  WebhookRow,
  WorkflowExecutionRow,
  WorkflowRow,
} from './automation';

/**
 * Automation executor — browser adapter (personal, honest).
 *
 * Run workflow/agent/scheduled-job really executes the supported steps:
 * - AI steps enqueue an `ai_studio_jobs` row (params.feature = "automation")
 *   that Muse works on the existing queue cron. The execution/agent run
 *   stays `running` until that job finishes; scripts/automation-worker.mjs
 *   (cron ±2 menit) or an open Automation page (reconcileAutomation polling)
 *   then resumes the remaining steps and finalizes the row.
 * - Webhook/HTTP steps POST for real through the automation-webhook Edge
 *   Function (no CORS, signing secret stays server-side). If that function
 *   is not deployed yet (HTTP 404), delivery falls back to a direct browser
 *   fetch and the result records that honestly (CORS may fail it).
 * - Delay really waits (max 60s/step). Notify/save write a real
 *   activity_logs row and say so; they are not push/email/database writes.
 * - youtube_research steps fetch real YouTube metadata through the
 *   youtube-trending / youtube-keywords Edge Functions with the signed-in
 *   user's JWT (the worker cannot call those; it reads trending_videos_cache
 *   instead). The formatted data becomes the step result, so following AI
 *   steps analyse real numbers via previousResults.
 * - Unsupported steps (video/voice/thumbnail/upload/email/Slack/Discord/
 *   Telegram/condition/loop) fail the execution with a clear reason.
 *
 * Step semantics live in lib/automation-engine.mjs, shared with the worker
 * script so browser and cron cannot drift. Execution rows are claimed with
 * lock_token/locked_at (migration 20261216140000) so browser + worker do
 * not advance the same execution twice; before that migration runs, the
 * executor degrades to unlocked advancing instead of breaking.
 *
 * Delivery/execution is at-least-once: if a runner dies after a webhook POST
 * but before persisting the step result, a later resume may POST again.
 */

export { AUTOMATION_LIMITS_NOTE, classifyNode, nextRunAt, scheduleLabel, summarizeNodeResults };

const LOCK_STALE_MS = 2 * 60 * 1000;
const RESULT_TEXT_CAP = 20_000;
const AI_JOB_KINDS = ['chat', 'script', 'storyboard', 'hook', 'cta', 'rewrite', 'translate'];

type Row = Record<string, unknown>;

interface StepEntry extends Row {
  index: number;
  node_id: string | null;
  node_type: string;
  label: string;
  status: 'completed' | 'queued' | 'failed';
  started_at: string;
  completed_at?: string;
  detail?: string;
  error?: string;
  ai_studio_job_id?: string;
  ai_job_kind?: string;
  research?: Row;
  saved_content_ids?: string[];
  result_text?: string;
  provider?: Row;
  webhook?: Row;
}

function nowIso(): string {
  return new Date().toISOString();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function capText(text: string | null | undefined): string {
  const value = text ?? '';
  return value.length > RESULT_TEXT_CAP
    ? `${value.slice(0, RESULT_TEXT_CAP)}\n…(hasil dipotong di catatan eksekusi; teks penuh ada di ai_studio_jobs)`
    : value;
}

function isMissingLockColumn(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /lock_token|locked_at/.test(error.message ?? '')
  );
}

async function fetchRow<T>(table: string, id: string): Promise<T | null> {
  const { data, error } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(`Gagal membaca ${table}: ${error.message}`);
  return (data as T | null) ?? null;
}

async function updateRow<T>(table: string, id: string, patch: Row): Promise<T> {
  const { data, error } = await supabase
    .from(table)
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(`Gagal memperbarui ${table}: ${error.message}`);
  return data as T;
}

interface ClaimResult<T> {
  claimed: boolean;
  lockSupported: boolean;
  row: T | null;
}

/** Claim a pending/running execution or agent run for this runner. */
async function claimRow<T extends Row>(table: string, id: string, token: string): Promise<ClaimResult<T>> {
  const staleBefore = new Date(Date.now() - LOCK_STALE_MS).toISOString();
  const { data, error } = await supabase
    .from(table)
    .update({ lock_token: token, locked_at: nowIso() })
    .eq('id', id)
    .in('status', ['pending', 'running'])
    .or(`lock_token.is.null,locked_at.lt.${staleBefore},lock_token.eq.${token}`)
    .select('*')
    .maybeSingle();
  if (error) {
    if (isMissingLockColumn(error)) {
      // Migration 20261216140000 belum jalan: lanjut tanpa lock daripada
      // Run rusak total. Risiko runner ganda kecil untuk pemakaian pribadi.
      const row = await fetchRow<T>(table, id);
      return { claimed: Boolean(row), lockSupported: false, row };
    }
    throw new Error(`Gagal mengklaim ${table}: ${error.message}`);
  }
  return { claimed: Boolean(data), lockSupported: true, row: (data as T | null) ?? null };
}

/** Persist a patch and release the claim (when locks are supported). */
async function releaseRow<T>(
  table: string,
  id: string,
  token: string,
  lockSupported: boolean,
  patch: Row,
): Promise<T> {
  if (!lockSupported) {
    if (Object.keys(patch).length === 0) return fetchRow<T>(table, id) as Promise<T>;
    return updateRow<T>(table, id, patch);
  }
  const { data, error } = await supabase
    .from(table)
    .update({ ...patch, lock_token: null, locked_at: null })
    .eq('id', id)
    .eq('lock_token', token)
    .select('*')
    .maybeSingle();
  if (error) throw new Error(`Gagal menyimpan ${table}: ${error.message}`);
  // Row missing = lock was taken over by another runner; return fresh state.
  return (data as T | null) ?? ((await fetchRow<T>(table, id)) as T);
}

async function insertActivityLogSafe(row: {
  user_id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details?: Row;
  level?: string;
}): Promise<void> {
  const { error } = await supabase.from('activity_logs').insert({
    user_id: row.user_id,
    module: 'automation',
    action: row.action,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    details: row.details ?? {},
    level: row.level ?? 'info',
  });
  // Activity log is an audit trail, not the execution itself: never fail an
  // execution because the log write failed, but do not hide it either.
  if (error) console.warn(`activity_logs insert failed (${row.action}): ${error.message}`);
}

async function enqueueAutomationAiJob(input: {
  userId: string;
  kind: string;
  prompt: string;
  params: Row;
}): Promise<{ id: string; kind: string; status: string }> {
  const kind = AI_JOB_KINDS.includes(input.kind) ? input.kind : 'chat';
  const { data, error } = await supabase
    .from('ai_studio_jobs')
    .insert({
      user_id: input.userId,
      kind,
      prompt: input.prompt,
      params: withTextProviderParams(kind, { ...input.params, feature: AUTOMATION_FEATURE }),
      status: 'pending',
    })
    .select('id, kind, status')
    .single();
  if (error || !data) {
    throw new Error(
      `Gagal memasukkan langkah AI ke antrean ai_studio_jobs: ${error?.message ?? 'tidak ada data'}.`,
    );
  }
  return data as { id: string; kind: string; status: string };
}

interface AiJobState {
  id: string;
  status: string;
  result_text: string | null;
  result: Row | null;
  error_message: string | null;
}

async function fetchAiJob(id: string): Promise<AiJobState | null> {
  const { data, error } = await supabase
    .from('ai_studio_jobs')
    .select('id, status, result_text, result, error_message')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Gagal membaca ai_studio_jobs: ${error.message}`);
  return (data as AiJobState | null) ?? null;
}

// ─── Webhook delivery ────────────────────────────────────────────────────────

export interface WebhookDeliveryResult {
  ok: boolean;
  statusCode: number | null;
  error: string | null;
  via: 'edge-function' | 'browser-direct';
  countersUpdated: boolean;
  signed?: boolean;
  responseExcerpt?: string | null;
}

/**
 * POST a webhook/HTTP step for real. Prefers the automation-webhook Edge
 * Function (server-side, signed, no CORS). Only an HTTP 404 from the
 * functions endpoint (function not deployed yet) falls back to a direct
 * browser fetch — validation rejections from the function are final, so the
 * SSRF guard cannot be bypassed by the fallback.
 */
export async function postWebhookDelivery(input: {
  webhookId?: string | null;
  url?: string | null;
  method?: string;
  event: string;
  payload: unknown;
}): Promise<WebhookDeliveryResult> {
  const method = (input.method ?? 'POST').toUpperCase();
  const { data: session } = await supabase.auth.getSession();
  const token = session?.session?.access_token;
  if (token) {
    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/automation-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          webhook_id: input.webhookId ?? undefined,
          url: input.url ?? undefined,
          method,
          event: input.event,
          payload: input.payload,
        }),
      });
      if (res.status !== 404) {
        const body = (await res.json().catch(() => null)) as Row | null;
        if (res.ok && body) {
          return {
            ok: Boolean(body.ok),
            statusCode: typeof body.status_code === 'number' ? body.status_code : null,
            error: typeof body.error === 'string' ? body.error : null,
            via: 'edge-function',
            countersUpdated: Boolean(body.counters_updated),
            signed: Boolean(body.signed),
            responseExcerpt: typeof body.response_excerpt === 'string' ? body.response_excerpt : null,
          };
        }
        return {
          ok: false,
          statusCode: null,
          error: `Edge Function automation-webhook menolak pengiriman (${res.status}): ${
            typeof body?.error === 'string' ? body.error : 'respons tidak dikenal'
          }`,
          via: 'edge-function',
          countersUpdated: false,
        };
      }
      // 404 = function belum ter-deploy; lanjut ke fallback browser di bawah.
    } catch {
      return {
        ok: false,
        statusCode: null,
        error: 'Tidak bisa menghubungi Edge Function automation-webhook (jaringan). Pengiriman tidak dicoba ulang dari browser agar tidak dobel.',
        via: 'edge-function',
        countersUpdated: false,
      };
    }
  }

  // Fallback langsung dari browser: tanpa tanda tangan secret (secret
  // write-only) dan tunduk CORS endpoint tujuan. Dicatat apa adanya.
  if (!input.url) {
    return {
      ok: false,
      statusCode: null,
      error:
        'Edge Function automation-webhook belum ter-deploy dan langkah ini hanya menyebut webhook_id tanpa URL, jadi pengiriman dari browser tidak bisa dilakukan. Deploy function tersebut dulu.',
      via: 'browser-direct',
      countersUpdated: false,
    };
  }
  const urlError = validateWebhookUrl(input.url);
  if (urlError) {
    return { ok: false, statusCode: null, error: urlError, via: 'browser-direct', countersUpdated: false };
  }
  const attemptedAt = nowIso();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(input.url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-CreatorOS-Event': input.event,
        },
        body: method === 'GET' ? undefined : JSON.stringify(input.payload ?? { event: input.event, sent_at: attemptedAt }),
        signal: controller.signal,
      });
      return {
        ok: res.ok,
        statusCode: res.status,
        error: res.ok ? null : `Endpoint membalas HTTP ${res.status}.`,
        via: 'browser-direct',
        countersUpdated: false,
        signed: false,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return {
      ok: false,
      statusCode: null,
      error:
        e instanceof Error && e.name === 'AbortError'
          ? 'Timeout 10 detik — endpoint tidak membalas (pengiriman langsung dari browser; Edge Function automation-webhook belum ter-deploy).'
          : 'Request gagal dari browser (jaringan/CORS; Edge Function automation-webhook belum ter-deploy). Endpoint tanpa header CORS akan selalu gagal dibaca dari sini.',
      via: 'browser-direct',
      countersUpdated: false,
      signed: false,
    };
  }
}

async function updateWebhookCounters(
  webhookId: string,
  delivery: WebhookDeliveryResult,
): Promise<void> {
  const { data } = await supabase
    .from('webhooks')
    .select('delivery_count, failure_count')
    .eq('id', webhookId)
    .maybeSingle();
  const row = data as { delivery_count: number; failure_count: number } | null;
  if (!row) return;
  await supabase
    .from('webhooks')
    .update({
      last_triggered_at: nowIso(),
      last_status: delivery.ok ? 'success' : 'failed',
      last_response_code: delivery.statusCode,
      delivery_count: (row.delivery_count ?? 0) + 1,
      failure_count: (row.failure_count ?? 0) + (delivery.ok ? 0 : 1),
      updated_at: nowIso(),
    })
    .eq('id', webhookId);
}

/** Fire stored active webhooks subscribed to an event; best-effort, recorded. */
async function dispatchWebhookEvents(
  userId: string,
  event: string,
  payload: Row,
): Promise<Array<Row>> {
  const { data, error } = await supabase
    .from('webhooks')
    .select('id, name, url, event_types, is_active')
    .eq('user_id', userId)
    .eq('is_active', true);
  if (error) {
    return [{ event, ok: false, error: `Gagal membaca webhooks: ${error.message}` }];
  }
  const subscribed = ((data ?? []) as Array<Pick<WebhookRow, 'id' | 'name' | 'url' | 'event_types'>>).filter(
    (w) => Array.isArray(w.event_types) && w.event_types.includes(event),
  );
  const dispatches: Array<Row> = [];
  for (const webhook of subscribed) {
    const delivery = await postWebhookDelivery({
      webhookId: webhook.id,
      url: webhook.url,
      event,
      payload: { event, sent_at: nowIso(), ...payload },
    });
    if (!delivery.countersUpdated) await updateWebhookCounters(webhook.id, delivery);
    dispatches.push({
      webhook_id: webhook.id,
      webhook_name: webhook.name,
      event,
      ok: delivery.ok,
      status_code: delivery.statusCode,
      via: delivery.via,
      ...(delivery.error ? { error: delivery.error } : {}),
    });
  }
  return dispatches;
}

/** Test button on the Webhooks page: real POST, counters recorded once. */
export async function sendWebhookTest(webhook: WebhookRow): Promise<WebhookDeliveryResult> {
  const delivery = await postWebhookDelivery({
    webhookId: webhook.id,
    url: webhook.url,
    event: 'webhook.test',
    payload: { event: 'webhook.test', webhook_id: webhook.id, sent_at: nowIso() },
  });
  if (!delivery.countersUpdated) await updateWebhookCounters(webhook.id, delivery);
  await insertActivityLogSafe({
    user_id: webhook.user_id,
    action: 'webhook.test',
    entity_type: 'webhook',
    entity_id: webhook.id,
    details: {
      name: webhook.name,
      url: webhook.url,
      response_code: delivery.statusCode,
      status: delivery.ok ? 'success' : 'failed',
      via: delivery.via,
      ...(delivery.error ? { error: delivery.error } : {}),
    },
    level: delivery.ok ? 'success' : 'warning',
  });
  return delivery;
}

// ─── Scheduled-job finalization (shared by workflow/agent children) ─────────

async function finalizeScheduledJob(
  jobId: string,
  childStatus: 'completed' | 'failed',
  summary: string,
  childRef: Row,
  errorMessage: string | null,
): Promise<void> {
  const job = await fetchRow<ScheduledJobRow>('scheduled_jobs', jobId);
  if (!job || job.status !== 'running') return; // already final/cancelled
  const finishedAt = nowIso();
  const durationMs = job.started_at
    ? new Date(finishedAt).getTime() - new Date(job.started_at).getTime()
    : null;
  const { data, error } = await supabase
    .from('scheduled_jobs')
    .update({
      status: childStatus,
      finished_at: finishedAt,
      duration_ms: durationMs,
      error_message: errorMessage,
      result: {
        ...((job.result as Row | null) ?? {}),
        ...childRef,
        child_status: childStatus,
        summary,
      },
    })
    .eq('id', jobId)
    .eq('status', 'running')
    .select('*')
    .maybeSingle();
  if (error || !data) return;
  const updated = data as ScheduledJobRow;
  await insertActivityLogSafe({
    user_id: updated.user_id,
    action: childStatus === 'completed' ? 'job.completed' : 'job.failed',
    entity_type: 'scheduled_job',
    entity_id: updated.id,
    details: { name: updated.name, summary, ...(errorMessage ? { error: errorMessage } : {}) },
    level: childStatus === 'completed' ? 'success' : 'error',
  });
  await dispatchWebhookEvents(updated.user_id, `job.${childStatus}`, {
    job_id: updated.id,
    job_name: updated.name,
    summary,
    ...(errorMessage ? { error: errorMessage } : {}),
  });
}


// ─── YouTube research (browser: live Edge Functions with user JWT) ──────────

async function callResearchFunction(name: string, body: Row): Promise<Row> {
  const { data: session } = await supabase.auth.getSession();
  const token = session?.session?.access_token;
  if (!token) {
    throw new Error(
      `Langkah riset YouTube butuh login: Edge Function ${name} mewajibkan JWT user. Masuk dulu, lalu Run lagi.`,
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    throw new Error(
      e instanceof Error && e.name === 'AbortError'
        ? `Edge Function ${name} timeout 60 detik.`
        : `Tidak bisa menghubungi Edge Function ${name} (jaringan).`,
    );
  } finally {
    clearTimeout(timer);
  }
  const data = (await res.json().catch(() => null)) as Row | null;
  if (!res.ok || !data || typeof data.error === 'string') {
    const raw = typeof data?.error === 'string' ? data.error : '';
    throw new Error(
      raw && !/YOUTUBE_API_KEY|Edge Function|secret/i.test(raw)
        ? raw
        : 'Data riset YouTube sedang tidak bisa diambil. Pastikan akun YouTube terhubung di menu Integrasi, lalu coba lagi.',
    );
  }
  return data;
}

interface ResearchOutcome {
  resultText: string;
  detail: string;
  meta: Row;
}

/**
 * Fetch real research data for a youtube_research step. With a keyword
 * (source=auto) both functions run: youtube-keywords for keyword
 * suggestions and youtube-trending narrowed to keyword-relevant videos.
 * Irrelevant trending videos are never passed off as keyword research.
 */
async function runYoutubeResearch(node: AutomationNodeLike): Promise<ResearchOutcome> {
  const built = buildResearchStep(node);
  if (!built.ok) throw new Error(built.error);
  const wantTrending = built.source !== 'keywords';
  const wantKeywords = built.source === 'keywords' || (built.source === 'auto' && Boolean(built.keyword));

  const [trendingResult, keywordsResult] = await Promise.allSettled([
    wantTrending
      ? callResearchFunction('youtube-trending', {
          region: built.region,
          category: built.category ?? '0',
          // Fetch wide when a keyword will narrow the list afterwards.
          maxResults: built.keyword ? 50 : built.limit,
        })
      : Promise.resolve(null),
    wantKeywords
      ? callResearchFunction('youtube-keywords', {
          keyword: built.keyword,
          region: built.region,
          language: built.language,
        })
      : Promise.resolve(null),
  ]);

  const errors: string[] = [];
  let videos: ReturnType<typeof normalizeResearchVideo>[] = [];
  let trendingFetchedAt: string | null = null;
  if (trendingResult.status === 'fulfilled' && trendingResult.value) {
    const rawVideos = Array.isArray(trendingResult.value.videos) ? trendingResult.value.videos : [];
    videos = rawVideos.map(normalizeResearchVideo).filter(Boolean);
    trendingFetchedAt =
      typeof trendingResult.value.fetchedAt === 'string' ? trendingResult.value.fetchedAt : null;
  } else if (trendingResult.status === 'rejected') {
    errors.push(trendingResult.reason instanceof Error ? trendingResult.reason.message : String(trendingResult.reason));
  }

  let suggestions: Array<Record<string, unknown>> = [];
  let keywordsFetchedAt: string | null = null;
  if (keywordsResult.status === 'fulfilled' && keywordsResult.value) {
    suggestions = (
      Array.isArray(keywordsResult.value.suggestions) ? keywordsResult.value.suggestions : []
    ).slice(0, built.limit) as Array<Record<string, unknown>>;
    keywordsFetchedAt =
      typeof keywordsResult.value.fetchedAt === 'string' ? keywordsResult.value.fetchedAt : null;
  } else if (keywordsResult.status === 'rejected') {
    errors.push(keywordsResult.reason instanceof Error ? keywordsResult.reason.message : String(keywordsResult.reason));
  }

  const fetchedCount = videos.length;
  if (built.keyword && wantTrending) {
    videos = filterRelevantVideos(
      videos.filter((v): v is NonNullable<typeof v> => Boolean(v)),
      built.keyword,
    );
  }
  videos = videos.slice(0, built.limit);

  if (videos.length === 0 && suggestions.length === 0) {
    throw new Error(
      researchEmptyError(
        built,
        errors.length
          ? errors.join(' ')
          : built.keyword && fetchedCount > 0
            ? `${fetchedCount} video trending diambil tetapi tidak ada yang relevan dengan keyword`
            : 'Edge Function tidak mengembalikan video/saran',
      ),
    );
  }

  const source = [
    wantTrending && trendingResult.status === 'fulfilled' ? 'data trending YouTube (live)' : '',
    wantKeywords && keywordsResult.status === 'fulfilled' ? 'data keyword YouTube (live)' : '',
  ].filter(Boolean).join(' + ');
  const coverageNote = [
    built.keyword && wantTrending
      ? `video trending disaring relevansi keyword dari ${fetchedCount} video yang diambil`
      : '',
    videos.length === 0 && suggestions.length > 0
      ? 'tidak ada video trending yang relevan dengan keyword; hasil hanya saran keyword dari pencarian nyata'
      : '',
    errors.length ? `sebagian sumber gagal: ${errors.join(' ')}` : '',
  ].filter(Boolean).join('; ');
  const fetchedAt = trendingFetchedAt ?? keywordsFetchedAt ?? nowIso();
  return {
    resultText: formatResearchResult({
      videos: videos.filter((v): v is NonNullable<typeof v> => Boolean(v)),
      suggestions,
      keyword: built.keyword,
      region: built.region,
      category: built.category,
      source,
      fetchedAt,
      coverageNote,
    }),
    detail: `Data riset YouTube nyata diambil via ${source}: ${videos.length} video, ${suggestions.length} saran keyword (region ${built.region}).`,
    meta: {
      source,
      fetched_at: fetchedAt,
      region: built.region,
      category: built.category,
      keyword: built.keyword || null,
      video_count: videos.length,
      suggestion_count: suggestions.length,
    },
  };
}

/**
 * content_ideas completion: Muse is instructed to save ideas to
 * content_items and report saved_content_ids. If the result carries ideas
 * but no ids, save them here (idempotent via an execution marker tag) so
 * the step still lands in Content; never double-save reported ids.
 */
async function ensureIdeasSaved(input: {
  userId: string;
  executionId: string;
  stepIndex: number;
  job: AiJobState;
}): Promise<{ savedContentIds: string[]; note: string }> {
  const { ideas, savedContentIds } = extractContentIdeas(input.job.result, input.job.result_text);
  if (savedContentIds.length > 0) {
    return { savedContentIds, note: `${savedContentIds.length} ide tersimpan di Content oleh Muse.` };
  }
  if (ideas.length === 0) {
    return { savedContentIds: [], note: 'Hasil AI tidak memuat JSON ideas, jadi tidak ada ide yang disimpan otomatis ke Content.' };
  }
  const marker = `automation:${input.executionId}:${input.stepIndex}`;
  const { data: existing } = await supabase
    .from('content_items')
    .select('id')
    .eq('user_id', input.userId)
    .contains('tags', [marker]);
  if (existing && existing.length > 0) {
    const ids = (existing as Array<{ id: string }>).map((r) => r.id);
    return { savedContentIds: ids, note: `${ids.length} ide sudah tersimpan di Content dari percobaan sebelumnya.` };
  }
  const rows = contentIdeaRows(ideas, marker).map((row) => ({ ...row, user_id: input.userId }));
  const { data, error } = await supabase.from('content_items').insert(rows).select('id');
  if (error || !data) {
    return {
      savedContentIds: [],
      note: `Gagal menyimpan ide ke Content: ${error?.message ?? 'tidak ada data'}. Ide tetap ada di hasil langkah ini.`,
    };
  }
  const ids = (data as Array<{ id: string }>).map((r) => r.id);
  return { savedContentIds: ids, note: `${ids.length} ide disimpan ke Content (draft) oleh executor.` };
}

// ─── Workflow execution ──────────────────────────────────────────────────────

export async function runWorkflow(
  workflowId: string,
  options: { source?: string; scheduledJobId?: string } = {},
): Promise<WorkflowExecutionRow> {
  const workflow = await fetchRow<WorkflowRow>('workflows', workflowId);
  if (!workflow) throw new Error('Workflow tidak ditemukan.');
  const actions = Array.isArray(workflow.actions) ? workflow.actions : [];
  const { data, error } = await supabase
    .from('workflow_executions')
    .insert({
      user_id: workflow.user_id,
      workflow_id: workflow.id,
      status: 'pending',
      trigger_data: {
        source: options.source ?? 'manual',
        workflow_name: workflow.name,
        trigger: workflow.trigger ?? {},
        actions,
        ...(options.scheduledJobId ? { scheduled_job_id: options.scheduledJobId } : {}),
      },
      node_results: [],
    })
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(`Gagal membuat execution: ${error?.message ?? 'tidak ada data'}`);
  }
  const execution = data as WorkflowExecutionRow;
  await insertActivityLogSafe({
    user_id: workflow.user_id,
    action: 'workflow.run_started',
    entity_type: 'workflow',
    entity_id: workflow.id,
    details: { name: workflow.name, execution_id: execution.id, source: options.source ?? 'manual' },
  });
  return advanceExecution(execution.id);
}

/**
 * Advance one execution as far as possible right now: run steps until an AI
 * step is queued (then stay `running` waiting for Muse), a step fails, or
 * all steps complete. Safe to call repeatedly (UI polling / worker cron).
 */
export async function advanceExecution(executionId: string): Promise<WorkflowExecutionRow> {
  const existing = await fetchRow<WorkflowExecutionRow>('workflow_executions', executionId);
  if (!existing) throw new Error('Execution tidak ditemukan.');
  if (existing.status !== 'pending' && existing.status !== 'running') return existing;

  const token = crypto.randomUUID();
  const claim = await claimRow<WorkflowExecutionRow & Row>('workflow_executions', executionId, token);
  if (!claim.claimed || !claim.row) {
    // Another runner (worker/tab) is advancing it right now.
    return (await fetchRow<WorkflowExecutionRow>('workflow_executions', executionId)) ?? existing;
  }
  const execution = claim.row as unknown as WorkflowExecutionRow;
  const triggerData = (execution.trigger_data ?? {}) as Row;
  const actions = (Array.isArray(triggerData.actions) ? triggerData.actions : []) as AutomationNodeLike[];
  const workflowName = typeof triggerData.workflow_name === 'string' ? triggerData.workflow_name : '';
  const scheduledJobId =
    typeof triggerData.scheduled_job_id === 'string' ? triggerData.scheduled_job_id : null;
  const entries = [...((execution.node_results ?? []) as StepEntry[])];
  const startedAt = execution.started_at ?? nowIso();

  const persistRunning = async (): Promise<void> => {
    const patch: Row = { status: 'running', started_at: startedAt, node_results: entries };
    if (claim.lockSupported) patch.locked_at = nowIso(); // refresh claim
    const { error } = await supabase
      .from('workflow_executions')
      .update(patch)
      .eq('id', executionId)
      .in('status', ['pending', 'running']);
    if (error) throw new Error(`Gagal menyimpan progress execution: ${error.message}`);
  };

  const finalize = async (
    status: 'completed' | 'failed',
    errorMessage: string | null,
  ): Promise<WorkflowExecutionRow> => {
    const completedAt = nowIso();
    const summary = summarizeNodeResults(entries);
    const aiJobIds = entries.map((e) => e.ai_studio_job_id).filter(Boolean);
    const updated = await releaseRow<WorkflowExecutionRow>(
      'workflow_executions',
      executionId,
      token,
      claim.lockSupported,
      {
        status,
        started_at: startedAt,
        completed_at: completedAt,
        duration_ms: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
        node_results: entries,
        error_message: errorMessage,
        result: { summary, ai_studio_job_ids: aiJobIds },
      },
    ).catch(async (e: unknown) => {
      // result column missing (migration belum jalan): finalize without it.
      if (e instanceof Error && /result/.test(e.message)) {
        return releaseRow<WorkflowExecutionRow>('workflow_executions', executionId, token, claim.lockSupported, {
          status,
          started_at: startedAt,
          completed_at: completedAt,
          duration_ms: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
          node_results: entries,
          error_message: errorMessage,
        });
      }
      throw e;
    });
    await insertActivityLogSafe({
      user_id: execution.user_id,
      action: status === 'completed' ? 'workflow.completed' : 'workflow.failed',
      entity_type: 'workflow',
      entity_id: execution.workflow_id ?? executionId,
      details: { name: workflowName, execution_id: executionId, summary, ...(errorMessage ? { error: errorMessage } : {}) },
      level: status === 'completed' ? 'success' : 'error',
    });
    const dispatches = await dispatchWebhookEvents(execution.user_id, `workflow.${status}`, {
      workflow_id: execution.workflow_id,
      workflow_name: workflowName,
      execution_id: executionId,
      summary,
      ...(errorMessage ? { error: errorMessage } : {}),
    });
    if (dispatches.length > 0) {
      await supabase
        .from('workflow_executions')
        .update({
          result: { summary, ai_studio_job_ids: aiJobIds, webhook_dispatches: dispatches },
        })
        .eq('id', executionId)
        .then(({ error }) => {
          if (error) console.warn(`webhook_dispatches record failed: ${error.message}`);
        });
    }
    if (scheduledJobId) {
      await finalizeScheduledJob(
        scheduledJobId,
        status,
        summary,
        { workflow_execution_id: executionId },
        errorMessage,
      );
    }
    return (await fetchRow<WorkflowExecutionRow>('workflow_executions', executionId)) ?? updated;
  };

  try {
    await persistRunning();
    for (;;) {
      const last = entries[entries.length - 1];
      if (last?.status === 'queued' && last.ai_studio_job_id) {
        const job = await fetchAiJob(last.ai_studio_job_id);
        if (!job) {
          last.status = 'failed';
          last.completed_at = nowIso();
          last.error = `ai_studio_jobs ${last.ai_studio_job_id} tidak ditemukan; hasil langkah AI hilang.`;
          return await finalize('failed', last.error);
        }
        if (job.status === 'pending' || job.status === 'in_progress') {
          // Still waiting for Muse; release and let worker/UI resume later.
          return releaseRow<WorkflowExecutionRow>('workflow_executions', executionId, token, claim.lockSupported, {
            status: 'running',
            started_at: startedAt,
            node_results: entries,
          });
        }
        if (job.status === 'failed') {
          last.status = 'failed';
          last.completed_at = nowIso();
          last.error = job.error_message ?? 'Langkah AI gagal dikerjakan Muse.';
          return await finalize('failed', `Langkah "${last.label}" gagal: ${last.error}`);
        }
        last.status = 'completed';
        last.completed_at = nowIso();
        last.result_text = capText(job.result_text);
        last.detail = 'Hasil langkah AI diterima dari antrean Muse.';
        if (last.node_type === 'content_ideas') {
          const saved = await ensureIdeasSaved({
            userId: execution.user_id,
            executionId,
            stepIndex: last.index,
            job,
          });
          last.saved_content_ids = saved.savedContentIds;
          last.detail = `${last.detail} ${saved.note}`;
          if (saved.savedContentIds.length > 0) {
            last.result_text = capText(
              `${job.result_text ?? ''}\n\nsaved_content_ids: ${saved.savedContentIds.join(', ')}`,
            );
          }
        }
        await persistRunning();
        continue;
      }

      const index = entries.length;
      if (index >= actions.length) {
        if (actions.length === 0) {
          return await finalize(
            'failed',
            'Workflow tidak punya langkah aksi (hanya trigger). Tambahkan langkah dulu, lalu Run lagi.',
          );
        }
        return await finalize('completed', null);
      }

      const node = actions[index];
      const classification = classifyNode(node);
      const entry: StepEntry = {
        index,
        node_id: typeof node.id === 'string' ? node.id : null,
        node_type: classification.type,
        label: typeof node.label === 'string' && node.label ? node.label : classification.type,
        status: 'failed',
        started_at: nowIso(),
      };
      const context = {
        workflowId: execution.workflow_id,
        workflowName,
        executionId,
        previousResults: entries
          .filter((e) => e.status === 'completed' && e.result_text)
          .map((e) => ({ label: e.label, node_type: e.node_type, result_text: e.result_text })),
      };

      if (!classification.supported) {
        entry.error = classification.reason;
        entry.completed_at = nowIso();
        entries.push(entry);
        return await finalize('failed', entry.error ?? 'Langkah tidak didukung executor.');
      }

      switch (classification.kind) {
        case 'trigger': {
          entry.status = 'completed';
          entry.completed_at = nowIso();
          entry.detail = 'Trigger dilewati (eksekusi dimulai manual/terjadwal).';
          entries.push(entry);
          await persistRunning();
          break;
        }
        case 'ai': {
          const built = buildAiStep(node, context);
          if (!built.ok) {
            entry.error = built.error;
            entry.completed_at = nowIso();
            entries.push(entry);
            return await finalize('failed', built.error);
          }
          const job = await enqueueAutomationAiJob({
            userId: execution.user_id,
            kind: built.kind,
            prompt: built.prompt,
            params: {
              ...built.params,
              automation: {
                execution_id: executionId,
                workflow_id: execution.workflow_id,
                node_id: entry.node_id,
                node_type: entry.node_type,
                step_index: index,
              },
            },
          });
          entry.status = 'queued';
          entry.ai_studio_job_id = job.id;
          entry.ai_job_kind = job.kind;
          entry.detail =
            'Masuk antrean ai_studio_jobs; dikerjakan Muse pada cron antrean (±2 menit). Execution tetap running sampai hasilnya masuk.';
          entries.push(entry);
          return releaseRow<WorkflowExecutionRow>('workflow_executions', executionId, token, claim.lockSupported, {
            status: 'running',
            started_at: startedAt,
            node_results: entries,
          });
        }
        case 'research': {
          try {
            const outcome = await runYoutubeResearch(node);
            entry.status = 'completed';
            entry.completed_at = nowIso();
            entry.result_text = capText(outcome.resultText);
            entry.detail = outcome.detail;
            entry.research = outcome.meta;
          } catch (e) {
            entry.error = e instanceof Error ? e.message : 'Riset YouTube gagal.';
            entry.completed_at = nowIso();
            entries.push(entry);
            return await finalize('failed', `Langkah "${entry.label}" gagal: ${entry.error}`);
          }
          entries.push(entry);
          await persistRunning();
          break;
        }
        case 'webhook': {
          const built = buildWebhookStep(node, context);
          if (!built.ok) {
            entry.error = built.error;
            entry.completed_at = nowIso();
            entries.push(entry);
            return await finalize('failed', built.error);
          }
          const delivery = await postWebhookDelivery({
            webhookId: built.webhookId,
            url: built.url,
            method: built.method,
            event: built.event,
            payload: built.payload,
          });
          if (built.webhookId && !delivery.countersUpdated) {
            await updateWebhookCounters(built.webhookId, delivery);
          }
          entry.webhook = {
            event: built.event,
            method: built.method,
            url: built.url,
            webhook_id: built.webhookId,
            status_code: delivery.statusCode,
            via: delivery.via,
            signed: delivery.signed ?? false,
          };
          entry.completed_at = nowIso();
          if (!delivery.ok) {
            entry.error = delivery.error ?? 'Pengiriman webhook gagal.';
            entries.push(entry);
            return await finalize('failed', `Langkah "${entry.label}" gagal: ${entry.error}`);
          }
          entry.status = 'completed';
          entry.detail = `Terkirim (${built.method} ${built.event}) via ${delivery.via}, endpoint membalas HTTP ${delivery.statusCode}.`;
          entries.push(entry);
          await persistRunning();
          break;
        }
        case 'delay': {
          const parsed = parseDelayMs(node);
          if (!parsed.ok) {
            entry.error = parsed.error;
            entry.completed_at = nowIso();
            entries.push(entry);
            return await finalize('failed', parsed.error);
          }
          await sleep(parsed.ms);
          entry.status = 'completed';
          entry.completed_at = nowIso();
          entry.detail = `Menunggu ${parsed.ms / 1000} detik.`;
          entries.push(entry);
          await persistRunning();
          break;
        }
        case 'notify':
        case 'save': {
          const message = buildNotifyMessage(node, context);
          await insertActivityLogSafe({
            user_id: execution.user_id,
            action: classification.kind === 'notify' ? 'workflow.notification' : 'workflow.saved_output',
            entity_type: 'workflow',
            entity_id: execution.workflow_id ?? executionId,
            details: {
              name: workflowName,
              execution_id: executionId,
              step: entry.label,
              message,
              previous_results: context.previousResults,
            },
            level: 'info',
          });
          entry.status = 'completed';
          entry.completed_at = nowIso();
          entry.detail =
            classification.kind === 'notify'
              ? `Notifikasi dicatat di Activity Logs (bukan push/email): ${message}`
              : `Hasil langkah sebelumnya disimpan sebagai catatan Activity Logs (bukan tabel bebas): ${message}`;
          entries.push(entry);
          await persistRunning();
          break;
        }
        default: {
          entry.error = `Jenis langkah "${classification.kind}" tidak dikenal executor.`;
          entry.completed_at = nowIso();
          entries.push(entry);
          return await finalize('failed', entry.error);
        }
      }
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Kesalahan tak terduga di executor.';
    try {
      return await finalize('failed', message);
    } catch {
      // Finalize itself failed (e.g. network): leave the row running with a
      // stale lock so the worker can resume/fail it later; surface the error.
      throw e instanceof Error ? e : new Error(message);
    }
  }
}

// ─── Agent runs ──────────────────────────────────────────────────────────────

export async function runAgent(
  agentId: string,
  options: {
    source?: string;
    scheduledJobId?: string;
    revisionNote?: string;
    previousDraft?: string;
    revisionOfApprovalId?: string;
    inputDraft?: string;
    inputNote?: string;
  } = {},
): Promise<AgentRunRow> {
  const agent = await fetchRow<AIAgentRow>('ai_agents', agentId);
  if (!agent) throw new Error('Agent tidak ditemukan.');
  const { data, error } = await supabase
    .from('agent_runs')
    .insert({
      user_id: agent.user_id,
      agent_id: agent.id,
      status: 'pending',
      task: null,
      logs: [],
      result: {
        source: options.source ?? 'manual',
        ...(options.scheduledJobId ? { scheduled_job_id: options.scheduledJobId } : {}),
        ...(options.revisionNote ? { revision_note: options.revisionNote } : {}),
        ...(options.previousDraft ? { previous_draft: options.previousDraft.slice(0, 16000) } : {}),
        ...(options.revisionOfApprovalId
          ? { revision_of_approval_id: options.revisionOfApprovalId }
          : {}),
        ...(options.inputDraft ? { input_draft: options.inputDraft.slice(0, 16000) } : {}),
        ...(options.inputNote ? { input_note: options.inputNote.slice(0, 2000) } : {}),
      },
      progress: 0,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(`Gagal membuat agent run: ${error?.message ?? 'tidak ada data'}`);
  const run = data as AgentRunRow;
  await insertActivityLogSafe({
    user_id: agent.user_id,
    action: 'agent.run_started',
    entity_type: 'ai_agent',
    entity_id: agent.id,
    details: { name: agent.name, run_id: run.id, source: options.source ?? 'manual' },
  });
  return advanceAgentRun(run.id);
}

export async function advanceAgentRun(runId: string): Promise<AgentRunRow> {
  const existing = await fetchRow<AgentRunRow>('agent_runs', runId);
  if (!existing) throw new Error('Agent run tidak ditemukan.');
  if (existing.status !== 'pending' && existing.status !== 'running') return existing;
  const agent = await fetchRow<AIAgentRow>('ai_agents', existing.agent_id);
  if (!agent) throw new Error('Agent untuk run ini tidak ditemukan.');

  const token = crypto.randomUUID();
  const claim = await claimRow<AgentRunRow & Row>('agent_runs', runId, token);
  if (!claim.claimed || !claim.row) {
    return (await fetchRow<AgentRunRow>('agent_runs', runId)) ?? existing;
  }
  const run = claim.row as unknown as AgentRunRow;
  const result = { ...((run.result as Row | null) ?? {}) };
  const scheduledJobId = typeof result.scheduled_job_id === 'string' ? result.scheduled_job_id : null;
  const logs = [...((run.logs ?? []) as Array<{ time: string; level: string; message: string }>)];
  const startedAt = run.started_at ?? nowIso();
  const log = (level: string, message: string) => logs.push({ time: nowIso(), level, message });

  const finalize = async (
    status: 'completed' | 'failed',
    errorMessage: string | null,
    resultText: string | null,
  ): Promise<AgentRunRow> => {
    const completedAt = nowIso();
    log(status === 'completed' ? 'success' : 'error', errorMessage ?? 'Agent selesai; hasil ada di run ini.');
    // Kotak approval: run agen approval yang selesai menjadi draft pending
    // di agent_approvals (dedupe agent_run_id unik). Tidak ada publish
    // otomatis; Rio memutuskan dari menu Agen AI.
    if (status === 'completed' && resultText) {
      const approvalRow = buildApprovalRow({
        agent,
        runId,
        userId: run.user_id,
        resultText,
        provider: {
          ...(result.provider && typeof result.provider === 'object'
            ? (result.provider as Row)
            : {}),
          ...(result.analytics_task
            ? { analytics_origin: result.analytics_task }
            : {}),
        },
      });
      if (approvalRow) {
        const { data: approvalData, error: approvalError } = await supabase
          .from('agent_approvals')
          .upsert(approvalRow, { onConflict: 'agent_run_id', ignoreDuplicates: true })
          .select('id')
          .maybeSingle();
        if (approvalError) {
          log('warning', `Draft approval gagal dibuat: ${approvalError.message}. Hasil run tetap tersimpan di riwayat.`);
        } else {
          let approvalId = (approvalData as { id: string } | null)?.id ?? null;
          if (!approvalId) {
            const { data: existingApproval } = await supabase
              .from('agent_approvals')
              .select('id')
              .eq('agent_run_id', runId)
              .maybeSingle();
            approvalId = (existingApproval as { id: string } | null)?.id ?? null;
          }
          if (approvalId) {
            result.approval_id = approvalId;
            log('success', 'Draft masuk kotak approval (Menunggu approval di menu Agen AI); belum diterbitkan apa pun.');
          }
        }
      }
    }
    const updated = await releaseRow<AgentRunRow>('agent_runs', runId, token, claim.lockSupported, {
      status,
      started_at: startedAt,
      completed_at: completedAt,
      duration_ms: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      error_message: errorMessage,
      progress: status === 'completed' ? 100 : 0,
      logs,
      result: {
        ...result,
        ...(resultText ? { result_text: capText(resultText) } : {}),
        summary:
          status === 'completed'
            ? `Agent "${agent.name}" selesai; hasil langkah AI tersimpan di run ini.`
            : `Agent "${agent.name}" gagal: ${errorMessage ?? 'tanpa keterangan'}`,
      },
    });
    await updateRow<AIAgentRow>('ai_agents', agent.id, {
      status: status === 'completed' ? 'idle' : 'error',
      current_task: null,
      progress: status === 'completed' ? 100 : 0,
      last_run_at: startedAt,
      next_run_at: nextRunAt(agent.schedule, new Date(completedAt)),
      updated_at: completedAt,
    }).catch((e: unknown) => console.warn(`agent status update failed: ${e instanceof Error ? e.message : e}`));
    await insertActivityLogSafe({
      user_id: run.user_id,
      action: status === 'completed' ? 'agent.completed' : 'agent.failed',
      entity_type: 'ai_agent',
      entity_id: agent.id,
      details: { name: agent.name, run_id: runId, ...(errorMessage ? { error: errorMessage } : {}) },
      level: status === 'completed' ? 'success' : 'error',
    });
    await dispatchWebhookEvents(run.user_id, `agent.${status}`, {
      agent_id: agent.id,
      agent_name: agent.name,
      run_id: runId,
      ...(errorMessage ? { error: errorMessage } : {}),
    });
    if (scheduledJobId) {
      await finalizeScheduledJob(
        scheduledJobId,
        status,
        status === 'completed'
          ? `Agent "${agent.name}" selesai (run ${runId}).`
          : `Agent "${agent.name}" gagal (run ${runId}).`,
        { agent_run_id: runId },
        errorMessage,
      );
    }
    return (await fetchRow<AgentRunRow>('agent_runs', runId)) ?? updated;
  };

  try {
    const aiJobId = typeof result.ai_studio_job_id === 'string' ? result.ai_studio_job_id : null;
    if (aiJobId) {
      const job = await fetchAiJob(aiJobId);
      if (!job) return await finalize('failed', `ai_studio_jobs ${aiJobId} tidak ditemukan; hasil agent hilang.`, null);
      if (job.status === 'pending' || job.status === 'in_progress') {
        return releaseRow<AgentRunRow>('agent_runs', runId, token, claim.lockSupported, {
          status: 'running',
          started_at: startedAt,
          logs,
          result,
        });
      }
      if (job.status === 'failed') {
        return await finalize('failed', job.error_message ?? 'Langkah AI agent gagal dikerjakan Muse.', null);
      }
      const providerMeta = (job.result as Row | null)?.provider;
      if (providerMeta && typeof providerMeta === 'object') {
        result.provider = providerMeta as Row;
        const pm = providerMeta as Row;
        const usage = (pm.usage as Row | undefined)?.total_tokens;
        log('success', `Langkah AI selesai via VPS Murah model ${String(pm.model ?? '-')}${typeof usage === 'number' ? `, ${usage} token` : ''}.`);
      }
      return await finalize('completed', null, job.result_text);
    }

    const isAnalyticsAgent =
      agent.type === 'analytics_analysis' ||
      agent.config?.preset_key === 'analitik-channel';
    let analyticsContext: string | undefined;
    if (isAnalyticsAgent) {
      const { data } = await supabase.functions.invoke('agent-worker', {
        body: { action: 'channelAnalytics' },
      });
      if (typeof data?.snapshot === 'string') analyticsContext = data.snapshot;
      log('info', analyticsContext
        ? 'Snapshot monitoring channel nyata diambil agen server dan disuntikkan ke prompt Agen Analitik.'
        : 'Snapshot monitoring channel tidak terjangkau; Agen Analitik menyatakan jujur tanpa angka.');
    }
    const built = buildAgentAi(agent, {
      analyticsContext,
      revisionNote: typeof result.revision_note === 'string' ? result.revision_note : undefined,
      previousDraft: typeof result.previous_draft === 'string' ? result.previous_draft : undefined,
      inputDraft: typeof result.input_draft === 'string' ? result.input_draft : undefined,
      inputNote: typeof result.input_note === 'string' ? result.input_note : undefined,
      analyticsTask:
        result.analytics_task && typeof result.analytics_task === 'object'
          ? (result.analytics_task as { task: string; evidence?: string; key?: string })
          : undefined,
    });
    if (!built.ok) {
      log('error', built.error);
      return await finalize('failed', built.error, null);
    }
    const job = await enqueueAutomationAiJob({
      userId: run.user_id,
      kind: built.kind,
      prompt: built.prompt,
      params: {
        ...built.params,
        automation: { agent_id: agent.id, agent_run_id: runId, agent_type: agent.type },
      },
    });
    result.ai_studio_job_id = job.id;
    result.ai_job_kind = job.kind;
    log(
      'info',
      `Tugas masuk antrean ai_studio_jobs (${job.id}); dikerjakan Muse pada cron antrean (±2 menit). Run tetap running sampai hasilnya masuk.`,
    );
    await updateRow<AIAgentRow>('ai_agents', agent.id, {
      status: 'running',
      current_task: built.taskSummary,
      progress: 0,
      last_run_at: startedAt,
      updated_at: nowIso(),
    }).catch((e: unknown) => console.warn(`agent status update failed: ${e instanceof Error ? e.message : e}`));
    return releaseRow<AgentRunRow>('agent_runs', runId, token, claim.lockSupported, {
      status: 'running',
      started_at: startedAt,
      task: built.taskSummary,
      logs,
      result,
      progress: 0,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Kesalahan tak terduga di executor agent.';
    try {
      return await finalize('failed', message, null);
    } catch {
      throw e instanceof Error ? e : new Error(message);
    }
  }
}

// ─── Scheduled jobs ──────────────────────────────────────────────────────────

/** Run one scheduled job now (manual Run Now or due-job worker equivalent). */
export async function runScheduledJob(jobId: string): Promise<ScheduledJobRow> {
  const job = await fetchRow<ScheduledJobRow>('scheduled_jobs', jobId);
  if (!job) throw new Error('Scheduled job tidak ditemukan.');
  if (job.status === 'running') throw new Error(`Job "${job.name}" sedang running.`);

  const startedAt = nowIso();
  const { data: claimed, error: claimError } = await supabase
    .from('scheduled_jobs')
    .update({
      status: 'running',
      started_at: startedAt,
      finished_at: null,
      duration_ms: null,
      error_message: null,
      result: { ...((job.result as Row | null) ?? {}), started_via: 'manual' },
    })
    .eq('id', jobId)
    .eq('status', job.status)
    .select('*')
    .maybeSingle();
  if (claimError) throw new Error(`Gagal memulai job: ${claimError.message}`);
  if (!claimed) throw new Error(`Job "${job.name}" baru saja diubah runner lain; muat ulang daftar job.`);
  const running = claimed as ScheduledJobRow;

  const failJob = async (message: string): Promise<ScheduledJobRow> => {
    await finalizeScheduledJob(jobId, 'failed', message, {}, message);
    return (await fetchRow<ScheduledJobRow>('scheduled_jobs', jobId)) ?? running;
  };

  if (running.workflow_id && running.agent_id) {
    return failJob(
      'Job terhubung ke workflow dan agent sekaligus; executor menjalankan satu target per job. Pisahkan menjadi dua job.',
    );
  }
  if (!running.workflow_id && !running.agent_id) {
    return failJob('Job tidak terhubung ke workflow atau agent, jadi tidak ada yang bisa dijalankan. Hubungkan salah satu dulu.');
  }

  try {
    if (running.workflow_id) {
      const execution = await runWorkflow(running.workflow_id, {
        source: 'scheduled_job',
        scheduledJobId: jobId,
      });
      if (execution.status === 'pending' || execution.status === 'running') {
        await updateRow<ScheduledJobRow>('scheduled_jobs', jobId, {
          result: {
            ...((running.result as Row | null) ?? {}),
            workflow_execution_id: execution.id,
            child_status: execution.status,
            summary: 'Menunggu langkah AI dikerjakan Muse; job selesai setelah execution selesai.',
          },
        });
      }
    } else if (running.agent_id) {
      const run = await runAgent(running.agent_id, { source: 'scheduled_job', scheduledJobId: jobId });
      if (run.status === 'pending' || run.status === 'running') {
        await updateRow<ScheduledJobRow>('scheduled_jobs', jobId, {
          result: {
            ...((running.result as Row | null) ?? {}),
            agent_run_id: run.id,
            child_status: run.status,
            summary: 'Menunggu langkah AI dikerjakan Muse; job selesai setelah agent run selesai.',
          },
        });
      }
    }
  } catch (e) {
    return failJob(e instanceof Error ? e.message : 'Kesalahan tak terduga saat menjalankan job.');
  }
  return (await fetchRow<ScheduledJobRow>('scheduled_jobs', jobId)) ?? running;
}

// ─── Reconcile (UI polling) ──────────────────────────────────────────────────

let reconcileInFlight = false;

/**
 * Resume anything waiting: pending/running executions and agent runs (their
 * AI jobs may have finished), running scheduled jobs whose child already
 * finalized, and — only when runDue is set — queued jobs / agents whose time
 * has come. The worker script does the same on the Muse cron; this keeps an
 * open Automation page truthful without waiting for the next cron tick.
 */
export async function reconcileAutomation(options: { runDue?: boolean } = {}): Promise<void> {
  if (reconcileInFlight) return;
  reconcileInFlight = true;
  try {
    const { data: executions } = await supabase
      .from('workflow_executions')
      .select('id')
      .in('status', ['pending', 'running'])
      .order('created_at', { ascending: true })
      .limit(20);
    for (const row of (executions ?? []) as Array<{ id: string }>) {
      await advanceExecution(row.id).catch((e: unknown) =>
        console.warn(`advanceExecution ${row.id} failed: ${e instanceof Error ? e.message : e}`),
      );
    }

    const { data: runs } = await supabase
      .from('agent_runs')
      .select('id')
      .in('status', ['pending', 'running'])
      .order('created_at', { ascending: true })
      .limit(20);
    for (const row of (runs ?? []) as Array<{ id: string }>) {
      await advanceAgentRun(row.id).catch((e: unknown) =>
        console.warn(`advanceAgentRun ${row.id} failed: ${e instanceof Error ? e.message : e}`),
      );
    }

    // Running jobs whose child finalized while no runner was watching.
    const { data: runningJobs } = await supabase
      .from('scheduled_jobs')
      .select('*')
      .eq('status', 'running')
      .limit(20);
    for (const job of (runningJobs ?? []) as ScheduledJobRow[]) {
      const result = (job.result as Row | null) ?? {};
      const executionId = typeof result.workflow_execution_id === 'string' ? result.workflow_execution_id : null;
      const runId = typeof result.agent_run_id === 'string' ? result.agent_run_id : null;
      if (executionId) {
        const execution = await fetchRow<WorkflowExecutionRow>('workflow_executions', executionId).catch(() => null);
        if (execution && execution.status !== 'pending' && execution.status !== 'running') {
          await finalizeScheduledJob(
            job.id,
            execution.status === 'completed' ? 'completed' : 'failed',
            summarizeNodeResults(execution.node_results),
            { workflow_execution_id: executionId },
            execution.error_message,
          );
        } else if (execution) {
          await advanceExecution(executionId).catch(() => undefined);
        }
      } else if (runId) {
        const run = await fetchRow<AgentRunRow>('agent_runs', runId).catch(() => null);
        if (run && run.status !== 'pending' && run.status !== 'running') {
          await finalizeScheduledJob(
            job.id,
            run.status === 'completed' ? 'completed' : 'failed',
            typeof (run.result as Row | null)?.summary === 'string'
              ? String((run.result as Row).summary)
              : `Agent run ${run.status}.`,
            { agent_run_id: runId },
            run.error_message,
          );
        } else if (run) {
          await advanceAgentRun(runId).catch(() => undefined);
        }
      }
    }

    if (options.runDue) {
      const { data: dueJobs } = await supabase
        .from('scheduled_jobs')
        .select('id')
        .eq('status', 'queued')
        .lte('scheduled_for', nowIso())
        .order('scheduled_for', { ascending: true })
        .limit(5);
      for (const row of (dueJobs ?? []) as Array<{ id: string }>) {
        await runScheduledJob(row.id).catch((e: unknown) =>
          console.warn(`runScheduledJob ${row.id} failed: ${e instanceof Error ? e.message : e}`),
        );
      }

      const { data: dueAgents } = await supabase
        .from('ai_agents')
        .select('id, schedule, status')
        .not('next_run_at', 'is', null)
        .lte('next_run_at', nowIso())
        .neq('status', 'running')
        .limit(5);
      for (const agent of (dueAgents ?? []) as Array<{
        id: string;
        schedule: string | null;
        status: string;
      }>) {
        if (!agent.schedule || agent.schedule === 'manual') continue;
        if (agent.status === 'paused' || agent.status === 'stopped') continue;
        await runAgent(agent.id, { source: 'schedule' }).catch((e: unknown) =>
          console.warn(`runAgent ${agent.id} failed: ${e instanceof Error ? e.message : e}`),
        );
      }
    }
  } finally {
    reconcileInFlight = false;
  }
}
