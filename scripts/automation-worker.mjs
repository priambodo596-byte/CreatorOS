#!/usr/bin/env node
/**
 * Automation executor worker — for Muse (Rio's personal agent) cron.
 *
 * CreatorOS Automation is personal-first. The browser executor
 * (lib/automation-executor.ts) runs steps immediately when Rio presses Run,
 * but an AI step only enqueues an `ai_studio_jobs` row; the execution stays
 * `running` until Muse finishes that job. This worker is the other half:
 * run it on the same ±2-minute cron as the AI Studio queue and it
 *
 *   1. resumes pending/running workflow executions and agent runs whose AI
 *      job finished (continuing remaining steps, finalizing honestly),
 *   2. runs due scheduled_jobs (status=queued, scheduled_for <= now),
 *   3. runs due agents (schedule != manual, next_run_at <= now),
 *   4. finalizes running scheduled jobs whose child already finished,
 *   5. dispatches subscribed webhooks (workflow/agent/job .completed/.failed)
 *      with HMAC signing, updating their counters,
 *   6. turns finished approval-agent runs (config.approval = true, the
 *      ready-made presets) into pending agent_approvals drafts for Rio to
 *      approve/revise/reject in the Agen AI menu — nothing is published
 *      automatically — and reports approvals_created + pending_approvals
 *      in its JSON output so the cron can tell Rio on WhatsApp,
 *   7. processes due CreatorOS email-automation jobs through the
 *      email-mailbox Edge Function (welcome, meeting/payment reminders,
 *      offer follow-ups) and reports email_automation in its JSON.
 *
 * Agent schedules support daily@HH:MM and weekly@D HH:MM in WIB
 * (lib/automation-engine.mjs nextRunAt); manual/paused/stopped agents are
 * never run by the due-agent sweep. AI jobs enqueued here carry the same
 * VPS Murah text-provider routing as browser-enqueued jobs.
 *
 * youtube_research steps read real metadata from trending_videos_cache
 * (newest rows, filtered by country/category_id, keyword matched against
 * title/channel — the cache has no description column). The worker cannot
 * call youtube-trending/youtube-keywords itself: those Edge Functions
 * require a user JWT, and this worker only holds the service-role key. An
 * empty/irrelevant cache fails the step honestly, telling Rio to run the
 * research from the Research/Trending page (or Run from the browser) first.
 *
 * Step semantics come from lib/automation-engine.mjs, shared with the
 * browser adapter. Unsupported steps fail with a clear reason; nothing is
 * marked completed that did not really happen. Delivery is at-least-once:
 * a crash after a webhook POST but before persisting may re-POST on resume.
 *
 * Required environment (never commit or print these):
 *   SUPABASE_URL                e.g. https://<project-ref>.supabase.co
 *                               (falls back to NEXT_PUBLIC_SUPABASE_URL in
 *                               .env.local, which is public)
 *   SUPABASE_SERVICE_ROLE_KEY   service-role key (bypasses RLS)
 *
 * Usage:
 *   node scripts/automation-worker.mjs list
 *   node scripts/automation-worker.mjs run [--limit 20] [--dry-run]
 *   node scripts/automation-worker.mjs approvals
 *   node scripts/automation-worker.mjs run-agent <agent-id>
 *   node scripts/automation-worker.mjs advance-run <agent-run-id>
 *
 * `list` and `--dry-run` only read. `run` prints a JSON summary; individual
 * executions failing is recorded in the database and is not a worker error
 * (exit 0). Unexpected worker errors exit 1 after processing the rest.
 * See scripts/README-automation-worker.md.
 */

