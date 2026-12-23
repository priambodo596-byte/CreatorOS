'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Loader2, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/auth-context';
import { BrandMark } from '@/components/landing/brand-mark';
import {
  checkout,
  formatIdr,
  listActivePlans,
  myOrders,
  type BillingOrder,
  type BillingPlan,
  type BillingSubscription,
  type CheckoutResult,
} from '@/lib/billing';

/**
 * Halaman pembelian publik CreatorOS.
 * Paket dibaca dari database (diatur pemilik di dashboard).
 * Membeli wajib akun terdaftar: belum login diarahkan masuk/daftar
 * lalu kembali ke sini. Checkout membuat pesanan tersimpan;
 * pembayaran gateway bila pemilik sudah mengisinya, selain itu
 * manual dengan instruksi pemilik dan konfirmasi pemilik.
 */

function formatTanggal(iso: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

const STATUS_LABEL: Record<BillingOrder['status'], string> = {
  pending_payment: 'Menunggu pembayaran/konfirmasi',
  paid: 'Lunas, akses aktif',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
  refunded: 'Dikembalikan',
};

export default function BeliPage() {
  const { user, loading: authLoading } = useAuth();
  const [plans, setPlans] = useState<BillingPlan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResult | null>(null);
  const [orders, setOrders] = useState<BillingOrder[]>([]);
  const [subs, setSubs] = useState<BillingSubscription[]>([]);

  const loadMine = useCallback(async () => {
    if (!user) return;
    try {
      const mine = await myOrders();
      setOrders(mine.orders);
      setSubs(mine.subscriptions);
    } catch {
      // Pesanan saya gagal dimuat tidak menghalangi halaman paket.
    }
  }, [user]);

  useEffect(() => {
    listActivePlans()
      .then(setPlans)
      .catch((e) => setError(e instanceof Error ? e.message : 'Gagal memuat paket.'));
  }, []);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  async function buy(plan: BillingPlan) {
    setBuyingId(plan.id);
    setError(null);
    try {
      const res = await checkout(plan.id);
      setResult(res);
      await loadMine();
      if (res.paymentUrl) window.location.href = res.paymentUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Checkout gagal. Coba lagi.');
    } finally {
      setBuyingId(null);
    }
  }

  const activeSub = subs.find(
    (s) => s.status === 'active' && new Date(s.ends_at).getTime() > Date.now(),
  );

  return (
    <main className="min-h-dvh bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" aria-label="CreatorOS">
            <BrandMark />
          </Link>
          <div className="flex items-center gap-2">
            {user ? (
              <Button asChild size="sm">
                <Link href="/dashboard">Ke dashboard</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm" className="min-h-11">
                  <Link href="/auth/sign-in?next=/beli">Masuk</Link>
                </Button>
                <Button asChild size="sm" className="min-h-11">
                  <Link href="/auth/sign-up?next=/beli">Buat akun</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight">Paket CreatorOS</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Pilih paket, masuk dengan akun terdaftar, lalu selesaikan pembayaran.
          Akses aktif setelah pembayaran terkonfirmasi.
        </p>

        {activeSub && (
          <Card className="mt-6 border-primary/40 p-4">
            <p className="text-sm">
              Langganan aktifmu: <strong>{activeSub.plan_name}</strong> sampai{' '}
              <strong>{formatTanggal(activeSub.ends_at)}</strong>. Membeli lagi
              memperpanjang masa aktifnya.
            </p>
          </Card>
        )}

        {error && (
          <p role="alert" className="mt-6 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}

        {result && (
          <Card className="mt-6 p-4" role="status">
            <h2 className="font-semibold">Pesanan {result.order.order_code} dibuat</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {result.order.plan_name} — {formatIdr(Number(result.order.amount_idr))} untuk{' '}
              {result.order.duration_days} hari.
            </p>
            {result.paymentUrl ? (
              <p className="mt-2 text-sm">Kamu diarahkan ke halaman pembayaran gateway.</p>
            ) : result.paymentCode ? (
              <div className="mt-3 space-y-2 text-sm">
                <p>
                  Selesaikan pembayaran DANA/QRIS dengan kode pembayaran ini.
                  Akses aktif otomatis setelah DANA mengonfirmasi lunas.
                </p>
                <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 font-mono text-xs">
                  {result.paymentCode}
                </pre>
              </div>
            ) : (
              <div className="mt-3 space-y-3 text-sm">
                <p>
                  Pembayaran saat ini <strong>manual</strong>: selesaikan pembayaran
                  sesuai instruksi di bawah, lalu pemilik mengonfirmasi dan aksesmu
                  aktif. Status pesananmu: menunggu konfirmasi.
                </p>
                {result.gatewayError && (
                  <p className="text-muted-foreground">
                    Catatan: pembayaran otomatis sedang tidak bisa dipakai ({result.gatewayError}),
                    jadi pesanan ini dialihkan ke manual.
                  </p>
                )}
                {result.qrisImageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={result.qrisImageUrl}
                    alt="Kode QRIS pembayaran CreatorOS"
                    className="w-full max-w-xs rounded-md border border-border"
                  />
                )}
                {result.manualInstructions ? (
                  <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 font-sans">
                    {result.manualInstructions}
                  </pre>
                ) : (
                  <p className="text-muted-foreground">
                    Instruksi pembayaran belum diisi pemilik. Pesananmu tetap tercatat;
                    hubungi pemilik CreatorOS untuk menyelesaikan pembayaran.
                  </p>
                )}
                <p>
                  Cantumkan kode pesanan <strong>{result.order.order_code}</strong> pada
                  keterangan transfer agar mudah dicocokkan.
                </p>
              </div>
            )}
          </Card>
        )}

        {plans === null ? (
          <p className="mt-10 flex items-center gap-2 text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat paket…
          </p>
        ) : plans.length === 0 ? (
          <Card className="mt-10 p-6 text-center">
            <h2 className="font-semibold">Paket belum dibuka</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Pemilik CreatorOS belum mengaktifkan paket pembelian. Buat akun dulu,
              nanti paket yang dibuka akan tampil di halaman ini.
            </p>
            {!user && (
              <Button asChild className="mt-4 min-h-11">
                <Link href="/auth/sign-up?next=/beli">Buat akun</Link>
              </Button>
            )}
          </Card>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => (
              <Card key={plan.id} className="flex flex-col p-5">
                <h2 className="text-lg font-semibold">{plan.name}</h2>
                {plan.description && (
                  <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
                )}
                <p className="mt-4 text-3xl font-bold">{formatIdr(Number(plan.price_idr))}</p>
                <p className="text-sm text-muted-foreground">per {plan.duration_days} hari</p>
                {Array.isArray(plan.features) && plan.features.length > 0 && (
                  <ul className="mt-4 space-y-2 text-sm">
                    {plan.features.map((f) => (
                      <li key={f} className="flex gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-auto pt-5">
                  {authLoading ? (
                    <Button disabled className="min-h-11 w-full">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                      Memeriksa akun…
                    </Button>
                  ) : user ? (
                    <Button
                      className="min-h-11 w-full"
                      disabled={buyingId !== null}
                      onClick={() => buy(plan)}
                    >
                      {buyingId === plan.id ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <ShoppingCart className="mr-2 h-4 w-4" aria-hidden="true" />
                      )}
                      Beli {plan.name}
                    </Button>
                  ) : (
                    <Button asChild className="min-h-11 w-full">
                      <Link href="/auth/sign-up?next=/beli">
                        Buat akun untuk membeli
                      </Link>
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}

        {user && orders.length > 0 && (
          <section className="mt-12">
            <h2 className="text-xl font-semibold">Pesanan saya</h2>
            <div className="mt-4 space-y-3">
              {orders.map((o) => (
                <Card key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {o.plan_name} · {formatIdr(Number(o.amount_idr))}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {o.order_code} · {formatTanggal(o.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={o.status === 'paid' ? 'default' : 'secondary'}>
                      {STATUS_LABEL[o.status]}
                    </Badge>
                    {o.status === 'pending_payment' && o.payment_url && (
                      <Button asChild size="sm" className="min-h-11">
                        <a href={o.payment_url}>Bayar sekarang</a>
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </section>
        )}
      </section>
    </main>
  );
}
