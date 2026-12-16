'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NAV_LINKS } from '@/lib/landing-data';
import { BrandMark } from '@/components/landing/brand-mark';

export default function LandingNav() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <nav
        className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8"
        aria-label="Navigasi utama"
      >
        <BrandMark />

        <div className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="hidden items-center gap-2 md:flex">
          <Button asChild variant="ghost" size="sm">
            <Link href="/auth/sign-in">Masuk</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/auth/sign-up">Buat akun</Link>
          </Button>
        </div>

        <button
          type="button"
          className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
          onClick={() => setMobileOpen((open) => !open)}
          aria-expanded={mobileOpen}
          aria-controls="menu-mobile"
          aria-label={mobileOpen ? 'Tutup menu' : 'Buka menu'}
        >
          {mobileOpen ? (
            <X className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Menu className="h-6 w-6" aria-hidden="true" />
          )}
        </button>
      </nav>

      {mobileOpen && (
        <div
          id="menu-mobile"
          className="border-t border-border bg-background px-4 py-3 sm:px-6 md:hidden"
        >
          <div className="mx-auto flex w-full max-w-6xl flex-col">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-11 items-center rounded-md px-2 text-base font-medium text-foreground hover:bg-muted"
              >
                {link.label}
              </a>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-4 pb-2">
              <Button asChild variant="outline" className="min-h-11 w-full">
                <Link href="/auth/sign-in">Masuk</Link>
              </Button>
              <Button asChild className="min-h-11 w-full">
                <Link href="/auth/sign-up">Buat akun</Link>
              </Button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
