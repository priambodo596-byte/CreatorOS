import { createClient } from "npm:@supabase/supabase-js@2.39.0";

import { getCorsHeaders } from "../_shared/cors.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

// Verifikasi JWT user dari Authorization header. userId HANYA diambil dari
// token yang terverifikasi auth server (auth.getUser), tidak pernah dari body
// request. Anon key bukan JWT user, jadi ditolak -> pemanggil balas 401.
// Jalur worker internal: pemanggil yang membawa service-role key persis
// (hanya Muse, worker pribadi Rio, lewat connector aman) dipercaya dan
// userId diambil dari pemilik draft. Pemegang service-role key memang
// sudah punya akses penuh DB, jadi ini tidak membuka celah baru.
function isInternalWorker(req: Request): boolean {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice("Bearer ".length).trim();
  if (token === SERVICE_KEY) return true;
  // Kunci service-role terdaftar bisa beda format dari env SERVICE_ROLE_KEY
  // (JWT legacy vs sb_secret_). Gateway Supabase (verify_jwt=true) sudah
  // memverifikasi tanda tangan JWT sebelum request sampai sini, jadi klaim
  // role=service_role pada JWT yang lolos gateway bisa dipercaya; anon key
  // role=anon dan JWT user role=authenticated, keduanya bukan worker.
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

interface DraftRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: string | null;
  language: string | null;
  tags: string[] | null;
  hashtags: string[] | null;
  thumbnail_url: string | null;
  video_storage_path: string | null;
  video_url: string | null;
  original_youtube_url: string | null;
  download_status: string | null;
  platform: string | null;
  visibility: string | null;
  scheduled: boolean | null;
  scheduled_at: string | null;
  status: string;
  metadata: Record<string, unknown> | null;
}

interface ConnectionRow {
  channel_id: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string | null;
}

interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
  source: string;
}

function getOAuthCredentials(): OAuthCredentials {
  const ytClientId = Deno.env.get("YOUTUBE_CLIENT_ID");
  const ytClientSecret = Deno.env.get("YOUTUBE_CLIENT_SECRET");
  const googleClientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const googleClientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");

  if (ytClientId && ytClientSecret) {
    return { clientId: ytClientId, clientSecret: ytClientSecret, source: "YOUTUBE_* env" };
  }

  if (googleClientId && googleClientSecret) {
    return { clientId: googleClientId, clientSecret: googleClientSecret, source: "GOOGLE_* env" };
  }

  throw new Error(
    "YouTube OAuth credentials not configured. Set YOUTUBE_CLIENT_ID + YOUTUBE_CLIENT_SECRET (or GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET) as Supabase Edge Function secrets.",
  );
}


async function refreshAccessToken(connection: ConnectionRow): Promise<string> {
  const creds = getOAuthCredentials();


  if (!connection.refresh_token) {
    throw new Error(
      "No refresh token stored for this YouTube connection. Re-connect your YouTube account to obtain a new refresh token.",
    );
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: connection.refresh_token,
      grant_type: "refresh_token",
    }),
  });

  if (!tokenRes.ok) {
    const errBody = await tokenRes.text();
    console.error("[youtube-publish] Google token refresh failed:", {
      httpStatus: tokenRes.status,
      responseBody: errBody,
      credential_source: creds.source,
    });

    let userMessage: string;
    if (tokenRes.status === 401 && errBody.includes("invalid_client")) {
      userMessage =
        "Google rejected the OAuth credentials (invalid_client). The Client Secret may be wrong, the OAuth Client may have been deleted or recreated in Google Cloud Console, or the refresh token was issued for a different OAuth Client. Re-connect your YouTube account after verifying YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET match a single Google OAuth Client.";
    } else if (tokenRes.status === 400 && errBody.includes("invalid_grant")) {
      userMessage =
        "The refresh token is no longer valid (invalid_grant). The user may have revoked access or the token expired. Re-connect your YouTube account to obtain a new refresh token.";
    } else {
      userMessage = `Token refresh failed (HTTP ${tokenRes.status}): ${errBody}`;
    }

    throw new Error(userMessage);
  }

  const tokenData = await tokenRes.json();
  return tokenData.access_token as string;
}

const YOUTUBE_URL_PATTERNS = [
  "youtube.com",
  "youtu.be",
  "m.youtube.com",
  "www.youtube.com",
  "music.youtube.com",
];

function isYouTubeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return YOUTUBE_URL_PATTERNS.some((p) => host === p || host.endsWith(`.${p}`));
  } catch {
    return false;
  }
}

