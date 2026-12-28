import Link from 'next/link';
import { NAV_LINKS } from '@/lib/landing-data';
import { BrandMark } from '@/components/landing/brand-mark';

export default function LandingFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-10 sm:px-6 md:flex-row md:items-start md:justify-between lg:px-8">
        <div className="min-w-0">
          <BrandMark />
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Workspace pribadi untuk mengelola channel YouTube: riset tren,
            AI Studio, editor video, Upload Center, dan analytics.
          </p>
        </div>

        <nav
          className="flex flex-wrap gap-x-6 gap-y-2"
          aria-label="Tautan footer"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="flex min-h-11 items-center rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
            >
              {link.label}
            </a>
          ))}
          <Link
            href="/auth/sign-in"
            className="flex min-h-11 items-center rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
          >
            Masuk
          </Link>
          <Link
            href="/auth/sign-up"
            className="flex min-h-11 items-center rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
          >
            Buat akun
          </Link>
          <Link
            href="/terms"
            className="flex min-h-11 items-center rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
          >
            Terms of Service
          </Link>
          <Link
            href="/privacy"
            className="flex min-h-11 items-center rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
          >
            Privacy Policy
          </Link>
        </nav>
      </div>
    </footer>
  );
}
