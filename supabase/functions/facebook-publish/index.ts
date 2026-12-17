import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";

// Publish video ke Facebook Page lewat Graph API. Hanya jalan atas
// permintaan eksplisit user dari Publishing (approval Rio di UI);
// fungsi ini tidak pernah dipanggil otomatis oleh pipeline/agen.

const GRAPH = "https://graph.facebook.com/v21.0";
const AI_DISCLOSURE = "Video ini dibuat dengan bantuan AI.";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

async function requireUserId(req: Request): Promise<string | null> {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) return null;
  const token = h.slice(7).trim();
  if (!token) return null;
  const c = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } },
  );
  const { data, error } = await c.auth.getUser(token);
  return error || !data.user ? null : data.user.id;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }
  try {
    const userId = await requireUserId(req);
    if (!userId) return json(req, { error: "Unauthorized" }, 401);
    const payload = await req.json().catch(() => ({}));
    const pageId = String(payload.pageId || "");
    const videoUrl = String(payload.videoUrl || "");
    const title = String(payload.title || "").trim();
    let caption = String(payload.caption || "").trim();
    const scheduledAt = payload.scheduledAt ? String(payload.scheduledAt) : null;
    const aiLabel = payload.aiLabel !== false;
    if (!pageId || !/^https:\/\//.test(videoUrl)) {
      return json(req, { error: "Page tujuan dan URL file video wajib ada." }, 400);
    }
    if (aiLabel && !caption.includes(AI_DISCLOSURE)) {
      caption = caption ? `${caption}\n\n${AI_DISCLOSURE}` : AI_DISCLOSURE;
    }

    const svc = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } },
    );
    // App Secret: secret env bila ada, kalau tidak tabel
    // facebook_app_secret (ditempel admin dari CreatorOS).
    // Nilai tidak pernah keluar dari server.
    let appSecret = Deno.env.get("FACEBOOK_APP_SECRET") || "";
    if (!appSecret) {
      const { data } = await svc.from("facebook_app_secret")
        .select("app_secret").eq("id", 1).maybeSingle();
      appSecret = data?.app_secret ?? "";
    }
    if (!Deno.env.get("FACEBOOK_APP_ID") || !appSecret) {
      return json(req, {
        error: "App Secret Facebook belum tersimpan. Tempel dulu di Pusat Integrasi > Facebook.",
      }, 400);
    }
    const { data: conn } = await svc.from("facebook_connections")
      .select("pages,page_access_tokens").eq("user_id", userId).maybeSingle();
    const pageToken = conn?.page_access_tokens?.[pageId];
    if (!conn || !pageToken) {
      return json(req, { error: "Facebook Page belum terhubung. Hubungkan dulu di Pusat Integrasi > Facebook." }, 400);
    }

    const params = new URLSearchParams({
      file_url: videoUrl,
      description: caption,
      access_token: pageToken,
    });
    if (title) params.set("title", title);
    let scheduled = false;
    if (scheduledAt) {
      const ts = Math.floor(new Date(scheduledAt).getTime() / 1000);
      const now = Math.floor(Date.now() / 1000);
      if (!Number.isFinite(ts) || ts < now + 600 || ts > now + 29 * 86400) {
        return json(req, { error: "Jadwal Facebook harus 10 menit sampai 29 hari dari sekarang." }, 400);
      }
      params.set("published", "false");
      params.set("scheduled_publish_time", String(ts));
      scheduled = true;
    }

    const res = await fetch(`${GRAPH}/${pageId}/videos`, { method: "POST", body: params });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.id) {
      return json(req, {
        error: body?.error?.message || `Publish ke Facebook gagal (${res.status}).`,
      }, 502);
    }
    return json(req, {
      published: !scheduled,
      scheduled,
      videoId: body.id,
      url: `https://www.facebook.com/${body.id}`,
      aiDisclosureInCaption: aiLabel,
      note: "Label AI native Facebook tidak bisa dipasang lewat Graph API; disclosure AI ditulis di caption.",
    });
  } catch (e) {
    return json(req, { error: e instanceof Error ? e.message : "Kesalahan server." }, 500);
  }
});