async function fetchVideoFile(supabase: ReturnType<typeof createClient>, draft: DraftRow): Promise<ArrayBuffer> {
  // Try the `videos` bucket first (new Upload Center), fall back to `clips` (legacy)
  const buckets = ["videos", "clips"];


  // Hybrid storage: file di VPS Rio (creatoros.biz.id/media/...) diambil
  // langsung tanpa egress Supabase Storage.
  if (draft.video_url && draft.video_url.includes("/media/files/")) {
    const res = await fetch(draft.video_url);
    if (!res.ok) {
      throw new Error(`File video di storage VPS tidak bisa diambil (${res.status}).`);
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) throw new Error("File video di storage VPS kosong (0 bytes).");
    return buf;
  }

  if (!draft.video_storage_path) {
    if (draft.video_url && isYouTubeUrl(draft.video_url)) {
      throw new Error(
        "video_url contains a YouTube watch URL, not a video file. Click 'Download from YouTube' first to download the video to Supabase Storage, then publish.",
      );
    }
    if (draft.original_youtube_url) {
      throw new Error(
        "Video file belum diupload ke Supabase Storage. Click 'Download from YouTube' first to download the video, then publish.",
      );
    }
    throw new Error("Video file belum diupload ke Supabase Storage. Upload the video file from the Upload Center before publishing.");
  }

  let videoData: ArrayBuffer | null = null;
  let usedBucket = "";
  let mimeType = "unknown";
  let lastError: string | null = null;

  // File besar di library disimpan terpotong: video_storage_path berakhiran
  // ".parts" dan potongannya di "<path>/part-0000", dst. Gabungkan kembali
  // berurutan sebelum upload; tanpa ini yang terupload bukan videonya.
  if (draft.video_storage_path.endsWith(".parts")) {
    const prefix = draft.video_storage_path;
    const { data: partList, error: listErr } = await supabase.storage
      .from("videos")
      .list(prefix, { limit: 1000, sortBy: { column: "name", order: "asc" } });
    if (listErr || !partList || partList.length === 0) {
      throw new Error(
        `Potongan file chunked tidak ditemukan di Storage (${prefix}): ${listErr?.message || "kosong"}`,
      );
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (const part of partList.filter((f) => f.name.startsWith("part-"))) {
      const { data, error } = await supabase.storage
        .from("videos")
        .download(`${prefix}/${part.name}`);
      if (error || !data) {
        throw new Error(`Gagal mengunduh potongan ${part.name}: ${error?.message || "no data"}`);
      }
      const buf = new Uint8Array(await data.arrayBuffer());
      chunks.push(buf);
      total += buf.byteLength;
    }
    if (chunks.length === 0 || total === 0) {
      throw new Error("File chunked kosong (0 bytes). Re-upload the video file.");
    }
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) { joined.set(c, offset); offset += c.byteLength; }
    return joined.buffer;
  }

  for (const bucket of buckets) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .download(draft.video_storage_path);

    if (error || !data) {
      console.warn(`[youtube-publish] Storage download from bucket '${bucket}' failed:`, {
        error: error?.message || "no data returned",
      });
      lastError = error?.message || "no data";
      continue;
    }

    videoData = await data.arrayBuffer();
    mimeType = data.type || "unknown";
    usedBucket = bucket;
    break;
  }

  if (!videoData) {
    console.error("[youtube-publish] Storage download failed from all buckets:", {
      path: draft.video_storage_path,
      lastError,
    });
    throw new Error(`Failed to download video from Supabase Storage: ${lastError || "no data"}`);
  }

  const fileSize = videoData.byteLength;


  if (fileSize === 0) {
    throw new Error("The video file in Supabase Storage is empty (0 bytes). Re-upload the video file.");
  }

  if (fileSize > 128 * 1024 * 1024 * 1024) {
    throw new Error(`Video file is too large (${(fileSize / (1024 * 1024 * 1024)).toFixed(2)} GB). YouTube allows videos up to 128 GB.`);
  }

  return videoData;
}

const CATEGORY_IDS: Record<string, string> = {
  "Film & Animation": "1", "Autos & Vehicles": "2", "Music": "10",
  "Pets & Animals": "15", "Sports": "17", "Travel & Events": "19",
  "Gaming": "20", "People & Blogs": "22", "Comedy": "23",
  "Entertainment": "24", "News & Politics": "25", "Howto & Style": "26",
  "Education": "27", "Science & Technology": "28",
};

