// CORS bersama untuk semua Edge Function CreatorOS (P1-13).
//
// Konfigurasi: set Edge Function secret ALLOWED_ORIGINS (atau
// ALLOWED_ORIGIN) berisi daftar origin frontend yang diizinkan,
// dipisah koma, tanpa path, contoh:
//   supabase secrets set ALLOWED_ORIGINS="https://app.example.com,http://localhost:3000"
//
// Perilaku:
// - ALLOWED_ORIGINS terisi: hanya origin dalam daftar yang di-echo di
//   Access-Control-Allow-Origin. Origin lain menerima header origin
//   pertama dari daftar, sehingga browser memblokir responsnya.
// - ALLOWED_ORIGINS kosong/belum diset: fallback "*" agar pemakaian
//   pribadi/dev tidak langsung rusak. Ini fallback sadar, bukan target
//   akhir: sebelum launching publik, ALLOWED_ORIGINS wajib diset ke
//   domain frontend sebenarnya. CORS bukan pengganti auth — semua
//   function tetap memverifikasi JWT user (auth.getUser) di kodenya.

function allowedOrigins(): string[] {
  const raw = Deno.env.get("ALLOWED_ORIGINS") ??
    Deno.env.get("ALLOWED_ORIGIN") ?? "";
  return raw
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin.length > 0);
}

export function getCorsHeaders(req?: Request): Record<string, string> {
  const origins = allowedOrigins();
  const requestOrigin = req?.headers.get("Origin")?.replace(/\/+$/, "");

  let allowOrigin: string;
  if (origins.length === 0) {
    // Fallback terdokumentasi di atas: belum dikonfigurasi.
    allowOrigin = "*";
  } else if (requestOrigin && origins.includes(requestOrigin)) {
    allowOrigin = requestOrigin;
  } else {
    // Origin tidak dikenal (atau request non-browser tanpa Origin):
    // jangan echo; browser akan memblokir origin yang tidak cocok.
    allowOrigin = origins[0];
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-Client-Info, Apikey, x-user-token, apikey",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
