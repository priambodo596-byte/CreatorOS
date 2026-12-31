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

import { ANALYTICS_ROUTING_INSTRUCTION } from './analytics-routing.mjs';
import { youtubeAgentMethodForPreset } from './youtube-agent-method.mjs';

export const AUTOMATION_FEATURE = 'automation';

/** Longest a single delay step may block a runner invocation. */
export const MAX_DELAY_MS = 60_000;

/** Honest one-liner shown in the Automation UI. */
export const AUTOMATION_LIMITS_NOTE =
  'Executor nyata (pribadi): langkah YouTube Research mengambil data YouTube sungguhan (browser: Edge Function youtube-trending/youtube-keywords; ' +
  'worker: cache trending_videos_cache terbaru), langkah AI masuk antrean ai_studio_jobs dan dikerjakan Muse (cron ±2 menit), ' +
  'webhook/HTTP dikirim POST sungguhan, delay maks 60 detik, notifikasi/simpan hanya catatan activity log. ' +
  'Langkah video/voice/thumbnail/upload/email/Slack/Discord/Telegram/condition/loop belum didukung dan akan membuat eksekusi gagal dengan alasan jelas. ' +
  'Execution berstatus running selama menunggu hasil langkah AI; worker Muse atau halaman ini yang melanjutkannya.';

/** Node types the executor can really run, mapped to their step kind. */
export const SUPPORTED_NODE_KINDS = {
  trigger: 'trigger',
  youtube_research: 'research',
  research_topic: 'ai',
  research_analysis: 'ai',
  content_ideas: 'ai',
  hook_titles: 'ai',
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
  // Cap each step separately (not just the joined text) so a long research
  // result cannot push the analysis/ideas steps out of the next prompt.
  const joined = previous
    .map((r) => {
      const text = r.result_text.trim();
      const capped = text.length > 4500 ? `${text.slice(0, 4500)}\n…(hasil langkah ini dipotong)` : text;
      return `### ${r.label || r.node_type || 'Langkah sebelumnya'}\n${capped}`;
    })
    .join('\n\n');
  const capped = joined.length > 14000 ? `${joined.slice(0, 14000)}\n…(konteks dipotong)` : joined;
  return `\n\nKonteks hasil langkah sebelumnya:\n${capped}`;
}

function withContext(prompt, context) {
  return `${prompt}${previousContext(context)}`;
}


// ─── YouTube research step (real data, shared formatting) ───────────────────
//
// youtube_research is NOT an AI step: adapters fetch real YouTube metadata
// and the formatted text below becomes the step result, so following AI
// steps (research_analysis / content_ideas / hook_titles) work from that
// data via previousResults. The browser adapter calls the youtube-trending /
// youtube-keywords Edge Functions with the signed-in user's JWT; the worker
// cannot (those functions require a user JWT), so it reads the newest
// trending_videos_cache rows the Edge Function wrote (columns: video_id,
// title, channel_title, published_at, view/like/comment_count, duration,
// category_id, country, cached_at — no description column exists).

export const RESEARCH_GUARDRAILS =
  'Aturan data riset: metadata video pihak ketiga di konteks hanya untuk analisis POLA ' +
  '(format, sudut pandang, pola judul/hook, durasi, ritme topik). Jangan mengunduh, mengklip, ' +
  'menyalin, atau meniru persis video/judul/thumbnail pihak ketiga; semua ide, hook, dan judul ' +
  'harus orisinal. Jangan mengarang metrik: hanya pakai angka yang ada di konteks, dan angka ' +
  'berlabel "hitungan" adalah turunan (mis. views/hari dari tanggal terbit), bukan data resmi ' +
  'YouTube dan bukan skor viral. Konteks channel: Pridev — pejuang rupiah (kehidupan pekerja) ' +
  'dan drama chat fiksi Indonesia (Sintia & Dicka adalah karakter fiksi; jaga framing fiksi itu). ' +
  'Jawab Bahasa Indonesia, siap pakai.';

const YOUTUBE_CATEGORY_IDS = {
  'film & animation': '1', film: '1', autos: '2', music: '10', musik: '10',
  pets: '15', sports: '17', olahraga: '17', travel: '19', gaming: '20', game: '20',
  'people & blogs': '22', vlog: '22', comedy: '23', komedi: '23',
  entertainment: '24', hiburan: '24', 'news & politics': '25', berita: '25',
  'howto & style': '26', howto: '26', education: '27', edukasi: '27',
  'science & tech': '28', teknologi: '28', nonprofits: '29',
};

/**
 * Parse a youtube_research node config.
 * config: keyword|topic, region|country (default ID), category|category_id
 * (YouTube category id or a common name; empty/0 = all), limit (default 10,
 * 1-25), language (default id), source auto|trending|keywords (browser only;
 * the worker always reads the trending cache).
 * Returns { ok:true, keyword, region, category, limit, language, source }
 * or { ok:false, error }.
 */
