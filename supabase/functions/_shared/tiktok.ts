// Helper murni TikTok (Login Kit + Content Posting API) supaya bisa
// diuji unit tanpa jaringan: scripts/test-tiktok-integration.mjs.
// Endpoint resmi: developers.tiktok.com (Login Kit web, Content
// Posting API direct post + upload draft/inbox).

export const TIKTOK_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
export const TIKTOK_API = "https://open.tiktokapis.com/v2";

// Draft/inbox butuh video.upload; direct post butuh video.publish.
// Keduanya scope terpisah yang harus ditambahkan + disetujui di app
// TikTok for Developers Rio.
export const TIKTOK_SCOPES_DRAFT = ["user.info.basic", "video.upload"];
export const TIKTOK_SCOPES_DIRECT = [
  "user.info.basic",
  "video.upload",
  "video.publish",
];

export function tiktokAuthUrl(
  clientKey: string,
  redirectUri: string,
  state: string,
  mode: "draft" | "direct",
): string {
  const scopes = mode === "direct" ? TIKTOK_SCOPES_DIRECT : TIKTOK_SCOPES_DRAFT;
  const params = new URLSearchParams({
    client_key: clientKey,
    scope: scopes.join(","),
    response_type: "code",
    redirect_uri: redirectUri,
    state,
  });
  return `${TIKTOK_AUTHORIZE_URL}?${params}`;
}

// Rencana chunk FILE_UPLOAD: <=64MB satu chunk; di atasnya chunk
// 10MB, chunk terakhir menampung sisa (aturan TikTok: chunk_size
// 5-64MB, total_chunk_count = floor(size/chunk_size)).
export function tiktokChunkPlan(size: number): {
  chunkSize: number;
  totalChunkCount: number;
} {
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error("Ukuran video tidak valid.");
  }
  const maxSingle = 64 * 1024 * 1024;
  if (size <= maxSingle) return { chunkSize: size, totalChunkCount: 1 };
  const chunkSize = 10 * 1024 * 1024;
  return { chunkSize, totalChunkCount: Math.floor(size / chunkSize) };
}

export function tiktokChunkRange(
  size: number,
  chunkSize: number,
  totalChunkCount: number,
  index: number,
): { start: number; end: number } {
  const start = index * chunkSize;
  const end = index === totalChunkCount - 1 ? size - 1 : start + chunkSize - 1;
  return { start, end };
}

export const TIKTOK_AI_DISCLOSURE = "Video ini dibuat dengan bantuan AI.";

// Caption direct post TikTok (post_info.title, maks 2200 karakter).
export function tiktokCaption(raw: string, aiLabel: boolean): string {
  let caption = String(raw || "").trim();
  if (aiLabel && !caption.includes(TIKTOK_AI_DISCLOSURE)) {
    caption = caption ? `${caption}\n\n${TIKTOK_AI_DISCLOSURE}` : TIKTOK_AI_DISCLOSURE;
  }
  return caption.slice(0, 2200);
}

export const TIKTOK_PRIVACY_LEVELS = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
] as const;

export function tiktokStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "PUBLISH_COMPLETE":
      return "Selesai terbit";
    case "SEND_TO_USER_INBOX":
      return "Terkirim ke inbox TikTok (draft)";
    case "PROCESSING_UPLOAD":
      return "Sedang diunggah";
    case "PROCESSING_DOWNLOAD":
      return "TikTok sedang memproses";
    case "FAILED":
      return "Gagal";
    default:
      return status ? String(status) : "Belum diketahui";
  }
}
