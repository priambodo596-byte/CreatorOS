import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";

// Worker agen server CreatorOS (Rio, 2026-12-18).
//
// Job teks agen (ai_studio_jobs, params.provider="vpsmurah") dikerjakan
// worker selalu-nyala di VPS Rio yang memanggil action processTextJobs
// di sini, begitu job masuk — tidak lagi menunggu antrean Muse.
// Muse hanya cadangan/pemantau: bila semua provider gagal, job
// kembali pending dengan params.provider_fallback="muse" +
// worker_retry_after 10 menit (worker tidak memutar provider tanpa
// henti; sesudah lewat, worker boleh mencoba lagi).
//
// Provider teks OpenAI-compatible:
// - Utama VPS Murah (https://my.vpsmurah.co.id/api/v1) memakai API key
//   terdekripsi dari text_model_keys provider "vpsmurah", rantai model
//   params.model_chain/tier persis routing_for di
//   scripts/text-provider-worker.py (yang juga harus sama dengan
//   lib/text-provider.ts).
// - Keputusan Rio 2026-12-18: teks hanya DeepSeek murah sebagai utama
//   dan Gemini sebagai cadangan, semua tier sama. AIport TIDAK dipakai
//   untuk teks lagi (saldonya khusus video); bila key VPS Murah belum
//   ditempel di navtab, job kembali ke antrean Muse dengan alasan
//   jujur sampai Rio menempel key-nya.
//
// Keamanan (pola video-model-settings):
// - processTextJobs hanya untuk Bearer service_role: persis env
//   SUPABASE_SERVICE_ROLE_KEY, atau service_role JWT klasik yang
//   terbukti lolos uji kapabilitas PostgREST ke tabel deny-all
//   (env EF bisa berformat key baru sb_secret_...).
// - Aturan Rio 2026-12-22: setiap member membeli saldo sendiri di
//   vpsmurah.co.id dan memakai API key teks miliknya sendiri.
//   text_model_keys per pengguna (user_id, provider); job teks hanya
//   memakai kunci pemilik job. Tanpa kunci sendiri job ditolak jelas,
//   tidak memakai kunci/saldo pemilik CreatorOS dan tidak fallback
//   Muse. Aksi status/saveTextKey/deleteTextKey/testTextKey untuk
//   setiap pengguna login, selalu ter-scope ke akunnya sendiri.
// - API key tersimpan terenkripsi AES-GCM (secret
//   EMAIL_SETTINGS_ENCRYPTION_KEY dipakai bersama) dan tidak pernah
//   dikembalikan ke browser; hanya status tersimpan/tidak.

const TEXT_CHAIN = ["deepseek-v3", "gemini-35"];
const TIER_MODELS: Record<string, string[]> = {
  "murah": TEXT_CHAIN,
  "kualitas": TEXT_CHAIN,
  "premium": TEXT_CHAIN,
};
const NON_TEXT_FEATURES = new Set([
  "video-clipper", "youtube-download-own", "scene-detect", "scene-export",
  "video-editor-export", "video-preview-proxy", "thumbnail-generate", "thumbnail", "subtitles",
  "transcription", "hook-analyzer", "video-analyzer",
]);
const MAX_PROMPT_CHARS = 24000;
const RETRY_AFTER_MS = 10 * 60 * 1000;
const PROVIDER_TIMEOUT_MS = 60000;

const VPS_CHAT_URL = "https://my.vpsmurah.co.id/api/v1/chat/completions";
const VPS_MODELS_URL = "https://my.vpsmurah.co.id/api/v1/models";
// Cloudflare di depan VPS Murah memblokir User-Agent python (error
// 1010); UA agen sendiri dipakai dulu, bila tetap 1010/403 diulang
// sekali dengan UA Chrome umum.
const AGENT_UA = "CreatorOS-Agent/1.0";
const CHROME_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SYSTEM_BASE =
  "Kamu asisten konten untuk kreator Indonesia (channel Pridev: pejuang " +
  "rupiah, cerita chat fiksi, keseharian pekerja). Jawab dalam Bahasa " +
  "Indonesia kecuali diminta bahasa lain. Hasil harus nyata dan bisa " +
  "langsung dipakai, bukan templat kosong. Jangan mengarang metrik, " +
  "skor CTR/retention, atau data yang tidak diberikan. Konten harus " +
  "orisinal; jangan meniru persis karya kreator lain.";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

function svc() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
}

function bearerToken(req: Request): string {
  const h = req.headers.get("Authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

async function isServiceRole(req: Request): Promise<boolean> {
  const expected = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const token = bearerToken(req);
  if (!token) return false;
  if (expected && token === expected) return true;
  // Env EF bisa berformat key baru (sb_secret_...) sedangkan worker
  // memegang service_role JWT klasik (atau sebaliknya). Token selain
  // persis env diterima hanya bila terbukti service_role sungguhan:
  // PostgREST memverifikasi signature JWT, dan tabel text_model_keys
  // deny-all untuk anon/authenticated — hanya service_role yang
  // mendapat HTTP 200 di sini.
  try {
    const res = await fetch(
      `${Deno.env.get("SUPABASE_URL") ?? ""}/rest/v1/text_model_keys?select=provider&limit=1`,
      {
        headers: {
          apikey: token,
          Authorization: `Bearer ${token}`,
        },
      },
    );
    await res.text();
    return res.status === 200;
  } catch {
    return false;
  }
}

async function requireUser(
  req: Request,
): Promise<
  { id: string; email: string; isAdmin: boolean } | { error: string; status: number }
> {
  const token = bearerToken(req);
  if (!token) {
    return { error: "Sesi login tidak ada. Masuk lagi dulu.", status: 401 };
  }
  const c = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    },
  );
  const { data, error } = await c.auth.getUser(token);
  if (error || !data.user?.email) {
    return { error: "Sesi login tidak valid. Masuk lagi dulu.", status: 401 };
  }
  const email = data.user.email.toLowerCase();
  const { data: admin } = await svc().from("landing_editors")
    .select("email").eq("email", email).maybeSingle();
  return { id: data.user.id, email, isAdmin: Boolean(admin) };
}

// --- Enkripsi API key (AES-GCM, pola video-model-settings) ------------

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function encryptionKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("EMAIL_SETTINGS_ENCRYPTION_KEY") ?? "";
  if (!raw) {
    throw new Error(
      "Kunci enkripsi server belum terpasang, jadi API key belum bisa disimpan dengan aman.",
    );
  }
  const bytes = b64decode(raw.trim());
  if (bytes.length !== 32) {
    throw new Error("Kunci enkripsi server tidak valid (harus 32 byte).");
  }
  return await crypto.subtle.importKey(
    "raw",
    bytes as BufferSource,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptKey(
  apiKey: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(apiKey),
  );
  return { ciphertext: b64encode(new Uint8Array(cipher)), iv: b64encode(iv) };
}