import { readFile } from 'node:fs/promises';
import { createHmac, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import {
  AUTOMATION_FEATURE,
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
  isPrivateIp,
  nextRunAt,
  parseDelayMs,
  summarizeNodeResults,
  validateWebhookUrl,
  withTextProviderParams,
} from '../lib/automation-engine.mjs';
import {
  parseAnalyticsRoutes,
  analyticsRouteDedupeKey,
  ANALYTICS_ROUTE_DEDUPE_DAYS,
} from '../lib/analytics-routing.mjs';
import { PIPELINE_STAGES, buildStagePrompt } from '../lib/video-pipeline-engine.mjs';

async function envFileValue(name) {
  try {
    const text = await readFile(new URL('../.env.local', import.meta.url), 'utf8');
    const match = text.match(new RegExp(`^${name}=(.+)$`, 'm'));
    return match ? match[1].trim().replace(/^["']|["']$/g, '') : '';
  } catch {
    return '';
  }
}

const SUPABASE_URL = (process.env.SUPABASE_URL || (await envFileValue('NEXT_PUBLIC_SUPABASE_URL'))).replace(/\/+$/, '');
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function fatal(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  fatal(
    'SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di environment. ' +
      'Minta Rio menyediakannya lewat jalur aman (bukan chat), lalu jalankan lagi. ' +
      'Contoh: SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node scripts/automation-worker.mjs run',
  );
}

const REST = `${SUPABASE_URL}/rest/v1`;
const HEADERS = {
  apikey: process.env.SUPABASE_ANON_KEY || (await envFileValue('NEXT_PUBLIC_SUPABASE_ANON_KEY')) || SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};
const LOCK_STALE_MS = 2 * 60 * 1000;
const RESULT_TEXT_CAP = 20_000;
const AI_JOB_KINDS = ['chat', 'script', 'storyboard', 'hook', 'cta', 'rewrite', 'translate'];

const nowIso = () => new Date().toISOString();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const capText = (text) => {
  const value = text ?? '';
  return value.length > RESULT_TEXT_CAP
    ? `${value.slice(0, RESULT_TEXT_CAP)}\n…(hasil dipotong di catatan eksekusi; teks penuh ada di ai_studio_jobs)`
    : value;
};

async function request(table, path, options = {}) {
  const res = await fetch(`${REST}/${table}${path}`, {
    ...options,
    headers: { ...HEADERS, ...(options.headers || {}) },
    redirect: 'manual',
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const detail = typeof body === 'string' ? body : JSON.stringify(body);
    const error = new Error(`Supabase REST ${table} ${res.status}: ${detail}`);
    error.status = res.status;
    error.body = body;
    throw error;
  }
  return body;
}

const select = (table, query) => request(table, `?${query}`);
async function selectOne(table, query) {
  const rows = await select(table, query);
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}
const byId = (table, id) => selectOne(table, `id=eq.${encodeURIComponent(id)}&select=*`);
async function insertRow(table, row) {
  const rows = await request(table, '', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(row),
  });
  return rows[0];
}
async function patchRows(table, query, patch) {
  return request(table, `?${query}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(patch),
  });
}
async function patchById(table, id, patch) {
  const rows = await patchRows(table, `id=eq.${encodeURIComponent(id)}`, patch);
  return rows[0] ?? null;
}

function isMissingLockColumn(error) {
  const text = `${error?.message ?? ''} ${JSON.stringify(error?.body ?? '')}`;
  return /lock_token|locked_at|42703|PGRST204/.test(text);
}

async function claimRow(table, id, token) {
  const staleBefore = new Date(Date.now() - LOCK_STALE_MS).toISOString();
  const or = encodeURIComponent(
    `(lock_token.is.null,locked_at.lt.${staleBefore},lock_token.eq.${token})`,
  );
  try {
    const rows = await patchRows(
      table,
      `id=eq.${encodeURIComponent(id)}&status=in.(pending,running)&or=${or}`,
      { lock_token: token, locked_at: nowIso() },
    );
    return { claimed: rows.length > 0, lockSupported: true, row: rows[0] ?? null };
  } catch (error) {
    if (isMissingLockColumn(error)) {
      const row = await byId(table, id);
      return { claimed: Boolean(row), lockSupported: false, row };
    }
    throw error;
  }
}

async function releaseRow(table, id, token, lockSupported, patch) {
  if (!lockSupported) {
    if (Object.keys(patch).length === 0) return byId(table, id);
    return patchById(table, id, patch);
  }
  const rows = await patchRows(
    table,
    `id=eq.${encodeURIComponent(id)}&lock_token=eq.${encodeURIComponent(token)}`,
    { ...patch, lock_token: null, locked_at: null },
  );
  return rows[0] ?? (await byId(table, id));
}

async function activityLog({ user_id, action, entity_type, entity_id, details = {}, level = 'info' }) {
  try {
    await insertRow('activity_logs', {
      user_id,
      module: 'automation',
      action,
      entity_type,
      entity_id,
      details,
      level,
    });
  } catch (error) {
    console.error(`activity_logs insert failed (${action}): ${error.message}`);
  }
}

async function enqueueAiJob({ userId, kind, prompt, params }) {
  const jobKind = AI_JOB_KINDS.includes(kind) ? kind : 'chat';
  return insertRow('ai_studio_jobs', {
    user_id: userId,
    kind: jobKind,
    prompt,
    // Routing provider teks yang sama dengan browser: job teks agen/workflow
    // terjadwal juga dikerjakan VPS Murah (tier preset dihormati), bukan
    // hanya job yang diantrekan dari halaman yang sedang terbuka.
    params: withTextProviderParams(jobKind, { ...params, feature: AUTOMATION_FEATURE }),
    status: 'pending',
  });
}

/**
 * Kotak approval: run agen approval yang selesai menjadi draft pending di
 * agent_approvals (dedupe agent_run_id unik). Tidak ada publish otomatis.
 * Mengembalikan id approval (baru atau yang sudah ada), atau null.
 */
async function createApprovalDraft({ agent, run, resultText, provider }) {
  const row = buildApprovalRow({
    agent,
    runId: run.id,
    userId: run.user_id,
    resultText,
    provider: provider && typeof provider === 'object' ? provider : null,
  });
  if (!row) return null;
  const inserted = await request('agent_approvals', '?on_conflict=agent_run_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify(row),
  });
  if (Array.isArray(inserted) && inserted[0]?.id) return inserted[0].id;
  const existing = await selectOne(
    'agent_approvals',
    `agent_run_id=eq.${encodeURIComponent(run.id)}&select=id`,
  ).catch(() => null);
  return existing?.id ?? null;
}

/**
 * Jaring pengaman: run agen approval yang sudah completed tetapi belum
 * punya draft approval (mis. worker versi lama / insert gagal) dibuatkan
 * draftnya dari result_text tersimpan. Dedupe agent_run_id unik membuat
 * ini aman dijalankan tiap putaran.
 */
async function backfillApprovals(limit = 50) {
  const created = [];
  const runs = await select(
    'agent_runs',
    `status=eq.completed&order=created_at.desc&limit=${limit}&select=id,user_id,agent_id,result`,
  ).catch(() => []);
  const candidates = runs.filter(
    (r) => r.result?.result_text && !r.result?.approval_id,
  );
  if (!candidates.length) return created;
  const agentIds = [...new Set(candidates.map((r) => r.agent_id).filter(Boolean))];
  const agents = await select(
    'ai_agents',
    `id=in.(${agentIds.map(encodeURIComponent).join(',')})&select=*`,
  ).catch(() => []);
  const agentById = new Map(agents.map((a) => [a.id, a]));
  for (const run of candidates) {
    const agent = agentById.get(run.agent_id);
    if (!agent || agent.config?.approval !== true) continue;
    try {
      const approvalId = await createApprovalDraft({
        agent,
        run,
        resultText: run.result.result_text,
        provider: {
          ...(run.result.provider ?? {}),
          ...(run.result.analytics_task
            ? { analytics_origin: run.result.analytics_task }
            : {}),
        },
      });
      if (approvalId) {
        created.push(approvalId);
        await patchById('agent_runs', run.id, {
          result: { ...run.result, approval_id: approvalId },
        }).catch(() => undefined);
      }
    } catch (e) {
      console.error(`backfill approval run ${run.id} gagal: ${e.message}`);
    }
  }
  return created;
}

/**
 * Arahan Agen Analitik -> agen perbaikan. Hasil analitik yang memuat
 * blok ARAHAN_AGEN diteruskan sebagai tugas nyata: run agen preset
 * tujuan (hasilnya masuk Approval Rio) atau pipeline video baru
 * (gerbang approval tetap di tahap 3/7). Dedupe: kunci tugas yang sama
 * tidak dibuat ulang dalam ANALYTICS_ROUTE_DEDUPE_DAYS hari per user.
 * Tidak ada publish otomatis.
 */
async function recentAnalyticsRouteKeys(userId) {
  const since = new Date(
    Date.now() - ANALYTICS_ROUTE_DEDUPE_DAYS * 86_400_000,
  ).toISOString();
  const keys = new Set();
  const runs = await select(
    'agent_runs',
    `user_id=eq.${encodeURIComponent(userId)}&created_at=gte.${encodeURIComponent(since)}` +
      '&order=created_at.desc&limit=200&select=result',
  ).catch(() => []);
  for (const r of runs) {
    const k = r.result?.analytics_task?.dedupe_key;
    if (k) keys.add(k);
  }
  const pipes = await select(
    'video_pipelines',
    `user_id=eq.${encodeURIComponent(userId)}&created_at=gte.${encodeURIComponent(since)}` +
      '&order=created_at.desc&limit=100&select=notes',
  ).catch(() => []);
  for (const p of pipes) {
    const m = String(p.notes ?? '').match(/\[arahan-analitik:([^\]]+)\]/);
    if (m) keys.add(m[1]);
  }
  return keys;
}

async function createRoutedPipeline(userId, route, origin) {
  const pipeline = await insertRow('video_pipelines', {
    user_id: userId,
    idea: route.task.slice(0, 300),
    notes:
      `Arahan Agen Analitik (${origin.from === 'pipeline-stage-9' ? 'tahap 9 pipeline' : 'Analitik Channel'}): ` +
      `${route.task}\nBukti angka: ${route.evidence || '-'}\nPrioritas: ${route.priority}\n` +
      `[arahan-analitik:${analyticsRouteDedupeKey(userId, route)}]`,
    format: 'Shorts/Reels vertikal 30-60 detik',
    style: 'karakter-2d',
    platforms: ['youtube', 'facebook', 'instagram'],
    status: 'running',
    current_stage: 1,
  });
  for (const s of PIPELINE_STAGES) {
    await insertRow('video_pipeline_stages', {
      pipeline_id: pipeline.id,
      user_id: userId,
      stage_no: s.no,
      stage_key: s.key,
      title: s.title,
      status: s.no === 8 ? 'manual' : 'waiting',
    });
  }
  const prompt = buildStagePrompt(1, {
    idea: pipeline.idea,
    notes: pipeline.notes,
    format: pipeline.format,
    style: pipeline.style,
    platforms: pipeline.platforms,
    previous: [],
  });
  const job = await enqueueAiJob({
    userId,
    kind: 'script',
    prompt,
    params: {
      feature: 'pipeline-video',
      pipeline_id: pipeline.id,
      pipeline_stage: 1,
      tier: 'kualitas',
      analytics_route_key: route.key,
    },
  });
  await patchRows(
    'video_pipeline_stages',
    `pipeline_id=eq.${encodeURIComponent(pipeline.id)}&stage_no=eq.1`,
    { status: 'queued', job_id: job.id, error_message: null },
  );
  return pipeline.id;
}

async function routeAnalyticsTasks({ userId, resultText, origin }) {
  const routes = parseAnalyticsRoutes(resultText);
  const records = [];
  if (!routes.length) return records;
  const seenKeys = await recentAnalyticsRouteKeys(userId);
  const agents = await select(
    'ai_agents',
    `user_id=eq.${encodeURIComponent(userId)}&select=*&limit=100`,
  ).catch(() => []);
  for (const route of routes) {
    const dedupeKey = analyticsRouteDedupeKey(userId, route);
    const base = {
      target: route.target,
      target_name: route.targetName,
      key: route.key,
      task: route.task,
      evidence: route.evidence,
      priority: route.priority,
    };
    if (seenKeys.has(dedupeKey)) {
      records.push({ ...base, status: 'skipped_duplicate' });
      continue;
    }
    try {
      if (route.target === 'pipeline-video') {
        const pipelineId = await createRoutedPipeline(userId, route, origin);
        records.push({ ...base, status: 'created', pipeline_id: pipelineId });
      } else {
        const target = agents.find(
          (a) => a.config?.preset_key === route.target,
        );
        if (!target) {
          records.push({ ...base, status: 'skipped_no_agent' });
          continue;
        }
        const run = await runAgent(target.id, {
          source: 'analytics-route',
          analyticsTask: {
            ...route,
            dedupe_key: dedupeKey,
            from: origin.from,
            origin_run_id: origin.run_id ?? null,
            origin_pipeline_id: origin.pipeline_id ?? null,
            routed_at: nowIso(),
          },
        });
        records.push({ ...base, status: 'created', agent_run_id: run.id });
      }
      seenKeys.add(dedupeKey);
    } catch (e) {
      records.push({ ...base, status: 'failed', error: e.message ?? String(e) });
    }
  }
  return records;
}

/**
 * Jaring pengaman: run Agen Analitik yang selesai (mis. dari browser
 * executor) tetapi arahannya belum diteruskan. Hanya 7 hari terakhir
 * dan hanya yang memuat blok ARAHAN_AGEN, dedupe kunci tetap berlaku.
 */
async function backfillAnalyticsRoutes(limit = 20) {
  const since = new Date(
    Date.now() - ANALYTICS_ROUTE_DEDUPE_DAYS * 86_400_000,
  ).toISOString();
  const runs = await select(
    'agent_runs',
    `status=eq.completed&created_at=gte.${encodeURIComponent(since)}` +
      `&order=created_at.desc&limit=${limit}&select=id,user_id,agent_id,result`,
  ).catch(() => []);
  const created = [];
  for (const run of runs) {
    const text = run.result?.result_text;
    if (!text || !/ARAHAN_AGEN/.test(text)) continue;
    if (Array.isArray(run.result?.analytics_routes)) continue;
    const agent = await byId('ai_agents', run.agent_id).catch(() => null);
    const isAnalytics =
      agent?.type === 'analytics_analysis' ||
      agent?.config?.preset_key === 'analitik-channel';
    if (!isAnalytics) continue;
    const records = await routeAnalyticsTasks({
      userId: run.user_id,
      resultText: text,
      origin: { from: 'analitik-channel', run_id: run.id },
    }).catch(() => []);
    await patchById('agent_runs', run.id, {
      result: { ...run.result, analytics_routes: records },
    }).catch(() => undefined);
    created.push(...records.filter((r) => r.status === 'created'));
  }
  return created;
}

/** Draft approval pending saat ini (untuk laporan cron ke Rio). */
async function runEmailAutomation() {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/email-mailbox`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ action: 'automationRun' }),
    redirect: 'manual',
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    throw new Error(
      `Otomatisasi email HTTP ${res.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`,
    );
  }
  return body;
}

async function pendingApprovalsSummary() {
  try {
    const rows = await select(
      'agent_approvals',
      'status=eq.pending&order=created_at.desc&limit=50&select=id,agent_id,title,created_at',
    );
    const agentIds = [...new Set(rows.map((r) => r.agent_id).filter(Boolean))];
    const names = new Map();
    if (agentIds.length) {
      const agents = await select(
        'ai_agents',
        `id=in.(${agentIds.map(encodeURIComponent).join(',')})&select=id,name`,
      ).catch(() => []);
      for (const a of agents) names.set(a.id, a.name);
    }
    return {
      count: rows.length,
      items: rows.map((r) => ({
        id: r.id,
        agent_name: names.get(r.agent_id) ?? null,
        title: r.title,
        created_at: r.created_at,
      })),
    };
  } catch (e) {
    return { count: null, error: e.message, items: [] };
  }
}

// ─── Webhook delivery (direct, signed, SSRF-guarded) ────────────────────────

async function assertPublicHost(hostname) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(':')) return null;
  let answers;
  try {
    answers = await lookup(hostname, { all: true });
  } catch {
    return `Host "${hostname}" tidak bisa di-resolve DNS; pengiriman dibatalkan.`;
  }
  if (!answers.length) return `Host "${hostname}" tidak bisa di-resolve DNS; pengiriman dibatalkan.`;
  if (answers.some((a) => isPrivateIp(a.address))) {
    return `Host "${hostname}" me-resolve ke alamat privat dan ditolak (perlindungan SSRF).`;
  }
  return null;
}