export function buildResearchStep(node) {
  const label = String(node?.label ?? 'YouTube Research');
  const keyword = cfg(node, 'keyword', 'topic', 'prompt');
  const regionRaw = (cfg(node, 'region', 'country') || 'ID').toUpperCase();
  if (!/^[A-Z]{2}$/.test(regionRaw)) {
    return { ok: false, error: `Langkah "${label}": region "${regionRaw}" tidak valid; pakai kode negara 2 huruf, mis. ID atau US.` };
  }
  const categoryRaw = cfg(node, 'category', 'category_id', 'categoryId');
  let category = null;
  if (categoryRaw && categoryRaw !== '0' && categoryRaw.toLowerCase() !== 'all') {
    category = /^\d+$/.test(categoryRaw)
      ? categoryRaw
      : YOUTUBE_CATEGORY_IDS[categoryRaw.toLowerCase()] ?? null;
    if (!category) {
      return {
        ok: false,
        error: `Langkah "${label}": category "${categoryRaw}" tidak dikenal; pakai ID kategori YouTube (mis. 24 Entertainment, 23 Comedy, 22 People & Blogs) atau kosongkan untuk semua kategori.`,
      };
    }
  }
  const limitRaw = cfg(node, 'limit', 'max_results', 'maxResults');
  let limit = 10;
  if (limitRaw) {
    const parsed = Number(limitRaw);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return { ok: false, error: `Langkah "${label}": limit "${limitRaw}" tidak valid; pakai angka 1-25.` };
    }
    limit = Math.min(25, Math.floor(parsed));
  }
  const sourceRaw = (cfg(node, 'source') || 'auto').toLowerCase();
  if (!['auto', 'trending', 'keywords'].includes(sourceRaw)) {
    return { ok: false, error: `Langkah "${label}": source "${sourceRaw}" tidak dikenal; pakai auto, trending, atau keywords.` };
  }
  if (sourceRaw === 'keywords' && !keyword) {
    return { ok: false, error: `Langkah "${label}": source=keywords butuh config "keyword".` };
  }
  return {
    ok: true,
    keyword,
    region: regionRaw,
    category,
    limit,
    language: cfg(node, 'language') || 'id',
    source: sourceRaw,
  };
}

function toCount(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** Normalize a trending_videos_cache row or youtube-trending video object. */
export function normalizeResearchVideo(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const videoId = String(raw.video_id ?? raw.videoId ?? raw.id ?? '').trim();
  const title = String(raw.title ?? '').trim();
  if (!videoId || !title) return null;
  return {
    videoId,
    title,
    channelTitle: String(raw.channel_title ?? raw.channelTitle ?? '').trim(),
    publishedAt: raw.published_at ?? raw.publishedAt ?? null,
    viewCount: toCount(raw.view_count ?? raw.viewCount),
    likeCount: toCount(raw.like_count ?? raw.likeCount),
    commentCount: toCount(raw.comment_count ?? raw.commentCount),
    duration: raw.duration ? String(raw.duration) : '',
    categoryId: raw.category_id ?? raw.categoryId ?? null,
    country: raw.country ?? raw.region ?? null,
    description: typeof raw.description === 'string' ? raw.description : '',
    cachedAt: raw.cached_at ?? raw.cachedAt ?? null,
  };
}

const RESEARCH_STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'ini', 'itu', 'ada',
  'tidak', 'bukan', 'jadi', 'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for',
]);

function keywordTokens(keyword) {
  return String(keyword ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !RESEARCH_STOPWORDS.has(t));
}

/**
 * Keep videos whose title/description/channel actually mention the keyword
 * (phrase match first, then significant-token matches), best match first.
 * Used by the worker over the trending cache (which has no description
 * column, so there it is title/channel only) and by the browser adapter to
 * narrow live trending results to the keyword.
 */
