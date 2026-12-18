import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";

// Pengaturan > Model AI > Model Video AI: API key provider video
// (AIport QRIS / fal.ai / Runway / Google Veo) untuk gaya Vegetable World.
//
// Keamanan (pola email-settings):
// - Hanya admin allowlist landing_editors yang boleh baca/ubah.
// - API key disimpan terenkripsi AES-GCM di tabel video_model_keys
//   (service_role only). Kunci enkripsi secret Edge Function
//   EMAIL_SETTINGS_ENCRYPTION_KEY (base64, 32 byte), dipakai bersama.
// - API key tidak pernah dikembalikan ke browser; hanya status
//   tersimpan/tidak + model terpilih per provider.
// - Registry model/provider harus sama dengan lib/video-models.mjs.

const PROVIDERS: Record<string, string[]> = {
  "aiport": ["aiport-minimax-h3-enhanced", "aiport-seedance-2-0-fast"],
  "fal": ["fal-seedance-2-5", "fal-kling-4-0", "fal-veo-3-1-fast"],
  "runway": ["runway-gen-4-5"],
  "google-veo": ["google-veo-3-1"],
};
const DEFAULT_MODEL = "fal-kling-4-0";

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

async function requireAdmin(
  req: Request,
): Promise<{ email: string } | { error: string; status: number }> {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) {
    return { error: "Sesi login tidak ada. Masuk lagi dulu.", status: 401 };
  }
  const token = h.slice(7).trim();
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
  if (!admin) {
    return {
      error:
        "Akun ini bukan admin CreatorOS, jadi pengaturan model video tidak bisa dibuka.",
      status: 403,
    };
  }
  return { email };
}

// --- Enkripsi API key (AES-GCM, pola email-settings) ------------------

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function encryptionKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("EMAIL_SETTINGS_ENCRYPTION_KEY") ?? "";
  if (!raw) {
    throw new Error(
      "Kunci enkripsi server belum terpasang, jadi API key belum bisa disimpan dengan aman.",
    );
  }
  const bin = atob(raw.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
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

function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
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

// --- AIport: tes koneksi + generate klip tes (key tetap server-side) --

const AIPORT_BASE = "https://aiport.id";

async function aiportKey(): Promise<string | null> {
  const { data } = await svc().from("video_model_keys")
    .select("api_key_ciphertext, api_key_iv")
    .eq("provider", "aiport").maybeSingle();
  if (!data?.api_key_ciphertext || !data?.api_key_iv) return null;
  return await decryptKey(data.api_key_ciphertext, data.api_key_iv);
}

async function aiportCall(
  apiKey: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${AIPORT_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch { /* respons bukan JSON */ }
  return { status: res.status, data };
}

// --- Batas keras bulanan video AI berbayar (Rp30.000, keputusan Rio) --

const DEFAULT_MONTHLY_LIMIT_IDR = 30000;
// Perkiraan harga rupiah/detik model AIport (registry lib/video-models.mjs).
const PRICE_PER_SECOND_IDR: Record<string, number> = {
  "aiport-minimax-h3-enhanced": 950,
  "aiport-seedance-2-0-fast": 3230,
};

function monthStartIso(now = new Date()): string {
  // Bulan berjalan menurut WIB (UTC+7).
  const wib = new Date(now.getTime() + 7 * 3600 * 1000);
  const startWib = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), 1);
  return new Date(startWib - 7 * 3600 * 1000).toISOString();
}

async function budgetStatus() {
  const { data: settings } = await svc().from("video_ai_budget_settings")
    .select("monthly_limit_idr").eq("id", 1).maybeSingle();
  const monthlyLimitIdr = settings?.monthly_limit_idr ??
    DEFAULT_MONTHLY_LIMIT_IDR;
  const { data: usage, error } = await svc().from("video_ai_usage")
    .select("cost_idr").gte("created_at", monthStartIso());
  if (error) throw new Error(`Gagal membaca pemakaian video AI: ${error.message}`);
  const usedIdr = (usage ?? []).reduce(
    (sum: number, r: { cost_idr: number }) => sum + (r.cost_idr ?? 0),
    0,
  );
  return {
    monthlyLimitIdr,
    usedIdr,
    remainingIdr: Math.max(0, monthlyLimitIdr - usedIdr),
  };
}

