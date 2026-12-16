import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

import { getCorsHeaders } from "../_shared/cors.ts";

// Automation webhook delivery (personal executor).
//
// The browser executor (lib/automation-executor.ts) cannot POST to arbitrary
// webhook endpoints reliably (CORS) and must never read webhooks.secret
// (write-only column, migration 20261216100000). This function does the
// delivery server-side for the verified caller:
// - body { webhook_id }  -> look up the caller's own webhook row with the
//   service role, POST to its URL, sign with its secret when present
//   (X-CreatorOS-Signature: sha256=<hmac hex>), and update its
//   last_triggered_at/last_status/last_response_code/delivery/failure
//   counters here (the caller must not count it again).
// - body { url }         -> POST to that URL unsigned (http_request node /
//   ad-hoc target). No counters to update.
// Either way the response is the honest delivery result:
// { ok, status_code, response_excerpt, error, via: "edge-function" }.
// A non-2xx answer from the target is a delivery failure (ok:false), not a
// function error; only auth/validation problems use HTTP error statuses.
//
// SSRF guard: http/https only, no credentials in URL, ports 80/443/8080/8443,
// localhost/*.local/*.internal and private IP literals rejected, and the
// hostname is resolved first — any private A/AAAA answer rejects the
// delivery. Redirects are not followed (3xx is recorded as-is). Keep these
// rules in sync with validateWebhookUrl/isPrivateIp in
// lib/automation-engine.mjs (the worker enforces the same checks).

const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);
const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const MAX_PAYLOAD_BYTES = 64 * 1024;
const TIMEOUT_MS = 10_000;

function isPrivateIp(ip: string): boolean {
  const value = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (value.includes(":")) {
    if (value === "::1" || value === "::") return true;
    if (/^fe[89ab]/.test(value)) return true; // fe80::/10
    if (value.startsWith("fc") || value.startsWith("fd")) return true; // fc00::/7
    if (value.startsWith("::ffff:")) return isPrivateIp(value.slice("::ffff:".length));
    return false;
  }
  const parts = value.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p) || Number(p) > 255)) return true;
  const [a, b] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function validateUrl(rawUrl: string): { url: URL } | { error: string } {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { error: "URL webhook tidak valid. Isi URL lengkap diawali https:// (atau http://)." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { error: `Protokol "${url.protocol}" tidak diizinkan untuk webhook; pakai http/https.` };
  }
  if (url.username || url.password) {
    return { error: "URL webhook tidak boleh memuat username/password." };
  }
  const hostname = url.hostname.toLowerCase();
  if (!hostname || hostname === "localhost" || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    return { error: "URL webhook menunjuk host lokal/internal dan ditolak (perlindungan SSRF)." };
  }
  const isIpLiteral = /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(":");
  if (isIpLiteral && isPrivateIp(hostname)) {
    return { error: "URL webhook menunjuk alamat IP privat/lokal dan ditolak (perlindungan SSRF)." };
  }
  if (!ALLOWED_PORTS.has(url.port)) {
    return { error: `Port ${url.port} tidak diizinkan untuk webhook executor (izinkan 80/443/8080/8443).` };
  }
  return { url };
}

async function assertPublicHost(hostname: string): Promise<string | null> {
  const isIpLiteral = /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(":");
  if (isIpLiteral) return null; // already checked in validateUrl
  let answers: string[] = [];
  try {
    const [a, aaaa] = await Promise.allSettled([
      Deno.resolveDns(hostname, "A"),
      Deno.resolveDns(hostname, "AAAA"),
    ]);
    if (a.status === "fulfilled") answers = answers.concat(a.value);
    if (aaaa.status === "fulfilled") answers = answers.concat(aaaa.value);
  } catch {
    // Fall through: no answers means delivery cannot be verified as public.
  }
  if (answers.length === 0) {
    return `Host "${hostname}" tidak bisa di-resolve DNS; pengiriman dibatalkan.`;
  }
  if (answers.some((ip) => isPrivateIp(ip))) {
    return `Host "${hostname}" me-resolve ke alamat privat dan ditolak (perlindungan SSRF).`;
  }
  return null;
}

async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Verifikasi JWT user dari Authorization header. userId HANYA diambil dari
// token yang terverifikasi auth server (auth.getUser), tidak pernah dari body
// request. Anon key bukan JWT user, jadi ditolak -> pemanggil balas 401.
async function requireUserId(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;
  const userClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    },
  );
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

