import Link from 'next/link';
import { BrandMark } from '@/components/landing/brand-mark';

/**
 * Kerangka halaman legal publik CreatorOS (Terms of Service dan
 * Privacy Policy). Halaman ini harus bisa dibuka tanpa login karena
 * ditautkan dari formulir peninjauan aplikasi platform (mis. TikTok
 * for Developers) dan footer halaman utama.
 */

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export function LegalPage({
  title,
  updated,
  intro,
  sections,
}: {
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" aria-label="CreatorOS">
            <BrandMark />
          </Link>
          <nav className="flex gap-4 text-sm font-medium" aria-label="Legal">
            <Link
              href="/terms"
              className="flex min-h-11 items-center text-muted-foreground transition-colors hover:text-foreground"
            >
              Terms
            </Link>
            <Link
              href="/privacy"
              className="flex min-h-11 items-center text-muted-foreground transition-colors hover:text-foreground"
            >
              Privacy
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Last updated: {updated}
        </p>
        <p className="mt-6 leading-relaxed text-muted-foreground">{intro}</p>

        {sections.map((section) => (
          <section key={section.heading} className="mt-8">
            <h2 className="text-lg font-semibold">{section.heading}</h2>
            {section.paragraphs.map((paragraph, index) => (
              <p
                key={index}
                className="mt-3 leading-relaxed text-muted-foreground"
              >
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 text-sm text-muted-foreground sm:px-6">
          CreatorOS · Contact:{' '}
          <a
            href="mailto:halo@creatoros.biz.id"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            halo@creatoros.biz.id
          </a>
        </div>
      </footer>
    </div>
  );
}
