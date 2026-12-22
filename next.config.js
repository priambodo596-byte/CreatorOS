/** @type {import('next').NextConfig} */

// Security headers. Jaga sinkron dengan netlify.toml dan
// ~/workspace/creatoros-server/nginx.conf (yang benar-benar menyajikan
// creatoros.biz.id dari VPS).
// CSP: connect-src dipersempit ke Supabase (REST/Auth/Storage/Realtime)
// + Google APIs; img/media tetap https: karena thumbnail/video remote
// datang dari banyak host. script/style 'unsafe-inline' masih dibutuhkan
// runtime Next.js (skrip inline hidrasi pada ekspor statis) dan style
// inline komponen; 'unsafe-eval' TIDAK diizinkan di produksi.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  // Inline event handler (onclick=...) diblokir total; React memakai
  // addEventListener, jadi ini aman dan menutup jalur injeksi handler.
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.googleapis.com",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  // frame hanya srcDoc email (sandbox) + blob; data: tidak lagi diizinkan.
  "frame-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=()',
  },
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
];

const nextConfig = {
  images: { unoptimized: true },
  experimental: {
    // Kurangi First Load JS halaman studio/analytics yang mengimpor
    // banyak ikon/primitif chart.
    optimizePackageImports: ['lucide-react', 'recharts', 'date-fns'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

module.exports = nextConfig;