async function postWebhook({ webhookRow = null, url, method = 'POST', event, payload }) {
  const targetUrl = url ?? webhookRow?.url;
  const urlError = validateWebhookUrl(targetUrl ?? '');
  let delivery;
  if (urlError) {
    delivery = { ok: false, statusCode: null, error: urlError, via: 'worker-direct', signed: false };
  } else {
    const parsed = new URL(targetUrl);
    const dnsError = await assertPublicHost(parsed.hostname.toLowerCase());
    if (dnsError) {
      delivery = { ok: false, statusCode: null, error: dnsError, via: 'worker-direct', signed: false };
    } else {
      const bodyText = method === 'GET' ? null : JSON.stringify(payload ?? { event });
      const headers = {
        'Content-Type': 'application/json',
        'X-CreatorOS-Event': event,
        'X-CreatorOS-Delivery': randomUUID(),
        'User-Agent': 'CreatorOS-Automation/1.0',
      };
      const secret = webhookRow?.secret;
      if (secret && bodyText) {
        headers['X-CreatorOS-Signature'] =
          `sha256=${createHmac('sha256', secret).update(bodyText).digest('hex')}`;
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        try {
          const res = await fetch(parsed.toString(), {
            method,
            headers,
            body: bodyText ?? undefined,
            redirect: 'manual',
            signal: controller.signal,
          });
          await res.text().catch(() => '');
          delivery = {
            ok: res.status >= 200 && res.status < 300,
            statusCode: res.status,
            error: res.status >= 200 && res.status < 300 ? null : `Endpoint membalas HTTP ${res.status}.`,
            via: 'worker-direct',
            signed: Boolean(secret && bodyText),
          };
        } finally {
          clearTimeout(timer);
        }
      } catch (e) {
        delivery = {
          ok: false,
          statusCode: null,
          error:
            e?.name === 'AbortError'
              ? 'Timeout 10 detik — endpoint tidak membalas.'
              : `Request gagal: ${e?.message ?? 'kesalahan jaringan'}`,
          via: 'worker-direct',
          signed: Boolean(secret && bodyText),
        };
      }
    }
  }
  if (webhookRow) {
    const fresh = await byId('webhooks', webhookRow.id).catch(() => webhookRow);
    await patchById('webhooks', webhookRow.id, {
      last_triggered_at: nowIso(),
      last_status: delivery.ok ? 'success' : 'failed',
      last_response_code: delivery.statusCode,
      delivery_count: (fresh?.delivery_count ?? 0) + 1,
      failure_count: (fresh?.failure_count ?? 0) + (delivery.ok ? 0 : 1),
      updated_at: nowIso(),
    }).catch((e) => console.error(`webhook counters update failed: ${e.message}`));
  }
  return delivery;
}

