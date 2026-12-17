import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

import { getCorsHeaders } from "../_shared/cors.ts";

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

const YOUTUBE_API_KEY = Deno.env.get("YOUTUBE_API_KEY") || "";

// Token YouTube diambil server-side dari koneksi OAuth milik user yang
// terverifikasi (pola yang sama dengan youtube-trending), sehingga fungsi
// ini tidak bergantung pada secret YOUTUBE_API_KEY terpisah. API key tetap
// dipakai sebagai cadangan bila suatu saat dikonfigurasi.
async function getYouTubeAccessToken(userId: string): Promise<string | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) return null;
  const res = await fetch(
    `${supabaseUrl}/rest/v1/youtube_connections?user_id=eq.${userId}&select=access_token,refresh_token,token_expires_at`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const conn = Array.isArray(data) ? data[0] : null;
  if (!conn?.access_token) return null;
  const expiresAt = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : 0;
  if (expiresAt > Date.now() + 60_000) return conn.access_token;
  const clientId = Deno.env.get("YOUTUBE_CLIENT_ID") || Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET") || Deno.env.get("GOOGLE_CLIENT_SECRET");
  if (!conn.refresh_token || !clientId || !clientSecret) return conn.access_token;
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: conn.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  if (!tokenRes.ok) return null;
  const tokens = await tokenRes.json().catch(() => null);
  if (!tokens?.access_token) return null;
  await fetch(`${supabaseUrl}/rest/v1/youtube_connections?user_id=eq.${userId}`, {
    method: "PATCH",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      access_token: tokens.access_token,
      token_expires_at: new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }),
  }).catch(() => null);
  return tokens.access_token;
}