async function decryptKey(ciphertext: string, iv: string): Promise<string> {
  const key = await encryptionKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(iv) as BufferSource },
    key,
    b64decode(ciphertext) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

async function storedKey(
  table: string,
  provider: string,
  userId: string,
): Promise<string | null> {
  const { data } = await svc().from(table)
    .select("api_key_ciphertext, api_key_iv")
    .eq("provider", provider).eq("user_id", userId).maybeSingle();
  if (!data?.api_key_ciphertext || !data?.api_key_iv) return null;
  return await decryptKey(data.api_key_ciphertext, data.api_key_iv);
}

const NO_OWN_KEY_MESSAGE =
  "Job teks belum bisa jalan: akunmu belum punya API key teks sendiri. " +
  "Setiap member CreatorOS membeli saldo sendiri di vpsmurah.co.id, " +
  "lalu menempel API key miliknya di Pengaturan > Model AI. " +
  "Saldo dan API key pemilik CreatorOS tidak dipakai untuk akun lain.";

async function isAdminUser(userId: string): Promise<boolean> {
  try {
    const { data } = await svc().auth.admin.getUserById(userId);
    const email = data.user?.email?.toLowerCase();
    if (!email) return false;
    const { data: admin } = await svc().from("landing_editors")
      .select("email").eq("email", email).maybeSingle();
    return Boolean(admin);
  } catch {
    return false;
  }
}

// --- Routing + panggilan provider teks --------------------------------

interface JobRow {
  id: string;
  kind: string;
  prompt: string | null;
  params: Record<string, unknown> | null;
  status: string;
  user_id: string;
}

function routingFor(job: JobRow): { tier: string; chain: string[]; maxTokens: number } {
  const params = job.params ?? {};
  const tier = typeof params.tier === "string" && params.tier
    ? params.tier
    : "murah";
  // Job lama bisa membawa rantai model mahal; paksa standar Rio
  // sekarang (DeepSeek utama, Gemini cadangan) apa pun params lama.
  const chain = [...TEXT_CHAIN];
  void TIER_MODELS;
  const maxTokens = Number(params.max_tokens) || 1500;
  return { tier, chain, maxTokens: Math.trunc(maxTokens) };
}

interface Attempt {
  model: string;
  status: number | null;
  error?: string;
}

async function callProviderOnce(
  url: string,
  apiKey: string,
  userAgent: string,
  model: string,
  prompt: string,
  system: string,
  maxTokens: number,
): Promise<{ status: number; body: Record<string, unknown>; rawText: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": userAgent,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        max_tokens: maxTokens,
      }),
      signal: ctrl.signal,
    });
    const rawText = await res.text();
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(rawText) as Record<string, unknown>;
    } catch { /* respons bukan JSON */ }
    return { status: res.status, body, rawText };
  } finally {
    clearTimeout(timer);
  }
}

async function callModel(
  provider: { id: string; label: string; url: string; apiKey: string },
  model: string,
  prompt: string,
  system: string,
  maxTokens: number,
): Promise<
  | { ok: true; text: string; usage: Record<string, unknown> }
  | { ok: false; attempt: Attempt }
> {
  let resp: { status: number; body: Record<string, unknown>; rawText: string };
  try {
    resp = await callProviderOnce(
      provider.url, provider.apiKey, AGENT_UA, model, prompt, system, maxTokens,
    );
    // Cloudflare memblokir UA non-browser (error 1010): ulang sekali
    // dengan UA Chrome umum.
    if (
      (resp.status === 403 || resp.status === 1010) &&
      /1010|cloudflare/i.test(resp.rawText)
    ) {
      resp = await callProviderOnce(
        provider.url, provider.apiKey, CHROME_UA, model, prompt, system, maxTokens,
      );
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      attempt: {
        model,
        status: null,
        error: `Provider ${provider.label} tidak bisa dihubungi (${msg.slice(0, 120)}).`,
      },
    };
  }
  const { status, body } = resp;
  if (status === 200) {
    let text = "";
    try {
      const choices = body.choices as Array<Record<string, unknown>>;
      const message = choices[0].message as Record<string, unknown>;
      const content = message.content;
      if (Array.isArray(content)) {
        text = content
          .map((part) =>
            part && typeof part === "object"
              ? String((part as Record<string, unknown>).text ?? "")
              : String(part ?? "")
          )
          .join("")
          .trim();
      } else {
        text = String(content ?? "").trim();
      }
      if (!text) {
        text = String(message.reasoning_content ?? "").trim();
      }
    } catch { /* bentuk respons tidak dikenal */ }
    if (text) {
      return {
        ok: true,
        text,
        usage: (body.usage as Record<string, unknown>) ?? {},
      };
    }
    return {
      ok: false,
      attempt: { model, status, error: "Model membalas kosong." },
    };
  }
  let err = "";
  const e = body.error;
  if (e && typeof e === "object") {
    err = String((e as Record<string, unknown>).message ?? "");
  } else if (e) {
    err = String(e);
  }
  let friendly: string;
  if (status === 402) {
    friendly =
      `Saldo/kredit ${provider.label} habis; top-up dulu di dashboard ${provider.label}.`;
  } else if (status === 404) {
    friendly = `Model ${model} tidak tersedia di katalog ${provider.label}.`;
  } else if (status === 401 || status === 403) {
    friendly =
      `API key ${provider.label} ditolak; periksa key di dashboard ${provider.label}.`;
  } else if (status === 429) {
    friendly = "Provider membatasi laju permintaan (rate limit).";
  } else {
    friendly = `Provider membalas HTTP ${status}.`;
  }
  return {
    ok: false,
    attempt: {
      model,
      status,
      error: friendly + (err ? ` (${err.slice(0, 160)})` : ""),
    },
  };
}

function extractJson(text: string): Record<string, unknown> | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[0]);
    return parsed && typeof parsed === "object"
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

async function saveResearchIdeas(
  job: JobRow,
  ideas: unknown[],
): Promise<string[]> {
  const saved: string[] = [];
  for (const idea of ideas.slice(0, 5)) {
    if (!idea || typeof idea !== "object") continue;
    const rec = idea as Record<string, unknown>;
    const title = String(rec.title ?? "").trim();
    if (!title) continue;
    const tags = Array.isArray(rec.tags)
      ? rec.tags.filter((t): t is string => typeof t === "string")
      : [];
    const row = {
      user_id: job.user_id,
      title: title.slice(0, 200),
      description: String(rec.description ?? "") || null,
      content_type: "video",
      status: "draft",
      visibility: "private",
      tags: [...new Set([...tags, "ide-riset"])].sort(),
    };
    const { data, error } = await svc().from("content_items")
      .insert(row).select("id");
    if (error || !data?.length) break;
    saved.push(String(data[0].id));
  }
  return saved;
}

