'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import LandingNav from '@/components/landing/landing-nav';
import LandingHero from '@/components/landing/landing-hero';
import LandingFeatures from '@/components/landing/landing-features';
import LandingHowItWorks from '@/components/landing/landing-how-it-works';
import {
  LandingCTA,
  LandingFAQ,
} from '@/components/landing/landing-sections';
import LandingFooter from '@/components/landing/landing-footer';
import { BrandMark } from '@/components/landing/brand-mark';
import { OAuthCallbackHandler } from '@/components/youtube/oauth-callback-handler';
import {
  DEFAULT_LANDING_CONTENT,
  fetchLandingContent,
  type LandingContent,
} from '@/lib/landing-content';

function LoadingScreen({ message }: { message: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-4">
      <BrandMark />
      <p
        role="status"
        aria-live="polite"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {message}
      </p>
    </div>
  );
}

/**
 * Pintu halaman awal:
 * - Sesi masih dicek -> layar memuat netral (landing tidak berkedip).
 * - Sudah login -> langsung diarahkan ke /dashboard.
 * - Belum login -> landing ditampilkan.
 *
 * Pengecualian: callback OAuth YouTube mendarat di "/?code=..." saat
 * pengguna sudah login. Selama parameter code/error ada, redirect tidak
 * dijalankan supaya OAuthCallbackHandler bisa menukar code tersebut;
 * handler itu sendiri yang menavigasi ke dashboard setelah selesai.
 */
export default function LandingGate() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isOAuthCallback =
    searchParams.has('code') || searchParams.has('error');

  // Jaring pengaman: kalau pengecekan sesi menggantung (mis. jaringan
  // bermasalah), tampilkan landing daripada layar memuat selamanya.
  // Bila sesi ternyata ada, efek redirect di bawah tetap berjalan.
  const [sessionCheckTimedOut, setSessionCheckTimedOut] = useState(false);

  // Konten halaman utama dari Supabase (diedit lewat dashboard).
  // Landing ditahan di layar memuat sampai konten tiba supaya judul
  // hasil suntingan tidak berkedip dari versi bawaan; bila database
  // lambat/gagal, fallback ke konten bawaan setelah 4 detik.
  const [content, setContent] = useState<LandingContent | null>(null);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) setContent((prev) => prev ?? DEFAULT_LANDING_CONTENT);
    }, 4000);
    fetchLandingContent().then((fetched) => {
      if (!cancelled) setContent(fetched);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSessionCheckTimedOut(true), 5000);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    // user terisi berarti sesi ada, apa pun status loading-nya.
    if (user && !isOAuthCallback) {
      router.replace('/dashboard');
    }
  }, [user, isOAuthCallback, router]);

  if (isOAuthCallback) {
    return (
      <>
        <OAuthCallbackHandler />
        <LoadingScreen message="Memproses koneksi YouTube…" />
      </>
    );
  }

  if ((loading && !sessionCheckTimedOut) || (!user && !content)) {
    return <LoadingScreen message="Memuat CreatorOS…" />;
  }

  if (user) {
    return <LoadingScreen message="Sudah masuk. Mengarahkan ke dashboard…" />;
  }

  return (
    <div className="min-h-dvh overflow-x-clip bg-background text-foreground">
      <LandingNav />
      <main>
        <LandingHero content={content ?? DEFAULT_LANDING_CONTENT} />
        <LandingFeatures content={content ?? DEFAULT_LANDING_CONTENT} />
        <LandingHowItWorks />
        <LandingFAQ />
        <LandingCTA content={content ?? DEFAULT_LANDING_CONTENT} />
      </main>
      <LandingFooter />
    </div>
  );
}
