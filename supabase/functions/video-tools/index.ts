import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Honest status (P1 audit, Dec 2026): there is no TTS, transcription, or
// thumbnail-analysis provider connected yet. The previous implementation
// returned a sine-wave WAV as "voiceover", template sentences as
// "subtitles", and hash-derived CTR numbers as thumbnail analysis. All of
// that was fabricated, so every action now returns 501 until a real
// provider is connected (or the request is worked via the personal
// ai_studio_jobs queue by Muse). Do not re-add placeholder output here.

const NOT_AVAILABLE: Record<string, string> = {
  subtitles:
    "Subtitle belum tersedia: belum ada transkripsi nyata yang terhubung. Minta transkripsi lewat antrean AI Studio (Muse).",
  voiceover:
    "Voiceover belum tersedia: belum ada provider TTS yang terhubung. Minta voiceover lewat antrean AI Studio (Muse).",
  "ab-testing":
    "Analisis A/B thumbnail belum tersedia: belum ada analisis gambar nyata yang terhubung. Minta penilaian lewat antrean AI Studio (Muse).",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      },
    );

    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length).trim()
      : "";
    const { data: { user } } = token
      ? await supabase.auth.getUser(token)
      : { data: { user: null } };
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const action = typeof body.action === "string" ? body.action : "";

    const message = NOT_AVAILABLE[action];
    if (message) {
      return new Response(
        JSON.stringify({ error: message, status: "not_available", action }),
        {
          status: 501,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
