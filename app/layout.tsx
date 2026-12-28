import './globals.css';
import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import { Toaster } from '@/components/ui/sonner';
import { Toaster as RadixToaster } from '@/components/ui/toaster';
import { AuthProvider } from '@/lib/auth-context';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});
const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

// metadataBase menentukan URL absolut Open Graph/Twitter. Set
// NEXT_PUBLIC_SITE_URL ke domain final saat deploy (lihat .env.example);
// fallback localhost hanya untuk pengembangan lokal.
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'CreatorOS — YouTube Content Studio',
  icons: { icon: '/logo-creatoros.png', apple: '/logo-creatoros-192.png' },
  description:
    'Studio konten YouTube pribadi: riset tren, antrean AI Studio, thumbnail, SEO, kalender konten, analitik hasil sync, dan publishing.',
  openGraph: {
    title: 'CreatorOS — YouTube Content Studio',
    description:
      'Riset, script, thumbnail, SEO, analitik, dan publishing YouTube dalam satu studio pribadi.',
    type: 'website',
    url: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CreatorOS — YouTube Content Studio',
    description:
      'Riset, script, thumbnail, SEO, analitik, dan publishing YouTube dalam satu studio pribadi.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <body
        className={`${inter.variable} ${spaceGrotesk.variable} min-h-dvh bg-background font-sans text-foreground antialiased`}
      >
        <AuthProvider>
          {children}
          <Toaster position="top-center" />
          {/* useToast (Radix) dipakai mayoritas dashboard; tanpa viewport
              ini semua toast sukses/gagal tidak pernah tampil (bug
              "klik Mulai tidak ada reaksi", 28 Des 2026). */}
          <RadixToaster />
        </AuthProvider>
      </body>
    </html>
  );
}
