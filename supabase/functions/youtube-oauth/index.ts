import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

import { getCorsHeaders } from "../_shared/cors.ts";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

function getOAuthCredentials() {
  const ytClientId = Deno.env.get("YOUTUBE_CLIENT_ID");
  const ytClientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET");
  const googleClientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const googleClientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");

  if (ytClientId && ytClientSecret) {
    return { clientId: ytClientId, clientSecret: ytClientSecret };
  }
  if (googleClientId && googleClientSecret) {
    return { clientId: googleClientId, clientSecret: googleClientSecret };
  }
  throw new Error(
    "YouTube OAuth credentials not configured. Set YOUTUBE_CLIENT_ID + YOUTUBE_CLIENT_SECRET (or GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET) as Supabase Edge Function secrets.",
  );
}

// Redirect URI wajib dari env, tanpa fallback domain lama. Nilai ini harus
// persis sama dengan yang terdaftar di Google Cloud Console dan yang dipakai
// saat menukar code, jadi kegagalan konfigurasi harus terlihat jelas.
function getRedirectUri(): string {
  const uri = Deno.env.get("YOUTUBE_REDIRECT_URI");
  if (!uri) {
    throw new Error(
      "YOUTUBE_REDIRECT_URI belum diset sebagai Supabase Edge Function secret. Set ke URL callback frontend yang terdaftar di Google Cloud Console, lalu deploy ulang youtube-oauth.",
    );
  }
  return uri;
}

// youtube.upload dibutuhkan youtube-publish.
// yt-analytics-monetary.readonly dibutuhkan metrik revenue
// (estimatedRevenue) di youtube-sync / youtube-analytics; tanpa scope ini
// Google menolak metrik monetary dan Revenue tampil kosong. User yang
// sudah terhubung sebelum scope ditambah harus reconnect (consent ulang)
// agar scope baru berlaku — token lama tidak otomatis mendapat scope baru.
const MONETARY_SCOPE =
  "https://www.googleapis.com/auth/yt-analytics-monetary.readonly";
const ANALYTICS_SCOPE =
  "https://www.googleapis.com/auth/yt-analytics.readonly";
// youtube.force-ssl dibutuhkan playlistItems.insert, playlists.insert, dan
// captions.insert (Upload Center: tambah ke playlist + upload subtitle SRT).
// Token lama tanpa scope ini: fitur itu gagal jujur 403 sampai user reconnect.
const SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  ANALYTICS_SCOPE,
  MONETARY_SCOPE,
  "https://www.googleapis.com/auth/youtube.upload",
].join(" ");

