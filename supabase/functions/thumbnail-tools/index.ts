import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Honest status (P1 audit, Dec 2026): there is no image-generation or
// image-analysis provider connected yet. The previous implementation
// returned hardcoded Pexels stock photos as "AI thumbnails" and
// hash-derived CTR/visual/SEO/face-detection scores without ever looking
// at an image. All of that was fabricated, so every action now returns
// 501 until a real provider is connected. For personal use, thumbnail
// requests go through the ai_studio_jobs queue and are worked by Muse.
// The canvas editor in the UI is real and unaffected. Do not re-add
// stock-photo or hash-score placeholders here.

const NOT_AVAILABLE: Record<string, string> = {
  generate:
    "Generate thumbnail AI belum tersedia: belum ada provider gambar yang terhubung. Kirim permintaan lewat antrean AI Studio (Muse) atau buat manual di editor canvas.",
  analyze:
    "Analisis thumbnail belum tersedia: belum ada analisis gambar nyata (termasuk deteksi wajah) yang terhubung. Minta penilaian lewat antrean AI Studio (Muse).",
  "ab-test":
    "A/B test thumbnail belum tersedia: belum ada analisis gambar nyata yang terhubung, jadi tidak ada prediksi CTR/pemenang. Minta penilaian lewat antrean AI Studio (Muse).",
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
