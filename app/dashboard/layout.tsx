'use client';

import { Suspense, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import DashboardSidebar from '@/components/dashboard/sidebar';
import { DashboardTopbar } from '@/components/dashboard/topbar';
import { AICopilot } from '@/components/dashboard/ai-copilot';
import { JobProcessCenter } from '@/components/ai-studio/job-process';
import { Loader2 } from 'lucide-react';

/**
 * Sidebar & topbar membaca query string (mode AI Studio) untuk indikator
 * halaman aktif, jadi keduanya dibungkus Suspense. Fallback menjaga
 * dimensi shell yang sama agar tidak ada lompatan layout saat hidrasi.
 */
function SidebarFallback() {
  return (
    <>
      <div
        aria-hidden
        className="sticky top-0 hidden h-[100dvh] w-64 shrink-0 border-r border-border bg-card lg:block"
      />
      <div
        aria-hidden
        className="fixed left-3 top-1.5 z-40 h-11 w-11 rounded-md border border-border bg-card shadow-sm lg:hidden"
      />
    </>
  );
}

function TopbarFallback() {
  return <div aria-hidden className="sticky top-0 z-20 h-14 border-b border-border bg-card" />;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.push('/auth/sign-in');
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
        <p className="text-sm text-muted-foreground">Memuat CreatorOS…</p>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background text-foreground">
      <Suspense fallback={<SidebarFallback />}>
        <DashboardSidebar />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Suspense fallback={<TopbarFallback />}>
          <DashboardTopbar />
        </Suspense>
        <main className="min-w-0 flex-1 overflow-x-clip overflow-y-auto scrollbar-thin">
          {children}
        </main>
      </div>
      <AICopilot />
      <JobProcessCenter />
    </div>
  );
}