export function filterRelevantVideos(videos, keyword) {
  const list = (Array.isArray(videos) ? videos : []).filter(Boolean);
  const phrase = String(keyword ?? '').trim().toLowerCase();
  if (!phrase) return list;
  const tokens = keywordTokens(phrase);
  const scored = [];
  for (const video of list) {
    const haystack = `${video.title} ${video.description ?? ''} ${video.channelTitle ?? ''}`.toLowerCase();
    let score = haystack.includes(phrase) ? 100 : 0;
    for (const token of tokens) if (haystack.includes(token)) score += 10;
    // Require the phrase or at least half the significant tokens (min 1).
    const needed = tokens.length === 0 ? 100 : Math.max(10, Math.ceil(tokens.length / 2) * 10);
    if (score >= needed) scored.push({ video, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || (b.video.viewCount ?? 0) - (a.video.viewCount ?? 0))
    .map((entry) => entry.video);
}

function formatCount(value) {
  return value == null ? 'tidak tersedia' : value.toLocaleString('id-ID');
}

function formatDuration(duration) {
  if (!duration) return 'tidak tersedia';
  const iso = String(duration).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!iso) return String(duration);
  const total = Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0);
  if (!total) return 'tidak tersedia';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** Views/day derived from publish date; labelled a calculation, never a score. */
export function viewsPerDay(video, now = new Date()) {
  if (video?.viewCount == null || !video?.publishedAt) return null;
  const published = new Date(video.publishedAt).getTime();
  if (!Number.isFinite(published)) return null;
  const ageDays = Math.max(1, (now.getTime() - published) / 86_400_000);
  return Math.round(video.viewCount / ageDays);
}

/**
 * Structured research result text stored as the step result (and therefore
 * passed to later AI steps via previousResults). Only real returned fields
 * are printed; derived views/day is labelled "hitungan". No viral/trend
 * score from the backend is copied in.
 */
export function formatResearchResult(input) {
  const {
    videos = [],
    suggestions = [],
    keyword = '',
    region = 'ID',
    category = null,
    source = '',
    fetchedAt = new Date().toISOString(),
    coverageNote = '',
    now = new Date(),
  } = input ?? {};
  const lines = [
    'DATA RISET YOUTUBE (metadata nyata dari YouTube API; bukan skor viral)',
    `Sumber: ${source || 'YouTube'}`,
    `Diambil: ${fetchedAt}`,
    `Cakupan: region ${region}${category ? `, kategori ${category}` : ', semua kategori'}${keyword ? `, keyword "${keyword}"` : ', trending umum'}; ${videos.length} video${suggestions.length ? `, ${suggestions.length} saran keyword` : ''}.`,
  ];
  if (coverageNote) lines.push(`Catatan cakupan: ${coverageNote}`);
  lines.push(
    'Views/hari di bawah adalah hitungan turunan (views ÷ umur video dalam hari, minimum 1 hari), bukan data resmi YouTube.',
    '',
  );
  videos.forEach((video, i) => {
    const vpd = viewsPerDay(video, now);
    lines.push(
      `${i + 1}. "${video.title}" — ${video.channelTitle || 'channel tidak tersedia'}`,
      `   views ${formatCount(video.viewCount)} | likes ${formatCount(video.likeCount)} | comments ${formatCount(video.commentCount)}` +
        ` | terbit ${video.publishedAt ?? 'tidak tersedia'} | durasi ${formatDuration(video.duration)}` +
        `${vpd == null ? '' : ` | views/hari ±${formatCount(vpd)} (hitungan)`}`,
      `   https://www.youtube.com/watch?v=${video.videoId}`,
    );
  });
  if (suggestions.length) {
    lines.push('', 'SARAN KEYWORD (dari pencarian YouTube nyata; avg views = rata-rata views video sampel hasil pencarian):');
    for (const s of suggestions) {
      const parts = [`- "${s.keyword}"`];
      if (s.competition != null) parts.push(`hasil pencarian ±${formatCount(toCount(s.competition))}`);
      if (s.avgViews != null) parts.push(`avg views sampel ${formatCount(toCount(s.avgViews))}`);
      if (s.topVideoTitle) parts.push(`video teratas sampel: "${s.topVideoTitle}"`);
      if (s.topVideoId) parts.push(`https://www.youtube.com/watch?v=${s.topVideoId}`);
      if (Array.isArray(s.relatedKeywords) && s.relatedKeywords.length) {
        parts.push(`tag terkait: ${s.relatedKeywords.slice(0, 5).join(', ')}`);
      }
      lines.push(parts.join(' | '));
    }
  }
  lines.push('', RESEARCH_GUARDRAILS);
  return lines.join('\n');
}

/** Honest failure when no real research data is available for the step. */
export function researchEmptyError(built, detail = '') {
  const scope = `region ${built.region}${built.category ? ` kategori ${built.category}` : ''}${built.keyword ? ` keyword "${built.keyword}"` : ''}`;
  return (
    `Tidak ada data riset YouTube nyata untuk ${scope}${detail ? ` (${detail})` : ''}. ` +
    'Jalankan riset dari halaman Research/Trending dulu (atau Run workflow ini dari browser agar Edge Function youtube-trending/youtube-keywords mengambil data live), ' +
    'lalu jalankan lagi. Langkah ini tidak mengarang data.'
  );
}

/**
 * Extract content ideas from an AI job result (result JSON preferred, JSON
 * embedded in result_text as fallback). Returns { ideas, savedContentIds }.
 */
export function extractContentIdeas(result, resultText) {
  let payload = result && typeof result === 'object' ? result : null;
  if (!payload?.ideas && typeof resultText === 'string') {
    const fenced = resultText.match(/```(?:json)?\s*([\s\S]*?)```/);
    const candidate = fenced ? fenced[1] : resultText.slice(resultText.indexOf('{'));
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') payload = parsed;
    } catch {
      // Plain-text ideas: nothing structured to save automatically.
    }
  }
  const rawIdeas = Array.isArray(payload?.ideas) ? payload.ideas : [];
  const ideas = rawIdeas
    .map((idea) => {
      if (typeof idea === 'string') return { title: idea.trim(), description: '' };
      if (!idea || typeof idea !== 'object') return null;
      const title = String(idea.title ?? idea.judul ?? '').trim();
      if (!title) return null;
      const description = [
        idea.hook ? `Hook: ${idea.hook}` : '',
        idea.format ? `Format: ${idea.format}` : '',
        idea.angle ? `Angle: ${idea.angle}` : '',
        idea.description ?? idea.deskripsi ?? '',
        idea.why ? `Alasan: ${idea.why}` : '',
      ].filter(Boolean).join('\n');
      return { title, description, tags: Array.isArray(idea.tags) ? idea.tags.map(String) : [] };
    })
    .filter(Boolean);
  const savedContentIds = Array.isArray(payload?.saved_content_ids)
    ? payload.saved_content_ids.map(String).filter(Boolean)
    : [];
  return { ideas, savedContentIds };
}

