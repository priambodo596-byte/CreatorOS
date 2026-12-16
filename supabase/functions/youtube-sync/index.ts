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

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// Verifikasi JWT user dari Authorization header. userId HANYA diambil dari
// token yang terverifikasi auth server (auth.getUser), tidak pernah dari body
// request. Anon key bukan JWT user, jadi ditolak -> pemanggil balas 401.
// Worker internal Muse (service-role, gateway verify_jwt sudah memverifikasi
// tanda tangan): boleh menyebut userId di body, mis. sync setelah publish
// dari antrean. Pemegang service-role memang sudah berakses penuh DB.
function isInternalWorker(req: Request): boolean {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice("Bearer ".length).trim();
  if (token === SERVICE_KEY) return true;
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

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

async function fetchWithRetry(
  url: string,
  opts: RequestInit,
  retries = 3,
): Promise<Response> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, opts);
      if (res.status === 403 || res.status === 429) {
        const body = await res.json().catch(() => ({}));
        if (body.error?.errors?.[0]?.reason === "quotaExceeded" || res.status === 429) {
          if (attempt < retries - 1) {
            const delay = Math.pow(2, attempt + 1) * 1000;
            await new Promise((r) => setTimeout(r, delay));
            continue;
          }
        }
      }
      return res;
    } catch (err) {
      if (attempt < retries - 1) {
        const delay = Math.pow(2, attempt + 1) * 1000;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
  throw new Error("Max retries exceeded");
}

async function refreshAccessToken(refreshToken: string): Promise<string> {
  const creds = getOAuthCredentials();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    console.error("[youtube-sync] Token refresh failed:", {
      httpStatus: res.status,
      responseBody: err,
    });
    if (res.status === 401 && err.includes("invalid_client")) {
      throw new Error("Google rejected the OAuth credentials (invalid_client). Verify YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET match a single Google OAuth Client, then re-connect your YouTube account.");
    }
    throw new Error(`Token refresh failed: ${err}`);
  }
  const tokens = await res.json();
  return tokens.access_token;
}

function parseDurationSeconds(duration: string): number {
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const h = parseInt(match[1] || "0", 10);
  const m = parseInt(match[2] || "0", 10);
  const s = parseInt(match[3] || "0", 10);
  return h * 3600 + m * 60 + s;
}

async function supabaseUpsert(table: string, rows: unknown[], onConflict: string) {
  if (rows.length === 0) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal,resolution=merge-duplicates",
    },
    body: JSON.stringify(rows),
  });
  if (!res.ok) {
    const err = await res.text();
    console.error(`[sync] Upsert to ${table} failed (${res.status}): ${err}`);
    throw new Error(`Upsert to ${table} failed (${res.status}): ${err}`);
  }
}

async function supabaseRpc(fn: string, params: unknown) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(params),
  });
  return res;
}