function jsonResponse(req: Request, status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, 405, { error: "Method not allowed" });
  }

  try {
    const userId = await requireUserId(req);
    if (!userId) return jsonResponse(req, 401, { error: "Unauthorized" });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse(req, 400, { error: "Body JSON wajib diisi." });
    }
    const webhookId = typeof body.webhook_id === "string" ? body.webhook_id : null;
    const rawUrl = typeof body.url === "string" ? body.url : null;
    const event = typeof body.event === "string" && body.event ? body.event : "automation.webhook";
    const method = typeof body.method === "string" ? body.method.toUpperCase() : "POST";
    if (!ALLOWED_METHODS.has(method)) {
      return jsonResponse(req, 400, { error: `Method "${method}" tidak didukung (GET/POST/PUT/PATCH/DELETE).` });
    }
    if (!webhookId && !rawUrl) {
      return jsonResponse(req, 400, { error: "Isi webhook_id atau url tujuan." });
    }

    const payloadText = method === "GET" ? null : JSON.stringify(body.payload ?? { event });
    if (payloadText && new TextEncoder().encode(payloadText).length > MAX_PAYLOAD_BYTES) {
      return jsonResponse(req, 400, { error: "Payload webhook melebihi 64 KB." });
    }

    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } },
    );

    let targetUrl = rawUrl;
    let secret: string | null = null;
    let webhookRow: {
      id: string;
      is_active: boolean;
      delivery_count: number;
      failure_count: number;
    } | null = null;

    if (webhookId) {
      const { data, error } = await serviceClient
        .from("webhooks")
        .select("id, url, secret, is_active, delivery_count, failure_count")
        .eq("id", webhookId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) return jsonResponse(req, 500, { error: `Gagal membaca webhook: ${error.message}` });
      if (!data) return jsonResponse(req, 404, { error: "Webhook tidak ditemukan untuk akun ini." });
      if (!data.is_active) {
        return jsonResponse(req, 400, { error: "Webhook nonaktif; aktifkan dulu sebelum mengirim." });
      }
      webhookRow = data;
      targetUrl = data.url;
      secret = typeof data.secret === "string" && data.secret ? data.secret : null;
    }

    const validated = validateUrl(targetUrl ?? "");
    if ("error" in validated) return jsonResponse(req, 400, { error: validated.error });
    const dnsError = await assertPublicHost(validated.url.hostname.toLowerCase());
    if (dnsError) return jsonResponse(req, 400, { error: dnsError });

    const deliveryId = crypto.randomUUID();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-CreatorOS-Event": event,
      "X-CreatorOS-Delivery": deliveryId,
      "User-Agent": "CreatorOS-Automation/1.0",
    };
    if (secret && payloadText) {
      headers["X-CreatorOS-Signature"] = `sha256=${await hmacHex(secret, payloadText)}`;
    }

    const attemptedAt = new Date().toISOString();
    let statusCode: number | null = null;
    let responseExcerpt: string | null = null;
    let deliveryError: string | null = null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(validated.url.toString(), {
          method,
          headers,
          body: payloadText ?? undefined,
          redirect: "manual",
          signal: controller.signal,
        });
        statusCode = res.status;
        const text = await res.text().catch(() => "");
        responseExcerpt = text ? text.slice(0, 2000) : null;
        if (res.status < 200 || res.status >= 300) {
          deliveryError = `Endpoint membalas HTTP ${res.status}.`;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      deliveryError =
        e instanceof Error && e.name === "AbortError"
          ? `Timeout ${TIMEOUT_MS / 1000} detik — endpoint tidak membalas.`
          : `Request gagal: ${e instanceof Error ? e.message : "kesalahan jaringan"}`;
    }
    const ok = deliveryError === null;

    // Counters for stored webhooks are updated here, exactly once per call.
    if (webhookRow) {
      const { error: updateError } = await serviceClient
        .from("webhooks")
        .update({
          last_triggered_at: attemptedAt,
          last_status: ok ? "success" : "failed",
          last_response_code: statusCode,
          delivery_count: (webhookRow.delivery_count ?? 0) + 1,
          failure_count: (webhookRow.failure_count ?? 0) + (ok ? 0 : 1),
          updated_at: attemptedAt,
        })
        .eq("id", webhookRow.id)
        .eq("user_id", userId);
      if (updateError) {
        return jsonResponse(req, 200, {
          ok,
          status_code: statusCode,
          response_excerpt: responseExcerpt,
          error: deliveryError,
          via: "edge-function",
          delivery_id: deliveryId,
          counters_updated: false,
          counters_error: updateError.message,
        });
      }
    }

    return jsonResponse(req, 200, {
      ok,
      status_code: statusCode,
      response_excerpt: responseExcerpt,
      error: deliveryError,
      via: "edge-function",
      delivery_id: deliveryId,
      counters_updated: Boolean(webhookRow),
      signed: Boolean(secret && payloadText),
    });
  } catch (e) {
    return jsonResponse(req, 500, {
      error: e instanceof Error ? e.message : "Kesalahan tak terduga di automation-webhook.",
    });
  }
});
