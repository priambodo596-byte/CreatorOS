// Redirect URI OAuth mengikuti origin frontend tempat Rio menekan
// tombol hubungkan, selama origin itu ada di ALLOWED_ORIGINS.
// CreatorOS kini live di VPS (191.222.39.22.sslip.io) dan alamat
// Netlify lama tetap dipertahankan; kedua redirect URI terdaftar di
// Google Cloud dan aplikasi Meta, jadi auth-url dari alamat VPS harus
// memakai redirect VPS dan dari Netlify tetap redirect Netlify.
// Callback dipanggil frontend dari origin yang sama dengan tempat
// Google/Meta mengembalikan user, jadi Origin header konsisten antara
// auth-url dan penukaran code.

const CALLBACK_PATH = "/dashboard/automation/integrations";

function allowedOrigins(): string[] {
  const raw = Deno.env.get("ALLOWED_ORIGINS") ??
    Deno.env.get("ALLOWED_ORIGIN") ?? "";
  return raw
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin.length > 0);
}

// envVar: secret berisi redirect URI bawaan (mis. YOUTUBE_REDIRECT_URI)
// yang dipakai bila Origin request tidak ada/tidak diizinkan.
// fallback: nilai terakhir bila env kosong (Facebook); YouTube tanpa
// fallback agar kegagalan konfigurasi terlihat jelas.
export function resolveRedirectUri(
  req: Request,
  envVar: string,
  fallback?: string,
): string {
  const requestOrigin = req.headers.get("Origin")?.replace(/\/+$/, "");
  if (requestOrigin && allowedOrigins().includes(requestOrigin)) {
    return `${requestOrigin}${CALLBACK_PATH}`;
  }
  const envUri = Deno.env.get(envVar);
  if (envUri) return envUri;
  if (fallback) return fallback;
  throw new Error(
    `${envVar} belum diset sebagai Supabase Edge Function secret dan Origin request tidak ada di ALLOWED_ORIGINS. Set ${envVar} ke URL callback frontend yang terdaftar di penyedia OAuth, lalu deploy ulang.`,
  );
}