async function dispatchWebhookEvents(userId, event, payload) {
  const rows = await select(
    'webhooks',
    `user_id=eq.${encodeURIComponent(userId)}&is_active=eq.true&select=*`,
  ).catch((e) => {
    console.error(`dispatchWebhookEvents read failed: ${e.message}`);
    return [];
  });
  const dispatches = [];
  for (const webhook of rows.filter((w) => Array.isArray(w.event_types) && w.event_types.includes(event))) {
    const delivery = await postWebhook({
      webhookRow: webhook,
      event,
      payload: { event, sent_at: nowIso(), ...payload },
    });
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


// ─── YouTube research (worker: trending_videos_cache, no user JWT) ──────────

async function runYoutubeResearch(node) {
  const built = buildResearchStep(node);
  if (!built.ok) throw new Error(built.error);
  const filters = [`country=eq.${encodeURIComponent(built.region)}`];
  if (built.category) filters.push(`category_id=eq.${encodeURIComponent(built.category)}`);
  const rows = await select(
    'trending_videos_cache',
    `${filters.join('&')}&order=cached_at.desc,view_count.desc&limit=200&select=*`,
  ).catch((e) => {
    throw new Error(`Gagal membaca trending_videos_cache: ${e.message}`);
  });
  // Dedupe by video, keeping the newest cached row for each.
  const byVideo = new Map();
  for (const row of rows) {
    const video = normalizeResearchVideo(row);
    if (video && !byVideo.has(video.videoId)) byVideo.set(video.videoId, video);
  }
  const cached = [...byVideo.values()];
  if (cached.length === 0) {
    throw new Error(researchEmptyError(built, 'trending_videos_cache kosong untuk cakupan ini'));
  }
  const newestCachedAt = cached
    .map((v) => v.cachedAt)
    .filter(Boolean)
    .sort()
    .at(-1) ?? null;

  let videos = cached;
  if (built.keyword) {
    videos = filterRelevantVideos(cached, built.keyword);
    if (videos.length === 0) {
      throw new Error(
        researchEmptyError(
          built,
          `${cached.length} video di cache (terbaru ${newestCachedAt ?? 'tidak diketahui'}) tidak ada yang judul/channel-nya relevan dengan keyword; cache tidak punya kolom deskripsi`,
        ),
      );
    }
  } else {
    videos = [...cached].sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
  }
  videos = videos.slice(0, built.limit);

  const cacheAgeHours = newestCachedAt
    ? Math.round((Date.now() - new Date(newestCachedAt).getTime()) / 3_600_000)
    : null;
  const coverageNote = [
    `dari cache trending_videos_cache (${cached.length} video unik untuk cakupan ini, cache terbaru ${newestCachedAt ?? 'tidak diketahui'}${cacheAgeHours != null && cacheAgeHours > 48 ? `, berumur ±${cacheAgeHours} jam — jalankan riset dari halaman Trending untuk data lebih segar` : ''})`,
    built.keyword ? 'keyword disaring dari judul/channel (cache tidak punya deskripsi); pencarian keyword live hanya dari browser' : '',
    built.source === 'keywords' ? 'source=keywords tidak bisa live dari worker (butuh JWT user), jadi dipakai cache trending' : '',
  ].filter(Boolean).join('; ');
  return {
    resultText: formatResearchResult({
      videos,
      keyword: built.keyword,
      region: built.region,
      category: built.category,
      source: 'trending_videos_cache (ditulis Edge Function youtube-trending)',
      fetchedAt: newestCachedAt ?? nowIso(),
      coverageNote,
    }),
    detail: `Data riset YouTube dari trending_videos_cache: ${videos.length} video (region ${built.region}, cache terbaru ${newestCachedAt ?? 'tidak diketahui'}).`,
    meta: {
      source: 'trending_videos_cache',
      fetched_at: newestCachedAt,
      region: built.region,
      category: built.category,
      keyword: built.keyword || null,
      video_count: videos.length,
      suggestion_count: 0,
    },
  };
}

/**
 * content_ideas completion (mirror of the browser adapter): Muse is
 * instructed to save ideas to content_items and report saved_content_ids;
 * if it only returned ideas, save them here idempotently via a marker tag.
 */
async function ensureIdeasSaved({ userId, executionId, stepIndex, job }) {
  const { ideas, savedContentIds } = extractContentIdeas(job.result, job.result_text);
  if (savedContentIds.length > 0) {
    return { savedContentIds, note: `${savedContentIds.length} ide tersimpan di Content oleh Muse.` };
  }
  if (ideas.length === 0) {
    return { savedContentIds: [], note: 'Hasil AI tidak memuat JSON ideas, jadi tidak ada ide yang disimpan otomatis ke Content.' };
  }
  const marker = `automation:${executionId}:${stepIndex}`;
  const existing = await select(
    'content_items',
    `user_id=eq.${encodeURIComponent(userId)}&tags=cs.${encodeURIComponent(`{${marker}}`)}&select=id`,
  ).catch(() => []);
  if (existing.length > 0) {
    const ids = existing.map((r) => r.id);
    return { savedContentIds: ids, note: `${ids.length} ide sudah tersimpan di Content dari percobaan sebelumnya.` };
  }
  const rows = contentIdeaRows(ideas, marker).map((row) => ({ ...row, user_id: userId }));
  try {
    const inserted = await request('content_items', '', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(rows),
    });
    const ids = inserted.map((r) => r.id);
    return { savedContentIds: ids, note: `${ids.length} ide disimpan ke Content (draft) oleh executor.` };
  } catch (e) {
    return {
      savedContentIds: [],
      note: `Gagal menyimpan ide ke Content: ${e.message}. Ide tetap ada di hasil langkah ini.`,
    };
  }
}

// ─── Scheduled-job finalization ──────────────────────────────────────────────

async function finalizeScheduledJob(jobId, childStatus, summary, childRef, errorMessage) {
  const job = await byId('scheduled_jobs', jobId);
  if (!job || job.status !== 'running') return null;
  const finishedAt = nowIso();
  const rows = await patchRows(
    'scheduled_jobs',
    `id=eq.${encodeURIComponent(jobId)}&status=eq.running`,
    {
      status: childStatus,
      finished_at: finishedAt,
      duration_ms: job.started_at
        ? new Date(finishedAt).getTime() - new Date(job.started_at).getTime()
        : null,
      error_message: errorMessage,
      result: { ...(job.result ?? {}), ...childRef, child_status: childStatus, summary },
    },
  );
  if (!rows.length) return null;
  const updated = rows[0];
  await activityLog({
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
  return updated;
}

// ─── Workflow execution ──────────────────────────────────────────────────────

async function advanceExecution(executionId) {
  const existing = await byId('workflow_executions', executionId);
  if (!existing) throw new Error(`Execution ${executionId} tidak ditemukan.`);
  if (existing.status !== 'pending' && existing.status !== 'running') return existing;

  const token = randomUUID();
  const claim = await claimRow('workflow_executions', executionId, token);
  if (!claim.claimed || !claim.row) return byId('workflow_executions', executionId);
  const execution = claim.row;
  const triggerData = execution.trigger_data ?? {};
  const actions = Array.isArray(triggerData.actions) ? triggerData.actions : [];
  const workflowName = triggerData.workflow_name ?? '';
  const scheduledJobId = triggerData.scheduled_job_id ?? null;
  const entries = [...(execution.node_results ?? [])];
  const startedAt = execution.started_at ?? nowIso();

  const persistRunning = async () => {
    const patch = { status: 'running', started_at: startedAt, node_results: entries };
    if (claim.lockSupported) patch.locked_at = nowIso();
    await patchRows(
      'workflow_executions',
      `id=eq.${encodeURIComponent(executionId)}&status=in.(pending,running)`,
      patch,
    );
  };

  const finalize = async (status, errorMessage) => {
    const completedAt = nowIso();
    const summary = summarizeNodeResults(entries);
    const aiJobIds = entries.map((e) => e.ai_studio_job_id).filter(Boolean);
    const basePatch = {
      status,
      started_at: startedAt,
      completed_at: completedAt,
      duration_ms: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      node_results: entries,
      error_message: errorMessage,
    };
    let updated;
    try {
      updated = await releaseRow('workflow_executions', executionId, token, claim.lockSupported, {
        ...basePatch,
        result: { summary, ai_studio_job_ids: aiJobIds },
      });
    } catch (e) {
      if (!/result/.test(e.message)) throw e;
      updated = await releaseRow('workflow_executions', executionId, token, claim.lockSupported, basePatch);
    }
    await activityLog({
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
    if (dispatches.length) {
      await patchById('workflow_executions', executionId, {
        result: { summary, ai_studio_job_ids: aiJobIds, webhook_dispatches: dispatches },
      }).catch((e) => console.error(`webhook_dispatches record failed: ${e.message}`));
    }
    if (scheduledJobId) {
      await finalizeScheduledJob(scheduledJobId, status, summary, { workflow_execution_id: executionId }, errorMessage);
    }
    return (await byId('workflow_executions', executionId)) ?? updated;
  };

  try {
    await persistRunning();
    for (;;) {
      const last = entries[entries.length - 1];
      if (last?.status === 'queued' && last.ai_studio_job_id) {
        const job = await byId('ai_studio_jobs', last.ai_studio_job_id);
        if (!job) {
          last.status = 'failed';
          last.completed_at = nowIso();
          last.error = `ai_studio_jobs ${last.ai_studio_job_id} tidak ditemukan; hasil langkah AI hilang.`;
          return await finalize('failed', last.error);
        }
        if (job.status === 'pending' || job.status === 'in_progress') {
          return releaseRow('workflow_executions', executionId, token, claim.lockSupported, {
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
      const entry = {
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
        return await finalize('failed', entry.error);
      }

      if (classification.kind === 'trigger') {
        entry.status = 'completed';
        entry.completed_at = nowIso();
        entry.detail = 'Trigger dilewati (eksekusi dimulai manual/terjadwal).';
        entries.push(entry);
        await persistRunning();
      } else if (classification.kind === 'ai') {
        const built = buildAiStep(node, context);
        if (!built.ok) {
          entry.error = built.error;
          entry.completed_at = nowIso();
          entries.push(entry);
          return await finalize('failed', built.error);
        }
        const job = await enqueueAiJob({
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
        return releaseRow('workflow_executions', executionId, token, claim.lockSupported, {
          status: 'running',
          started_at: startedAt,
          node_results: entries,
        });
      } else if (classification.kind === 'research') {
        try {
          const outcome = await runYoutubeResearch(node);
          entry.status = 'completed';
          entry.completed_at = nowIso();
          entry.result_text = capText(outcome.resultText);
          entry.detail = outcome.detail;
          entry.research = outcome.meta;
        } catch (e) {
          entry.error = e.message ?? 'Riset YouTube gagal.';
          entry.completed_at = nowIso();
          entries.push(entry);
          return await finalize('failed', `Langkah "${entry.label}" gagal: ${entry.error}`);
        }
        entries.push(entry);
        await persistRunning();
      } else if (classification.kind === 'webhook') {
        const built = buildWebhookStep(node, context);
        if (!built.ok) {
          entry.error = built.error;
          entry.completed_at = nowIso();
          entries.push(entry);
          return await finalize('failed', built.error);
        }
        let webhookRow = null;
        if (built.webhookId) {
          webhookRow = await selectOne(
            'webhooks',
            `id=eq.${encodeURIComponent(built.webhookId)}&user_id=eq.${encodeURIComponent(execution.user_id)}&select=*`,
          );
          if (!webhookRow) {
            entry.error = `webhook_id ${built.webhookId} tidak ditemukan untuk pemilik workflow ini.`;
            entry.completed_at = nowIso();
            entries.push(entry);
            return await finalize('failed', entry.error);
          }
          if (!webhookRow.is_active) {
            entry.error = `Webhook "${webhookRow.name}" nonaktif; aktifkan dulu sebelum menjalankan workflow.`;
            entry.completed_at = nowIso();
            entries.push(entry);
            return await finalize('failed', entry.error);
          }
        }
        const delivery = await postWebhook({
          webhookRow,
          url: built.url,
          method: built.method,
          event: built.event,
          payload: built.payload,
        });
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
      } else if (classification.kind === 'delay') {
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
      } else if (classification.kind === 'notify' || classification.kind === 'save') {
        const message = buildNotifyMessage(node, context);
        await activityLog({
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
        });
        entry.status = 'completed';
        entry.completed_at = nowIso();
        entry.detail =
          classification.kind === 'notify'
            ? `Notifikasi dicatat di Activity Logs (bukan push/email): ${message}`
            : `Hasil langkah sebelumnya disimpan sebagai catatan Activity Logs (bukan tabel bebas): ${message}`;
        entries.push(entry);
        await persistRunning();
      } else {
        entry.error = `Jenis langkah "${classification.kind}" tidak dikenal executor.`;
        entry.completed_at = nowIso();
        entries.push(entry);
        return await finalize('failed', entry.error);
      }
    }
  } catch (e) {
    try {
      return await finalize('failed', e.message ?? 'Kesalahan tak terduga di executor.');
    } catch {
      throw e;
    }
  }
}

async function runWorkflow(workflowId, { source = 'worker', scheduledJobId = null } = {}) {
  const workflow = await byId('workflows', workflowId);
  if (!workflow) throw new Error(`Workflow ${workflowId} tidak ditemukan.`);
  const execution = await insertRow('workflow_executions', {
    user_id: workflow.user_id,
    workflow_id: workflow.id,
    status: 'pending',
    trigger_data: {
      source,
      workflow_name: workflow.name,
      trigger: workflow.trigger ?? {},
      actions: Array.isArray(workflow.actions) ? workflow.actions : [],
      ...(scheduledJobId ? { scheduled_job_id: scheduledJobId } : {}),
    },
    node_results: [],
  });
  await activityLog({
    user_id: workflow.user_id,
    action: 'workflow.run_started',
    entity_type: 'workflow',
    entity_id: workflow.id,
    details: { name: workflow.name, execution_id: execution.id, source },
  });
  return advanceExecution(execution.id);
}

// ─── Agent runs ──────────────────────────────────────────────────────────────


// Snapshot monitoring channel nyata dari Edge Function agent-worker
// (YouTube/Facebook API segar) untuk Agen Analitik; gagal = string
// kosong dan agen menyatakan jujur, bukan mengarang angka.
async function channelAnalyticsSnapshot(userId) {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/agent-worker`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ action: 'channelAnalytics', userId }),
    });
    const body = await res.json().catch(() => null);
    return res.ok && typeof body?.snapshot === 'string' ? body.snapshot : '';
  } catch {
    return '';
  }
}

async function advanceAgentRun(runId) {
  const existing = await byId('agent_runs', runId);
  if (!existing) throw new Error(`Agent run ${runId} tidak ditemukan.`);
  if (existing.status !== 'pending' && existing.status !== 'running') return existing;
  const agent = await byId('ai_agents', existing.agent_id);
  if (!agent) throw new Error(`Agent ${existing.agent_id} tidak ditemukan.`);

  const token = randomUUID();
  const claim = await claimRow('agent_runs', runId, token);
  if (!claim.claimed || !claim.row) return byId('agent_runs', runId);
  const run = claim.row;
  const result = { ...(run.result ?? {}) };
  const scheduledJobId = result.scheduled_job_id ?? null;
  const logs = [...(run.logs ?? [])];
  const startedAt = run.started_at ?? nowIso();
  const log = (level, message) => logs.push({ time: nowIso(), level, message });

  const finalize = async (status, errorMessage, resultText) => {
    const completedAt = nowIso();
    log(status === 'completed' ? 'success' : 'error', errorMessage ?? 'Agent selesai; hasil ada di run ini.');
    if (status === 'completed' && resultText) {
      try {
        const approvalId = await createApprovalDraft({
          agent,
          run,
          resultText,
          provider: {
            ...(result.provider ?? {}),
            ...(result.analytics_task
              ? { analytics_origin: result.analytics_task }
              : {}),
          },
        });
        if (approvalId) {
          result.approval_id = approvalId;
          log('success', 'Draft masuk kotak approval (Menunggu approval di menu Agen AI); belum diterbitkan apa pun.');
        }
      } catch (e) {
        log('warning', `Draft approval gagal dibuat: ${e.message}. Hasil run tetap tersimpan di riwayat.`);
      }
    }
    const updated = await releaseRow('agent_runs', runId, token, claim.lockSupported, {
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
    await patchById('ai_agents', agent.id, {
      status: status === 'completed' ? 'idle' : 'error',
      current_task: null,
      progress: status === 'completed' ? 100 : 0,
      last_run_at: startedAt,
      next_run_at: nextRunAt(agent.schedule, new Date(completedAt)),
      updated_at: completedAt,
    }).catch((e) => console.error(`agent status update failed: ${e.message}`));
    // Agen Analitik selesai: arahannya diteruskan ke agen perbaikan
    // yang sesuai (hasil agen tujuan tetap masuk Approval Rio).
    const isAnalyticsAgent =
      agent.type === 'analytics_analysis' ||
      agent.config?.preset_key === 'analitik-channel';
    if (status === 'completed' && resultText && isAnalyticsAgent) {
      try {
        const records = await routeAnalyticsTasks({
          userId: run.user_id,
          resultText,
          origin: { from: 'analitik-channel', run_id: runId },
        });
        result.analytics_routes = records;
        const created = records.filter((r) => r.status === 'created');
        log(
          'success',
          created.length
            ? `Arahan analitik diteruskan ke: ${created.map((r) => r.target_name).join(', ')}. Hasilnya masuk Approval.`
            : 'Arahan analitik tidak membuat tugas baru (duplikat/tidak ada blok arahan).',
        );
        await patchById('agent_runs', runId, {
          logs,
          result: { ...result, result_text: capText(resultText) },
        }).catch(() => undefined);
      } catch (e) {
        console.error(`route analytics tasks gagal: ${e.message}`);
      }
    }
    await activityLog({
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
        status === 'completed' ? `Agent "${agent.name}" selesai (run ${runId}).` : `Agent "${agent.name}" gagal (run ${runId}).`,
        { agent_run_id: runId },
        errorMessage,
      );
    }
    return (await byId('agent_runs', runId)) ?? updated;
  };

  try {
    if (result.ai_studio_job_id) {
      const job = await byId('ai_studio_jobs', result.ai_studio_job_id);
      if (!job) return await finalize('failed', `ai_studio_jobs ${result.ai_studio_job_id} tidak ditemukan; hasil agent hilang.`, null);
      if (job.status === 'pending' || job.status === 'in_progress') {
        return releaseRow('agent_runs', runId, token, claim.lockSupported, {
          status: 'running',
          started_at: startedAt,
          logs,
          result,
        });
      }
      if (job.status === 'failed') {
        return await finalize('failed', job.error_message ?? 'Langkah AI agent gagal dikerjakan Muse.', null);
      }
      const providerMeta = job.result?.provider;
      if (providerMeta && typeof providerMeta === 'object') {
        result.provider = providerMeta;
        const usage = providerMeta.usage?.total_tokens;
        log('success', `Langkah AI selesai via VPS Murah model ${providerMeta.model ?? '-'}${typeof usage === 'number' ? `, ${usage} token` : ''}.`);
      }
      return await finalize('completed', null, job.result_text);
    }

    const isAnalyticsAgent =
      agent.type === 'analytics_analysis' ||
      agent.config?.preset_key === 'analitik-channel';
    const analyticsContext = isAnalyticsAgent
      ? await channelAnalyticsSnapshot(run.user_id)
      : '';
    if (isAnalyticsAgent) {
      log('info', analyticsContext
        ? 'Snapshot monitoring channel nyata diambil agen server (YouTube/Facebook API) dan disuntikkan ke prompt Agen Analitik.'
        : 'Snapshot monitoring channel tidak terjangkau; Agen Analitik menyatakan jujur tanpa angka.');
    }
    const built = buildAgentAi(agent, {
      analyticsContext: analyticsContext || undefined,
      revisionNote: result.revision_note ?? undefined,
      previousDraft: result.previous_draft ?? undefined,
      inputDraft: result.input_draft ?? undefined,
      inputNote: result.input_note ?? undefined,
      analyticsTask: result.analytics_task ?? undefined,
    });
    if (!built.ok) {
      log('error', built.error);
      return await finalize('failed', built.error, null);
    }
    const job = await enqueueAiJob({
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
      `Tugas masuk antrean ai_studio_jobs (${job.id}); dikerjakan agen server CreatorOS. Run tetap running sampai hasilnya masuk.`,
    );
    await patchById('ai_agents', agent.id, {
      status: 'running',
      current_task: built.taskSummary,
      progress: 0,
      last_run_at: startedAt,
      updated_at: nowIso(),
    }).catch((e) => console.error(`agent status update failed: ${e.message}`));
    return releaseRow('agent_runs', runId, token, claim.lockSupported, {
      status: 'running',
      started_at: startedAt,
      task: built.taskSummary,
      logs,
      result,
      progress: 0,
    });
  } catch (e) {
    try {
      return await finalize('failed', e.message ?? 'Kesalahan tak terduga di executor agent.', null);
    } catch {
      throw e;
    }
  }
}

async function runAgent(agentId, { source = 'worker', scheduledJobId = null, revisionNote = null, previousDraft = null, revisionOfApprovalId = null, inputDraft = null, inputNote = null, analyticsTask = null } = {}) {
  const agent = await byId('ai_agents', agentId);
  if (!agent) throw new Error(`Agent ${agentId} tidak ditemukan.`);
  const run = await insertRow('agent_runs', {
    user_id: agent.user_id,
    agent_id: agent.id,
    status: 'pending',
    task: null,
    logs: [],
    result: {
      source,
      ...(scheduledJobId ? { scheduled_job_id: scheduledJobId } : {}),
      ...(revisionNote ? { revision_note: revisionNote } : {}),
      ...(previousDraft ? { previous_draft: String(previousDraft).slice(0, 16000) } : {}),
      ...(revisionOfApprovalId ? { revision_of_approval_id: revisionOfApprovalId } : {}),
      ...(inputDraft ? { input_draft: String(inputDraft).slice(0, 16000) } : {}),
      ...(inputNote ? { input_note: String(inputNote).slice(0, 2000) } : {}),
      ...(analyticsTask ? { analytics_task: analyticsTask } : {}),
    },
    progress: 0,
  });
  await activityLog({
    user_id: agent.user_id,
    action: 'agent.run_started',
    entity_type: 'ai_agent',
    entity_id: agent.id,
    details: { name: agent.name, run_id: run.id, source },
  });
  return advanceAgentRun(run.id);
}

// ─── Scheduled jobs ──────────────────────────────────────────────────────────

async function runScheduledJob(jobId, startedVia = 'worker') {
  const job = await byId('scheduled_jobs', jobId);
  if (!job) throw new Error(`Scheduled job ${jobId} tidak ditemukan.`);
  if (job.status === 'running') return job;
  const rows = await patchRows(
    'scheduled_jobs',
    `id=eq.${encodeURIComponent(jobId)}&status=eq.${encodeURIComponent(job.status)}`,
    {
      status: 'running',
      started_at: nowIso(),
      finished_at: null,
      duration_ms: null,
      error_message: null,
      result: { ...(job.result ?? {}), started_via: startedVia },
    },
  );
  if (!rows.length) return byId('scheduled_jobs', jobId);
  const running = rows[0];

  const failJob = async (message) => {
    await finalizeScheduledJob(jobId, 'failed', message, {}, message);
    return byId('scheduled_jobs', jobId);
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
        await patchById('scheduled_jobs', jobId, {
          result: {
            ...(running.result ?? {}),
            workflow_execution_id: execution.id,
            child_status: execution.status,
            summary: 'Menunggu langkah AI dikerjakan Muse; job selesai setelah execution selesai.',
          },
        });
      }
    } else {
      const run = await runAgent(running.agent_id, { source: 'scheduled_job', scheduledJobId: jobId });
      if (run.status === 'pending' || run.status === 'running') {
        await patchById('scheduled_jobs', jobId, {
          result: {
            ...(running.result ?? {}),
            agent_run_id: run.id,
            child_status: run.status,
            summary: 'Menunggu langkah AI dikerjakan Muse; job selesai setelah agent run selesai.',
          },
        });
      }
    }
  } catch (e) {
    return failJob(e.message ?? 'Kesalahan tak terduga saat menjalankan job.');
  }
  return byId('scheduled_jobs', jobId);
}

// ─── Candidate discovery ─────────────────────────────────────────────────────

async function discover(limit) {
  const now = encodeURIComponent(nowIso());
  const [executions, runs, dueJobs, dueAgents, runningJobs] = await Promise.all([
    select(
      'workflow_executions',
      `status=in.(pending,running)&order=created_at.asc&limit=${limit}&select=id,workflow_id,status,created_at`,
    ),
    select(
      'agent_runs',
      `status=in.(pending,running)&order=created_at.asc&limit=${limit}&select=id,agent_id,status,created_at`,
    ),
    select(
      'scheduled_jobs',
      `status=eq.queued&scheduled_for=lte.${now}&order=scheduled_for.asc&limit=${limit}&select=id,name,workflow_id,agent_id,scheduled_for`,
    ),
    select(
      'ai_agents',
      `next_run_at=not.is.null&next_run_at=lte.${now}&status=neq.running&limit=${limit}&select=id,name,type,schedule,next_run_at,status`,
    ),
    select('scheduled_jobs', `status=eq.running&limit=${limit}&select=id,name,result`),
  ]);
  return {
    executions,
    runs,
    dueJobs,
    dueAgents: dueAgents.filter(
      (a) => a.schedule && a.schedule !== 'manual' && a.status !== 'paused' && a.status !== 'stopped',
    ),
    runningJobs,
  };
}

// ─── CLI ─────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') flags.dryRun = true;
    else if (arg.startsWith('--')) {
      flags[arg.slice(2)] = argv[i + 1];
      i += 1;
    } else positional.push(arg);
  }
  return { positional, flags };
}

const [command, ...rest] = process.argv.slice(2);
const { positional, flags } = parseArgs(rest);
const limit = Math.min(Math.max(Number(flags.limit || 20) || 20, 1), 100);

if (command === 'list' || (command === 'run' && flags.dryRun)) {
  const found = await discover(limit);
  console.log(
    JSON.stringify(
      {
        dry_run: command !== 'list' ? true : undefined,
        waiting_executions: found.executions,
        waiting_agent_runs: found.runs,
        due_scheduled_jobs: found.dueJobs,
        due_agents: found.dueAgents,
        running_scheduled_jobs: found.runningJobs.map((j) => ({ id: j.id, name: j.name })),
        pending_approvals: await pendingApprovalsSummary(),
      },
      null,
      2,
    ),
  );
} else if (command === 'approvals') {
  console.log(JSON.stringify({ pending_approvals: await pendingApprovalsSummary() }, null, 2));
} else if (command === 'run-agent' && positional[0]) {
  // Agen Editor: --input-draft-file <path> [--input-note "..."] menempelkan
  // draft yang disunting ke run (sama seperti dialog di UI Agen AI).
  let inputDraft = null;
  if (flags['input-draft-file']) {
    const { readFile } = await import('node:fs/promises');
    inputDraft = await readFile(flags['input-draft-file'], 'utf8');
  }
  const run = await runAgent(positional[0], {
    source: 'worker-cli',
    inputDraft,
    inputNote: flags['input-note'] ?? null,
  });
  console.log(JSON.stringify({ agent_run: { id: run.id, status: run.status, result: run.result } }, null, 2));
} else if (command === 'advance-run' && positional[0]) {
  const run = await advanceAgentRun(positional[0]);
  console.log(
    JSON.stringify(
      {
        agent_run: { id: run.id, status: run.status, result: run.result },
        pending_approvals: await pendingApprovalsSummary(),
      },
      null,
      2,
    ),
  );
} else if (command === 'run') {
  const found = await discover(limit);
  const processed = [];
  const errors = [];
  const attempt = async (kind, id, fn) => {
    try {
      const row = await fn();
      processed.push({
        kind,
        id,
        status: row?.status ?? null,
        ...(row?.result?.approval_id ? { approval_id: row.result.approval_id } : {}),
      });
    } catch (e) {
      errors.push({ kind, id, error: e.message ?? String(e) });
    }
  };

  // 1) Resume waiting executions/runs first (may finalize scheduled jobs).
  for (const row of found.executions) {
    await attempt('workflow_execution', row.id, () => advanceExecution(row.id));
  }
  for (const row of found.runs) {
    await attempt('agent_run', row.id, () => advanceAgentRun(row.id));
  }
  // 2) Running jobs whose child already finalized.
  for (const job of found.runningJobs) {
    const executionId = job.result?.workflow_execution_id;
    const runId = job.result?.agent_run_id;
    if (executionId) {
      const execution = await byId('workflow_executions', executionId).catch(() => null);
      if (execution && execution.status !== 'pending' && execution.status !== 'running') {
        await attempt('scheduled_job_reconcile', job.id, () =>
          finalizeScheduledJob(
            job.id,
            execution.status === 'completed' ? 'completed' : 'failed',
            summarizeNodeResults(execution.node_results),
            { workflow_execution_id: executionId },
            execution.error_message,
          ),
        );
      }
    } else if (runId) {
      const run = await byId('agent_runs', runId).catch(() => null);
      if (run && run.status !== 'pending' && run.status !== 'running') {
        await attempt('scheduled_job_reconcile', job.id, () =>
          finalizeScheduledJob(
            job.id,
            run.status === 'completed' ? 'completed' : 'failed',
            run.result?.summary ?? `Agent run ${run.status}.`,
            { agent_run_id: runId },
            run.error_message,
          ),
        );
      }
    }
  }
  // 3) Due scheduled jobs and due agents.
  for (const job of found.dueJobs) {
    await attempt('scheduled_job', job.id, () => runScheduledJob(job.id, 'worker'));
  }
  for (const agent of found.dueAgents) {
    await attempt('agent', agent.id, () => runAgent(agent.id, { source: 'schedule' }));
  }

  let emailAutomation = null;
  try {
    emailAutomation = await runEmailAutomation();
  } catch (e) {
    errors.push({ kind: 'email_automation', id: 'email-mailbox', error: e.message ?? String(e) });
  }

  const analyticsRouted = await backfillAnalyticsRoutes().catch(() => []);
  const backfilled = await backfillApprovals();
  const approvalsCreated = [
    ...new Set([
      ...processed.filter((p) => p.approval_id).map((p) => p.approval_id),
      ...backfilled,
    ]),
  ];
  console.log(
    JSON.stringify(
      {
        processed,
        errors,
        approvals_created: approvalsCreated,
        analytics_tasks_created: analyticsRouted,
        pending_approvals: await pendingApprovalsSummary(),
        email_automation: emailAutomation,
      },
      null,
      2,
    ),
  );
  if (errors.length) process.exit(1);
} else {
  console.error(
    'Usage:\n' +
      '  node scripts/automation-worker.mjs list\n' +
      '  node scripts/automation-worker.mjs run [--limit 20] [--dry-run]\n' +
      '  node scripts/automation-worker.mjs approvals\n' +
      '  node scripts/automation-worker.mjs run-agent <agent-id>\n' +
      '  node scripts/automation-worker.mjs advance-run <agent-run-id>',
  );
  process.exit(command ? 1 : 0);
}