// YouTube menolak defaultLanguage berupa nama bahasa; harus kode BCP-47.
const LANGUAGE_CODES: Record<string, string> = {
  "Indonesian": "id", "Bahasa Indonesia": "id", "English": "en",
  "Spanish": "es", "French": "fr", "German": "de", "Japanese": "ja",
  "Portuguese": "pt",
};

async function uploadToYouTube(
  accessToken: string,
  videoBuffer: ArrayBuffer,
  draft: DraftRow,
): Promise<string> {
  const title = (draft.title || "").trim();
  if (!title) throw new Error("Judul video kosong; isi judul draft sebelum publish.");
  if (title.length > 100) {
    throw new Error(`Judul ${title.length} karakter, batas YouTube 100. Pendekkan judul draft.`);
  }
  const language = LANGUAGE_CODES[draft.language || ""] ||
    (/^[a-z]{2}(-[A-Za-z]{2})?$/.test(draft.language || "") ? draft.language : "id");
  const scheduled = Boolean(draft.scheduled && draft.scheduled_at);
  const metadata: Record<string, unknown> = {
    snippet: {
      title,
      description: draft.description || "",
      // Kategori dari draft, bukan hardcoded; default People & Blogs.
      categoryId: CATEGORY_IDS[draft.category || ""] || "22",
      tags: [...(draft.tags || []), ...(draft.hashtags || [])]
        .map((t) => t.replace(/^#/, "").trim()).filter(Boolean),
      defaultLanguage: language,
      defaultAudioLanguage: language,
    },
    status: {
      // publishAt hanya diterima YouTube bila privacyStatus=private.
      privacyStatus: scheduled ? "private" : (draft.visibility || "public"),
      selfDeclaredMadeForKids: Boolean((draft.metadata || {}).made_for_kids),
      // Pengungkapan konten AI/sintetis resmi YouTube (status.containsSyntheticMedia).
      containsSyntheticMedia: Boolean((draft.metadata || {}).ai_disclosure),
      license: (draft.metadata || {}).license === "creativeCommon" ? "creativeCommon" : "youtube",
      embeddable: (draft.metadata || {}).embeddable !== false,
      publicStatsViewable: (draft.metadata || {}).public_stats !== false,
      ...(scheduled
        ? { publishAt: new Date(draft.scheduled_at as string).toISOString() }
        : {}),
    },
  };

  // Resumable upload: multipart tidak andal untuk file belasan MB ke atas.
  const notify = (draft.metadata || {}).notify_subscribers !== false;
  const initRes = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=${notify}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": String(videoBuffer.byteLength),
      },
      body: JSON.stringify(metadata),
    },
  );
  if (!initRes.ok) {
    const errBody = await initRes.text();
    console.error("[youtube-publish] Resumable init failed:", initRes.status, errBody);
    throw new Error(`YouTube upload init failed (${initRes.status}): ${errBody.slice(0, 400)}`);
  }
  const sessionUrl = initRes.headers.get("Location");
  if (!sessionUrl) throw new Error("YouTube tidak memberi URL sesi upload resumable.");

  const uploadRes = await fetch(sessionUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(videoBuffer.byteLength),
    },
    body: videoBuffer,
  });
  const uploadData = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || !uploadData.id) {
    const errMsg = uploadData?.error?.message || JSON.stringify(uploadData);
    console.error("[youtube-publish] YouTube upload failed:", {
      httpStatus: uploadRes.status,
      responseBody: JSON.stringify(uploadData),
    });
    throw new Error(`YouTube upload failed (${uploadRes.status}): ${errMsg}`);
  }
  return uploadData.id as string;
}

interface ExtraResult { ok: boolean; detail: string }

