import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";
import { resolveRedirectUri } from "../_shared/redirect.ts";
import {
  TIKTOK_API,
  TIKTOK_PRIVACY_LEVELS,
  TIKTOK_SCOPES_ANALYTICS,
  TIKTOK_SCOPES_DIRECT,
  TIKTOK_SCOPES_DRAFT,
  tiktokHasAnalyticsScopes,
  tiktokAuthUrl,
  tiktokCaption,
  tiktokChunkPlan,
  tiktokChunkRange,
  tiktokModeForKey,
  tiktokModeMismatch,
  type TikTokAppMode,
} from "../_shared/tiktok.ts";

// Integrasi TikTok CreatorOS (Login Kit + Content Posting API),
// diminta Rio 2026-12-28, sejajar Facebook/YouTube.
// - Client key/secret app TikTok diisi pemilik (landing_editors) di
//   Pusat Integrasi > TikTok, secret terenkripsi AES-GCM server-side,
//   tidak pernah kembali ke browser. Jangan lewat chat.
// - Token user TikTok terenkripsi server-side; refresh otomatis
//   (access token TikTok ~2 jam, refresh token ~180 hari).
// - Upload draft (inbox, scope video.upload) atau direct post
//   (scope video.publish) hanya atas tombol eksplisit Rio di Pusat
//   Upload; fungsi ini tidak pernah dipanggil pipeline/agen.
// - App yang belum lulus audit Content Posting API: direct post
//   dibatasi TikTok ke tontonan privat (SELF_ONLY) dan akun harus
//   privat saat posting. Itu aturan TikTok, dilaporkan apa adanya.

class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const MAX_VIDEO_BYTES = 256 * 1024 * 1024;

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

async function requireUser(
  req: Request,
): Promise<{ id: string; email: string | null } | null> {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) return null;
  const token = h.slice(7).trim();
  if (!token) return null;
  const c = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    },
  );
  const { data, error } = await c.auth.getUser(token);
  return error || !data.user
    ? null
    : { id: data.user.id, email: data.user.email?.toLowerCase() ?? null };
}

async function isOwner(email: string | null): Promise<boolean> {
  if (!email) return false;
  const { data } = await svc().from("landing_editors").select("email");
  return (data ?? []).some((r) => String(r.email).toLowerCase() === email);
}

function redirectUri(req: Request): string {
  return resolveRedirectUri(
    req,
    "TIKTOK_REDIRECT_URI",
    "https://creatoros.biz.id/dashboard/automation/integrations",
  );
}

// --- Enkripsi AES-GCM (pola billing/video-model-settings) ---
function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function encryptionKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("EMAIL_SETTINGS_ENCRYPTION_KEY") ?? "";
  if (!raw) throw new Error("Kunci enkripsi server belum terpasang.");
  const bytes = b64decode(raw.trim());
  if (bytes.length !== 32) throw new Error("Kunci enkripsi server tidak valid.");
  return crypto.subtle.importKey(
    "raw",
    bytes as BufferSource,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}
async function encryptSecret(
  plain: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plain),
  );
  return { ciphertext: b64encode(new Uint8Array(cipher)), iv: b64encode(iv) };
}
async function decryptSecret(enc: {
  ciphertext: string;
  iv: string;
}): Promise<string> {
  const key = await encryptionKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(enc.iv) as BufferSource },
    key,
    b64decode(enc.ciphertext) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

async function appCreds(): Promise<
  { clientKey: string; clientSecret: string; mode: TikTokAppMode } | null
> {
  const { data } = await svc().from("tiktok_app_credentials")
    .select("client_key,client_secret_enc,mode").eq("id", 1).maybeSingle();
  if (!data?.client_key || !data?.client_secret_enc) return null;
  const clientKey = String(data.client_key);
  return {
    clientKey,
    clientSecret: await decryptSecret(data.client_secret_enc),
    mode: data.mode === "production" || data.mode === "sandbox"
      ? data.mode
      : (tiktokModeForKey(clientKey) ?? "sandbox"),
  };
}

