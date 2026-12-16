/**
 * Automation executor — pure step logic shared by the browser adapter
 * (lib/automation-executor.ts) and the Muse worker
 * (scripts/automation-worker.mjs). No I/O here: adapters inject the side
 * effects (enqueue AI job, POST webhook, write activity log, sleep), so the
 * step semantics — what is supported, what prompt an AI step enqueues, what
 * fails honestly — cannot drift between the two runners.
 *
 * CreatorOS is personal-first. An "AI step" does not call an AI provider: it
 * enqueues an `ai_studio_jobs` row (params.feature = "automation") that Muse
 * works on the existing 2-minute queue cron. The execution stays `running`
 * until that job is done/failed, then the worker (or the open UI page)
 * resumes the remaining steps. Steps with no real backend (video/voice/
 * thumbnail generation, YouTube upload, email/Slack/Discord/Telegram,
 * condition/loop branching) fail the execution with a clear reason instead
 * of pretending to succeed.
 */

export const AUTOMATION_FEATURE = 'automation';

/** Longest a single delay step may block a runner invocation. */
export const MAX_DELAY_MS = 60_000;

/** Honest one-liner shown in the Automation UI. */
export const AUTOMATION_LIMITS_NOTE =
  'Executor nyata (pribadi): langkah AI masuk antrean ai_studio_jobs dan dikerjakan Muse (cron ±2 menit), ' +
  'webhook/HTTP dikirim POST sungguhan, delay maks 60 detik, notifikasi/simpan hanya catatan activity log. ' +
  'Langkah video/voice/thumbnail/upload/email/Slack/Discord/Telegram/condition/loop belum didukung dan akan membuat eksekusi gagal dengan alasan jelas. ' +
  'Execution berstatus running selama menunggu hasil langkah AI; worker Muse atau halaman ini yang melanjutkannya.';

/** Node types the executor can really run, mapped to their step kind. */
export const SUPPORTED_NODE_KINDS = {
  trigger: 'trigger',
  research_topic: 'ai',
  generate_script: 'ai',
  generate_storyboard: 'ai',
  seo_optimizer: 'ai',
  generate_subtitle: 'ai',
  ai_prompt: 'ai',
  generate_text: 'ai',
  webhook: 'webhook',
  http_request: 'webhook',
  delay: 'delay',
  send_notification: 'notify',
  save_to_database: 'save',
};

export const UNSUPPORTED_NODE_REASONS = {
  generate_thumbnail:
    'Generate Thumbnail belum didukung executor Automation (tidak ada provider gambar yang terhubung ke executor ini). Buat thumbnail lewat Thumbnail Studio.',
  generate_voiceover:
    'Generate Voice Over belum didukung executor Automation (belum ada provider TTS yang terhubung).',
  generate_video:
    'Generate Video belum didukung executor Automation (belum ada provider/render video yang terhubung ke executor ini).',
  upload_supabase:
    'Upload to Supabase belum didukung executor Automation (langkah ini tidak membawa file/aset untuk diunggah).',
  upload_youtube:
    'Upload to YouTube belum didukung executor Automation (publishing butuh file video + persetujuan manual; gunakan halaman Publishing).',
  schedule_publish:
    'Schedule Publish belum didukung executor Automation (gunakan Scheduled Jobs yang terhubung ke workflow/agent).',
  condition:
    'Condition/branching belum didukung executor Automation (executor menjalankan langkah berurutan tanpa cabang).',
  loop:
    'Loop belum didukung executor Automation (executor menjalankan langkah berurutan satu kali).',
  email:
    'Email belum didukung executor Automation (belum ada provider email yang terhubung). Gunakan node Webhook ke layanan email kamu bila ada.',
  slack:
    'Slack belum didukung executor Automation secara langsung. Gunakan node Webhook dengan URL incoming-webhook Slack.',
  discord:
    'Discord belum didukung executor Automation secara langsung. Gunakan node Webhook dengan URL webhook Discord.',
  telegram:
    'Telegram belum didukung executor Automation secara langsung (token bot tidak disimpan di workflow). Gunakan node Webhook ke endpoint perantara kamu.',
};

export function classifyNode(node) {
  const type = String(node?.type ?? '');
  const kind = SUPPORTED_NODE_KINDS[type];
  if (kind) return { supported: true, kind, type };
  return {
    supported: false,
    kind: 'unsupported',
    type,
    reason:
      UNSUPPORTED_NODE_REASONS[type] ??
      `Tipe langkah "${type || '(kosong)'}" tidak dikenal executor Automation.`,
  };
}

