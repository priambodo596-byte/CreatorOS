import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

import { getCorsHeaders } from "../_shared/cors.ts";

// AI Studio is a personal job queue, not an AI provider integration.
// CreatorOS is personal-first: requests are queued in `ai_studio_jobs` and
// worked by Muse (Rio's personal agent) via scripts/ai-studio-jobs.mjs.
// This function only enqueues a job for the verified caller and returns its
// honest pending status. At launch, the worker side can be swapped for a
// Composio Platform / provider integration behind the same queue shape.

type JobKind = "chat" | "script" | "storyboard" | "hook" | "cta" | "rewrite" | "translate";

const ACTION_TO_KIND: Record<string, JobKind> = {
  "chat": "chat",
  "generate-script": "script",
  "generate-storyboard": "storyboard",
  "generate-hooks": "hook",
  "generate-cta": "cta",
  "rewrite-script": "rewrite",
  "translate-script": "translate",
};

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

function promptFromParams(kind: JobKind, params: Record<string, unknown>): string {
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = params[key];
      if (typeof value === "string" && value.trim()) return value;
    }
    return "";
  };
  switch (kind) {
    case "script":
      return pick("keyword", "prompt", "topic");
    case "storyboard":
    case "rewrite":
    case "translate":
      return pick("script", "originalScript", "prompt");
    case "hook":
    case "cta":
      return pick("topic", "prompt");
    case "chat":
      return pick("prompt", "message", "text");
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }

  try {
    const userId = await requireUserId(req);
    if (!userId) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
      });
    }

    const { action, ...params } = await req.json();
    const kind = ACTION_TO_KIND[action as string];
    if (!kind) {
      return new Response(
        JSON.stringify({ error: `Unknown action: ${action}` }),
        { status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    const prompt = promptFromParams(kind, params);
    if (!prompt) {
      return new Response(
        JSON.stringify({ error: "Prompt/topik/script wajib diisi." }),
        { status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } },
    );

    const { data, error } = await serviceClient
      .from("ai_studio_jobs")
      .insert({ user_id: userId, kind, prompt, params, status: "pending" })
      .select("id, kind, status, created_at")
      .single();

    if (error || !data) {
      return new Response(
        JSON.stringify({
          error:
            `Gagal memasukkan permintaan ke antrean AI Studio: ${error?.message ?? "tidak ada data"}. ` +
            "Pastikan migrasi ai_studio_jobs sudah dijalankan.",
        }),
        { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({
        queued: true,
        job: data,
        message:
          "Permintaan masuk antrean AI Studio pribadi dan menunggu dikerjakan Muse. " +
          "Ini bukan generasi AI provider instan; hasil muncul di antrean AI Studio saat selesai.",
      }),
      { status: 202, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : "Internal server error",
      }),
      { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
    );
  }
});
