import Link from 'next/link';
import { Youtube } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Logo CreatorOS: kotak solid warna primer + ikon YouTube + nama.
 * Dipakai di nav, footer, layar memuat, dan halaman auth supaya
 * tampilannya seragam.
 */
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
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Youtube className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="truncate text-lg font-semibold tracking-tight text-foreground">
        CreatorOS
      </span>
    </Link>
  );
}
