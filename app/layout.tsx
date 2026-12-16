import './globals.css';
import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import { Toaster } from '@/components/ui/sonner';
import { AuthProvider } from '@/lib/auth-context';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-display',
});

// metadataBase menentukan URL absolut Open Graph/Twitter. Set
// NEXT_PUBLIC_SITE_URL ke domain final saat deploy (lihat .env.example);
// fallback localhost hanya untuk pengembangan lokal.
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'CreatorOS — YouTube Content Studio',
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
    <html lang="id" className="dark">
      <body
        className={`${inter.variable} ${spaceGrotesk.variable} font-sans antialiased`}
      >
        <AuthProvider>
          {children}
          <Toaster
            position="bottom-right"
            toastOptions={{
              style: {
                background: 'hsl(240 10% 5.5%)',
                border: '1px solid hsl(240 4% 16%)',
                color: 'hsl(0 0% 98%)',
              },
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
