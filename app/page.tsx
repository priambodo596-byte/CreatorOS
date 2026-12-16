import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import LandingGate from '@/components/landing/landing-gate';
import { BrandMark } from '@/components/landing/brand-mark';

// Halaman awal. LandingGate memeriksa sesi login: pengguna yang sudah
// masuk diarahkan ke /dashboard, yang belum masuk melihat landing.
// Fallback Suspense memakai layar memuat netral yang sama supaya tidak
// ada kedipan tampilan sebelum status sesi diketahui.
export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-4">
          <BrandMark />
          <p
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Memuat CreatorOS…
          </p>
        </div>
      }
    >
      <LandingGate />
    </Suspense>
  );
}