function cfg(node, ...keys) {
  const config = node?.config ?? {};
  for (const key of keys) {
    const value = config[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function previousContext(context) {
  const previous = Array.isArray(context?.previousResults)
    ? context.previousResults.filter((r) => r && typeof r.result_text === 'string' && r.result_text.trim())
    : [];
  if (previous.length === 0) return '';
  const joined = previous
    .map((r) => `### ${r.label || r.node_type || 'Langkah sebelumnya'}\n${r.result_text.trim()}`)
    .join('\n\n');
  const capped = joined.length > 6000 ? `${joined.slice(0, 6000)}\n…(dipotong)` : joined;
  return `\n\nKonteks hasil langkah sebelumnya:\n${capped}`;
}

function withContext(prompt, context) {
  return `${prompt}${previousContext(context)}`;
}

/**
 * Build the ai_studio_jobs enqueue for an AI node.
 * Returns { ok:true, kind, prompt, params } or { ok:false, error } when the
 * node config is missing what the step needs (honest config failure).
 */
export function buildAiStep(node, context = {}) {
  const type = String(node?.type ?? '');
  const label = String(node?.label ?? type);
  const previousText = (context.previousResults ?? [])
    .map((r) => r?.result_text)
    .filter((t) => typeof t === 'string' && t.trim())
    .join('\n\n');

  switch (type) {
    case 'research_topic': {
      const topic = cfg(node, 'topic', 'prompt', 'keyword');
      if (!topic) return { ok: false, error: `Langkah "${label}": isi config "topic" dulu (topik yang diriset).` };
      return {
        ok: true,
        kind: 'chat',
        prompt: withContext(
          `Riset topik berikut untuk konten kreator: "${topic}". ` +
            'Berikan: ringkasan tren/angle yang layak dibuat konten, kata kunci terkait, ' +
            '3 ide judul, dan catatan risiko/akurasi. Jawab dalam Bahasa Indonesia, siap pakai.',
          context,
        ),
        params: { topic },
      };
    }
    case 'generate_script': {
      const topic = cfg(node, 'topic', 'prompt', 'keyword');
      if (!topic && !previousText) {
        return { ok: false, error: `Langkah "${label}": isi config "topic" (atau jalankan langkah AI sebelumnya sebagai bahan).` };
      }
      const length = cfg(node, 'length', 'duration');
      const tone = cfg(node, 'tone');
      return {
        ok: true,
        kind: 'script',
        prompt: withContext(
          `Buatkan script video lengkap${topic ? ` tentang: "${topic}"` : ' dari konteks langkah sebelumnya'}.` +
            `${length ? ` Target durasi: ${length}.` : ''}${tone ? ` Nada: ${tone}.` : ''} ` +
            'Sertakan hook pembuka, isi per bagian dengan penanda waktu kasar, dan CTA penutup. Bahasa Indonesia.',
          context,
        ),
        params: { topic: topic || undefined, length: length || undefined, tone: tone || undefined },
      };
    }
    case 'generate_storyboard': {
      const script = cfg(node, 'script', 'prompt');
      if (!script && !previousText) {
        return { ok: false, error: `Langkah "${label}": isi config "script" (atau jalankan langkah Generate Script sebelumnya).` };
      }
      const scenes = cfg(node, 'scenes');
      const style = cfg(node, 'style');
      return {
        ok: true,
        kind: 'storyboard',
        prompt: withContext(
          `Buatkan storyboard scene-by-scene${script ? ` dari script berikut:\n\n${script}` : ' dari script pada konteks langkah sebelumnya'}.` +
            `${scenes ? ` Jumlah scene sekitar ${scenes}.` : ''}${style ? ` Gaya visual: ${style}.` : ''} ` +
            'Untuk tiap scene: visual, teks/narasi, dan durasi kasar. Bahasa Indonesia.',
          context,
        ),
        params: { scenes: scenes || undefined, style: style || undefined },
      };
    }
    case 'seo_optimizer': {
      const topic = cfg(node, 'topic', 'title', 'keyword', 'prompt');
      if (!topic && !previousText) {
        return { ok: false, error: `Langkah "${label}": isi config "topic"/"title"/"keyword" (atau jalankan langkah AI sebelumnya).` };
      }
      return {
        ok: true,
        kind: 'chat',
        prompt: withContext(
          `Optimasi SEO untuk konten${topic ? ` bertopik: "${topic}"` : ' dari konteks langkah sebelumnya'}. ` +
            'Berikan: 5 opsi judul, deskripsi siap tempel, kata kunci utama + turunan, dan hashtag. ' +
            'Jangan mengarang data volume pencarian; tandai mana yang perkiraan. Bahasa Indonesia.',
          context,
        ),
        params: { topic: topic || undefined },
      };
    }
    case 'generate_subtitle': {
      const transcript = cfg(node, 'transcript', 'script', 'prompt');
      if (!transcript && !previousText) {
        return {
          ok: false,
          error: `Langkah "${label}": isi config "transcript"/"script" (executor tidak mentranskripsi audio; langkah ini menyusun teks subtitle dari naskah).`,
        };
      }
      const language = cfg(node, 'language') || 'id';
      return {
        ok: true,
        kind: 'chat',
        prompt: withContext(
          `Susun subtitle format SRT (bahasa: ${language}) dari naskah${transcript ? ` berikut:\n\n${transcript}` : ' pada konteks langkah sebelumnya'}. ` +
            'Perkiraan timing merata sesuai panjang kalimat; tandai di baris pertama bahwa timing adalah perkiraan dan perlu disesuaikan dengan audio asli. ' +
            'Keluarkan hanya isi SRT setelah catatan itu.',
          context,
        ),
        params: { language },
      };
    }
    case 'ai_prompt':
    case 'generate_text': {
      const prompt = cfg(node, 'prompt', 'topic', 'message');
      if (!prompt) return { ok: false, error: `Langkah "${label}": isi config "prompt" dulu.` };
      return { ok: true, kind: 'chat', prompt: withContext(prompt, context), params: {} };
    }
    default:
      return { ok: false, error: classifyNode(node).reason ?? `Langkah "${label}" bukan langkah AI.` };
  }
}

/** Agent types that map onto a real AI Studio queue job. */
export const SUPPORTED_AGENT_KINDS = {
  research: 'chat',
  script_generation: 'script',
  competitor_analysis: 'chat',
  seo_optimization: 'chat',
  analytics_analysis: 'chat',
  improvement_recommendation: 'chat',
};

export const UNSUPPORTED_AGENT_REASONS = {
  thumbnail_generation:
    'Agent Thumbnail Generation belum didukung executor (tidak ada provider gambar yang terhubung ke executor ini). Buat thumbnail lewat Thumbnail Studio.',
  shorts_generation:
    'Agent Shorts Generation belum didukung executor (belum ada render video yang terhubung ke executor ini).',
  video_publishing:
    'Agent Video Publishing belum didukung executor (publishing butuh file video + persetujuan manual; gunakan halaman Publishing).',
};

const AGENT_DEFAULT_TASKS = {
  research: 'Riset tren dan ide konten terbaru yang relevan untuk channel kreator Indonesia, lalu beri rekomendasi topik yang layak dieksekusi minggu ini.',
  script_generation: 'Buatkan satu script video pendek siap rekam dari ide konten yang paling layak saat ini, lengkap dengan hook dan CTA.',
  competitor_analysis: 'Analisis pola konten kompetitor di niche kreator Indonesia (format, hook, judul) dan beri celah yang bisa dipakai. Jangan mengarang angka performa spesifik.',
  seo_optimization: 'Berikan rekomendasi SEO konten: pola judul, kata kunci, dan deskripsi yang layak dicoba. Jangan mengarang data volume pencarian.',
  analytics_analysis: 'Analisis dari deskripsi agent ini: pola performa apa yang perlu diperhatikan dan eksperimen konten apa yang disarankan. Bila tidak ada data angka, katakan terus terang data apa yang dibutuhkan.',
  improvement_recommendation: 'Berikan rekomendasi perbaikan konten/proses yang konkret dan terurut prioritas berdasarkan deskripsi agent ini.',
};

/**
 * Build the ai_studio_jobs enqueue for an agent run.
 * The agent description is the task brief; when empty, a per-type default
 * task is used and recorded in params so the run stays honest about it.
 */
export function buildAgentAi(agent) {
  const type = String(agent?.type ?? '');
  const kind = SUPPORTED_AGENT_KINDS[type];
  if (!kind) {
    return {
      ok: false,
      error:
        UNSUPPORTED_AGENT_REASONS[type] ??
        `Tipe agent "${type || '(kosong)'}" tidak dikenal executor Automation.`,
    };
  }
  const config = agent?.config && typeof agent.config === 'object' ? agent.config : {};
  const configPrompt =
    (typeof config.prompt === 'string' && config.prompt.trim()) ||
    (typeof config.task === 'string' && config.task.trim()) ||
    '';
  const description = typeof agent?.description === 'string' ? agent.description.trim() : '';
  const brief = configPrompt || description;
  const task = brief || AGENT_DEFAULT_TASKS[type] || '';
  const prompt =
    `Kamu menjalankan agent Automation CreatorOS "${agent?.name ?? 'Agent'}" (tipe: ${type}).\n\n` +
    `Tugas:\n${task}\n\n` +
    'Kerjakan sekarang dan tulis hasil akhir yang siap pakai Rio (bukan rencana untuk mengerjakan nanti). ' +
    'Bahasa Indonesia. Bila butuh data yang tidak tersedia, sebutkan terus terang data apa yang kurang.';
  return {
    ok: true,
    kind,
    prompt,
    params: { agent_type: type, brief_source: brief ? 'agent_description' : 'default_task' },
    taskSummary: task.slice(0, 200),
  };
}

/** Parse a delay config into ms. { ok:true, ms } | { ok:false, error }. */
export function parseDelayMs(node) {
  const raw = cfg(node, 'duration', 'seconds', 'delay', 'wait');
  const label = String(node?.label ?? 'Delay');
  if (!raw) {
    return { ok: false, error: `Langkah "${label}": isi config "duration" (mis. "30s" atau "1m").` };
  }
  const match = raw.toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|detik|m|min|menit)?$/);
  if (!match) {
    return { ok: false, error: `Langkah "${label}": duration "${raw}" tidak dikenali. Pakai mis. "30s" atau "1m".` };
  }
  const value = Number(match[1]);
  const unit = match[2] ?? 's';
  const factor = unit === 'ms' ? 1 : unit.startsWith('m') ? 60_000 : 1000;
  const ms = Math.round(value * factor);
  if (ms <= 0) return { ok: false, error: `Langkah "${label}": duration harus lebih dari 0.` };
  if (ms > MAX_DELAY_MS) {
    return {
      ok: false,
      error:
        `Langkah "${label}": delay ${raw} melebihi batas executor ${MAX_DELAY_MS / 1000} detik per langkah. ` +
        'Untuk jeda lebih lama gunakan Scheduled Job dengan waktu terjadwal.',
    };
  }
  return { ok: true, ms };
}

/** Next run instant for an agent schedule string, or null for manual. */
export function nextRunAt(schedule, from = new Date()) {
  if (!schedule || typeof schedule !== 'string') return null;
  const normalized = schedule.trim().toLowerCase();
  if (normalized === 'manual' || normalized === '') return null;
  const named = { hourly: 3_600_000, daily: 86_400_000, weekly: 604_800_000 };
  let intervalMs = named[normalized] ?? null;
  if (intervalMs == null) {
    const match = normalized.match(/^every\s+(\d+)\s*(m|min|h|hour|hours|d|day|days)$/);
    if (!match) return null;
    const value = Number(match[1]);
    const unit = match[2];
    intervalMs = value * (unit.startsWith('m') ? 60_000 : unit.startsWith('h') ? 3_600_000 : 86_400_000);
  }
  if (!intervalMs || intervalMs <= 0) return null;
  return new Date(from.getTime() + intervalMs).toISOString();
}

const ALLOWED_WEBHOOK_PORTS = new Set(['', '80', '443', '8080', '8443']);

/** True for loopback/private/link-local/reserved IP literals (v4 + v6). */
export function isPrivateIp(ip) {
  if (typeof ip !== 'string') return true;
  const value = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (value.includes(':')) {
    if (value === '::1' || value === '::') return true;
    if (value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb')) return true; // fe80::/10
    if (value.startsWith('fc') || value.startsWith('fd')) return true; // fc00::/7
    if (value.startsWith('::ffff:')) return isPrivateIp(value.slice('::ffff:'.length));
    return false;
  }
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p) || Number(p) > 255)) return true;
  const [a, b] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local incl. cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isIpLiteral(hostname) {
  return /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(':');
}

