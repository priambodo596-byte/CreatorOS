import { createClient } from "npm:@supabase/supabase-js@2.39.0";

import { getCorsHeaders } from "../_shared/cors.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// Verifikasi JWT user dari Authorization header. userId HANYA diambil dari
// token yang terverifikasi auth server (auth.getUser), tidak pernah dari body
// request. Anon key bukan JWT user, jadi ditolak -> pemanggil balas 401.
async function requireUserId(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user.id;
}

// Download video dari YouTube BELUM didukung.
//
// Implementasi sebelumnya mengambil HTML halaman watch lalu menyimpannya
// sebagai file .mp4 ke Storage dan menandai draft "completed", sehingga
// alur download -> publish menghasilkan file korup. Itu dihentikan: setelah
// auth + cek kepemilikan draft, fungsi ini selalu membalas 501 dan menandai
// download_status draft sebagai "failed" dengan pesan yang jelas. Tidak ada
// file yang ditulis dan tidak ada status sukses palsu.
//
// Untuk publish, upload file video asli lewat Upload Center.
const NOT_SUPPORTED_MESSAGE =
  "Download dari YouTube belum didukung. Upload file video asli lewat Upload Center, lalu publish dari draft ini.";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }

  const json = (_req: Request, body: unknown, status: number) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });

  try {
    const userId = await requireUserId(req);
    if (!userId) {
      return json(req, { error: "Unauthorized", code: "UNAUTHORIZED" }, 401);
    }

    const { draftId } = await req.json().catch(() => ({}));
    if (!draftId) {
      return json(req, { error: "draftId is required", code: "VALIDATION_FAILED" }, 400);
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

    // Cek kepemilikan sebelum aksi apa pun. Draft milik user lain dibalas
    // sama seperti tidak ada (404), dan statusnya tidak disentuh.
    const { data: draft, error: draftErr } = await supabase
      .from("publishing_drafts")
      .select("id, user_id")
      .eq("id", draftId)
      .single();

    if (draftErr || !draft || draft.user_id !== userId) {
      return json(req, { error: "Draft not found", code: "DRAFT_NOT_FOUND" }, 404);
    }

    await supabase
      .from("publishing_drafts")
      .update({
        download_status: "failed",
        download_error: NOT_SUPPORTED_MESSAGE,
      })
      .eq("id", draftId)
      .eq("user_id", userId);

    return json(req, 
      {
        success: false,
        error: NOT_SUPPORTED_MESSAGE,
        code: "NOT_SUPPORTED",
        retryable: false,
      },
      501,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[youtube-download] Error:", message);
    return json(req, { error: message, code: "UNKNOWN", retryable: false }, 500);
  }
});
