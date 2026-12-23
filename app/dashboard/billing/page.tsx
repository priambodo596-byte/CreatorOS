'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { PageHeader, EmptyState, ErrorState, LoadingState } from '@/components/dashboard/shared';
import {
  cancelOrder,
  confirmOrder,
  deletePlan,
  formatIdr,
  ownerBillingOverview,
  savePaymentSettings,
  savePlan,
  type BillingPlan,
  type OwnerBillingOverview,
} from '@/lib/billing';

/**
 * Dashboard pemilik untuk pembelian CreatorOS: paket & harga,
 * pesanan masuk, konfirmasi pembayaran manual (mengaktifkan
 * langganan pembeli), pengaturan pembayaran (manual/QRIS atau
 * gateway Midtrans/Xendit/DANA Enterprise yang kredensialnya diisi pemilik di
 * sini dan tersimpan terenkripsi server-side), laporan penjualan.
 * Hanya pemilik; server menolak akun lain.
 */

function formatTanggal(iso: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso)) + ' WIB';
}

interface PlanForm {
  id?: string;
  slug: string;
  name: string;
  description: string;
  priceIdr: string;
  durationDays: string;
  features: string;
  isActive: boolean;
  sortOrder: string;
}

const EMPTY_PLAN: PlanForm = {
  slug: '', name: '', description: '', priceIdr: '', durationDays: '30',
  features: '', isActive: false, sortOrder: '0',
};