/**
 * Validate a webhook/HTTP target URL before any server-side fetch.
 * Returns an error string, or null when the URL passes the static checks.
 * Adapters must additionally resolve DNS and reject private answers
 * (isPrivateIp) — a public hostname can still point at a private address.
 */
export function validateWebhookUrl(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl ?? ''));
  } catch {
    return 'URL webhook tidak valid. Isi URL lengkap diawali https:// (atau http://).';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return `Protokol "${url.protocol}" tidak diizinkan untuk webhook; pakai http/https.`;
  }
  if (url.username || url.password) {
    return 'URL webhook tidak boleh memuat username/password. Simpan kredensial sebagai secret webhook, bukan di URL.';
  }
  const hostname = url.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return 'URL webhook menunjuk host lokal/internal dan ditolak (perlindungan SSRF).';
  }
  if (isIpLiteral(hostname) && isPrivateIp(hostname)) {
    return 'URL webhook menunjuk alamat IP privat/lokal dan ditolak (perlindungan SSRF).';
  }
  if (!ALLOWED_WEBHOOK_PORTS.has(url.port)) {
    return `Port ${url.port} tidak diizinkan untuk webhook executor (izinkan 80/443/8080/8443).`;
  }
  return null;
}

/**
 * Build the webhook step request from node config.
 * config: url | webhook_id, method (default POST), event, message/payload.
 * Returns { ok:true, url, webhookId, method, event, payload } | { ok:false, error }.
 */