/** content_items rows for extracted ideas (adapter adds user_id). */
export function contentIdeaRows(ideas, marker) {
  return ideas.map((idea) => ({
    title: idea.title,
    description: idea.description || null,
    content_type: 'video',
    status: 'draft',
    visibility: 'private',
    tags: [...new Set(['automation', 'youtube-research', ...(idea.tags ?? []), marker].filter(Boolean))],
  }));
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
            'Catatan: langkah ini tidak mengambil data YouTube live (gunakan langkah youtube_research untuk data nyata); jangan mengarang metrik. ' +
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
    case 'research_analysis': {
      if (!previousText) {
        return {
          ok: false,
          error: `Langkah "${label}": belum ada konteks riset. Tambahkan langkah YouTube Research (youtube_research) sebelum langkah ini agar analisis memakai data nyata, bukan karangan.`,
        };
      }
      const focus = cfg(node, 'focus', 'topic', 'keyword', 'prompt');
      return {
        ok: true,
        kind: 'chat',
        prompt: withContext(
          `Analisis POLA dari data riset YouTube pada konteks langkah sebelumnya${focus ? ` dengan fokus: "${focus}"` : ''}. ` +
            'Bahas: pola format/durasi yang berulang, pola judul & hook (struktur, bukan menyalin judul), sudut pandang/topik yang muncul, ' +
            'apa yang ditunjukkan angka views/likes/comments dan views/hari (hitungan) secara hati-hati, celah yang belum digarap, ' +
            'dan 3 rekomendasi eksperimen konkret untuk Pridev. Sebutkan batas data (jumlah video, region, waktu ambil) dan jangan menyimpulkan ' +
            'sebab-akibat viral dari metadata saja. ' + RESEARCH_GUARDRAILS,
          context,
        ),
        params: { step: 'research_analysis', focus: focus || undefined },
      };
    }
    case 'content_ideas': {
      if (!previousText) {
        return {
          ok: false,
          error: `Langkah "${label}": belum ada konteks riset/analisis. Tambahkan langkah YouTube Research (dan idealnya Research Analysis) sebelum langkah ini.`,
        };
      }
      const countRaw = Number(cfg(node, 'count', 'limit') || 5);
      const count = Number.isFinite(countRaw) ? Math.min(10, Math.max(3, Math.floor(countRaw))) : 5;
      const focus = cfg(node, 'focus', 'topic', 'keyword', 'prompt');
      return {
        ok: true,
        kind: 'chat',
        prompt: withContext(
          `Buatkan minimal ${count} ide konten ORISINAL untuk Pridev dari pola data riset/analisis pada konteks langkah sebelumnya` +
            `${focus ? ` dengan fokus: "${focus}"` : ''}. Campurkan jalur pejuang rupiah dan drama chat fiksi bila relevan. ` +
            'Tiap ide: judul kerja orisinal, hook 3 detik pertama, format (mis. Shorts 45-60 detik / drama chat), angle cerita, ' +
            'dan alasan singkat yang merujuk pola data (tanpa mengarang metrik). ' +
            'WAJIB simpan tiap ide ke Content (tabel content_items, status draft, content_type video, tags memuat "automation" dan "youtube-research") ' +
            'lalu kembalikan result JSON persis berbentuk {"ideas":[{"title":"...","hook":"...","format":"...","angle":"...","description":"...","tags":["..."]}],' +
            '"saved_content_ids":["<id content_items>", "..."]} dan result_text berisi daftar ide yang mudah dibaca Rio termasuk id tersimpan. ' +
            'Bila penyimpanan gagal, katakan terus terang di result_text dan kembalikan saved_content_ids kosong (executor akan mencoba menyimpan dari ideas). ' +
            RESEARCH_GUARDRAILS,
          context,
        ),
        params: {
          step: 'content_ideas',
          count,
          focus: focus || undefined,
          save_to: 'content_items',
          result_contract: 'ideas+saved_content_ids',
        },
      };
    }
    case 'hook_titles': {
      const topic = cfg(node, 'topic', 'keyword', 'prompt');
      if (!topic && !previousText) {
        return {
          ok: false,
          error: `Langkah "${label}": isi config "topic" atau jalankan langkah YouTube Research/Content Ideas sebelumnya sebagai bahan.`,
        };
      }
      const countRaw = Number(cfg(node, 'count', 'limit') || 10);
      const count = Number.isFinite(countRaw) ? Math.min(20, Math.max(3, Math.floor(countRaw))) : 10;
      return {
        ok: true,
        kind: 'hook',
        prompt: withContext(
          `Buatkan ${count} hook pembuka + judul ORISINAL${topic ? ` untuk topik: "${topic}"` : ' dari ide/analisis pada konteks langkah sebelumnya'}. ` +
            'Format per baris: hook (kalimat 3 detik pertama) — judul. Variasikan struktur (pertanyaan, konflik, angka yang jujur dari konteks, ' +
            'pengakuan pejuang rupiah, cliffhanger drama chat fiksi) tanpa clickbait menipu dan tanpa menyalin judul video pihak ketiga di konteks. ' +
            'Tandai 3 yang paling kuat dan alasannya. ' + RESEARCH_GUARDRAILS,
          context,
        ),
        params: { step: 'hook_titles', count, topic: topic || undefined },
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
  content_editing: 'chat',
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
  content_editing:
    'Sunting draft yang diberikan pada run ini menjadi versi siap tayang: perbaiki bahasa dan alur tanpa mengubah makna, tajamkan hook 2 detik pertama, rapikan caption, beri 3 pilihan judul dan teks thumbnail, tandai bagian berisiko, dan sertakan catatan perubahan singkat. Bila tidak ada draft yang diberikan, katakan terus terang dan jangan mengarang draft pengganti.',
};

/**
 * Build the ai_studio_jobs enqueue for an agent run.
 * The agent description is the task brief; when empty, a per-type default
 * task is used and recorded in params so the run stays honest about it.
 * Preset agents (config.preset_key) carry their full task prompt in
 * config.prompt, an approval flag and a text-provider tier; a revision run
 * passes the reviewer's note + previous draft as context so the model
 * revises that draft instead of starting from zero.
 */
export function buildAgentAi(agent, options = {}) {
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
  const approval = config.approval === true;
  const presetKey = typeof config.preset_key === 'string' && config.preset_key ? config.preset_key : null;
  const tier = ['murah', 'kualitas', 'premium'].includes(config.tier) ? config.tier : null;
  const revisionNote =
    typeof options?.revisionNote === 'string' && options.revisionNote.trim()
      ? options.revisionNote.trim()
      : '';
  const previousDraft =
    typeof options?.previousDraft === 'string' && options.previousDraft.trim()
      ? options.previousDraft.trim()
      : '';
  const inputDraft =
    typeof options?.inputDraft === 'string' && options.inputDraft.trim()
      ? options.inputDraft.trim()
      : '';
  const inputNote =
    typeof options?.inputNote === 'string' && options.inputNote.trim()
      ? options.inputNote.trim()
      : '';
  let prompt =
    `Kamu menjalankan agent Automation CreatorOS "${agent?.name ?? 'Agent'}" (tipe: ${type}).\n\n` +
    `Tugas:\n${task}\n\n` +
    'Kerjakan sekarang dan tulis hasil akhir yang siap pakai Rio (bukan rencana untuk mengerjakan nanti). ' +
    'Bahasa Indonesia. Bila butuh data yang tidak tersedia, sebutkan terus terang data apa yang kurang.';
  if (revisionNote || previousDraft) {
    prompt +=
      '\n\nIni permintaan REVISI dari Rio atas draft sebelumnya.' +
      (revisionNote ? `\nCatatan revisi Rio: ${revisionNote}` : '') +
      (previousDraft
        ? `\n\nDraft sebelumnya (revisi draft ini, jangan mulai dari nol dan jangan mengulang bagian yang diminta diubah):\n${previousDraft.slice(0, 12000)}`
        : '') +
      '\nTulis ulang draft lengkap hasil revisi (bukan hanya bagian yang berubah).';
  }
  const analyticsContext =
    typeof options?.analyticsContext === 'string' && options.analyticsContext.trim()
      ? options.analyticsContext.trim()
      : '';
  if (analyticsContext) {
    prompt +=
      '\n\nDATA MONITORING CHANNEL NYATA dari agen server CreatorOS ' +
      '(snapshot ini mengalahkan pernyataan lama di tugas bahwa angka ' +
      'tidak tersedia; analisis WAJIB memakai angka ini, membandingkan ' +
      '28 hari terakhir vs sebelumnya dan Shorts vs video panjang, dan ' +
      'menyebut tanggal ceknya):\n' + analyticsContext.slice(0, 6000);
  }
  if (inputDraft) {
    prompt +=
      '\n\nDraft yang harus disunting (dari Rio, sunting draft ini — jangan mulai dari nol dan jangan mengarang fakta di luar draft ini):' +
      (inputNote ? `\nCatatan Rio untuk penyuntingan ini: ${inputNote}` : '') +
      `\n\n${inputDraft.slice(0, 16000)}`;
  }
  // Tugas arahan Agen Analitik: tugas spesifik ini mengalahkan pilihan
  // topik bebas agen tujuan; bukti angka analitik ikut sebagai konteks.
  const routed = options?.analyticsTask;
  if (routed && typeof routed === 'object' && typeof routed.task === 'string' && routed.task.trim()) {
    prompt +=
      '\n\nTUGAS ARAHAN AGEN ANALITIK (kerjakan tugas spesifik ini, jangan memilih topik lain):\n' +
      routed.task.trim().slice(0, 1200) +
      (routed.evidence
        ? `\nBukti angka dari snapshot analitik: ${String(routed.evidence).slice(0, 600)}`
        : '') +
      '\nHasilmu masuk Approval Rio sebagai tindak lanjut analitik; jangan menerbitkan apa pun. ' +
      'Bila peranmu Editor/QC dan tidak ada draft terlampir, hasilkan paket perbaikan konkret ' +
      '(judul, hook, teks thumbnail, caption, dan perbaikan QC) untuk tugas di atas berdasarkan bukti itu.';
  }
  // Agen Analitik wajib mengakhiri hasil dengan blok arahan terstruktur
  // supaya worker meneruskannya ke agen perbaikan (prompt terpasang lama
  // di database belum tentu memuat instruksi ini).
  const isAnalytics =
    type === 'analytics_analysis' || presetKey === 'analitik-channel';
  if (isAnalytics && !prompt.includes('ARAHAN_AGEN')) {
    prompt += `\n\n${ANALYTICS_ROUTING_INSTRUCTION}`;
  }
  // Metode youtube-agent (skill yang Rio pasang 31 Des 2026) disuntikkan
  // saat run untuk Agen Analitik / Riset Tren / Script & Hook, supaya
  // agent yang sudah terpasang di database ikut memakainya tanpa
  // pasang ulang. Prompt preset baru juga memuatnya; jangan dobel.
  const ytMethod = youtubeAgentMethodForPreset(presetKey);
  if (ytMethod && !prompt.includes('METODE YOUTUBE-AGENT')) {
    prompt += `\n\n${ytMethod}`;
  }
  if (approval && !/^\s*JUDUL\s*:/m.test(task)) {
    prompt += `\n\n${APPROVAL_FORMAT_INSTRUCTION}`;
  }
  return {
    ok: true,
    kind,
    prompt,
    params: {
      agent_type: type,
      brief_source: brief ? 'agent_description' : 'default_task',
      ...(presetKey ? { preset_key: presetKey } : {}),
      ...(approval ? { approval: true } : {}),
      ...(tier ? { tier } : {}),
      ...(revisionNote ? { revision: true } : {}),
      ...(inputDraft ? { input_draft: true } : {}),
      ...(analyticsContext ? { analytics_snapshot: true } : {}),
      ...(routed?.key ? { analytics_route_key: routed.key } : {}),
    },
    taskSummary: (routed?.task
      ? `Arahan Agen Analitik: ${routed.task}`
      : revisionNote
        ? `Revisi: ${revisionNote}`
        : inputDraft
          ? `Sunting draft: ${inputDraft.slice(0, 120)}`
          : task
    ).slice(0, 200),
  };
}

/** Output contract every approval agent must follow (parsed by parseApprovalDraft). */
export const APPROVAL_FORMAT_INSTRUCTION =
  'Format keluaran WAJIB persis seperti ini:\n' +
  'Baris pertama: JUDUL: <judul draft yang siap pakai>\n' +
  'Baris kedua: USULAN_JAM: <HH:MM> WIB (usulan jam tayang terbaik menurutmu, format 24 jam)\n' +
  'Baris berikutnya dan seterusnya: isi draft LENGKAP yang siap Rio setujui (bukan ringkasan, bukan rencana). ' +
  'Draft ini masuk kotak approval Rio; tidak ada yang diterbitkan otomatis.';

// ─── Approval drafts (agent result -> agent_approvals row) ──────────────────
//
// Agents with config.approval = true never publish anything. A finished run
// becomes one pending agent_approvals row that Rio approves / asks to revise
// / rejects in the Agen AI menu. Parsing lives here so the browser executor
// and the cron worker create identical rows (dedupe: agent_run_id unique).

const WIB_OFFSET_MS = 7 * 3_600_000;

/** Next instant (ISO) at which wall-clock HH:MM WIB occurs, strictly after `from`. */
export function nextWibTimeIso(hour, minute, from = new Date()) {
  const h = Number(hour);
  const m = Number(minute);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  // Shift into WIB wall-clock, take that calendar day at HH:MM, shift back.
  const wibNow = new Date(from.getTime() + WIB_OFFSET_MS);
  let candidate =
    Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate(), h, m) - WIB_OFFSET_MS;
  if (candidate <= from.getTime()) candidate += 86_400_000;
  return new Date(candidate).toISOString();
}

/**
 * Roll a stored suggested_publish_at forward to its next future occurrence
 * (same WIB wall-clock time) so approving late never schedules into the past.
 */
export function rollSuggestedPublishAt(iso, from = new Date()) {
  if (!iso) return null;
  let t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  while (t <= from.getTime()) t += 86_400_000;
  return new Date(t).toISOString();
}

/**
 * Parse an approval agent's result_text: first "JUDUL: ..." and
 * "USULAN_JAM: HH:MM WIB" lines become title + suggested publish instant;
 * the rest is the draft body. Missing markers fall back honestly (agent
 * name as title, no suggested time) instead of failing the run.
 */
export function parseApprovalDraft(resultText, fallbackTitle = 'Draft agen AI', from = new Date()) {
  const text = String(resultText ?? '').trim();
  const lines = text.split(/\r?\n/);
  let title = '';
  let suggestedTime = null;
  const bodyLines = [];
  for (const line of lines) {
    const titleMatch = !title && bodyLines.length === 0 ? line.match(/^\s*JUDUL\s*:\s*(.+?)\s*$/i) : null;
    if (titleMatch) {
      title = titleMatch[1].replace(/^["“]|["”]$/g, '').trim();
      continue;
    }
    const timeMatch =
      !suggestedTime && bodyLines.length === 0
        ? line.match(/^\s*USULAN[ _]JAM\s*:\s*(\d{1,2})[.:](\d{2})\s*(WIB)?\s*$/i)
        : null;
    if (timeMatch) {
      const h = Number(timeMatch[1]);
      const m = Number(timeMatch[2]);
      if (h <= 23 && m <= 59) {
        suggestedTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      }
      continue;
    }
    bodyLines.push(line);
  }
  const body = bodyLines.join('\n').trim() || text;
  return {
    title: (title || fallbackTitle || 'Draft agen AI').slice(0, 300),
    body,
    suggested_time: suggestedTime,
    suggested_publish_at: suggestedTime
      ? nextWibTimeIso(suggestedTime.slice(0, 2), suggestedTime.slice(3, 5), from)
      : null,
  };
}

/**
 * agent_approvals insert row for a finished approval-agent run, or null when
 * the agent does not use approval. Adapters insert with ON CONFLICT
 * (agent_run_id) DO NOTHING semantics (unique index = dedupe).
 */
export function buildApprovalRow({ agent, runId, userId, resultText, provider = null, from = new Date() }) {
  const config = agent?.config && typeof agent.config === 'object' ? agent.config : {};
  if (config.approval !== true) return null;
  const parsed = parseApprovalDraft(resultText, agent?.name ?? 'Draft agen AI', from);
  return {
    user_id: userId,
    agent_id: agent?.id ?? null,
    agent_run_id: runId,
    preset_key: typeof config.preset_key === 'string' && config.preset_key ? config.preset_key : null,
    title: parsed.title,
    body: parsed.body,
    suggested_publish_at: parsed.suggested_publish_at,
    status: 'pending',
    provider: provider && typeof provider === 'object' ? provider : {},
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

/**
 * Next run instant for an agent schedule string, or null for manual.
 * Wall-clock forms are WIB (UTC+7, no DST):
 *   daily@HH:MM        every day at HH:MM WIB
 *   weekly@D HH:MM     every week on weekday D (0=Minggu … 1=Senin … 6=Sabtu) at HH:MM WIB
 * Legacy interval forms keep working: hourly/daily/weekly, every Nh/Nd/Nm
 * (next = from + interval).
 */
export function nextRunAt(schedule, from = new Date()) {
  if (!schedule || typeof schedule !== 'string') return null;
  const normalized = schedule.trim().toLowerCase();
  if (normalized === 'manual' || normalized === '') return null;

  const dailyAt = normalized.match(/^daily@(\d{1,2})[.:](\d{2})$/);
  if (dailyAt) return nextWibTimeIso(dailyAt[1], dailyAt[2], from);

  const weeklyAt = normalized.match(/^weekly@([0-6])\s+(\d{1,2})[.:](\d{2})$/);
  if (weeklyAt) {
    const targetDay = Number(weeklyAt[1]);
    const h = Number(weeklyAt[2]);
    const m = Number(weeklyAt[3]);
    if (h > 23 || m > 59) return null;
    const wibNow = new Date(from.getTime() + WIB_OFFSET_MS);
    const baseDayUtc = Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate());
    const currentDay = new Date(baseDayUtc).getUTCDay();
    let addDays = (targetDay - currentDay + 7) % 7;
    let candidate = baseDayUtc + addDays * 86_400_000 + (h * 60 + m) * 60_000 - WIB_OFFSET_MS;
    if (candidate <= from.getTime()) candidate += 7 * 86_400_000;
    return new Date(candidate).toISOString();
  }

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

const WEEKDAY_LABELS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

/** Human Indonesian label for an agent schedule string. */
export function scheduleLabel(schedule) {
  if (!schedule || typeof schedule !== 'string' || schedule.trim().toLowerCase() === 'manual') {
    return 'Manual (jalankan sendiri)';
  }
  const normalized = schedule.trim().toLowerCase();
  const dailyAt = normalized.match(/^daily@(\d{1,2})[.:](\d{2})$/);
  if (dailyAt) return `Setiap hari ${dailyAt[1].padStart(2, '0')}.${dailyAt[2]} WIB`;
  const weeklyAt = normalized.match(/^weekly@([0-6])\s+(\d{1,2})[.:](\d{2})$/);
  if (weeklyAt) {
    return `Setiap ${WEEKDAY_LABELS_ID[Number(weeklyAt[1])]} ${weeklyAt[2].padStart(2, '0')}.${weeklyAt[3]} WIB`;
  }
  const legacy = {
    hourly: 'Setiap 1 jam',
    daily: 'Setiap 24 jam',
    weekly: 'Setiap 7 hari',
    'every 1h': 'Setiap 1 jam',
    'every 6h': 'Setiap 6 jam',
    'every 24h': 'Setiap 24 jam',
    'every 7d': 'Setiap 7 hari',
  };
  return legacy[normalized] ?? schedule;
}

// ─── Text provider routing (VPS Murah) ───────────────────────────────────────
//
// Shared by the browser (lib/text-provider.ts re-exports this) and the cron
// worker, so an agent run enqueued by either runner gets the same
// params.provider/tier/model_chain. scripts/text-provider-worker.py mirrors
// the model chains.

export const TEXT_PROVIDER_ID = 'vpsmurah';

export const TEXT_TIER_MODELS = {
  // Keputusan Rio 2026-12-18: teks hanya DeepSeek murah sebagai utama,
  // Gemini sebagai cadangan. Semua tingkat memakai rantai yang sama;
  // tingkat hanya membedakan batas token/jenis pekerjaan.
  murah: ['deepseek-v3', 'gemini-35'],
  kualitas: ['deepseek-v3', 'gemini-35'],
  premium: ['deepseek-v3', 'gemini-35'],
};

/** Queue features that are NOT text-provider work (special Muse workers). */
export const NON_TEXT_FEATURES = new Set([
  'video-clipper',
  'youtube-download-own',
  'scene-detect',
  'scene-export',
  'video-editor-export',
  'video-preview-proxy',
  'thumbnail-generate',
  'thumbnail',
  'subtitles',
  'transcription',
  'hook-analyzer',
  'video-analyzer',
]);

/**
 * Routing for one ai_studio_jobs text job, or null when the job is not text
 * work. An explicit params.tier (preset agents) wins over the kind/agent
 * heuristics; premium only ever comes from an explicit choice.
 */
export function textRoutingForJob(kind, params = {}) {
  const feature = typeof params.feature === 'string' ? params.feature : '';
  if (NON_TEXT_FEATURES.has(feature)) return null;
  if (typeof params.storage_path === 'string' && params.storage_path) return null;
  if (params.provider === 'muse') return null;

  const explicitTier = ['murah', 'kualitas', 'premium'].includes(params.tier) ? params.tier : null;
  const isResearch = feature.startsWith('research-');
  const automation = params.automation && typeof params.automation === 'object' ? params.automation : {};
  const agentType = typeof automation.agent_type === 'string' ? automation.agent_type : '';
  const qualityWork =
    isResearch ||
    kind === 'script' ||
    kind === 'storyboard' ||
    agentType === 'research' ||
    agentType === 'competitor_analysis' ||
    agentType === 'analytics_analysis' ||
    agentType === 'improvement_recommendation' ||
    agentType === 'script_generation' ||
    agentType === 'seo_optimization';

  const tier = explicitTier ?? (qualityWork ? 'kualitas' : 'murah');
  const chain = [...TEXT_TIER_MODELS[tier]];

  const maxTokens =
    kind === 'hook' || kind === 'cta'
      ? 800
      : kind === 'script' || kind === 'storyboard' || isResearch
        ? 2500
        : 1500;

  return { provider: TEXT_PROVIDER_ID, tier, model_chain: chain, max_tokens: maxTokens };
}

/** Tag job params with provider routing (never overwrites an explicit provider). */
export function withTextProviderParams(kind, params = {}) {
  if (params.provider) return params;
  const routing = textRoutingForJob(kind, params);
  if (!routing) return params;
  return { ...params, ...routing };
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