function systemForFeature(feature: string): string {
  let system = SYSTEM_BASE;
  if (feature === "research-ideas") {
    system +=
      " Akhiri jawaban dengan SATU blok JSON persis bentuk " +
      '{"ideas":[{"title":"...","description":"...","tags":["..."]}]} ' +
      "berisi ide-ide yang sama dengan ringkasanmu.";
  } else if (feature === "publishing-optimize") {
    system +=
      " Akhiri jawaban dengan SATU blok JSON persis bentuk " +
      '{"title":"...","description":"...","tags":["..."],"hashtags":["#..."]} ' +
      "berisi usulan judul, deskripsi, tag, dan hashtag yang sama dengan ringkasanmu.";
  } else if (feature === "video-editor-ai-suggest") {
    system +=
      " Akhiri jawaban dengan SATU blok JSON persis bentuk " +
      '{"ringkasan":"...","urutan":[1,2],"trim_saran":[{"klip":1,"awal":0,"akhir":10,"alasan":"..."}],"judul":["...","...","..."],"hook":"...","caption":"...","teks_thumbnail":"..."} ' +
      "berisi saran edit yang sama dengan ringkasanmu. Kamu hanya membaca metadata klip, bukan menonton videonya.";
  } else if (feature === "research-thumbnail") {
    system +=
      " Akhiri jawaban dengan SATU blok JSON persis bentuk " +
      '{"concepts":[{"hook_text":"...","visual":"...","warna":"...","alasan":"..."}],"best_hook_text":"...","best_title":"..."} ' +
      "berisi konsep thumbnail yang sama dengan ringkasanmu.";
  } else if (feature === "research-hook") {
    system +=
      " Akhiri jawaban dengan SATU blok JSON persis bentuk " +
      '{"hooks":[{"title":"...","description":"...","tags":["..."]}]} ' +
      "berisi hook-hook yang sama dengan daftarmu.";
  }
  return system;
}

function isTextJob(job: JobRow, nowMs: number): boolean {
  const params = job.params ?? {};
  if (params.provider !== "vpsmurah") return false;
  const feature = typeof params.feature === "string" ? params.feature : "";
  if (NON_TEXT_FEATURES.has(feature)) return false;
  if (params.storage_path) return false;
  const retryAfter = typeof params.worker_retry_after === "string"
    ? Date.parse(params.worker_retry_after)
    : NaN;
  if (!Number.isNaN(retryAfter) && retryAfter > nowMs) return false;
  return true;
}

// Draft agen dari card Trending (naskah/rencana Shorts) masuk menu
// Approval sebagai agent_approvals pending; dedupe per job lewat
// provider->>job_id supaya retry tidak membuat draft dobel.
async function saveApprovalDraft(
  job: JobRow,
  feature: string,
  resultText: string,
  providerMeta: Record<string, unknown>,
): Promise<string | null> {
  const db = svc();
  const { data: existing } = await db.from("agent_approvals")
    .select("id").eq("user_id", job.user_id)
    .eq("provider->>job_id", job.id).maybeSingle();
  if (existing?.id) return String(existing.id);
  const lines = resultText.trim().split(/\r?\n/);
  let title = "";
  let suggested: string | null = null;
  const bodyLines: string[] = [];
  for (const line of lines) {
    const tm = !title && bodyLines.length === 0
      ? line.match(/^\s*JUDUL\s*:\s*(.+?)\s*$/i)
      : null;
    if (tm) { title = tm[1].replace(/^["\u201c]|["\u201d]$/g, "").trim(); continue; }
    const um = !suggested && bodyLines.length === 0
      ? line.match(/^\s*USULAN[ _]JAM\s*:\s*(\d{1,2})[.:](\d{2})\s*(WIB)?\s*$/i)
      : null;
    if (um && Number(um[1]) <= 23 && Number(um[2]) <= 59) {
      const wibNow = new Date(Date.now() + 7 * 3600_000);
      let cand = Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(),
        wibNow.getUTCDate(), Number(um[1]), Number(um[2])) - 7 * 3600_000;
      if (cand <= Date.now()) cand += 86_400_000;
      suggested = new Date(cand).toISOString();
      continue;
    }
    bodyLines.push(line);
  }
  const fallback = feature === "research-shorts"
    ? "Rencana Shorts dari tren"
    : "Naskah dari tren";
  const { data, error } = await db.from("agent_approvals").insert({
    user_id: job.user_id,
    agent_id: null,
    agent_run_id: null,
    preset_key: feature,
    title: (title || fallback).slice(0, 300),
    body: bodyLines.join("\n").trim() || resultText.trim(),
    suggested_publish_at: suggested,
    status: "pending",
    provider: { ...providerMeta, job_id: job.id, feature, source: "trending-card" },
  }).select("id");
  if (error || !data?.length) return null;
  return String(data[0].id);
}

// Konsep thumbnail terbaik dari agen diteruskan ke job render
// thumbnail-generate (worker server) supaya jadi gambar nyata.
async function enqueueThumbnailRender(
  job: JobRow,
  hookText: string,
  title: string,
): Promise<string | null> {
  const { data, error } = await svc().from("ai_studio_jobs").insert({
    user_id: job.user_id,
    kind: "chat",
    prompt:
      `Render thumbnail 1280x720 orisinal untuk video berjudul "${title}" ` +
      `dengan teks hook besar "${hookText}". Latar gradien + teks hook, ` +
      "simpan ke Saved Thumbnails + Asset Library. Ini render lokal " +
      "worker server, bukan AI image generator; jangan mengarang skor CTR.",
    params: {
      feature: "thumbnail-generate",
      title,
      hook_text: hookText,
      source: "trending-card",
      parent_job_id: job.id,
      save_to: {
        table: "assets", type: "image", category: "thumbnails",
        storage_bucket: "assets", metadata_source: "thumbnail-generate",
      },
    },
    status: "pending",
  }).select("id");
  if (error || !data?.length) return null;
  return String(data[0].id);
}

