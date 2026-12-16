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
      selfDeclaredMadeForKids: false,
      ...(scheduled
        ? { publishAt: new Date(draft.scheduled_at as string).toISOString() }
        : {}),
    },
  };

  // Resumable upload: multipart tidak andal untuk file belasan MB ke atas.
  const initRes = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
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

async function setThumbnail(
  accessToken: string,
  youtubeVideoId: string,
  thumbnailUrl: string,
): Promise<void> {
  try {
    const thumbRes = await fetch(thumbnailUrl);
    if (!thumbRes.ok) return;
    const thumbBuffer = await thumbRes.arrayBuffer();

    const formData = new FormData();
    formData.append("videoId", youtubeVideoId);
    formData.append("image", new Blob([thumbBuffer], { type: "image/jpeg" }));

    const res = await fetch(
      "https://www.googleapis.com/youtube/v3/thumbnails/set",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: formData,
      },
    );

    if (!res.ok) {
      console.warn("[youtube-publish] Thumbnail upload failed:", res.status);
    }
  } catch (err) {
    console.warn("[youtube-publish] Thumbnail upload error:", err);
  }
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

    const { draftId } = await req.json();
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

    // 7. Set thumbnail if available
    if (draft.thumbnail_url) {
      await setThumbnail(accessToken, youtubeVideoId, draft.thumbnail_url);
    }

    // 8. Mark as published
    await supabase
      .from("publishing_drafts")
      .update({
        status: "published",
        youtube_video_id: youtubeVideoId,
        publish_error: null,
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
      JSON.stringify({ success: true, videoId: youtubeVideoId }),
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
