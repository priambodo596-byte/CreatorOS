import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Card className="w-full max-w-lg border border-border bg-card p-6 text-center shadow-xs">
        <h1 className="text-lg font-semibold text-foreground">Halaman tidak ditemukan</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tautan yang kamu buka tidak ada atau sudah dipindah. Periksa lagi
          alamatnya, atau kembali ke dashboard.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href="/dashboard">
            <Button size="sm">Kembali ke Dashboard</Button>
          </Link>
          <Link href="/dashboard/content">
            <Button variant="outline" size="sm">Lihat daftar konten</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