function friendlyYouTubeError(status: number, body: string): string {
  if (status === 403 && /quota/i.test(body)) {
    return "Kuota YouTube API hari ini sudah habis. Coba lagi besok, atau kurangi frekuensi riset.";
  }
  if (status === 401 || status === 403) {
    return "Akses YouTube ditolak. Hubungkan ulang akun YouTube di menu Integrasi, lalu coba lagi.";
  }
  return "Data YouTube sedang tidak bisa diambil. Coba lagi beberapa saat lagi.";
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

function buildHeaders(accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

function buildParams(base: Record<string, string>, accessToken?: string): URLSearchParams {
  const params = new URLSearchParams(base);
  if (!accessToken && YOUTUBE_API_KEY) {
    params.set("key", YOUTUBE_API_KEY);
  }
  return params;
}

interface ChannelItem {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    country?: string;
    publishedAt?: string;
    thumbnails?: { default?: { url?: string }; medium?: { url?: string }; high?: { url?: string } };
  };
  statistics?: {
    subscriberCount?: string;
    viewCount?: string;
    videoCount?: string;
    hiddenSubscriberCount?: boolean;
  };
  contentDetails?: {
    relatedPlaylists?: { uploads?: string };
  };
  brandingSettings?: {
    image?: { bannerExternalUrl?: string };
    // Channel keywords live at brandingSettings.channel.keywords
    // (space-separated, quoted phrases), NOT snippet.keywords.
    channel?: { keywords?: string };
  };
  // topicDetails is a top-level part, NOT snippet.topicDetails.
  topicDetails?: { topicCategories?: string[] };
}

interface VideoItem {
  id: string;
  snippet?: {
    title?: string;
    publishedAt?: string;
    thumbnails?: { medium?: { url?: string }; high?: { url?: string } };
  };
  contentDetails?: { duration?: string };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
}

function parseDurationToSeconds(duration: string): number {
  if (!duration) return 0;
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const h = parseInt(match[1] || "0", 10);
  const m = parseInt(match[2] || "0", 10);
  const s = parseInt(match[3] || "0", 10);
  return h * 3600 + m * 60 + s;
}

/**
 * Extract a channel handle/ID from various input formats:
 * - https://www.youtube.com/@handle
 * - https://www.youtube.com/channel/UCxxxx
 * - https://www.youtube.com/c/CustomName
 * - https://www.youtube.com/user/UserName
 * - @handle
 * - UCxxxx (raw channel ID)
 */
function parseChannelInput(input: string): { type: "handle" | "id" | "search"; value: string } {
  const trimmed = input.trim();

  // Raw channel ID (starts with UC, 24 chars)
  if (/^UC[\w-]{22}$/.test(trimmed)) {
    return { type: "id", value: trimmed };
  }

  // URL patterns
  const handleMatch = trimmed.match(/youtube\.com\/@([\w.-]+)/);
  if (handleMatch) return { type: "handle", value: "@" + handleMatch[1] };

  const channelIdMatch = trimmed.match(/youtube\.com\/channel\/(UC[\w-]+)/);
  if (channelIdMatch) return { type: "id", value: channelIdMatch[1] };

  const customMatch = trimmed.match(/youtube\.com\/c\/([\w.-]+)/);
  if (customMatch) return { type: "search", value: customMatch[1] };

  const userMatch = trimmed.match(/youtube\.com\/user\/([\w.-]+)/);
  if (userMatch) return { type: "search", value: userMatch[1] };

  // @handle without URL
  if (trimmed.startsWith("@")) return { type: "handle", value: trimmed };

  // Default: treat as search query
  return { type: "search", value: trimmed };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }

  try {
    // Wajib login agar kuota YOUTUBE_API_KEY server tidak dibakar publik.
    const userId = await requireUserId(req);
    if (!userId) {
      return json(req, { error: "Unauthorized" }, 401);
    }

    const payload = await req.json();
    const channelInput: string = payload.channelInput || "";
    // accessToken dari body tidak diterima; token diambil server-side dari
    // koneksi YouTube milik user terverifikasi.
    const accessToken = (await getYouTubeAccessToken(userId)) ?? undefined;

    if (!accessToken && !YOUTUBE_API_KEY) {
      return json(req,
        {
          error: "Akun YouTube belum terhubung, jadi data riset belum bisa diambil. Hubungkan akun YouTube di menu Integrasi, lalu coba lagi.",
          needsConnection: true,
        },
        401,
      );
    }

    if (!channelInput.trim()) {
      return json(req, { error: "Masukkan URL atau handle channel dulu." }, 400);
    }

    const parsed = parseChannelInput(channelInput);

    // Step 1: Resolve channel ID
    let channelId = "";

    if (parsed.type === "id") {
      channelId = parsed.value;
    } else {
      // Use the 'forHandle' endpoint for @handles, or 'search' for custom names
      if (parsed.type === "handle") {
        // YouTube Data API channels.list parameter is `forHandle`
        // (there is no `handle` parameter).
        const handleParams = buildParams({
          part: "id",
          forHandle: parsed.value,
        }, accessToken);
        const handleRes = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?${handleParams.toString()}`,
          { headers: buildHeaders(accessToken) },
        );
        if (handleRes.ok) {
          const handleData = await handleRes.json();
          channelId = handleData.items?.[0]?.id || "";
        }
      }

      // If handle lookup failed or type is search, try search API
      if (!channelId) {
        const searchParams = buildParams({
          part: "snippet",
          q: parsed.value,
          type: "channel",
          maxResults: "1",
        }, accessToken);
        const searchRes = await fetch(
          `https://www.googleapis.com/youtube/v3/search?${searchParams.toString()}`,
          { headers: buildHeaders(accessToken) },
        );
        if (searchRes.ok) {
          const searchData = await searchRes.json();
          channelId = searchData.items?.[0]?.snippet?.channelId ||
            searchData.items?.[0]?.id?.channelId || "";
        }
      }
    }

    if (!channelId) {
      return json(req, { error: "Channel not found. Check the URL or handle and try again." }, 404);
    }

    // Step 2: Fetch full channel details
    const channelParams = buildParams({
      part: "snippet,statistics,contentDetails,brandingSettings,topicDetails",
      id: channelId,
    }, accessToken);

    const channelRes = await fetch(
      `https://www.googleapis.com/youtube/v3/channels?${channelParams.toString()}`,
      { headers: buildHeaders(accessToken) },
    );

    if (!channelRes.ok) {
      const errBody = await channelRes.text();
      return json(req, 
        { error: friendlyYouTubeError(channelRes.status, errBody) },
        channelRes.status,
      );
    }

    const channelData = await channelRes.json();
    const channelItem: ChannelItem = channelData.items?.[0];

    if (!channelItem) {
      return json(req, { error: "Channel not found." }, 404);
    }

    const uploadsPlaylistId = channelItem.contentDetails?.relatedPlaylists?.uploads || "";

    // Step 3: Fetch recent uploads (up to 50)
    let recentUploads: VideoItem[] = [];
    let allDurations: number[] = [];
    let mostViewedVideo = {
      videoId: "",
      title: "",
      thumbnail: "",
      viewCount: 0,
      likeCount: 0,
      commentCount: 0,
      publishedAt: "",
    };

    if (uploadsPlaylistId) {
      const playlistParams = buildParams({
        part: "contentDetails",
        playlistId: uploadsPlaylistId,
        maxResults: "50",
      }, accessToken);

      const playlistRes = await fetch(
        `https://www.googleapis.com/youtube/v3/playlistItems?${playlistParams.toString()}`,
        { headers: buildHeaders(accessToken) },
      );

      if (playlistRes.ok) {
        const playlistData = await playlistRes.json();
        const playlistItems = playlistData.items || [];
        const videoIds = playlistItems
          .map((i: { contentDetails?: { videoId?: string } }) => i.contentDetails?.videoId)
          .filter(Boolean) as string[];

        if (videoIds.length > 0) {
          // Fetch video details (statistics + contentDetails for duration)
          const detailsParams = buildParams({
            part: "snippet,statistics,contentDetails",
            id: videoIds.join(","),
          }, accessToken);

          const detailsRes = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?${detailsParams.toString()}`,
            { headers: buildHeaders(accessToken) },
          );

          if (detailsRes.ok) {
            const detailsData = await detailsRes.json();
            recentUploads = detailsData.items || [];

            // Calculate durations
            allDurations = recentUploads.map((v) =>
              parseDurationToSeconds(v.contentDetails?.duration || ""),
            );

            // Find most viewed AMONG THE 50 MOST RECENT UPLOADS ONLY (not all-time);
    // the UI must label it that way.
            let topIdx = 0;
            const viewCounts = recentUploads.map((v) =>
              parseInt(v.statistics?.viewCount || "0", 10),
            );
            for (let i = 1; i < viewCounts.length; i++) {
              if (viewCounts[i] > viewCounts[topIdx]) topIdx = i;
            }

            const top = recentUploads[topIdx];
            if (top) {
              mostViewedVideo = {
                videoId: top.id,
                title: top.snippet?.title || "",
                thumbnail: top.snippet?.thumbnails?.high?.url ||
                  top.snippet?.thumbnails?.medium?.url || "",
                viewCount: viewCounts[topIdx],
                likeCount: parseInt(top.statistics?.likeCount || "0", 10),
                commentCount: parseInt(top.statistics?.commentCount || "0", 10),
                publishedAt: top.snippet?.publishedAt || "",
              };
            }
          }
        }
      }
    }

    // Step 4: Calculate metrics
    const subscriberCount = parseInt(channelItem.statistics?.subscriberCount || "0", 10);
    const viewCount = parseInt(channelItem.statistics?.viewCount || "0", 10);
    const videoCount = parseInt(channelItem.statistics?.videoCount || "0", 10);

    const avgViewsPerVideo = videoCount > 0 ? Math.round(viewCount / videoCount) : 0;

    // Engagement rate from recent uploads
    const totalRecentViews = recentUploads.reduce(
      (s, v) => s + parseInt(v.statistics?.viewCount || "0", 10),
      0,
    );
    const totalRecentLikes = recentUploads.reduce(
      (s, v) => s + parseInt(v.statistics?.likeCount || "0", 10),
      0,
    );
    const totalRecentComments = recentUploads.reduce(
      (s, v) => s + parseInt(v.statistics?.commentCount || "0", 10),
      0,
    );
    const engagementRate = totalRecentViews > 0
      ? parseFloat(((totalRecentLikes + totalRecentComments) / totalRecentViews * 100).toFixed(2))
      : 0;

    // Upload frequency: videos per week from recent uploads
    let uploadFrequencyPerWeek = 0;
    if (recentUploads.length >= 2) {
      const dates = recentUploads
        .map((v) => new Date(v.snippet?.publishedAt || "").getTime())
        .filter((t) => !isNaN(t))
        .sort((a, b) => a - b);
      if (dates.length >= 2) {
        const spanDays = (dates[dates.length - 1] - dates[0]) / (1000 * 60 * 60 * 24);
        if (spanDays > 0) {
          uploadFrequencyPerWeek = parseFloat(
            ((recentUploads.length / spanDays) * 7).toFixed(2),
          );
        }
      }
    }

    // Average duration
    const avgDurationSeconds = allDurations.length > 0
      ? Math.round(allDurations.reduce((a, b) => a + b, 0) / allDurations.length)
      : 0;

    // Channel keywords: brandingSettings.channel.keywords, a
    // space-separated string where multi-word phrases are double-quoted.
    const keywordsStr = channelItem.brandingSettings?.channel?.keywords || "";
    const keywords = (keywordsStr.match(/"([^"]+)"|(\S+)/g) || [])
      .map((k) => k.replace(/^"|"$/g, "").trim())
      .filter(Boolean);

    const topicCategories = channelItem.topicDetails?.topicCategories || [];

    // Build recent uploads output
    const recentUploadsOutput = recentUploads.slice(0, 10).map((v) => ({
      videoId: v.id,
      title: v.snippet?.title || "",
      thumbnail: v.snippet?.thumbnails?.medium?.url || "",
      publishedAt: v.snippet?.publishedAt || "",
      duration: v.contentDetails?.duration || "",
      viewCount: parseInt(v.statistics?.viewCount || "0", 10),
      likeCount: parseInt(v.statistics?.likeCount || "0", 10),
      commentCount: parseInt(v.statistics?.commentCount || "0", 10),
    }));

    const channel = {
      channelId: channelItem.id,
      title: channelItem.snippet?.title || "",
      description: channelItem.snippet?.description || "",
      customUrl: channelItem.snippet?.customUrl || "",
      country: channelItem.snippet?.country || "",
      publishedAt: channelItem.snippet?.publishedAt || "",
      thumbnailUrl: channelItem.snippet?.thumbnails?.high?.url ||
        channelItem.snippet?.thumbnails?.medium?.url ||
        channelItem.snippet?.thumbnails?.default?.url || "",
      bannerUrl: channelItem.brandingSettings?.image?.bannerExternalUrl || "",
      subscriberCount,
      viewCount,
      videoCount,
      keywords,
      topicCategories,
      uploadsPlaylistId,
      avgViewsPerVideo,
      engagementRate,
      uploadFrequencyPerWeek,
      avgDurationSeconds,
      mostViewedVideo,
      recentUploads: recentUploadsOutput,
    };

    return json(req, {
      channel,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[youtube-competitor] error:", err);
    return json(req, { error: "Analisis kompetitor gagal diproses. Coba lagi beberapa saat lagi." }, 500);
  }
});