async function processOneJob(
  candidate: JobRow,
): Promise<Record<string, unknown>> {
  const db = svc();
  // Klaim atomik pending -> in_progress.
  const { data: claimed } = await db.from("ai_studio_jobs")
    .update({
      status: "in_progress",
      started_at: new Date().toISOString(),
      error_message: null,
    })
    .eq("id", candidate.id)
    .eq("status", "pending")
    .select("id,kind,prompt,params,status,user_id");
  if (!claimed?.length) {
    return { job_id: candidate.id, ok: false, skip: "sudah diklaim pekerja lain" };
  }
  const job = claimed[0] as JobRow;
  const params = job.params ?? {};
  const feature = typeof params.feature === "string" ? params.feature : "";
  const { tier, chain, maxTokens } = routingFor(job);
  let prompt = job.prompt ?? "";
  const truncated = prompt.length > MAX_PROMPT_CHARS;
  if (truncated) {
    prompt = prompt.slice(0, MAX_PROMPT_CHARS) +
      "\n\n[Prompt dipotong worker agar hemat token.]";
  }
  const system = systemForFeature(feature);

  // Provider teks satu-satunya: VPS Murah DeepSeek -> Gemini.
  // AIport tidak dipakai untuk teks (saldo khusus video).
  let provider: { id: string; label: string; url: string; apiKey: string } | null =
    null;
  let models: string[] = [];
  const vpsKey = await storedKey("text_model_keys", "vpsmurah", job.user_id);
  if (!vpsKey) {
    await db.from("ai_studio_jobs")
      .update({
        status: "failed",
        error_message: NO_OWN_KEY_MESSAGE,
        params: { ...params, provider_error: NO_OWN_KEY_MESSAGE, blocked: "no_own_text_key" },
        started_at: null,
        completed_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .eq("status", "in_progress");
    return { job_id: job.id, ok: false, blocked: "no_own_text_key", message: NO_OWN_KEY_MESSAGE };
  }
  if (vpsKey) {
    provider = { id: "vpsmurah", label: "VPS Murah", url: VPS_CHAT_URL, apiKey: vpsKey };
    models = chain;
  }

  const attempts: Attempt[] = [];
  let resultText: string | null = null;
  let usage: Record<string, unknown> = {};
  let usedModel: string | null = null;
  if (provider) {
    for (const model of models) {
      const got = await callModel(provider, model, prompt, system, maxTokens);
      if (got.ok) {
        resultText = got.text;
        usage = got.usage;
        usedModel = model;
        attempts.push({ model, status: 200 });
        break;
      }
      attempts.push(got.attempt);
    }
  } else {
    attempts.push({
      model: chain[0] ?? "",
      status: null,
      error:
        NO_OWN_KEY_MESSAGE,
    });
  }

  if (!resultText || !provider || !usedModel) {
    const lastError = attempts.length
      ? attempts[attempts.length - 1].error ?? "Provider tidak menjawab."
      : "Provider tidak menjawab.";
    if (!(await isAdminUser(job.user_id))) {
      const message =
        `Job teks gagal dengan API key/saldomu sendiri (${lastError}) ` +
        "Periksa saldo dan API key VPS Murah milikmu di vpsmurah.co.id, " +
        "lalu coba lagi. Saldo pemilik CreatorOS tidak dipakai.";
      await db.from("ai_studio_jobs")
        .update({
          status: "failed",
          error_message: message,
          params: { ...params, provider_error: message, provider_attempts: attempts },
          started_at: null,
          completed_at: new Date().toISOString(),
        })
        .eq("id", job.id)
        .eq("status", "in_progress");
      return { job_id: job.id, ok: false, blocked: "own_key_provider_failed", attempts, message };
    }
    // Fallback jujur ke antrean Muse (khusus pemilik): job kembali pending, ditandai
    // agar Muse mengerjakannya sendiri; worker_retry_after mencegah
    // worker memutar provider tanpa henti (boleh coba lagi sesudahnya).
    const last = attempts.length
      ? attempts[attempts.length - 1].error ?? "Provider tidak menjawab."
      : "Provider tidak menjawab.";
    const newParams = {
      ...params,
      provider_fallback: "muse",
      provider_error: last,
      provider_attempts: attempts,
      worker_retry_after: new Date(Date.now() + RETRY_AFTER_MS).toISOString(),
    };
    await db.from("ai_studio_jobs")
      .update({ status: "pending", params: newParams, started_at: null })
      .eq("id", job.id)
      .eq("status", "in_progress");
    return {
      job_id: job.id,
      ok: false,
      fallback: "muse",
      attempts,
      message:
        `Provider teks gagal (${last}) Job dikembalikan ke antrean Muse; ` +
        "worker agen mencoba lagi paling cepat 10 menit lagi.",
    };
  }

  const result: Record<string, unknown> = {
    provider: {
      provider: provider.id,
      label: provider.label,
      model: usedModel,
      tier,
      usage,
      attempts,
      max_tokens: maxTokens,
      prompt_truncated: truncated,
    },
  };
  if (feature === "publishing-optimize") {
    const parsed = extractJson(resultText) ?? {};
    result.optimization = {
      title: String(parsed.title ?? "").slice(0, 100),
      description: String(parsed.description ?? ""),
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.map((t) => String(t)).filter((t) => t.trim()).slice(0, 15)
        : [],
      hashtags: Array.isArray(parsed.hashtags)
        ? parsed.hashtags.map((t) => String(t)).filter((t) => t.trim()).slice(0, 10)
        : [],
    };
  }
  if (feature === "video-editor-ai-suggest") {
    const parsed = extractJson(resultText) ?? {};
    const num = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    result.ai_edit_suggestion = {
      ringkasan: String(parsed.ringkasan ?? ""),
      urutan: Array.isArray(parsed.urutan)
        ? parsed.urutan.map(num).filter((n): n is number => n !== null).slice(0, 20)
        : [],
      trim_saran: Array.isArray(parsed.trim_saran)
        ? parsed.trim_saran.slice(0, 20).flatMap((t) => {
          if (!t || typeof t !== "object") return [];
          const rec = t as Record<string, unknown>;
          const klip = num(rec.klip), awal = num(rec.awal), akhir = num(rec.akhir);
          return klip === null || awal === null || akhir === null
            ? []
            : [{ klip, awal, akhir, alasan: String(rec.alasan ?? "") }];
        })
        : [],
      judul: Array.isArray(parsed.judul)
        ? parsed.judul.map((t) => String(t)).filter((t) => t.trim()).slice(0, 3)
        : [],
      hook: String(parsed.hook ?? ""),
      caption: String(parsed.caption ?? ""),
      teks_thumbnail: String(parsed.teks_thumbnail ?? ""),
    };
  }
  if (feature === "research-script" || feature === "research-shorts") {
    result.approval_id = await saveApprovalDraft(
      job, feature, resultText,
      result.provider as Record<string, unknown>,
    );
  }
  if (feature === "research-thumbnail") {
    const parsed = extractJson(resultText) ?? {};
    const concepts = Array.isArray(parsed.concepts) ? parsed.concepts : [];
    result.thumbnail_concepts = concepts;
    const hookText = String(parsed.best_hook_text ?? "").trim() ||
      String((concepts[0] as Record<string, unknown> | undefined)?.hook_text ?? "").trim();
    const title = String(parsed.best_title ?? "").trim() || "Video Pridev";
    if (hookText) {
      result.thumbnail_job_id = await enqueueThumbnailRender(job, hookText, title);
    }
  }
  if (feature === "research-ideas" || feature === "research-hook") {
    const parsed = extractJson(resultText) ?? {};
    const key = feature === "research-ideas" ? "ideas" : "hooks";
    const entries = Array.isArray(parsed[key]) ? parsed[key] as unknown[] : [];
    result[key] = entries;
    if (feature === "research-ideas") {
      result.saved_content_ids = await saveResearchIdeas(job, entries);
    }
  }

  await db.from("ai_studio_jobs")
    .update({
      status: "done",
      result_text: resultText,
      result,
      error_message: null,
      completed_at: new Date().toISOString(),
    })
    .eq("id", job.id)
    .eq("status", "in_progress");
  return {
    job_id: job.id,
    ok: true,
    provider: provider.id,
    model: usedModel,
    tier,
    usage,
    attempts,
  };
}

async function processTextJobs(limitRaw: unknown) {
  const limit = Math.min(5, Math.max(1, Math.trunc(Number(limitRaw)) || 3));
  const nowMs = Date.now();
  const { data, error } = await svc().from("ai_studio_jobs")
    .select("id,kind,prompt,params,status,user_id")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) throw new Error(`Gagal membaca antrean job: ${error.message}`);
  const candidates = ((data ?? []) as JobRow[])
    .filter((job) => isTextJob(job, nowMs))
    .slice(0, limit);
  const processed: Record<string, unknown>[] = [];
  for (const candidate of candidates) {
    processed.push(await processOneJob(candidate));
  }
  const detail = {
    source: "agent-worker/processTextJobs",
    checked_at: new Date().toISOString(),
    candidates: candidates.length,
    processed: processed.map((p) => ({
      job_id: p.job_id,
      ok: p.ok,
      provider: p.provider ?? null,
      fallback: p.fallback ?? null,
    })),
  };
  // Heartbeat worker agen server untuk kartu status di Pengaturan.
  await svc().from("agent_worker_status").upsert(
    { id: 1, last_seen_at: new Date().toISOString(), detail },
    { onConflict: "id" },
  );
  return { ok: true, limit, candidates: candidates.length, processed };
}

// --- Validasi API key teks (tanpa membakar kredit) ----------------------
// GET /models membuktikan key diterima provider dan katalog memuat
// DeepSeek/Gemini, tanpa biaya chat. Dipakai saat Rio menempel key di
// navtab dan tombol Tes koneksi, supaya key salah tempat/salah salin
// ketahuan saat itu juga, bukan saat job agen gagal.
async function testTextKey(
  apiKey: string,
): Promise<{ ok: boolean; message: string; models?: number }> {
  const attempt = async (ua: string) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(VPS_MODELS_URL, {
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": ua },
        signal: ctrl.signal,
      });
      return { status: res.status, text: await res.text() };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    let resp = await attempt(AGENT_UA);
    if (
      (resp.status === 403 || resp.status === 1010) &&
      /1010|cloudflare/i.test(resp.text)
    ) {
      resp = await attempt(CHROME_UA);
    }
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        message:
          "API key ditolak VPS Murah. Salin ulang API key teks dari dashboard VPS Murah, jangan key video AIport.",
      };
    }
    if (resp.status !== 200) {
      return {
        ok: false,
        message: `VPS Murah membalas HTTP ${resp.status} saat tes key.`,
      };
    }
    let ids: string[] = [];
    try {
      const body = JSON.parse(resp.text) as Record<string, unknown>;
      const data = Array.isArray(body.data) ? body.data : [];
      ids = data.map((m) =>
        String((m as Record<string, unknown>)?.id ?? "")
      ).filter(Boolean);
    } catch { /* katalog bukan JSON */ }
    const hasDeepseek = ids.includes("deepseek-v3");
    const hasGemini = ids.includes("gemini-35");
    return {
      ok: true,
      models: ids.length,
      message: hasDeepseek
        ? `Key diterima VPS Murah, katalog ${ids.length} model memuat DeepSeek${hasGemini ? " dan Gemini" : ""}. Agen server siap jalan sendiri.`
        : `Key diterima VPS Murah, katalog ${ids.length} model, tetapi deepseek-v3 tidak terlihat di katalog.`,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      message: `VPS Murah tidak bisa dihubungi untuk tes key (${msg.slice(0, 100)}).`,
    };
  }
}