export function buildWebhookStep(node, context = {}) {
  const label = String(node?.label ?? 'Webhook');
  const url = cfg(node, 'url', 'endpoint');
  const webhookId = cfg(node, 'webhook_id', 'webhookId');
  if (!url && !webhookId) {
    return {
      ok: false,
      error: `Langkah "${label}": isi config "url" tujuan, atau "webhook_id" dari webhook tersimpan.`,
    };
  }
  if (url) {
    const urlError = validateWebhookUrl(url);
    if (urlError) return { ok: false, error: `Langkah "${label}": ${urlError}` };
  }
  const method = (cfg(node, 'method') || 'POST').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return { ok: false, error: `Langkah "${label}": method "${method}" tidak didukung (GET/POST/PUT/PATCH/DELETE).` };
  }
  const event = cfg(node, 'event') || 'automation.webhook';
  let payload = null;
  const rawPayload = cfg(node, 'payload', 'body');
  if (rawPayload) {
    try {
      payload = JSON.parse(rawPayload);
    } catch {
      payload = { message: rawPayload };
    }
  } else {
    payload = {
      event,
      message: cfg(node, 'message') || `Workflow "${context.workflowName ?? ''}" langkah "${label}"`.trim(),
      workflow_id: context.workflowId ?? null,
      execution_id: context.executionId ?? null,
      previous_results: (context.previousResults ?? []).map((r) => ({
        label: r.label ?? null,
        node_type: r.node_type ?? null,
        result_text: typeof r.result_text === 'string' ? r.result_text.slice(0, 4000) : null,
      })),
      sent_at: new Date().toISOString(),
    };
  }
  return { ok: true, url: url || null, webhookId: webhookId || null, method, event, payload };
}

/** Message for notify/save steps (activity-log backed, honestly labelled). */
export function buildNotifyMessage(node, context = {}) {
  const label = String(node?.label ?? 'Notification');
  const message = cfg(node, 'message', 'prompt', 'text');
  if (message) return message;
  const last = [...(context.previousResults ?? [])].reverse().find((r) => r?.result_text);
  if (last) return `${label}: ${String(last.result_text).slice(0, 500)}`;
  return `${label} — workflow "${context.workflowName ?? ''}" mencapai langkah ini.`.trim();
}

/** Short human summary of an execution's node_results for list UIs. */
export function summarizeNodeResults(nodeResults) {
  const entries = Array.isArray(nodeResults) ? nodeResults : [];
  if (entries.length === 0) return 'Belum ada langkah yang dijalankan.';
  return entries
    .map((e) => {
      const mark = e.status === 'completed' ? '✓' : e.status === 'queued' ? '…' : '✗';
      return `${mark} ${e.label || e.node_type || 'Langkah'}${e.error ? ` — ${e.error}` : ''}`;
    })
    .join('\n');
}