// thumbnails.set: upload media mentah ke endpoint upload (bukan FormData ke
// endpoint JSON — cara lama selalu gagal diam-diam).
async function setThumbnail(
  accessToken: string,
  youtubeVideoId: string,
  thumbnailUrl: string,
): Promise<ExtraResult> {
  try {
    const thumbRes = await fetch(thumbnailUrl);
    if (!thumbRes.ok) return { ok: false, detail: `Thumbnail tidak bisa diunduh dari Storage (HTTP ${thumbRes.status}).` };
    const buf = await thumbRes.arrayBuffer();
    if (buf.byteLength > 2 * 1024 * 1024) {
      return { ok: false, detail: `Thumbnail ${(buf.byteLength / 1048576).toFixed(1)} MB, batas YouTube 2 MB.` };
    }
    const type = thumbRes.headers.get("content-type") || "image/jpeg";
    const res = await fetch(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(youtubeVideoId)}&uploadType=media`,
      { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": type }, body: buf },
    );
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      return { ok: false, detail: `YouTube menolak thumbnail (HTTP ${res.status}): ${body}` };
    }
    return { ok: true, detail: "Thumbnail custom terpasang di YouTube." };
  } catch (err) {
    return { ok: false, detail: `Thumbnail gagal: ${err instanceof Error ? err.message : String(err)}` };
  }
}

const SCOPE_HINT =
  " Butuh scope youtube.force-ssl: reconnect YouTube di Integrations (consent ulang), lalu pakai tombol 'Terapkan ke video terbit' di Upload Center.";

async function addToPlaylists(
  accessToken: string,
  youtubeVideoId: string,
  playlistIds: string[],
): Promise<ExtraResult[]> {
  const out: ExtraResult[] = [];
  for (const playlistId of playlistIds) {
    try {
      const res = await fetch(
        "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            snippet: {
              playlistId,
              resourceId: { kind: "youtube#video", videoId: youtubeVideoId },
            },
          }),
        },
      );
      if (res.ok) out.push({ ok: true, detail: `Masuk playlist ${playlistId}.` });
      else {
        const body = (await res.text()).slice(0, 300);
        out.push({ ok: false, detail: `Playlist ${playlistId} gagal (HTTP ${res.status}): ${body}${res.status === 403 ? SCOPE_HINT : ""}` });
      }
    } catch (err) {
      out.push({ ok: false, detail: `Playlist ${playlistId} gagal: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
  return out;
}

// captions.insert: multipart/related snippet + file SRT/VTT dari Asset Library.
async function uploadCaption(
  accessToken: string,
  youtubeVideoId: string,
  captionUrl: string,
  language: string,
  name: string,
): Promise<ExtraResult> {
  try {
    const capRes = await fetch(captionUrl);
    if (!capRes.ok) return { ok: false, detail: `File subtitle tidak bisa diunduh (HTTP ${capRes.status}).` };
    const capText = await capRes.text();
    if (!capText.trim()) return { ok: false, detail: "File subtitle kosong." };
    const boundary = `creatoros-${crypto.randomUUID()}`;
    const snippet = JSON.stringify({
      snippet: { videoId: youtubeVideoId, language, name, isDraft: false },
    });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${snippet}\r\n` +
      `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${capText}\r\n` +
      `--${boundary}--`;
    const res = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/captions?part=snippet&uploadType=multipart",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );
    if (res.ok) return { ok: true, detail: `Subtitle ${language} terupload ke YouTube.` };
    const errBody = (await res.text()).slice(0, 300);
    return { ok: false, detail: `Subtitle gagal (HTTP ${res.status}): ${errBody}${res.status === 403 ? SCOPE_HINT : ""}` };
  } catch (err) {
    return { ok: false, detail: `Subtitle gagal: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function createPlaylist(
  accessToken: string,
  title: string,
  privacy: string,
): Promise<{ id?: string; error?: string }> {
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        snippet: { title, description: "Dibuat dari CreatorOS Upload Center." },
        status: { privacyStatus: ["public", "unlisted", "private"].includes(privacy) ? privacy : "public" },
      }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    return { error: `Buat playlist gagal (HTTP ${res.status}): ${(data?.error?.message || JSON.stringify(data)).slice(0, 300)}${res.status === 403 ? SCOPE_HINT : ""}` };
  }
  return { id: data.id as string };
}

// Terapkan thumbnail/playlist/subtitle pilihan draft ke video YouTube yang
// sudah ada (baru terbit atau terbit sebelumnya). Kegagalan sebagian
// dilaporkan jujur, tidak menggagalkan publish yang sudah berhasil.
async function applyExtras(
  accessToken: string,
  youtubeVideoId: string,
  draft: DraftRow,
): Promise<Record<string, unknown>> {
  const meta = draft.metadata || {};
  const details: Record<string, unknown> = {};
  if (draft.thumbnail_url) {
    details.thumbnail = await setThumbnail(accessToken, youtubeVideoId, draft.thumbnail_url);
  }
  const playlistIds = Array.isArray(meta.playlist_ids)
    ? (meta.playlist_ids as unknown[]).filter((x): x is string => typeof x === "string" && !!x)
    : [];
  if (playlistIds.length > 0) {
    details.playlists = await addToPlaylists(accessToken, youtubeVideoId, playlistIds);
  }
  if (typeof meta.caption_url === "string" && meta.caption_url) {
    details.caption = await uploadCaption(
      accessToken,
      youtubeVideoId,
      meta.caption_url,
      typeof meta.caption_language === "string" ? meta.caption_language : "id",
      typeof meta.caption_name === "string" ? meta.caption_name : "Bahasa Indonesia",
    );
  }
  details.applied_at = new Date().toISOString();
  return details;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }

  // Diisi hanya setelah JWT terverifikasi DAN kepemilikan draft terbukti;
  // catch handler memakai ini agar tidak pernah menyentuh draft orang lain.
  let verifiedUserId: string | null = null;
  let verifiedDraftId: string | null = null;

  try {
    const internalWorker = isInternalWorker(req);
    let userId = internalWorker ? null : await requireUserId(req);
    if (!internalWorker && !userId) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }
    verifiedUserId = userId;

    const { draftId, action, playlistTitle, playlistPrivacy } = await req.json();
    if (!draftId) {
      return new Response(
        JSON.stringify({ error: "draftId is required" }),
        { status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

    // 1. Load the draft dan cek kepemilikan sebelum aksi apa pun.
    // Draft milik user lain dibalas sama seperti tidak ada (404).
    const { data: draft, error: draftErr } = await supabase
      .from("publishing_drafts")
      .select("*")
      .eq("id", draftId)
      .single();

    if (draftErr || !draft || (!internalWorker && draft.user_id !== userId)) {
      return new Response(
        JSON.stringify({ error: "Draft not found" }),
        { status: 404, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }
    verifiedDraftId = draftId;
    if (internalWorker) {
      // Worker internal bertindak untuk pemilik draft.
      userId = draft.user_id;
      verifiedUserId = userId;
    }

    // Aksi non-publish: terapkan thumbnail/playlist/subtitle ke video yang
    // sudah terbit, atau buat playlist baru. Tidak mengupload video apa pun.
    if (action === "apply-extras" || action === "create-playlist") {
      const { data: connection, error: connErr } = await supabase
        .from("youtube_connections")
        .select("channel_id, access_token, refresh_token, token_expires_at")
        .eq("user_id", userId)
        .maybeSingle();
      if (connErr || !connection) {
        throw new Error("No YouTube connection found. Please connect your YouTube account first.");
      }
      let accessToken = connection.access_token;
      const expiresAt = connection.token_expires_at ? new Date(connection.token_expires_at) : null;
      if (!expiresAt || expiresAt.getTime() < Date.now() + 60_000) {
        accessToken = await refreshAccessToken(connection as ConnectionRow);
        await supabase
          .from("youtube_connections")
          .update({
            access_token: accessToken,
            token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", userId)
          .eq("channel_id", connection.channel_id);
      }
      if (action === "create-playlist") {
        const title = String(playlistTitle || "").trim();
        if (!title) {
          return new Response(
            JSON.stringify({ error: "Judul playlist kosong." }),
            { status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
          );
        }
        const created = await createPlaylist(accessToken, title, String(playlistPrivacy || "public"));
        if (created.error) {
          return new Response(
            JSON.stringify({ error: created.error }),
            { status: 403, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
          );
        }
        await supabase.from("youtube_playlists").upsert(
          { user_id: userId, channel_id: connection.channel_id, playlist_id: created.id, title, item_count: 0 },
          { onConflict: "user_id,playlist_id" },
        );
        return new Response(
          JSON.stringify({ success: true, playlistId: created.id, title }),
          { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
        );
      }
      if (!draft.youtube_video_id) {
        return new Response(
          JSON.stringify({ error: "Draft belum punya video YouTube; publish dulu, baru terapkan thumbnail/playlist/subtitle." }),
          { status: 409, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
        );
      }
      const details = await applyExtras(accessToken, draft.youtube_video_id, draft as DraftRow);
      await supabase
        .from("publishing_drafts")
        .update({ metadata: { ...(draft.metadata || {}), publish_details: details } })
        .eq("id", draftId)
        .eq("user_id", userId);
      return new Response(
        JSON.stringify({ success: true, videoId: draft.youtube_video_id, details }),
        { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    // 1a. Guard anti-publish-ulang di server (UI saja tidak cukup):
    // draft yang sudah tayang tidak boleh terupload lagi jadi video dobel.
    if (draft.status === "published" || draft.youtube_video_id) {
      return new Response(
        JSON.stringify({
          error: "Draft ini sudah published ke YouTube dan tidak bisa dipublish ulang.",
          videoId: draft.youtube_video_id,
        }),
        { status: 409, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    // 2. Klaim atomik: hanya draft/ready/failed yang boleh masuk publishing.
    // Klik ganda / dua pemanggil bersamaan: yang kedua kena 409, bukan dobel.
    const { data: claimed, error: claimErr } = await supabase
      .from("publishing_drafts")
      .update({ status: "publishing", publish_error: null })
      .eq("id", draftId)
      .eq("user_id", userId)
      .in("status", ["draft", "ready", "failed"])
      .select("id");
    if (claimErr) throw new Error(`Gagal mengklaim draft: ${claimErr.message}`);
    if (!claimed || claimed.length === 0) {
      return new Response(
        JSON.stringify({ error: `Draft sedang diproses atau statusnya '${draft.status}'; publish tidak diulang.` }),
        { status: 409, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
      );
    }

    // 2a. Sync uploaded_videos status to PUBLISHING if linked
    if (draft.video_storage_path) {
      await supabase
        .from("uploaded_videos")
        .update({ status: "PUBLISHING", error_message: null })
        .eq("storage_path", draft.video_storage_path)
        .eq("user_id", userId);
    }

    // 3. Get the user's YouTube connection
    const { data: connection, error: connErr } = await supabase
      .from("youtube_connections")
      .select("channel_id, access_token, refresh_token, token_expires_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (connErr || !connection) {
      throw new Error("No YouTube connection found. Please connect your YouTube account first.");
    }

    // 4. Refresh access token
    let accessToken = connection.access_token;
    const expiresAt = connection.token_expires_at ? new Date(connection.token_expires_at) : null;
    const needsRefresh = !expiresAt || expiresAt.getTime() < Date.now() + 60_000;

    if (needsRefresh) {
      accessToken = await refreshAccessToken(connection as ConnectionRow);

      // Persist the new token
      await supabase
        .from("youtube_connections")
        .update({
          access_token: accessToken,
          token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userId)
        .eq("channel_id", connection.channel_id);
    }

    // 5. Fetch the video file
    const videoBuffer = await fetchVideoFile(supabase, draft as DraftRow);

    // 6. Upload to YouTube
    const youtubeVideoId = await uploadToYouTube(accessToken, videoBuffer, draft as DraftRow);

    // 7. Thumbnail + playlist + subtitle pilihan draft. Kegagalan sebagian
    // dicatat di publish_details dan dikembalikan ke UI, bukan disembunyikan.
    const details = await applyExtras(accessToken, youtubeVideoId, draft as DraftRow);

    // 8. Mark as published
    await supabase
      .from("publishing_drafts")
      .update({
        status: "published",
        youtube_video_id: youtubeVideoId,
        publish_error: null,
        metadata: { ...(draft.metadata || {}), publish_details: details },
      })
      .eq("id", draftId)
      .eq("user_id", userId);

    // 8a. Sync uploaded_videos status to PUBLISHED if linked
    if (draft.video_storage_path) {
      await supabase
        .from("uploaded_videos")
        .update({ status: "PUBLISHED", error_message: null })
        .eq("storage_path", draft.video_storage_path)
        .eq("user_id", userId);
    }

    return new Response(
      JSON.stringify({ success: true, videoId: youtubeVideoId, details }),
      { status: 200, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[youtube-publish] Publish flow error:", {
      message,
      stack: err instanceof Error ? err.stack : undefined,
    });

    // Tandai draft gagal HANYA bila JWT + kepemilikan draft sudah
    // terverifikasi di jalur utama. draftId dari body tidak pernah
    // dipercaya di sini.
    try {
      if (verifiedUserId && verifiedDraftId) {
        const supabase = createClient(SUPABASE_URL, SERVICE_KEY);
        await supabase
          .from("publishing_drafts")
          .update({ status: "failed", publish_error: message })
          .eq("id", verifiedDraftId)
          .eq("user_id", verifiedUserId);

        // Sync uploaded_videos status to FAILED if linked
        const { data: failedDraft } = await supabase
          .from("publishing_drafts")
          .select("video_storage_path")
          .eq("id", verifiedDraftId)
          .eq("user_id", verifiedUserId)
          .maybeSingle();
        if (failedDraft?.video_storage_path) {
          await supabase
            .from("uploaded_videos")
            .update({ status: "FAILED", error_message: message })
            .eq("storage_path", failedDraft.video_storage_path)
            .eq("user_id", verifiedUserId);
        }
      }
    } catch {
      // ignore
    }

    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
    );
  }
});
