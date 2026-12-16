/** @type {import('next').NextConfig} */

// Security headers (P2 audit). CSP sengaja masih mengizinkan https:/wss:
// untuk connect-src dan https: untuk img/media karena aplikasi memanggil
// Supabase (REST/Auth/Storage/Realtime) dan menampilkan thumbnail remote
// dari banyak host. Persempit ke domain Supabase + host gambar final saat
// launching. script/style 'unsafe-inline' dibutuhkan runtime Next.js dan
// style inline komponen; jangan tambah 'unsafe-eval' untuk produksi.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=()',
  },
];

const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: { unoptimized: true },
  swcMinify: false,
  experimental: {
    workerThreads: false,
    cpus: 1,
    // P2: kurangi First Load JS halaman studio/analytics yang mengimpor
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