// --- Status admin (tanpa API key) -------------------------------------

async function userStatus(user: { id: string; email: string; isAdmin: boolean }) {
  const db = svc();
  const { data: textRow } = await db.from("text_model_keys")
    .select("api_key_ciphertext, api_key_iv, updated_at, updated_by")
    .eq("provider", "vpsmurah").eq("user_id", user.id).maybeSingle();
  const { data: worker } = await db.from("agent_worker_status")
    .select("last_seen_at, detail").eq("id", 1).maybeSingle();
  const { data: pending } = await db.from("ai_studio_jobs")
    .select("id,kind,prompt,params,status,user_id")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(200);
  const pendingTextJobs = ((pending ?? []) as JobRow[])
    .filter((job) => job.user_id === user.id && isTextJob(job, Date.now())).length;
  return {
    textKeySaved: Boolean(textRow?.api_key_ciphertext && textRow?.api_key_iv),
    textKeyUpdatedAt: textRow?.updated_at ?? null,
    textKeyUpdatedBy: textRow?.updated_by ?? null,
    textRouting: TEXT_CHAIN,
    textProviderReady: Boolean(textRow?.api_key_ciphertext && textRow?.api_key_iv),
    workerLastSeen: worker?.last_seen_at ?? null,
    workerDetail: worker?.detail ?? null,
    pendingTextJobs,
    isAdmin: user.isAdmin,
    ownKeyRequired: true,
  };
}


// --- Monitoring channel Agen Analitik (Rio, 2026-12-23) ----------------
// Tahap 9 pipeline + Agen Analitik Channel terjadwal membaca angka
// NYATA dari sini, bukan Manual/Muse dan bukan karangan model:
// YouTube Data+Analytics API segar memakai token tersimpan pengguna
// (refresh server-side), Facebook Page insights bila Page terhubung.
// Instagram profil pribadi tidak punya koneksi API di CreatorOS, jadi
// dinyatakan jujur tidak tersedia. Hasil berupa teks snapshot bertanggal
// cek yang disuntikkan ke prompt agen teks (kunci per pengguna).

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}

