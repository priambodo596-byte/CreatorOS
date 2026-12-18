'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { APP_LOGO_EVENT, fetchAppLogoUrl } from '@/lib/landing-content';

/**
 * Logo aplikasi CreatorOS. Bila Rio mengunggah logo di Pengaturan >
 * Halaman Utama, gambar itu dipakai di sini dan sebagai favicon;
 * bila belum, tampil logo bawaan CreatorOS (public/logo-creatoros.svg).
 */
export function useAppLogo(): string | null {
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAppLogoUrl().then((url) => {
      if (!cancelled) setLogoUrl(url);
    });
    const onChange = (event: Event) => {
      setLogoUrl((event as CustomEvent<string | null>).detail);
    };
    window.addEventListener(APP_LOGO_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(APP_LOGO_EVENT, onChange);
    };
  }, []);

  // Favicon mengikuti logo unggahan, atau logo bawaan CreatorOS.
  useEffect(() => {
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = logoUrl ?? '/logo-creatoros.png';
  }, [logoUrl]);

  return logoUrl;
}

export const DEFAULT_LOGO_SRC = '/logo-creatoros.svg';

export function AppLogoImage({
  className,
}: {
  className?: string;
  iconClassName?: string;
}) {
  const logoUrl = useAppLogo();
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logoUrl ?? DEFAULT_LOGO_SRC}
      alt="Logo CreatorOS"
      className={cn('shrink-0 rounded-lg object-contain', className)}
    />
  );
}

export function BrandMark({
  href = '/',
  className,
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'inline-flex min-h-11 min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        className,
      )}
      aria-label="CreatorOS — halaman awal"
    >
      <AppLogoImage className="h-9 w-9" />
      <span className="truncate text-lg font-semibold tracking-tight text-foreground">
        CreatorOS
      </span>
    </Link>
  );
}