async function tiktokApi(
  path: string,
  accessToken: string,
  body?: Record<string, unknown>,
) {
  const res = await fetch(`${TIKTOK_API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  const err = data?.error;
  if (!res.ok || (err && err.code && err.code !== "ok")) {
    const code = String(err?.code || res.status);
    // Penjelasan Bahasa Indonesia untuk kode error TikTok yang umum,
    // supaya Rio tahu langkah berikutnya, bukan hanya pesan Inggris.
    const hint: Record<string, string> = {
      unaudited_client_can_only_post_to_private_accounts:
        "App TikTok belum lulus audit: direct post hanya boleh ke akun privat dengan privasi SELF_ONLY. Pakai mode Draft ke inbox, atau ubah akun TikTok jadi privat + pilih Privat (hanya saya).",
      scope_not_authorized:
        "Scope belum diizinkan untuk app ini. Di TikTok for Developers pastikan produk Content Posting API aktif dan scope video.upload/video.publish ditambahkan, lalu hubungkan ulang TikTok di Pusat Integrasi.",
      access_token_invalid:
        "Sesi TikTok tidak berlaku. Hubungkan ulang TikTok di Pusat Integrasi > TikTok.",
      spam_risk_too_many_posts:
        "TikTok membatasi jumlah postingan akun ini untuk sementara. Tunggu beberapa jam lalu coba lagi.",
      rate_limit_exceeded:
        "Batas permintaan TikTok tercapai. Tunggu beberapa menit lalu coba lagi.",
    };
    throw new Error(
      `TikTok menolak: ${err?.message || "API gagal"} (${code}).` +
        (hint[code] ? ` ${hint[code]}` : ""),
    );
  }
  return data?.data ?? {};
}

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch(`${TIKTOK_API}/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    throw new Error(
      data?.error_description || data?.error ||
        `Penukaran token TikTok gagal (${res.status}). Periksa client key/secret dan redirect URI di app TikTok.`,
    );
  }
  return data;
}