function parseIsoDurationSeconds(d: string): number {
  const m = String(d || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

async function youtubeAccessToken(userId: string): Promise<string | null> {
  const db = svc();
  const { data: conn } = await db.from("youtube_connections")
    .select("access_token,refresh_token,token_expires_at")
    .eq("user_id", userId).maybeSingle();
  if (!conn?.refresh_token && !conn?.access_token) return null;
  const expired = !conn.token_expires_at ||
    new Date(conn.token_expires_at).getTime() < Date.now() + 60000;
  if (!expired && conn.access_token) return conn.access_token as string;
  if (!conn.refresh_token) return (conn.access_token as string) ?? null;
  const clientId = Deno.env.get("YOUTUBE_CLIENT_ID") ??
    Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
  const clientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET") ??
    Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
  if (!clientId || !clientSecret) return null;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: conn.refresh_token as string,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) return null;
  const tok = await res.json().catch(() => ({}));
  if (!tok.access_token) return null;
  await db.from("youtube_connections").update({
    access_token: tok.access_token,
    token_expires_at: new Date(Date.now() + (tok.expires_in ?? 3600) * 1000)
      .toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("user_id", userId);
  return tok.access_token as string;
}

async function ytJson(url: string, token: string) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

async function channelAnalyticsSnapshot(userId: string) {
  const checkedAt = new Date();
  const wib = checkedAt.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "full",
    timeStyle: "short",
  });
  const lines: string[] = [
    `SNAPSHOT MONITORING CHANNEL — dicek agen server ${wib} WIB. ` +
    "Angka di bawah ini data nyata dari API platform saat dicek; " +
    "pakai angka ini apa adanya, jangan mengarang angka lain.",
  ];
  const db = svc();

  // YouTube segar dari API.
  let ytOk = false;
  try {
    const token = await youtubeAccessToken(userId);
    if (token) {
      const ch = await ytJson(
        "https://www.googleapis.com/youtube/v3/channels" +
          "?part=snippet,statistics,contentDetails&mine=true",
        token,
      );
      const item = ch?.items?.[0];
      if (item) {
        ytOk = true;
        const st = item.statistics ?? {};
        lines.push(
          "",
          `YOUTUBE ${item.snippet?.title ?? ""} (${item.snippet?.customUrl ?? ""}): ` +
            `${Number(st.subscriberCount ?? 0).toLocaleString("id-ID")} subscriber, ` +
            `${Number(st.viewCount ?? 0).toLocaleString("id-ID")} total views, ` +
            `${Number(st.videoCount ?? 0)} video.`,
        );
        // Analytics 28 hari terakhir vs 28 hari sebelumnya.
        const metrics =
          "views,estimatedMinutesWatched,averageViewDuration," +
          "subscribersGained,subscribersLost,likes,comments,shares";
        const periods: Array<[string, string, string]> = [
          ["28 hari terakhir", isoDaysAgo(28), isoDaysAgo(1)],
          ["28 hari sebelumnya", isoDaysAgo(56), isoDaysAgo(29)],
        ];
        for (const [label, start, end] of periods) {
          const rep = await ytJson(
            "https://youtubeanalytics.googleapis.com/v2/reports" +
              `?ids=channel==MINE&startDate=${start}&endDate=${end}` +
              `&metrics=${metrics}`,
            token,
          );
          const row = rep?.rows?.[0];
          if (row) {
            const h = (rep.columnHeaders ?? []).map(
              (c: { name: string }) => c.name,
            );
            const v = (n: string) => Number(row[h.indexOf(n)] ?? 0);
            lines.push(
              `- ${label} (${start} s.d. ${end}): ${v("views")} views, ` +
                `${Math.round(v("estimatedMinutesWatched"))} menit ditonton ` +
                `(${(v("estimatedMinutesWatched") / 60).toFixed(1)} jam), ` +
                `rata-rata durasi tonton ${Math.round(v("averageViewDuration"))} detik, ` +
                `subscriber +${v("subscribersGained")}/-${v("subscribersLost")}, ` +
                `${v("likes")} likes, ${v("comments")} komentar, ${v("shares")} shares.`,
            );
          }
        }
        // Video terbaru: Shorts vs panjang.
        const uploads =
          item.contentDetails?.relatedPlaylists?.uploads as string | undefined;
        if (uploads) {
          const pl = await ytJson(
            "https://www.googleapis.com/youtube/v3/playlistItems" +
              `?part=contentDetails&playlistId=${uploads}&maxResults=50`,
            token,
          );
          const ids = (pl?.items ?? [])
            .map((i: { contentDetails?: { videoId?: string } }) =>
              i.contentDetails?.videoId
            )
            .filter(Boolean);
          if (ids.length) {
            const vids = await ytJson(
              "https://www.googleapis.com/youtube/v3/videos" +
                `?part=snippet,statistics,contentDetails&id=${ids.join(",")}`,
              token,
            );
            type V = {
              title: string;
              views: number;
              likes: number;
              secs: number;
              published: string;
            };
            const list: V[] = (vids?.items ?? []).map(
              (v: Record<string, any>) => ({
                title: String(v.snippet?.title ?? ""),
                views: Number(v.statistics?.viewCount ?? 0),
                likes: Number(v.statistics?.likeCount ?? 0),
                secs: parseIsoDurationSeconds(
                  v.contentDetails?.duration ?? "",
                ),
                published: String(v.snippet?.publishedAt ?? "").slice(0, 10),
              }),
            );
            const shorts = list.filter((v) => v.secs > 0 && v.secs <= 60);
            const longs = list.filter((v) => v.secs > 60);
            const sum = (a: V[]) => a.reduce((s, v) => s + v.views, 0);
            const median = (a: V[]) => {
              if (!a.length) return 0;
              const s = [...a].sort((x, y) => x.views - y.views);
              return s[Math.floor(s.length / 2)].views;
            };
            lines.push(
              `- Dari ${list.length} upload terakhir: Shorts (≤60 dtk) ` +
                `${shorts.length} video, total ${sum(shorts)} views, median ${median(shorts)}; ` +
                `video panjang ${longs.length} video, total ${sum(longs)} views, median ${median(longs)}.`,
            );
            const top = [...list].sort((a, b) => b.views - a.views).slice(0, 5);
            lines.push("- Video teratas (views):");
            for (const v of top) {
              lines.push(
                `  * "${v.title.slice(0, 90)}" — ${v.views} views, ${v.likes} likes, ` +
                  `${v.secs} dtk, tayang ${v.published}`,
              );
            }
            const recent = list.slice(0, 5);
            lines.push("- Upload paling baru:");
            for (const v of recent) {
              lines.push(
                `  * "${v.title.slice(0, 90)}" — ${v.views} views, ${v.secs} dtk, tayang ${v.published}`,
              );
            }
          }
        }
        lines.push(
          "Catatan: YouTube Analytics biasanya tertunda 2-3 hari; angka 28 hari bisa berubah.",
        );
      }
    }
  } catch (_e) {
    // jatuh ke data sinkronisasi di bawah
  }
  if (!ytOk) {
    const { data: chRow } = await db.from("youtube_channels")
      .select("title,subscriber_count,view_count,video_count,synced_at,updated_at")
      .eq("user_id", userId).maybeSingle();
    if (chRow) {
      lines.push(
        "",
        `YOUTUBE ${chRow.title}: ${chRow.subscriber_count} subscriber, ` +
          `${chRow.view_count} total views, ${chRow.video_count} video ` +
          `(dari sinkronisasi terakhir ${chRow.synced_at ?? chRow.updated_at ?? "-"}; ` +
          "API segar tidak terjangkau saat cek ini).",
      );
    } else {
      lines.push("", "YOUTUBE: belum terhubung di CreatorOS, tidak ada angka.");
    }
  }

  // Facebook Page insights bila Page terhubung (profil pribadi tidak
  // punya API insights di CreatorOS).
  try {
    const { data: fb } = await db.from("facebook_connections")
      .select("selected_page_id,selected_page_name,page_access_tokens,status")
      .eq("user_id", userId).maybeSingle();
    const pageId = fb?.selected_page_id as string | undefined;
    const tokens = (fb?.page_access_tokens ?? {}) as Record<string, string>;
    const pageToken = pageId ? tokens[pageId] : undefined;
    if (pageId && pageToken) {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${pageId}/insights` +
          "?metric=page_post_engagements,page_views_total,page_daily_follows_unique" +
          `&period=days_28&access_token=${encodeURIComponent(pageToken)}`,
      );
      const body = await res.json().catch(() => null);
      const pageRes = await fetch(
        `https://graph.facebook.com/v21.0/${pageId}` +
          `?fields=name,fan_count,followers_count&access_token=${encodeURIComponent(pageToken)}`,
      );
      const pageBody = await pageRes.json().catch(() => null);
      if (res.ok && Array.isArray(body?.data)) {
        lines.push("", `FACEBOOK PAGE BACKUP ${fb.selected_page_name ?? pageId} (bukan profil utama Antonius Prio):`);
        if (pageRes.ok && pageBody) {
          lines.push(
            `- ${pageBody.fan_count ?? "-"} fans, ${pageBody.followers_count ?? "-"} followers.`,
          );
        }
        if (body.data.length) {
          for (const m of body.data) {
            const vals = (m.values ?? []).map(
              (v: { value?: unknown }) => Number(v.value ?? 0),
            );
            lines.push(
              `- ${m.name} (28 hari): total ${vals.reduce((a: number, b: number) => a + b, 0)}`,
            );
          }
        } else {
          lines.push(
            "- Insights 28 hari kosong (Page backup ini belum ada postingan/aktivitas terukur).",
          );
        }
        lines.push(
          "Profil pribadi Antonius Prio tidak punya API insights di CreatorOS.",
        );
      } else {
        const gErr = body?.error ?? pageBody?.error;
        lines.push(
          "",
          `FACEBOOK: Page backup ${fb.selected_page_name ?? pageId} terhubung, ` +
            "tetapi insights tidak terbaca saat cek ini" +
            (gErr ? ` (Graph API: ${gErr.message ?? gErr.code ?? "error"})` : "") +
            ". Page insights butuh izin read_insights + pages_read_engagement " +
            "yang disetujui di app Meta CreatorOS Rio lalu hubungkan ulang Facebook. " +
            "Profil pribadi Antonius Prio tidak punya API insights di CreatorOS.",
        );
      }
    } else {
      lines.push(
        "",
        "FACEBOOK: belum ada Page terhubung untuk insights; profil pribadi " +
          "Antonius Prio tidak punya API insights di CreatorOS, jadi tidak ada angka Facebook.",
      );
    }
  } catch (_e) {
    lines.push("", "FACEBOOK: insights tidak terbaca saat cek ini.");
  }


  // TikTok (Rio, 2026-12-28): scope posting (user.info.basic,
  // video.upload, video.publish) tidak memberi angka analitik.
  // Follower/likes/video count butuh user.info.stats dan daftar
  // video + views per video butuh video.list (produk Display API,
  // harus ditambah + lulus review di app TikTok lalu hubungkan
  // ulang tombol "Hubungkan + Analitik"). Tanpa scope itu snapshot
  // jujur menyatakan belum terkonfigurasi; angka tidak dikarang.
  // Riwayat upload CreatorOS sendiri selalu bisa dilaporkan.
  try {
    const { data: tt } = await db.from("tiktok_connections")
      .select("display_name,scopes,app_mode,status,access_token_enc,refresh_token_enc,token_expires_at")
      .eq("user_id", userId).maybeSingle();
    const { data: ttUploads } = await db.from("tiktok_uploads")
      .select("mode,status,created_at")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(20);
    const upLine = (ttUploads?.length)
      ? `- Riwayat kirim dari CreatorOS: ${ttUploads.length} upload terakhir ` +
        `(${ttUploads.filter((u: any) => u.mode === "draft").length} draft inbox, ` +
        `${ttUploads.filter((u: any) => u.mode === "direct").length} direct post, ` +
        `${ttUploads.filter((u: any) => u.status === "FAILED").length} gagal; ` +
        `terbaru ${String(ttUploads[0].created_at).slice(0, 10)} status ${ttUploads[0].status}).`
      : "- Belum ada riwayat kirim TikTok dari CreatorOS.";
    if (!tt) {
      lines.push("", "TIKTOK: belum terhubung di CreatorOS, tidak ada angka.", upLine);
    } else {
      const scopes = String(tt.scopes || "");
      const hasStats = scopes.includes("user.info.stats");
      const hasList = scopes.includes("video.list");
      lines.push(
        "",
        `TIKTOK ${tt.display_name ?? ""} (mode ${tt.app_mode ?? "-"}, izin: ${scopes || "-"}):`,
        upLine,
      );
      if (!hasStats && !hasList) {
        lines.push(
          "- Analitik TikTok BELUM terkonfigurasi: izin sekarang hanya posting, " +
            "tidak ada angka follower/views dari API. Tambahkan produk Display API + " +
            "scope user.info.stats dan video.list di app TikTok for Developers, " +
            "submit review, lalu hubungkan ulang lewat tombol Hubungkan + Analitik " +
            "di Pusat Integrasi > TikTok. Jangan mengarang angka TikTok.",
        );
      } else {
        // Token segar (refresh server-side bila kedaluwarsa).
        let accessToken: string | null = null;
        const exp = tt.token_expires_at ? new Date(tt.token_expires_at).getTime() : 0;
        if (tt.access_token_enc && exp > Date.now() + 60000) {
          accessToken = await decryptKey(tt.access_token_enc.ciphertext, tt.access_token_enc.iv);
        } else if (tt.refresh_token_enc) {
          const { data: cred } = await db.from("tiktok_app_credentials")
            .select("client_key,client_secret_enc").eq("id", 1).maybeSingle();
          if (cred?.client_key && cred?.client_secret_enc) {
            const secret = await decryptKey(cred.client_secret_enc.ciphertext, cred.client_secret_enc.iv);
            const refresh = await decryptKey(tt.refresh_token_enc.ciphertext, tt.refresh_token_enc.iv);
            const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({
                client_key: cred.client_key, client_secret: secret,
                grant_type: "refresh_token", refresh_token: refresh,
              }),
            });
            const tok = await res.json().catch(() => ({}));
            if (tok?.access_token) {
              accessToken = String(tok.access_token);
              await db.from("tiktok_connections").update({
                access_token_enc: await encryptKey(accessToken),
                refresh_token_enc: tok.refresh_token
                  ? await encryptKey(String(tok.refresh_token)) : tt.refresh_token_enc,
                scopes: tok.scope ?? tt.scopes,
                token_expires_at: tok.expires_in
                  ? new Date(Date.now() + Number(tok.expires_in) * 1000).toISOString() : null,
                updated_at: new Date().toISOString(),
              }).eq("user_id", userId);
            }
          }
        }
        if (!accessToken) {
          lines.push("- Token TikTok tidak bisa diperbarui saat cek ini; hubungkan ulang di Pusat Integrasi > TikTok.");
        } else {
          const ttApi = async (path: string, body?: unknown) => {
            const res = await fetch(`https://open.tiktokapis.com/v2${path}`, {
              method: body ? "POST" : "GET",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json; charset=UTF-8",
              },
              body: body ? JSON.stringify(body) : undefined,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || (data?.error?.code && data.error.code !== "ok")) return null;
            return data?.data ?? null;
          };
          if (hasStats) {
            const info = await ttApi(
              "/user/info/?fields=open_id,display_name,follower_count,following_count,likes_count,video_count",
            );
            const u = info?.user;
            lines.push(u
              ? `- ${Number(u.follower_count ?? 0).toLocaleString("id-ID")} follower, ` +
                `${Number(u.following_count ?? 0).toLocaleString("id-ID")} following, ` +
                `${Number(u.likes_count ?? 0).toLocaleString("id-ID")} total likes, ` +
                `${Number(u.video_count ?? 0)} video publik.`
              : "- Statistik akun TikTok tidak terbaca saat cek ini (user.info.stats).");
          }
          if (hasList) {
            const list = await ttApi(
              "/video/list/?fields=id,title,view_count,like_count,comment_count,share_count,duration,create_time",
              { max_count: 20 },
            );
            const vids: any[] = list?.videos ?? [];
            if (vids.length) {
              const sum = (k: string) => vids.reduce((a, v) => a + Number(v[k] ?? 0), 0);
              lines.push(
                `- ${vids.length} video publik terakhir: total ${sum("view_count").toLocaleString("id-ID")} views, ` +
                  `${sum("like_count").toLocaleString("id-ID")} likes, ${sum("comment_count")} komentar, ${sum("share_count")} share.`,
                "- Video TikTok teratas (views):",
              );
              for (const v of [...vids].sort((a, b) => Number(b.view_count ?? 0) - Number(a.view_count ?? 0)).slice(0, 5)) {
                lines.push(
                  `  * "${String(v.title ?? "").slice(0, 90)}" — ${Number(v.view_count ?? 0).toLocaleString("id-ID")} views, ` +
                    `${Number(v.like_count ?? 0)} likes, ${Number(v.comment_count ?? 0)} komentar, ${Number(v.share_count ?? 0)} share, ` +
                    `${Number(v.duration ?? 0)} dtk, tayang ${v.create_time ? new Date(Number(v.create_time) * 1000).toISOString().slice(0, 10) : "-"}`,
                );
              }
            } else {
              lines.push("- Daftar video TikTok kosong/tidak terbaca saat cek ini (video.list).");
            }
          }
          if (!hasStats || !hasList) {
            lines.push(
              `- Scope analitik belum lengkap (user.info.stats: ${hasStats ? "ada" : "belum"}, video.list: ${hasList ? "ada" : "belum"}).`,
            );
          }
        }
      }
    }
  } catch (_e) {
    lines.push("", "TIKTOK: analitik tidak terbaca saat cek ini.");
  }

  lines.push(
    "",
    "INSTAGRAM @pfri14: tidak ada koneksi API Instagram di CreatorOS, " +
      "jadi tidak ada angka Instagram pada snapshot ini. Jangan mengarangnya.",
  );
  return {
    ok: true,
    checkedAt: checkedAt.toISOString(),
    snapshot: lines.join("\n"),
  };
}