function budgetExceededMessage(estimatedIdr: number, remainingIdr: number, limitIdr: number) {
  const rp = (n: number) => "Rp" + n.toLocaleString("id-ID");
  return `Batas video AI berbayar bulan ini ${rp(limitIdr)}, sisa ${rp(remainingIdr)}, ` +
    `sedangkan perkiraan biaya generate ini ${rp(estimatedIdr)}. Generate dihentikan ` +
    `agar tidak melewati batas; pakai animasi 2D bergerak gratis, atau naikkan ` +
    `batasnya di Pengaturan > Model AI.`;
}

// --- Status publik (tanpa API key) ------------------------------------

interface KeyRow {
  provider: string;
  api_key_ciphertext: string | null;
  api_key_iv: string | null;
  selected_model: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

async function publicStatus() {
  const { data, error } = await svc().from("video_model_keys")
    .select("provider, api_key_ciphertext, api_key_iv, selected_model, updated_at, updated_by");
  if (error) throw new Error(`Gagal membaca status model video: ${error.message}`);
  const rows = (data ?? []) as KeyRow[];
  const providers = Object.keys(PROVIDERS).map((provider) => {
    const row = rows.find((r) => r.provider === provider);
    const keySaved = Boolean(row?.api_key_ciphertext && row?.api_key_iv);
    return {
      provider,
      keySaved,
      connected: keySaved,
      selectedModel: row?.selected_model ?? null,
      updatedAt: row?.updated_at ?? null,
      updatedBy: row?.updated_by ?? null,
    };
  });
  const connected = providers.find((p) => p.connected);
  return {
    budget: await budgetStatus(),
    providers,
    anyConnected: Boolean(connected),
    // Model yang dipakai Agen Produksi: pilihan provider terhubung,
    // atau bawaan registry bila belum ada yang terhubung.
    activeModel: connected?.selectedModel ??
      (connected ? PROVIDERS[connected.provider][0] : DEFAULT_MODEL),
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
  const admin = await requireAdmin(req);
  if ("error" in admin) return json(req, { error: admin.error }, admin.status);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(req, { error: "Permintaan tidak valid." }, 400);
  }
  const action = String(payload.action ?? "status");

  try {
    if (action === "status") {
      return json(req, { status: await publicStatus() });
    }

    if (action === "save-budget") {
      const limit = Math.round(Number(payload.monthlyLimitIdr));
      if (!Number.isFinite(limit) || limit < 0 || limit > 100000000) {
        return json(req, { error: "Batas bulanan tidak valid." }, 400);
      }
      const { error } = await svc().from("video_ai_budget_settings").upsert(
        {
          id: 1,
          monthly_limit_idr: limit,
          updated_at: new Date().toISOString(),
          updated_by: admin.email,
        },
        { onConflict: "id" },
      );
      if (error) throw new Error(`Gagal menyimpan batas: ${error.message}`);
      return json(req, { status: await publicStatus() });
    }

    if (action === "check-budget") {
      const estimatedIdr = Math.max(0, Math.round(Number(payload.estimatedCostIdr) || 0));
      const budget = await budgetStatus();
      const allowed = estimatedIdr <= budget.remainingIdr;
      return json(req, {
        allowed,
        estimatedIdr,
        budget,
        message: allowed
          ? null
          : budgetExceededMessage(estimatedIdr, budget.remainingIdr, budget.monthlyLimitIdr),
      });
    }

    if (action === "test-connection" || action === "generate-test" || action === "job-status") {
      const apiKey = await aiportKey();
      if (!apiKey) {
        return json(req, {
          error: "API key AIport belum tersimpan. Tempel dulu di Pengaturan > Model AI.",
        }, 400);
      }
      if (action === "test-connection") {
        const bal = await aiportCall(apiKey, "GET", "/v1/balance");
        const models = await aiportCall(apiKey, "GET", "/v1/models?modality=video");
        const list = Array.isArray(models.data.data) ? models.data.data : [];
        const videoModels = list.map((m: Record<string, unknown>) => ({
          id: m.id,
          name: m.display_name ?? m.id,
          pricing: m.pricing ?? null,
        }));
        return json(req, {
          ok: bal.status === 200,
          balanceStatus: bal.status,
          balance: bal.data.balance ?? null,
          currency: bal.data.currency ?? "IDR",
          balanceError: bal.status === 200 ? null : bal.data,
          modelsStatus: models.status,
          videoModels,
        });
      }
      if (action === "generate-test") {
        // Gerbang batas keras: perkiraan biaya tidak boleh melewati sisa.
        const estimatedIdr = 5 * PRICE_PER_SECOND_IDR["aiport-minimax-h3-enhanced"];
        const budget = await budgetStatus();
        if (estimatedIdr > budget.remainingIdr) {
          return json(req, {
            ok: false,
            budgetExceeded: true,
            estimatedIdr,
            budget,
            error: budgetExceededMessage(
              estimatedIdr,
              budget.remainingIdr,
              budget.monthlyLimitIdr,
            ),
          }, 402);
        }
        const prompt = String(payload.prompt ?? "").slice(0, 2000) ||
          "Cute 3D animated vegetable garden in the morning, a cheerful broccoli character jumps out from behind plants and a lively carrot character runs toward it, both moving naturally with expressive faces, waving arms, colorful fantasy garden, cinematic camera, no dialogue, no speech, cheerful instrumental music and gentle nature sounds only.";
        const gen = await aiportCall(apiKey, "POST", "/v1/video/generate", {
          model: "minimax-h3-enhanced",
          prompt,
          resolution: "720p",
          duration: 5,
          ratio: "16:9",
        });
        const ok = gen.status === 200 || gen.status === 202;
        if (ok) {
          await svc().from("video_ai_usage").insert({
            provider: "aiport",
            model: "aiport-minimax-h3-enhanced",
            seconds: 5,
            cost_idr: estimatedIdr,
            note: "Klip tes Vegetable World 5 detik via AIport",
          });
        }
        return json(req, {
          ok,
          httpStatus: gen.status,
          job: gen.data,
          estimatedIdr,
          budget: await budgetStatus(),
        });
      }
      const jobId = String(payload.jobId ?? "").trim();
      if (!jobId) return json(req, { error: "jobId wajib diisi." }, 400);
      const job = await aiportCall(apiKey, "GET", `/v1/jobs/${encodeURIComponent(jobId)}`);
      return json(req, { ok: job.status === 200, httpStatus: job.status, job: job.data });
    }

    if (action === "save" || action === "delete") {
      const provider = String(payload.provider ?? "").trim();
      if (!PROVIDERS[provider]) {
        return json(req, { error: "Provider video tidak dikenal." }, 400);
      }
      if (action === "delete") {
        const { error } = await svc().from("video_model_keys")
          .delete().eq("provider", provider);
        if (error) throw new Error(`Gagal menghapus: ${error.message}`);
        return json(req, { status: await publicStatus() });
      }
      const model = String(payload.model ?? "").trim();
      if (model && !PROVIDERS[provider].includes(model)) {
        return json(req, {
          error: "Model itu bukan milik provider yang dipilih.",
        }, 400);
      }
      const apiKey = typeof payload.apiKey === "string"
        ? payload.apiKey.trim()
        : "";
      if (apiKey && (apiKey.length < 8 || /\s/.test(apiKey))) {
        return json(req, {
          error: "API key terlihat tidak valid. Salin utuh dari dashboard provider.",
        }, 400);
      }
      const { data: existing } = await svc().from("video_model_keys")
        .select("provider, api_key_ciphertext, api_key_iv")
        .eq("provider", provider).maybeSingle();
      if (!apiKey && !existing?.api_key_ciphertext) {
        return json(req, {
          error: "Isi API key dulu, baru simpan. Key tidak pernah ditampilkan lagi sesudah tersimpan.",
        }, 400);
      }
      const update: Record<string, unknown> = {
        provider,
        selected_model: model || PROVIDERS[provider][0],
        updated_at: new Date().toISOString(),
        updated_by: admin.email,
      };
      if (apiKey) {
        const enc = await encryptKey(apiKey);
        update.api_key_ciphertext = enc.ciphertext;
        update.api_key_iv = enc.iv;
      } else {
        update.api_key_ciphertext = existing?.api_key_ciphertext;
        update.api_key_iv = existing?.api_key_iv;
      }
      const { error } = await svc().from("video_model_keys")
        .upsert(update, { onConflict: "provider" });
      if (error) throw new Error(`Gagal menyimpan: ${error.message}`);
      return json(req, { status: await publicStatus() });
    }

    return json(req, { error: "Aksi tidak dikenal." }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(req, { error: msg.slice(0, 300) }, 500);
  }
});