// Scope tersimpan sebagai string dipisah spasi (format balasan Google).
// Cek per token persis: "yt-analytics-monetary.readonly" BUKAN
// "yt-analytics.readonly", jadi includes() substring bisa menyesatkan.
function hasScope(scope: string | null | undefined, wanted: string): boolean {
  if (!scope) return false;
  return scope.split(/\s+/).includes(wanted);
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }

  try {
    // Semua action wajib JWT user terverifikasi: auth-url, callback
    // (token ditempel ke user dari token, bukan body), dan refresh.
    const userId = await requireUserId(req);
    if (!userId) {
      return json(req, { error: "Unauthorized" }, 401);
    }

    const url = new URL(req.url);
    let action = url.searchParams.get("action") || "";

    let payload: Record<string, unknown> = {};
    if (req.method === "POST" && req.headers.get("content-type")?.includes("application/json")) {
      try {
        payload = await req.json();
        if (!action && typeof payload.action === "string") {
          action = payload.action;
        }
      } catch {
        // Body isn't JSON
      }
    }

    if (!action) action = "auth-url";

    if (action === "auth-url") {
      const creds = getOAuthCredentials();
      const state = crypto.randomUUID();
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: getRedirectUri(),
        response_type: "code",
        scope: SCOPES,
        // access_type offline + prompt consent wajib untuk reconnect:
        // memaksa layar persetujuan Google tampil lagi (termasuk izin
        // pendapatan yang baru) dan membuat Google menerbitkan refresh
        // token baru. Tanpa prompt consent, reconnect bisa diam-diam
        // memakai persetujuan lama tanpa scope monetary.
        access_type: "offline",
        prompt: "consent",
        state,
      });
      const authUrl = `https://accounts.google.com/o/oauth2/auth?${params.toString()}`;
      return json(req, { authUrl, state, scopes: SCOPES.split(" ") });
    }

    if (action === "callback") {
      const code: string | undefined = payload.code as string;
      // userId dari JWT terverifikasi di atas; userId di body diabaikan.

      if (!code) {
        return json(req, { error: "Missing code" }, 400);
      }

      const creds = getOAuthCredentials();
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          redirect_uri: getRedirectUri(),
          grant_type: "authorization_code",
        }),
      });

      if (!tokenRes.ok) {
        const err = await tokenRes.text();
        console.error("[youtube-oauth] Token exchange failed:", {
          httpStatus: tokenRes.status,
          responseBody: err,
        });
        return json(req, { error: `Token exchange failed: ${err}` }, 400);
      }

      const tokens = await tokenRes.json();

      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

      // Koneksi lama dibaca dulu dan TIDAK disentuh sampai token exchange
      // di atas sukses DAN consent baru terbukti memberi scope monetary.
      // Kalau user membatalkan / tidak mencentang izin pendapatan di layar
      // Google, koneksi lama tetap utuh dan tetap bisa sync seperti biasa.
      const existingRes = await fetch(
        `${supabaseUrl}/rest/v1/youtube_connections?user_id=eq.${userId}`,
        {
          method: "GET",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          },
        },
      );
      if (!existingRes.ok) {
        console.error("[youtube-oauth] Existing connection lookup failed:", existingRes.status);
        return json(req, {
          error: "Gagal membaca koneksi YouTube yang ada; koneksi lama tidak diubah. Coba reconnect lagi.",
        }, 502);
      }
      const existing = await existingRes.json();
      const exists = Array.isArray(existing) && existing.length > 0;
      const grantedScope: string = tokens.scope || existing[0]?.scope || "";
      const hasMonetaryScope = hasScope(grantedScope, MONETARY_SCOPE);

      if (exists && tokens.scope && !hasMonetaryScope) {
        return json(req, {
          error:
            "Izin pendapatan (yt-analytics-monetary.readonly) belum disetujui di layar Google, jadi koneksi lama tidak diubah. Klik Reconnect lagi dan setujui/centang izin melihat laporan pendapatan YouTube.",
          code: "MONETARY_PERMISSION_NOT_GRANTED",
          hasMonetaryScope: false,
        }, 400);
      }

      const channelRes = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: `Bearer ${tokens.access_token}` } },
      );

      if (!channelRes.ok) {
        const err = await channelRes.text();
        console.error("[youtube-oauth] Channel lookup failed:", {
          httpStatus: channelRes.status,
          responseBody: err,
        });
        return json(req, {
          error: "Consent Google berhasil tapi data channel gagal diambil; koneksi lama tidak diubah. Coba reconnect lagi.",
        }, 502);
      }
      const channelData = await channelRes.json();
      const channelInfo: {
        id?: string;
        snippet?: { title?: string; thumbnails?: { default?: { url?: string } } };
      } = channelData.items?.[0] || {};
      if (!channelInfo.id) {
        return json(req, {
          error: "Akun Google yang disetujui tidak punya channel YouTube; koneksi lama tidak diubah. Reconnect dengan akun pemilik channel.",
        }, 400);
      }

      const body = {
        user_id: userId,
        channel_id: channelInfo.id,
        channel_title: channelInfo.snippet?.title || existing[0]?.channel_title || "Unknown Channel",
        channel_thumbnail:
          channelInfo.snippet?.thumbnails?.default?.url ||
          existing[0]?.channel_thumbnail ||
          "",
        access_token: tokens.access_token,
        // prompt=consent + access_type=offline seharusnya menerbitkan
        // refresh token baru; kalau Google tidak mengirimnya, pertahankan
        // refresh token lama daripada mengosongkannya.
        refresh_token: tokens.refresh_token || existing[0]?.refresh_token || "",
        token_expires_at: new Date(
          Date.now() + (tokens.expires_in || 3600) * 1000,
        ).toISOString(),
        scope: grantedScope,
        updated_at: new Date().toISOString(),
      };

      const writeRes = exists
        ? await fetch(
          `${supabaseUrl}/rest/v1/youtube_connections?user_id=eq.${userId}`,
          {
            method: "PATCH",
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: JSON.stringify(body),
          },
        )
        : await fetch(`${supabaseUrl}/rest/v1/youtube_connections`, {
          method: "POST",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({
            ...body,
            connected_at: new Date().toISOString(),
          }),
        });

      if (!writeRes.ok) {
        const err = await writeRes.text();
        console.error("[youtube-oauth] Connection save failed:", {
          httpStatus: writeRes.status,
          responseBody: err,
        });
        return json(req, {
          error: "Consent Google berhasil tapi koneksi gagal disimpan; koneksi lama tidak diubah. Coba reconnect lagi.",
        }, 502);
      }

      return json(req, {
        success: true,
        channel: {
          id: channelInfo.id,
          title: channelInfo.snippet?.title,
          thumbnail: channelInfo.snippet?.thumbnails?.default?.url,
        },
        scope: grantedScope,
        hasMonetaryScope,
        hasAnalyticsScope: hasScope(grantedScope, ANALYTICS_SCOPE),
      });
    }

    if (action === "refresh") {
      // Refresh token tidak pernah diterima dari body dan access token
      // hasil refresh tidak dikembalikan ke browser: ambil refresh token
      // koneksi milik user terverifikasi, simpan token baru server-side.
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const connRes = await fetch(
        `${supabaseUrl}/rest/v1/youtube_connections?user_id=eq.${userId}&select=refresh_token`,
        {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
          },
        },
      );
      const connRows = await connRes.json().catch(() => []);
      const refreshToken: string | undefined = Array.isArray(connRows)
        ? connRows[0]?.refresh_token
        : undefined;

      if (!refreshToken) {
        return json(req, 
          { error: "No YouTube connection with a refresh token. Re-connect your YouTube account." },
          404,
        );
      }

      const creds = getOAuthCredentials();

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        }),
      });

      if (!tokenRes.ok) {
        const err = await tokenRes.text();
        console.error("[youtube-oauth] Token refresh failed:", {
          httpStatus: tokenRes.status,
          responseBody: err,
        });

        let userMessage: string;
        if (tokenRes.status === 401 && err.includes("invalid_client")) {
          userMessage =
            "Google rejected the OAuth credentials (invalid_client). The Client Secret may be wrong, the OAuth Client may have been recreated, or the refresh token was issued for a different OAuth Client. Verify YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET match a single Google OAuth Client, then re-connect your YouTube account.";
        } else if (tokenRes.status === 400 && err.includes("invalid_grant")) {
          userMessage =
            "The refresh token is no longer valid. Re-connect your YouTube account to obtain a new refresh token.";
        } else {
          userMessage = `Token refresh failed (HTTP ${tokenRes.status}): ${err}`;
        }

        return json(req, { error: userMessage }, 400);
      }

      const tokens = await tokenRes.json();
      await fetch(
        `${supabaseUrl}/rest/v1/youtube_connections?user_id=eq.${userId}`,
        {
          method: "PATCH",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({
            access_token: tokens.access_token,
            token_expires_at: new Date(
              Date.now() + (tokens.expires_in || 3600) * 1000,
            ).toISOString(),
            // Refresh kadang mengembalikan scope yang berlaku; simpan agar
            // status izin pendapatan di UI tetap akurat.
            ...(tokens.scope ? { scope: tokens.scope } : {}),
            updated_at: new Date().toISOString(),
          }),
        },
      );
      return json(req, { success: true, expires_in: tokens.expires_in });
    }

    return json(req, { error: "Unknown action" }, 400);
  } catch (err) {
    console.error("[youtube-oauth] Error:", err instanceof Error ? { message: err.message, stack: err.stack } : err);
    return json(req, { error: err instanceof Error ? err.message : "Unknown error" }, 500);
  }
});