// --- Handler ----------------------------------------------------------

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, { error: "Metode tidak didukung." }, 405);
  }
  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(req, { error: "Permintaan tidak valid." }, 400);
  }
  const action = String(payload.action ?? "status");

  try {
    if (action === "channelAnalytics") {
      // Worker server (service role) menyebut userId pemilik; pengguna
      // login hanya boleh snapshot akunnya sendiri.
      let userId = "";
      if (await isServiceRole(req)) {
        userId = String(payload.userId ?? "");
      } else {
        const user = await requireUser(req);
        if ("error" in user) return json(req, { error: user.error }, user.status);
        userId = user.id;
      }
      if (!userId) return json(req, { error: "userId wajib." }, 400);
      return json(req, await channelAnalyticsSnapshot(userId));
    }

    if (action === "processTextJobs") {
      if (!(await isServiceRole(req))) {
        return json(req, {
          error: "Aksi worker hanya untuk service role CreatorOS.",
        }, 403);
      }
      return json(req, await processTextJobs(payload.limit));
    }

    if (
      action === "status" || action === "saveTextKey" ||
      action === "deleteTextKey" || action === "testTextKey"
    ) {
      const user = await requireUser(req);
      if ("error" in user) return json(req, { error: user.error }, user.status);

      let keyTest: { ok: boolean; message: string; models?: number } | null =
        null;
      if (action === "testTextKey") {
        const stored = await storedKey("text_model_keys", "vpsmurah", user.id);
        if (!stored) {
          return json(req, {
            error:
              NO_OWN_KEY_MESSAGE,
          }, 400);
        }
        keyTest = await testTextKey(stored);
      }
      if (action === "saveTextKey") {
        const apiKey = typeof payload.apiKey === "string"
          ? payload.apiKey.trim()
          : "";
        if (!apiKey || apiKey.length < 8 || /\s/.test(apiKey)) {
          return json(req, {
            error:
              "API key terlihat tidak valid. Salin utuh dari dashboard VPS Murah.",
          }, 400);
        }
        // Validasi dulu sebelum menyimpan: key yang ditolak provider
        // tidak disimpan, supaya status tidak pernah "tersimpan" padahal
        // tidak bisa dipakai agen.
        keyTest = await testTextKey(apiKey);
        if (!keyTest.ok) {
          return json(req, { error: keyTest.message }, 400);
        }
        const enc = await encryptKey(apiKey);
        const { error } = await svc().from("text_model_keys").upsert(
          {
            user_id: user.id,
            provider: "vpsmurah",
            api_key_ciphertext: enc.ciphertext,
            api_key_iv: enc.iv,
            updated_at: new Date().toISOString(),
            updated_by: user.email,
          },
          { onConflict: "user_id,provider" },
        );
        if (error) throw new Error(`Gagal menyimpan: ${error.message}`);
      }
      if (action === "deleteTextKey") {
        const { error } = await svc().from("text_model_keys")
          .delete().eq("provider", "vpsmurah").eq("user_id", user.id);
        if (error) throw new Error(`Gagal menghapus: ${error.message}`);
      }
      const status = await userStatus(user);
      return json(req, { ok: true, ...status, status, keyTest });
    }

    return json(req, { error: "Aksi tidak dikenal." }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(req, { error: msg.slice(0, 300) }, 500);
  }
});