export default function BillingOwnerPage() {
  const { toast } = useToast();
  const [data, setData] = useState<OwnerBillingOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState<PlanForm>(EMPTY_PLAN);
  const [gateway, setGateway] = useState<'manual' | 'midtrans' | 'xendit' | 'dana'>('manual');
  const [manualInstructions, setManualInstructions] = useState('');
  const [qrisImageUrl, setQrisImageUrl] = useState('');
  const [midtransProduction, setMidtransProduction] = useState(false);
  const [midtransKey, setMidtransKey] = useState('');
  const [xenditKey, setXenditKey] = useState('');
  const [xenditCallback, setXenditCallback] = useState('');
  const [danaProduction, setDanaProduction] = useState(false);
  const [danaMerchantId, setDanaMerchantId] = useState('');
  const [danaClientId, setDanaClientId] = useState('');
  const [danaSubMerchantId, setDanaSubMerchantId] = useState('');
  const [danaExternalStoreId, setDanaExternalStoreId] = useState('');
  const [danaMcc, setDanaMcc] = useState('');
  const [danaPrivateKey, setDanaPrivateKey] = useState('');
  const [danaPublicKey, setDanaPublicKey] = useState('');

  const load = useCallback(async () => {
    try {
      const overview = await ownerBillingOverview();
      setData(overview);
      setError(null);
      setGateway(overview.settings.gateway);
      setManualInstructions(overview.settings.manualInstructions);
      setQrisImageUrl(overview.settings.qrisImageUrl);
      setMidtransProduction(overview.settings.midtransIsProduction);
      setDanaProduction(overview.settings.danaIsProduction);
      setDanaMerchantId(overview.settings.danaMerchantId);
      setDanaClientId(overview.settings.danaClientId);
      setDanaSubMerchantId(overview.settings.danaSubMerchantId);
      setDanaExternalStoreId(overview.settings.danaExternalStoreId);
      setDanaMcc(overview.settings.danaMcc);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat data pembelian.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function run(key: string, fn: () => Promise<unknown>, success: string) {
    setBusy(key);
    try {
      await fn();
      toast({ title: success });
      await load();
    } catch (e) {
      toast({
        title: 'Gagal',
        description: e instanceof Error ? e.message : 'Coba lagi.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  }

  function editPlan(plan: BillingPlan) {
    setPlanForm({
      id: plan.id,
      slug: plan.slug,
      name: plan.name,
      description: plan.description,
      priceIdr: String(plan.price_idr),
      durationDays: String(plan.duration_days),
      features: (plan.features ?? []).join('\n'),
      isActive: plan.is_active,
      sortOrder: String(plan.sort_order),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (!data && !error) return <LoadingState message="Memuat data pembelian…" />;
  if (error && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Pembelian & Paket" description="Kontrol paket, pesanan, dan pembayaran CreatorOS." />
        <ErrorState message={error} />
      </div>
    );
  }
  if (!data) return null;

  const webhookUrl = 'https://yjobfhnjitsfaaijwggv.supabase.co/functions/v1/billing-webhook';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pembelian & Paket"
        description="Halaman pembelian publik di /beli. Atur paket dan pembayaran di sini, konfirmasi pesanan manual untuk mengaktifkan akses pembeli."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Total penjualan lunas', formatIdr(data.report.totalRevenueIdr)],
          ['Pesanan lunas', String(data.report.paidOrders)],
          ['Menunggu konfirmasi', String(data.report.pendingOrders)],
          ['Langganan aktif', String(data.report.activeSubscriptions)],
        ].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-bold">{value}</p>
          </Card>
        ))}
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Pesanan masuk</h2>
          <Button variant="outline" size="sm" className="min-h-11" onClick={() => void load()}>
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" /> Muat ulang
          </Button>
        </div>
        {data.orders.length === 0 ? (
          <EmptyState description="Belum ada pesanan. Pesanan dari halaman /beli akan muncul di sini." />
        ) : (
          <div className="space-y-3">
            {data.orders.map((o) => (
              <Card key={o.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {o.plan_name} · {formatIdr(Number(o.amount_idr))} · {o.duration_days} hari
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {o.order_code} · {o.user_email} · {formatTanggal(o.created_at)} ·{' '}
                      {o.payment_method === 'manual' ? 'Manual'
                        : o.payment_method === 'dana' ? 'DANA Enterprise' : o.payment_method}
                    </p>
                    {o.buyer_note && <p className="mt-1 text-sm">Catatan pembeli: {o.buyer_note}</p>}
                    {o.status === 'paid' && o.paid_at && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        Lunas {formatTanggal(o.paid_at)}
                        {o.confirmed_by ? ` · dikonfirmasi ${o.confirmed_by}` : ''}
                      </p>
                    )}
                  </div>
                  <Badge variant={o.status === 'paid' ? 'default' : 'secondary'}>
                    {o.status === 'pending_payment' ? 'Menunggu konfirmasi'
                      : o.status === 'paid' ? 'Lunas'
                      : o.status === 'cancelled' ? 'Dibatalkan' : o.status}
                  </Badge>
                </div>
                {o.status === 'pending_payment' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm" className="min-h-11" disabled={busy !== null}
                      onClick={() => run(`confirm-${o.id}`, () => confirmOrder(o.id),
                        'Pembayaran dikonfirmasi, langganan pembeli aktif.')}
                    >
                      {busy === `confirm-${o.id}` && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                      Konfirmasi lunas & aktifkan
                    </Button>
                    <Button
                      size="sm" variant="outline" className="min-h-11" disabled={busy !== null}
                      onClick={() => run(`cancel-${o.id}`, () => cancelOrder(o.id), 'Pesanan dibatalkan.')}
                    >
                      Batalkan pesanan
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Paket</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {data.plans.map((plan) => (
            <Card key={plan.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{plan.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatIdr(Number(plan.price_idr))} / {plan.duration_days} hari · slug {plan.slug}
                  </p>
                </div>
                <Badge variant={plan.is_active ? 'default' : 'secondary'}>
                  {plan.is_active ? 'Aktif dijual' : 'Tidak dijual'}
                </Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="min-h-11" onClick={() => editPlan(plan)}>
                  Ubah
                </Button>
                <Button
                  size="sm" variant="outline" className="min-h-11" disabled={busy !== null}
                  onClick={() => run(`toggle-${plan.id}`, () => savePlan({
                    id: plan.id, slug: plan.slug, name: plan.name,
                    description: plan.description, priceIdr: Number(plan.price_idr),
                    durationDays: plan.duration_days, features: plan.features ?? [],
                    isActive: !plan.is_active, sortOrder: plan.sort_order,
                  }), plan.is_active ? 'Paket dinonaktifkan.' : 'Paket diaktifkan.')}
                >
                  {plan.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                </Button>
                <Button
                  size="sm" variant="ghost" className="min-h-11" disabled={busy !== null}
                  onClick={() => run(`del-${plan.id}`, () => deletePlan(plan.id), 'Paket dihapus.')}
                >
                  <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" /> Hapus
                </Button>
              </div>
            </Card>
          ))}
        </div>

        <Card className="p-4">
          <h3 className="font-semibold">{planForm.id ? 'Ubah paket' : 'Tambah paket'}</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="plan-name">Nama paket</Label>
              <Input id="plan-name" className="min-h-11" value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan-slug">Slug (huruf kecil, tanpa spasi)</Label>
              <Input id="plan-slug" className="min-h-11" value={planForm.slug}
                onChange={(e) => setPlanForm({ ...planForm, slug: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan-price">Harga (Rp)</Label>
              <Input id="plan-price" className="min-h-11" inputMode="numeric" value={planForm.priceIdr}
                onChange={(e) => setPlanForm({ ...planForm, priceIdr: e.target.value.replace(/[^0-9]/g, '') })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan-days">Masa aktif (hari)</Label>
              <Input id="plan-days" className="min-h-11" inputMode="numeric" value={planForm.durationDays}
                onChange={(e) => setPlanForm({ ...planForm, durationDays: e.target.value.replace(/[^0-9]/g, '') })} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="plan-desc">Deskripsi</Label>
              <Input id="plan-desc" className="min-h-11" value={planForm.description}
                onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="plan-features">Fitur (satu per baris)</Label>
              <Textarea id="plan-features" rows={4} value={planForm.features}
                onChange={(e) => setPlanForm({ ...planForm, features: e.target.value })} />
            </div>
            <div className="flex items-center gap-3">
              <Switch id="plan-active" checked={planForm.isActive}
                onCheckedChange={(v) => setPlanForm({ ...planForm, isActive: v })} />
              <Label htmlFor="plan-active">Aktif dijual di /beli</Label>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              className="min-h-11" disabled={busy !== null}
              onClick={() => run('save-plan', async () => {
                await savePlan({
                  id: planForm.id, slug: planForm.slug, name: planForm.name,
                  description: planForm.description,
                  priceIdr: Number(planForm.priceIdr || 0),
                  durationDays: Number(planForm.durationDays || 30),
                  features: planForm.features.split('\n').map((f) => f.trim()).filter(Boolean),
                  isActive: planForm.isActive,
                  sortOrder: Number(planForm.sortOrder || 0),
                });
                setPlanForm(EMPTY_PLAN);
              }, 'Paket tersimpan.')}
            >
              {busy === 'save-plan'
                ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                : <Plus className="mr-2 h-4 w-4" aria-hidden="true" />}
              Simpan paket
            </Button>
            {planForm.id && (
              <Button variant="outline" className="min-h-11" onClick={() => setPlanForm(EMPTY_PLAN)}>
                Batal ubah
              </Button>
            )}
          </div>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Sistem pembayaran</h2>
        <Card className="p-4">
          <p className="text-sm text-muted-foreground">
            Selama gateway belum diisi, checkout berjalan manual: pembeli melihat
            instruksi di bawah ini, lalu kamu mengonfirmasi pesanan di atas.
            Kredensial gateway tersimpan terenkripsi di server dan tidak pernah
            ditampilkan lagi; kolom kosong berarti mempertahankan yang tersimpan.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="gateway">Metode aktif</Label>
              <select
                id="gateway"
                className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={gateway}
                onChange={(e) => setGateway(e.target.value as typeof gateway)}
              >
                <option value="manual">Manual (transfer / QRIS, konfirmasi pemilik)</option>
                <option value="midtrans">Midtrans (Snap, otomatis)</option>
                <option value="xendit">Xendit (Invoice, otomatis)</option>
                <option value="dana">DANA Enterprise (hosted checkout, otomatis)</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="qris-url">URL gambar QRIS (opsional, mode manual)</Label>
              <Input id="qris-url" className="min-h-11" value={qrisImageUrl}
                onChange={(e) => setQrisImageUrl(e.target.value)} placeholder="https://…" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="manual-instructions">Instruksi pembayaran manual</Label>
              <Textarea id="manual-instructions" rows={4} value={manualInstructions}
                onChange={(e) => setManualInstructions(e.target.value)}
                placeholder="Contoh: Transfer ke BCA 1234567890 a.n. … atau scan QRIS, cantumkan kode pesanan." />
            </div>
            <div className="space-y-2">
              <Label htmlFor="midtrans-key">
                Server Key Midtrans {data.settings.midtransConfigured ? '(sudah terisi)' : '(belum diisi)'}
              </Label>
              <Input id="midtrans-key" type="password" autoComplete="off" className="min-h-11"
                value={midtransKey} onChange={(e) => setMidtransKey(e.target.value)}
                placeholder="Tempel Server Key di sini" />
            </div>
            <div className="flex items-center gap-3 pt-6">
              <Switch id="midtrans-prod" checked={midtransProduction}
                onCheckedChange={setMidtransProduction} />
              <Label htmlFor="midtrans-prod">Midtrans produksi (mati = sandbox)</Label>
            </div>
            <div className="space-y-2">
              <Label htmlFor="xendit-key">
                Secret Key Xendit {data.settings.xenditConfigured ? '(sudah terisi)' : '(belum diisi)'}
              </Label>
              <Input id="xendit-key" type="password" autoComplete="off" className="min-h-11"
                value={xenditKey} onChange={(e) => setXenditKey(e.target.value)}
                placeholder="Tempel Secret Key di sini" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="xendit-callback">
                Callback Token Xendit {data.settings.xenditCallbackConfigured ? '(sudah terisi)' : '(belum diisi)'}
              </Label>
              <Input id="xendit-callback" type="password" autoComplete="off" className="min-h-11"
                value={xenditCallback} onChange={(e) => setXenditCallback(e.target.value)}
                placeholder="Tempel Callback Token di sini" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <p className="pt-2 text-sm font-semibold">DANA Enterprise</p>
              <p className="text-sm text-muted-foreground">
                Dari Merchant Portal DANA (sandbox: dashboard.dana.id/sandbox):
                Merchant ID, Client ID (X-PARTNER-ID), private key merchant
                format PEM PKCS#8 (pasangan public key-nya diunggah ke DANA),
                dan public key DANA untuk verifikasi webhook. External Store ID
                wajib bila QRIS aktif di akun DANA-mu. Kunci tersimpan terenkripsi
                di server dan tidak ditampilkan lagi; jangan kirim lewat chat.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="dana-merchant">Merchant ID DANA</Label>
              <Input id="dana-merchant" className="min-h-11" autoComplete="off"
                value={danaMerchantId} onChange={(e) => setDanaMerchantId(e.target.value)}
                placeholder="Contoh: 216620000020928274717" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dana-client">Client ID DANA (X-PARTNER-ID)</Label>
              <Input id="dana-client" className="min-h-11" autoComplete="off"
                value={danaClientId} onChange={(e) => setDanaClientId(e.target.value)}
                placeholder="Client ID dari Merchant Portal" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dana-store">External Store ID (wajib untuk QRIS)</Label>
              <Input id="dana-store" className="min-h-11" autoComplete="off"
                value={danaExternalStoreId} onChange={(e) => setDanaExternalStoreId(e.target.value)}
                placeholder="Dari menu sub-merchant/store DANA" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dana-sub">Sub Merchant ID (opsional, agregator)</Label>
              <Input id="dana-sub" className="min-h-11" autoComplete="off"
                value={danaSubMerchantId} onChange={(e) => setDanaSubMerchantId(e.target.value)}
                placeholder="Kosongkan bila bukan agregator" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dana-mcc">MCC (opsional)</Label>
              <Input id="dana-mcc" className="min-h-11" autoComplete="off" inputMode="numeric"
                value={danaMcc} onChange={(e) => setDanaMcc(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="Kode kategori usaha dari DANA" />
            </div>
            <div className="flex items-center gap-3 pt-6">
              <Switch id="dana-prod" checked={danaProduction}
                onCheckedChange={setDanaProduction} />
              <Label htmlFor="dana-prod">DANA produksi (mati = sandbox)</Label>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="dana-private">
                Private key merchant DANA (PEM PKCS#8){' '}
                {data.settings.danaPrivateKeyConfigured ? '(sudah terisi)' : '(belum diisi)'}
              </Label>
              <Textarea id="dana-private" rows={4} autoComplete="off" className="font-mono text-xs"
                value={danaPrivateKey} onChange={(e) => setDanaPrivateKey(e.target.value)}
                placeholder="-----BEGIN PRIVATE KEY----- … tempel di sini, kosong = pertahankan" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="dana-public">
                Public key DANA (PEM, untuk webhook){' '}
                {data.settings.danaPublicKeyConfigured ? '(sudah terisi)' : '(belum diisi)'}
              </Label>
              <Textarea id="dana-public" rows={4} autoComplete="off" className="font-mono text-xs"
                value={danaPublicKey} onChange={(e) => setDanaPublicKey(e.target.value)}
                placeholder="-----BEGIN PUBLIC KEY----- … tempel di sini, kosong = pertahankan" />
            </div>
          </div>
          <p className="mt-4 break-all text-sm text-muted-foreground">
            URL webhook untuk Midtrans (Payment Notification URL) dan Xendit
            (Invoices callback): <span className="font-mono">{webhookUrl}</span>.
            Untuk DANA Enterprise, URL notifikasi Finish Notify-nya:{' '}
            <span className="font-mono">https://creatoros.biz.id/v1.0/debit/notify</span>{' '}
            (sudah otomatis dikirim saat checkout; daftarkan juga di Merchant
            Portal DANA bila diminta). Pembayaran lunas dari gateway
            mengaktifkan langganan pembeli otomatis.
          </p>
          <Button
            className="mt-4 min-h-11" disabled={busy !== null}
            onClick={() => run('save-pay', async () => {
              await savePaymentSettings({
                gateway, manualInstructions, qrisImageUrl,
                midtransIsProduction: midtransProduction,
                midtransServerKey: midtransKey || undefined,
                xenditSecretKey: xenditKey || undefined,
                xenditCallbackToken: xenditCallback || undefined,
                danaIsProduction: danaProduction,
                danaMerchantId, danaClientId, danaSubMerchantId,
                danaExternalStoreId, danaMcc,
                danaPrivateKey: danaPrivateKey || undefined,
                danaPublicKey: danaPublicKey || undefined,
              });
              setMidtransKey(''); setXenditKey(''); setXenditCallback('');
              setDanaPrivateKey(''); setDanaPublicKey('');
            }, 'Pengaturan pembayaran tersimpan.')}
          >
            {busy === 'save-pay' && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            Simpan pengaturan pembayaran
          </Button>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Langganan pembeli</h2>
        {data.subscriptions.length === 0 ? (
          <EmptyState description="Belum ada langganan. Konfirmasi pesanan lunas akan mengaktifkannya di sini." />
        ) : (
          <div className="space-y-3">
            {data.subscriptions.map((s) => (
              <Card key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">{s.plan_name} · {s.user_email}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatTanggal(s.starts_at)} sampai {formatTanggal(s.ends_at)}
                  </p>
                </div>
                <Badge variant={
                  s.status === 'active' && new Date(s.ends_at).getTime() > Date.now()
                    ? 'default' : 'secondary'
                }>
                  {s.status === 'active' && new Date(s.ends_at).getTime() > Date.now()
                    ? 'Aktif' : 'Berakhir'}
                </Badge>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