async function saveConnection(userId: string, token: any, profile: any, appMode?: TikTokAppMode) {
  const now = Date.now();
  const { error } = await svc().from("tiktok_connections").upsert({
    user_id: userId,
    open_id: token.open_id ?? profile?.open_id ?? null,
    display_name: profile?.display_name ?? null,
    avatar_url: profile?.avatar_url ?? null,
    scopes: token.scope ?? null,
    app_mode: appMode ?? null,
    status: "connected",
    access_token_enc: await encryptSecret(String(token.access_token)),
    refresh_token_enc: token.refresh_token
      ? await encryptSecret(String(token.refresh_token))
      : null,
    token_expires_at: token.expires_in
      ? new Date(now + Number(token.expires_in) * 1000).toISOString()
      : null,
    refresh_expires_at: token.refresh_expires_in
      ? new Date(now + Number(token.refresh_expires_in) * 1000).toISOString()
      : null,
    connected_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
}

// Access token yang masih berlaku; refresh otomatis bila kedaluwarsa.
async function freshAccessToken(userId: string): Promise<{
  accessToken: string;
  connection: any;
}> {
  const { data: conn } = await svc().from("tiktok_connections")
    .select("*").eq("user_id", userId).maybeSingle();
  if (!conn?.access_token_enc) {
    throw new HttpError(
      "TikTok belum terhubung. Hubungkan dulu di Pusat Integrasi > TikTok.",
    );
  }
  const expiresAt = conn.token_expires_at
    ? new Date(conn.token_expires_at).getTime()
    : 0;
  if (expiresAt > Date.now() + 60_000) {
    return { accessToken: await decryptSecret(conn.access_token_enc), connection: conn };
  }
  if (!conn.refresh_token_enc) {
    throw new HttpError("Sesi TikTok kedaluwarsa. Hubungkan ulang di Pusat Integrasi > TikTok.");
  }
  const creds = await appCreds();
  if (!creds) {
    throw new HttpError("Client key/secret TikTok belum tersimpan di Pusat Integrasi > TikTok.");
  }
  const token = await tokenRequest({
    client_key: creds.clientKey,
    client_secret: creds.clientSecret,
    grant_type: "refresh_token",
    refresh_token: await decryptSecret(conn.refresh_token_enc),
  });
  await saveConnection(userId, token, {
    open_id: conn.open_id,
    display_name: conn.display_name,
    avatar_url: conn.avatar_url,
  }, creds.mode);
  return { accessToken: String(token.access_token), connection: conn };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }
  try {
    let payload: Record<string, unknown> = {};
    if (req.method === "POST") {
      try { payload = await req.json(); } catch { /* kosong */ }
    }
    const action = String(payload.action || "status");
    const user = await requireUser(req);
    if (!user) return json(req, { error: "Unauthorized" }, 401);
    const owner = await isOwner(user.email);

    if (action === "status") {
      const { data: credRow } = await svc().from("tiktok_app_credentials")
        .select("client_key,mode,updated_at").eq("id", 1).maybeSingle();
      const { data: conn } = await svc().from("tiktok_connections")
        .select("open_id,display_name,avatar_url,scopes,app_mode,status,token_expires_at,connected_at")
        .eq("user_id", user.id).maybeSingle();
      const { data: uploads } = await svc().from("tiktok_uploads")
        .select("id,publish_id,mode,title,caption,privacy_level,status,error_message,created_at,updated_at")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(10);
      return json(req, {
        configured: Boolean(credRow?.client_key),
        clientKey: credRow?.client_key ?? null,
        mode: credRow?.mode === "production" || credRow?.mode === "sandbox"
          ? credRow.mode
          : (tiktokModeForKey(credRow?.client_key) ?? "sandbox"),
        canManageCredentials: owner,
        redirectUri: redirectUri(req),
        scopesDraft: TIKTOK_SCOPES_DRAFT,
        scopesDirect: TIKTOK_SCOPES_DIRECT,
        scopesAnalytics: TIKTOK_SCOPES_ANALYTICS,
        analyticsReady: tiktokHasAnalyticsScopes(conn?.scopes),
        connection: conn ?? null,
        uploads: uploads ?? [],
      });
    }

    if (action === "save-credentials" || action === "delete-credentials") {
      if (!owner) {
        return json(req, {
          error: "Hanya akun pemilik yang boleh mengelola client key/secret TikTok.",
        }, 403);
      }
      if (action === "delete-credentials") {
        const { error } = await svc().from("tiktok_app_credentials")
          .delete().eq("id", 1);
        if (error) throw new Error(error.message);
        // Token lama tidak berlaku tanpa kredensial app-nya.
        await svc().from("tiktok_connections").delete().neq("user_id", "00000000-0000-0000-0000-000000000000");
        return json(req, { deleted: true, configured: false, connectionReset: true });
      }
      const clientKey = String(payload.clientKey || "").trim();
      const clientSecret = String(payload.clientSecret || "").trim();
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(clientKey)) {
        return json(req, {
          error: "Client key tidak valid. Salin persis dari TikTok for Developers > Manage apps > app kamu, tanpa spasi.",
        }, 400);
      }
      if (!/^[A-Za-z0-9_-]{8,256}$/.test(clientSecret)) {
        return json(req, {
          error: "Client secret tidak valid. Salin persis dari TikTok for Developers > Manage apps > app kamu, tanpa spasi.",
        }, 400);
      }
      const mode: TikTokAppMode = payload.mode === "production"
        ? "production"
        : payload.mode === "sandbox"
        ? "sandbox"
        : (tiktokModeForKey(clientKey) ?? "sandbox");
      const mismatch = tiktokModeMismatch(mode, clientKey);
      if (mismatch) return json(req, { error: mismatch }, 400);
      const { data: prev } = await svc().from("tiktok_app_credentials")
        .select("client_key,mode").eq("id", 1).maybeSingle();
      const prevMode = prev?.mode === "production" || prev?.mode === "sandbox"
        ? prev.mode
        : tiktokModeForKey(prev?.client_key);
      const changed = Boolean(prev?.client_key) &&
        (prev.client_key !== clientKey || prevMode !== mode);
      const { error } = await svc().from("tiktok_app_credentials").upsert({
        id: 1,
        client_key: clientKey,
        client_secret_enc: await encryptSecret(clientSecret),
        mode,
        updated_at: new Date().toISOString(),
        updated_by: user.email,
      }, { onConflict: "id" });
      if (error) throw new Error(error.message);
      // Ganti key/mode: token koneksi lama diterbitkan app lain,
      // putuskan supaya Rio hubungkan ulang dengan pasangan baru.
      let connectionReset = false;
      if (changed) {
        const { data: reset } = await svc().from("tiktok_connections")
          .delete().neq("user_id", "00000000-0000-0000-0000-000000000000")
          .select("user_id");
        connectionReset = (reset?.length ?? 0) > 0;
      }
      // Secret tidak pernah dikembalikan; hanya status + client key.
      return json(req, { saved: true, configured: true, clientKey, mode, connectionReset });
    }

    if (action === "disconnect") {
      const { error } = await svc().from("tiktok_connections")
        .delete().eq("user_id", user.id);
      if (error) throw new Error(error.message);
      return json(req, { disconnected: true });
    }

    if (action === "auth-url") {
      const creds = await appCreds();
      if (!creds) {
        return json(req, {
          error: "Client key/secret TikTok belum tersimpan. Buat app di TikTok for Developers, lalu tempel client key dan secret di kartu TikTok ini.",
          configured: false,
          redirectUri: redirectUri(req),
        }, 400);
      }
      const mode = payload.mode === "draft"
        ? "draft"
        : payload.mode === "analytics"
        ? "analytics"
        : "direct";
      const state = `tt_${crypto.randomUUID()}`;
      return json(req, {
        authUrl: tiktokAuthUrl(creds.clientKey, redirectUri(req), state, mode),
        state,
      });
    }

    if (action === "callback") {
      const creds = await appCreds();
      if (!creds) {
        return json(req, {
          error: "Client key/secret TikTok belum tersimpan, jadi kode login tidak bisa ditukar.",
        }, 400);
      }
      const code = String(payload.code || "").trim();
      if (!code) return json(req, { error: "Kode OAuth TikTok kosong." }, 400);
      const token = await tokenRequest({
        client_key: creds.clientKey,
        client_secret: creds.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri(req),
      });
      let profile: any = null;
      try {
        const info = await tiktokApi(
          "/user/info/?fields=open_id,avatar_url,display_name",
          String(token.access_token),
        );
        profile = info?.user ?? null;
      } catch { /* profil opsional; koneksi tetap disimpan */ }
      await saveConnection(user.id, token, profile, creds.mode);
      return json(req, {
        connected: true,
        displayName: profile?.display_name ?? null,
        scopes: token.scope ?? null,
      });
    }

    if (action === "creator-info") {
      const { accessToken } = await freshAccessToken(user.id);
      const info = await tiktokApi(
        "/post/publish/creator_info/query/",
        accessToken,
        {},
      );
      return json(req, { creator: info });
    }

    if (action === "upload") {
      const mode = payload.mode === "direct" ? "direct" : "draft";
      const videoUrl = String(payload.videoUrl || "");
      if (!/^https:\/\//.test(videoUrl)) {
        return json(req, { error: "URL file video (https) wajib ada." }, 400);
      }
      const caption = tiktokCaption(
        String(payload.caption || payload.title || ""),
        payload.aiLabel !== false,
      );
      const privacy = String(payload.privacyLevel || "SELF_ONLY");
      if (mode === "direct" && !TIKTOK_PRIVACY_LEVELS.includes(privacy as any)) {
        return json(req, { error: "Level privasi TikTok tidak valid." }, 400);
      }
      const { accessToken, connection } = await freshAccessToken(user.id);
      const scopes = String(connection.scopes || "");
      const needed = mode === "direct" ? "video.publish" : "video.upload";
      if (scopes && !scopes.includes(needed)) {
        return json(req, {
          error: `Izin ${needed} belum diberikan ke CreatorOS. Hubungkan ulang TikTok dengan mode ${mode === "direct" ? "direct post" : "draft"} di Pusat Integrasi > TikTok, dan pastikan scope itu sudah ditambahkan + disetujui di app TikTok for Developers.`,
        }, 400);
      }

      // Ambil file video dari storage CreatorOS lalu FILE_UPLOAD ke
      // TikTok (PULL_FROM_URL butuh domain terverifikasi di TikTok,
      // jadi tidak dipakai).
      const fileRes = await fetch(videoUrl);
      if (!fileRes.ok) {
        return json(req, {
          error: `File video tidak bisa diambil dari storage (${fileRes.status}).`,
        }, 400);
      }
      const bytes = new Uint8Array(await fileRes.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_VIDEO_BYTES) {
        return json(req, {
          error: `Ukuran video ${bytes.length} byte di luar batas upload TikTok CreatorOS (maks ${MAX_VIDEO_BYTES / 1024 / 1024} MB).`,
        }, 400);
      }
      const { chunkSize, totalChunkCount } = tiktokChunkPlan(bytes.length);
      const sourceInfo = {
        source: "FILE_UPLOAD",
        video_size: bytes.length,
        chunk_size: chunkSize,
        total_chunk_count: totalChunkCount,
      };

      let init: any;
      try {
      if (mode === "direct") {
        // Wajib menurut TikTok: baca pengaturan kreator sebelum post,
        // privacy_level harus salah satu privacy_level_options.
        const creator = await tiktokApi(
          "/post/publish/creator_info/query/",
          accessToken,
          {},
        );
        const options: string[] = creator.privacy_level_options ?? [];
        if (options.length && !options.includes(privacy)) {
          return json(req, {
            error: `Level privasi ${privacy} tidak tersedia untuk akun TikTok ini. Pilihan TikTok: ${options.join(", ")}. App yang belum lulus audit TikTok hanya boleh SELF_ONLY.`,
          }, 400);
        }
        init = await tiktokApi("/post/publish/video/init/", accessToken, {
          post_info: {
            title: caption,
            privacy_level: privacy,
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
            is_aigc: payload.aiLabel !== false,
          },
          source_info: sourceInfo,
        });
      } else {
        // Batas resmi TikTok: inbox draft hanya menerima source_info,
        // tidak ada post_info, jadi judul/deskripsi tidak bisa ikut.
        // Caption disimpan penuh di tiktok_uploads untuk disalin Rio.
        init = await tiktokApi("/post/publish/inbox/video/init/", accessToken, {
          source_info: sourceInfo,
        });
      }
      } catch (e) {
        // Catat kegagalan sebelum TikTok memberi publish_id supaya
        // riwayat upload tidak kosong dan penyebabnya terlihat.
        const msg = e instanceof Error ? e.message : "Upload TikTok gagal.";
        console.error("tiktok upload init failed:", msg);
        await svc().from("tiktok_uploads").insert({
          user_id: user.id,
          publish_id: null,
          mode,
          title: caption.slice(0, 500) || null,
          caption: caption || null,
          privacy_level: mode === "direct" ? privacy : null,
          status: "FAILED",
          error_message: msg,
          video_url: videoUrl,
        });
        return json(req, { error: msg }, 502);
      }
      const publishId = String(init.publish_id || "");
      const uploadUrl = String(init.upload_url || "");
      if (!publishId || !uploadUrl) {
        throw new Error("TikTok tidak mengembalikan publish_id/upload_url.");
      }

      const { data: row } = await svc().from("tiktok_uploads").insert({
        user_id: user.id,
        publish_id: publishId,
        mode,
        title: caption.slice(0, 500) || null,
        caption: caption || null,
        privacy_level: mode === "direct" ? privacy : null,
        status: "PROCESSING_UPLOAD",
        video_url: videoUrl,
      }).select("id").maybeSingle();

      for (let i = 0; i < totalChunkCount; i++) {
        const { start, end } = tiktokChunkRange(
          bytes.length, chunkSize, totalChunkCount, i,
        );
        const chunk = bytes.subarray(start, end + 1);
        const put = await fetch(uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Type": "video/mp4",
            "Content-Length": String(chunk.length),
            "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
          },
          body: chunk as BodyInit,
        });
        if (!put.ok && put.status !== 201) {
          const msg = `Upload chunk ${i + 1}/${totalChunkCount} ke TikTok gagal (${put.status}).`;
          if (row?.id) {
            await svc().from("tiktok_uploads").update({
              status: "FAILED", error_message: msg,
              updated_at: new Date().toISOString(),
            }).eq("id", row.id);
          }
          return json(req, { error: msg, publishId }, 502);
        }
      }

      // Status awal setelah upload selesai; UI bisa cek ulang.
      let status = "PROCESSING_UPLOAD";
      try {
        const st = await tiktokApi("/post/publish/status/fetch/", accessToken, {
          publish_id: publishId,
        });
        status = String(st.status || status);
      } catch { /* status menyusul lewat tombol cek status */ }
      if (row?.id) {
        await svc().from("tiktok_uploads").update({
          status, updated_at: new Date().toISOString(),
        }).eq("id", row.id);
      }
      return json(req, {
        uploaded: true,
        mode,
        publishId,
        status,
        caption,
        note: mode === "draft"
          ? "Video masuk inbox/draft TikTok. API draft TikTok tidak membawa judul/deskripsi, jadi salin caption dari CreatorOS lalu tempel di aplikasi TikTok sebelum posting."
          : "Direct post diterima TikTok dan sedang diproses. App yang belum lulus audit TikTok: postingan dibatasi privat (SELF_ONLY).",
      });
    }

    if (action === "upload-status") {
      const publishId = String(payload.publishId || "").trim();
      if (!publishId) return json(req, { error: "publish_id kosong." }, 400);
      const { accessToken } = await freshAccessToken(user.id);
      const st = await tiktokApi("/post/publish/status/fetch/", accessToken, {
        publish_id: publishId,
      });
      const status = String(st.status || "PROCESSING_UPLOAD");
      await svc().from("tiktok_uploads").update({
        status,
        error_message: st.fail_reason ? String(st.fail_reason) : null,
        updated_at: new Date().toISOString(),
      }).eq("user_id", user.id).eq("publish_id", publishId);
      return json(req, { publishId, status, failReason: st.fail_reason ?? null });
    }

    return json(req, { error: `Action tidak dikenal: ${action}` }, 400);
  } catch (e) {
    return json(req, {
      error: e instanceof Error ? e.message : "Kesalahan server.",
    }, e instanceof HttpError ? e.status : 500);
  }
});