async function syncChannel(
  token: string,
  userId: string,
  channelId: string,
): Promise<{ uploadsPlaylistId: string; channelData: Record<string, unknown> }> {
  const res = await fetchWithRetry(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,brandingSettings,contentDetails,status&mine=true",
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const data = await res.json();
  const ch = data.items?.[0];
  if (!ch) throw new Error("No channel found");

  const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads || "";
  const channelRow = {
    user_id: userId,
    channel_id: ch.id || channelId,
    title: ch.snippet?.title || "",
    description: ch.snippet?.description || "",
    custom_url: ch.snippet?.customUrl || "",
    country: ch.snippet?.country || "",
    published_at: ch.snippet?.publishedAt || null,
    subscriber_count: Number(ch.statistics?.subscriberCount || 0),
    view_count: Number(ch.statistics?.viewCount || 0),
    video_count: Number(ch.statistics?.videoCount || 0),
    thumbnail_url: ch.snippet?.thumbnails?.default?.url || "",
    banner_url: ch.brandingSettings?.image?.bannerExternalUrl || "",
    keywords: ch.brandingSettings?.channel?.keywords
      ? String(ch.brandingSettings.channel.keywords).split(/\s*,\s*/).filter(Boolean)
      : [],
    topic_categories: ch.topicDetails?.topicCategories || [],
    uploads_playlist_id: uploadsPlaylistId,
    synced_at: new Date().toISOString(),
  };

  await supabaseUpsert("youtube_channels", [channelRow], "user_id,channel_id");
  return { uploadsPlaylistId, channelData: channelRow };
}

async function syncAllVideos(
  token: string,
  userId: string,
  channelId: string,
  uploadsPlaylistId: string,
): Promise<string[]> {
  const allVideoIds: string[] = [];
  let pageToken: string | undefined;

  do {
    let url = `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails,snippet,status&playlistId=${uploadsPlaylistId}&maxResults=50`;
    if (pageToken) url += `&pageToken=${pageToken}`;

    const res = await fetchWithRetry(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();

    if (data.error) {
      console.error(`[sync] playlistItems error: ${JSON.stringify(data.error)}`);
      break;
    }

    for (const item of data.items || []) {
      const vid = item.contentDetails?.videoId;
      if (vid) allVideoIds.push(vid);
    }

    pageToken = data.nextPageToken;
  } while (pageToken);


  const videoRows: unknown[] = [];
  for (let i = 0; i < allVideoIds.length; i += 50) {
    const batch = allVideoIds.slice(i, i + 50);
    const ids = batch.join(",");
    const res = await fetchWithRetry(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails,status,liveStreamingDetails,topicDetails&id=${ids}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const data = await res.json();

    if (data.error) {
      console.error(`[sync] videos.list error: ${JSON.stringify(data.error)}`);
      continue;
    }

    for (const v of data.items || []) {
      const duration = v.contentDetails?.duration || "";
      const durationSec = parseDurationSeconds(duration);
      const isShort = durationSec > 0 && durationSec <= 60;
      const liveStatus = v.liveStreamingDetails
        ? (v.liveStreamingDetails.actualEndTime ? "completed" : "live")
        : "none";

      videoRows.push({
        user_id: userId,
        channel_id: channelId,
        video_id: v.id,
        title: v.snippet?.title || "",
        description: v.snippet?.description || "",
        category_id: v.snippet?.categoryId || "",
        tags: v.snippet?.tags || [],
        published_at: v.snippet?.publishedAt || null,
        duration,
        thumbnail_url: v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.default?.url || "",
        view_count: Number(v.statistics?.viewCount || 0),
        like_count: Number(v.statistics?.likeCount || 0),
        favorite_count: Number(v.statistics?.favoriteCount || 0),
        comment_count: Number(v.statistics?.commentCount || 0),
        privacy_status: v.status?.privacyStatus || "public",
        caption_status: v.contentDetails?.caption || "",
        made_for_kids: v.status?.madeForKids || false,
        is_short: isShort,
        live_status: liveStatus,
        default_language: v.snippet?.defaultLanguage || "",
        default_audio_language: v.snippet?.defaultAudioLanguage || "",
        synced_at: new Date().toISOString(),
      });
    }
  }

  await supabaseUpsert("youtube_videos", videoRows, "user_id,video_id");
  return allVideoIds;
}

async function syncPlaylists(
  token: string,
  userId: string,
  channelId: string,
): Promise<number> {
  const allPlaylists: unknown[] = [];
  let pageToken: string | undefined;

  do {
    let url = "https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=50";
    if (pageToken) url += `&pageToken=${pageToken}`;

    const res = await fetchWithRetry(url, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (data.error) {
      console.error(`[sync] playlists error: ${JSON.stringify(data.error)}`);
      break;
    }

    for (const p of data.items || []) {
      allPlaylists.push({
        user_id: userId,
        channel_id: channelId,
        playlist_id: p.id,
        title: p.snippet?.title || "",
        description: p.snippet?.description || "",
        item_count: Number(p.contentDetails?.itemCount || 0),
        published_at: p.snippet?.publishedAt || null,
        thumbnail_url: p.snippet?.thumbnails?.medium?.url || "",
        synced_at: new Date().toISOString(),
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken);

  await supabaseUpsert("youtube_playlists", allPlaylists, "user_id,playlist_id");
  return allPlaylists.length;
}

async function syncComments(
  token: string,
  userId: string,
  channelId: string,
  videoIds: string[],
): Promise<number> {
  let totalComments = 0;
  const batchSize = 5;

  for (let i = 0; i < videoIds.length; i += batchSize) {
    const batch = videoIds.slice(i, i + batchSize);

    for (const videoId of batch) {
      let pageToken: string | undefined;
      let videoComments = 0;
      const commentRows: unknown[] = [];

      do {
        let url = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${videoId}&maxResults=100&order=time`;
        if (pageToken) url += `&pageToken=${pageToken}`;

        try {
          const res = await fetchWithRetry(url, { headers: { Authorization: `Bearer ${token}` } });
          const data = await res.json();

          if (data.error) {
            if (data.error.code === 403 && data.error.errors?.[0]?.reason === "commentsDisabled") {
              break;
            }
            console.error(`[sync] commentThreads error for ${videoId}: ${JSON.stringify(data.error)}`);
            break;
          }

          for (const c of data.items || []) {
            const snip = c.snippet?.topLevelComment?.snippet;
            commentRows.push({
              user_id: userId,
              channel_id: channelId,
              video_id: videoId,
              comment_id: c.id,
              author: snip?.authorDisplayName || "",
              author_channel_id: snip?.authorChannelId?.value || "",
              text: snip?.textDisplay || "",
              like_count: Number(snip?.likeCount || 0),
              reply_count: Number(c.snippet?.totalReplyCount || 0),
              published_at: snip?.publishedAt || null,
              updated_at: snip?.updatedAt || null,
              synced_at: new Date().toISOString(),
            });
          }

          videoComments += (data.items || []).length;
          pageToken = data.nextPageToken;
        } catch (err) {
          console.error(`[sync] Comment fetch failed for ${videoId}: ${err.message}`);
          break;
        }
      } while (pageToken);

      if (commentRows.length > 0) {
        await supabaseUpsert("youtube_comments", commentRows, "user_id,comment_id");
      }
      totalComments += videoComments;
    }
  }

  return totalComments;
}

const MONETARY_SCOPE =
  "https://www.googleapis.com/auth/yt-analytics-monetary.readonly";

function hasScope(scope: string | null | undefined, wanted: string): boolean {
  if (!scope) return false;
  return scope.split(/\s+/).includes(wanted);
}

export interface AnalyticsSyncStatus {
  status:
    | "ok"
    | "monetary_scope_missing"
    | "revenue_unavailable"
    | "no_rows"
    | "error"
    | "skipped";
  hasMonetaryScope: boolean;
  revenueIncluded: boolean;
  message: string;
}

const BASE_ANALYTICS_METRICS =
  "views,estimatedMinutesWatched,averageViewDuration,impressions,impressionsClickThroughRate,subscribersGained,subscribersLost,likes,comments,shares";

async function fetchAnalyticsReport(
  token: string,
  startDate: string,
  endDate: string,
  includeRevenue: boolean,
): Promise<Record<string, unknown>> {
  const metrics = includeRevenue
    ? `${BASE_ANALYTICS_METRICS},estimatedRevenue`
    : BASE_ANALYTICS_METRICS;
  const qs = new URLSearchParams();
  qs.set("ids", "channel==MINE");
  qs.set("start-date", startDate);
  qs.set("end-date", endDate);
  qs.set("metrics", metrics);
  qs.set("dimensions", "day");
  qs.set("sort", "day");
  const url = `https://youtubeanalytics.googleapis.com/v2/reports?${qs.toString()}`;
  const res = await fetchWithRetry(url, { headers: { Authorization: `Bearer ${token}` } });
  return await res.json();
}

async function syncAnalytics(
  token: string,
  userId: string,
  channelId: string,
  startDate: string,
  endDate: string,
  hasMonetaryScope: boolean,
): Promise<AnalyticsSyncStatus> {
  // estimatedRevenue HANYA diminta bila scope monetary sudah diberikan.
  // Sebelumnya metrik itu selalu diminta: tanpa scope, Google menolak
  // seluruh request analytics (bukan cuma revenue-nya), error-nya ditelan
  // diam-diam, dan Revenue kosong tanpa penjelasan. Sekarang analytics
  // non-revenue tetap tersync, dan status revenue dilaporkan jujur.
  let revenueIncluded = hasMonetaryScope;
  let revenueUnavailableMessage = "";

  try {
    let data = await fetchAnalyticsReport(token, startDate, endDate, revenueIncluded);

    if (data.error && revenueIncluded) {
      // Scope ada tapi Google tetap menolak metrik monetary — misalnya
      // channel belum masuk YouTube Partner Program / belum monetisasi.
      // Ulangi tanpa revenue supaya analytics lain tetap tersync, dan
      // laporkan apa adanya; jangan pura-pura revenue $0 terverifikasi.
      console.error(`[sync] Analytics revenue error, retrying without revenue: ${JSON.stringify(data.error)}`);
      revenueUnavailableMessage =
        "Google menolak metrik pendapatan untuk channel ini (kemungkinan belum monetisasi/YPP atau izin pendapatan belum berlaku). Analytics lain tetap tersync; revenue belum bisa dipastikan, bukan bukti $0.";
      revenueIncluded = false;
      data = await fetchAnalyticsReport(token, startDate, endDate, false);
    }

    if (data.error) {
      console.error(`[sync] Analytics error: ${JSON.stringify(data.error)}`);
      return {
        status: "error",
        hasMonetaryScope,
        revenueIncluded: false,
        message: `YouTube Analytics gagal diambil: ${JSON.stringify(data.error)}`,
      };
    }

    const rows = data.rows as (string | number)[][] | undefined;
    if (!rows || rows.length === 0) {
      return {
        status: "no_rows",
        hasMonetaryScope,
        revenueIncluded,
        message: "YouTube Analytics tidak mengembalikan baris data untuk rentang ini.",
      };
    }

    const headers = (data.columnHeaders as { name: string }[] | undefined)
      ?.map((h) => h.name) || [];
    const analyticsRows = rows.map((row) => {
      const obj: Record<string, string | number> = {};
      headers.forEach((h: string, idx: number) => { obj[h] = row[idx]; });
      return {
        user_id: userId,
        channel_id: channelId,
        date: String(obj.day),
        views: Number(obj.views || 0),
        estimated_minutes_watched: Number(obj.estimatedMinutesWatched || 0),
        average_view_duration: Number(obj.averageViewDuration || 0),
        impressions: Number(obj.impressions || 0),
        impressions_ctr: Number(obj.impressionsClickThroughRate || 0),
        subscribers_gained: Number(obj.subscribersGained || 0),
        subscribers_lost: Number(obj.subscribersLost || 0),
        likes: Number(obj.likes || 0),
        comments: Number(obj.comments || 0),
        shares: Number(obj.shares || 0),
        // Tanpa data revenue, kolom ini sengaja TIDAK dikirim supaya
        // upsert tidak menimpa estimated_revenue lama dengan 0 karangan.
        ...(revenueIncluded
          ? { estimated_revenue: Number(obj.estimatedRevenue || 0) }
          : {}),
        fetched_at: new Date().toISOString(),
      };
    });

    await supabaseUpsert("youtube_analytics_daily", analyticsRows, "user_id,channel_id,date");

    if (!hasMonetaryScope) {
      return {
        status: "monetary_scope_missing",
        hasMonetaryScope,
        revenueIncluded: false,
        message:
          "Analytics tersync tanpa revenue: izin pendapatan (yt-analytics-monetary.readonly) belum diberikan. Reconnect YouTube (izin pendapatan), lalu sync lagi.",
      };
    }
    if (revenueUnavailableMessage) {
      return {
        status: "revenue_unavailable",
        hasMonetaryScope,
        revenueIncluded: false,
        message: revenueUnavailableMessage,
      };
    }
    return {
      status: "ok",
      hasMonetaryScope,
      revenueIncluded: true,
      message:
        "Analytics termasuk estimatedRevenue tersync. Bila tetap $0, channel kemungkinan belum monetisasi/YPP atau belum ada pendapatan pada rentang ini.",
    };
  } catch (err) {
    console.error(`[sync] Analytics sync failed: ${err.message}`);
    return {
      status: "error",
      hasMonetaryScope,
      revenueIncluded: false,
      message: `Sync analytics gagal: ${err.message}`,
    };
  }
}

async function getConnection(userId: string): Promise<{ accessToken: string; refreshToken: string; channelId: string; scope: string }> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/youtube_connections?user_id=eq.${userId}&select=access_token,refresh_token,token_expires_at,channel_id,scope`,
    {
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
      },
    },
  );
  const data = await res.json();
  if (!data || data.length === 0) {
    throw new Error("No YouTube connection found");
  }
  const conn = data[0];
  return {
    accessToken: conn.access_token,
    refreshToken: conn.refresh_token,
    channelId: conn.channel_id || "unknown",
    scope: conn.scope || "",
  };
}

async function updateConnectionToken(userId: string, newToken: string, expiresIn: number, scope?: string) {
  await fetch(`${SUPABASE_URL}/rest/v1/youtube_connections?user_id=eq.${userId}`, {
    method: "PATCH",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      access_token: newToken,
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      ...(scope ? { scope } : {}),
      updated_at: new Date().toISOString(),
    }),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }

  let syncLogId: string | undefined;
  let verifiedUserId: string | null = null;
  try {
    const payload = await req.json().catch(() => ({}));
    // userId hanya dari JWT terverifikasi; userId di body diabaikan, kecuali
    // worker internal service-role yang memang bertindak untuk pemilik akun.
    const userId = isInternalWorker(req)
      ? (typeof payload.userId === "string" ? payload.userId : null)
      : await requireUserId(req);
    if (!userId) {
      return json(req, { error: "Unauthorized" }, 401);
    }
    verifiedUserId = userId;

    const shouldSyncComments: boolean = payload.syncComments !== false;
    const shouldSyncAnalytics: boolean = payload.syncAnalytics !== false;
    const analyticsStartDate: string = payload.analyticsStartDate || "2000-01-01";
    const analyticsEndDate: string = payload.analyticsEndDate || new Date().toISOString().split("T")[0];

    const conn = await getConnection(userId);
    let token = conn.accessToken;

    const testRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=id&mine=true",
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (testRes.status === 401 && conn.refreshToken) {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: getOAuthCredentials().clientId,
          client_secret: getOAuthCredentials().clientSecret,
          refresh_token: conn.refreshToken,
          grant_type: "refresh_token",
        }),
      });
      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        console.error(`[sync] Token refresh failed: ${errText}`);
        return json(req, { error: `Token refresh failed: ${errText}` }, 401);
      }
      const tokens = await tokenRes.json();
      token = tokens.access_token;
      if (tokens.scope) conn.scope = tokens.scope;
      await updateConnectionToken(userId, tokens.access_token, tokens.expires_in, tokens.scope);
    }

    const syncLogRes = await fetch(`${SUPABASE_URL}/rest/v1/youtube_sync_logs`, {
      method: "POST",
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        user_id: userId,
        sync_type: "full",
        status: "running",
        started_at: new Date().toISOString(),
      }),
    });
    const syncLogData = await syncLogRes.json();
    syncLogId = syncLogData?.[0]?.id;

    const { uploadsPlaylistId, channelData } = await syncChannel(token, userId, conn.channelId);
    const videoIds = await syncAllVideos(token, userId, conn.channelId, uploadsPlaylistId);
    const playlistCount = await syncPlaylists(token, userId, conn.channelId);

    let commentCount = 0;
    if (shouldSyncComments && videoIds.length > 0) {
      commentCount = await syncComments(token, userId, conn.channelId, videoIds);
    }

    let analyticsSync: AnalyticsSyncStatus = {
      status: "skipped",
      hasMonetaryScope: hasScope(conn.scope, MONETARY_SCOPE),
      revenueIncluded: false,
      message: "Sync analytics dilewati atas permintaan.",
    };
    if (shouldSyncAnalytics) {
      analyticsSync = await syncAnalytics(
        token,
        userId,
        conn.channelId,
        analyticsStartDate,
        analyticsEndDate,
        hasScope(conn.scope, MONETARY_SCOPE),
      );
    }

    await fetch(`${SUPABASE_URL}/rest/v1/youtube_sync_logs?id=eq.${syncLogId}&user_id=eq.${userId}`, {
      method: "PATCH",
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        status: "completed",
        videos_synced: videoIds.length,
        comments_synced: commentCount,
        playlists_synced: playlistCount,
        completed_at: new Date().toISOString(),
      }),
    });

    return json(req, {
      success: true,
      channel: {
        title: channelData.title,
        channelId: channelData.channel_id,
        subscriberCount: channelData.subscriber_count,
        viewCount: channelData.view_count,
        videoCount: channelData.video_count,
      },
      stats: {
        videosSynced: videoIds.length,
        commentsSynced: commentCount,
        playlistsSynced: playlistCount,
      },
      analyticsSync,
    });
  } catch (err) {
    console.error("[sync] Fatal error:", err instanceof Error ? { message: err.message, stack: err.stack } : err);
    if (syncLogId && verifiedUserId) {
      await fetch(`${SUPABASE_URL}/rest/v1/youtube_sync_logs?id=eq.${syncLogId}&user_id=eq.${verifiedUserId}`, {
        method: "PATCH",
        headers: {
          apikey: SERVICE_KEY,
          Authorization: `Bearer ${SERVICE_KEY}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          status: "failed",
          error_message: err.message,
          completed_at: new Date().toISOString(),
        }),
      });
    }
    return json(req, { error: err.message }, 500);
  }
});
