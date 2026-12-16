'use client';

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Calendar,
  Loader2,
  AlertCircle,
  RefreshCw,
  Wallet,
  Gauge,
  Eye,
  Youtube,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useYouTubeSync } from '@/hooks/use-youtube-sync';
import { useToast } from '@/hooks/use-toast';
import {
  getConnection,
  hasMonetaryScope,
  startYouTubeOAuth,
} from '@/lib/youtube';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  StatCard,
  formatNumber,
} from '@/components/dashboard/shared';
import { Inbox } from 'lucide-react';

// ---------------------------------------------------------------------------
// Revenue: estimatedRevenue dari YouTube Analytics sync saja, tidak dikarang
// dari RPM. Metrik ini butuh izin monetary
// (yt-analytics-monetary.readonly): koneksi lama yang dibuat sebelum izin
// itu diminta harus reconnect sekali (tombol di halaman ini / Integrations)
// lalu sync lagi. estimatedRevenue 0/kosong BUKAN bukti channel belum
// monetisasi atau revenue $0 — bisa juga izin belum ada. Sebaliknya,
// setelah izin aktif pun channel yang belum monetisasi/YPP bisa tetap $0.
// RPM di bawah diturunkan dari revenue asli / views asli bila datanya ada;
// CPM tidak tersedia dari data ini.
function rowRevenue(row: { estimatedRevenue?: number }): number {
  return typeof row.estimatedRevenue === 'number' && row.estimatedRevenue > 0
    ? row.estimatedRevenue
    : 0;
}

function formatCurrency(n: number): string {
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getWeekKey(dateStr: string): string {
  const d = new Date(dateStr);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday as start
  const monday = new Date(d.setDate(diff));
  return monday.toISOString().slice(0, 10);
}

function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7); // YYYY-MM
}

function getYearKey(dateStr: string): string {
  return dateStr.slice(0, 4); // YYYY
}

// ---------------------------------------------------------------------------
// Chart tooltip
// ---------------------------------------------------------------------------
function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div
      style={{
        background: 'hsl(240 10% 5.5%)',
        border: '1px solid hsl(240 4% 16%)',
        borderRadius: '8px',
      }}
      className="px-3 py-2 text-xs"
    >
      <p className="mb-1 font-medium text-foreground">{label}</p>
      {payload.map((entry: any, i: number) => (
        <p key={i} style={{ color: entry.color }} className="font-medium">
          {entry.name}: {formatCurrency(entry.value)}
        </p>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export default function RevenueAnalyticsPage() {
  const sync = useYouTubeSync();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState('daily');
  // Status izin pendapatan dari scope koneksi tersimpan. null = belum
  // diketahui (belum termuat / tidak ada koneksi / gagal dibaca) — UI
  // menyebutnya apa adanya, tidak mengklaim aktif atau belum.
  const [monetaryScope, setMonetaryScope] = useState<boolean | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getConnection()
      .then((conn) => {
        if (cancelled) return;
        setConnected(Boolean(conn));
        setMonetaryScope(conn ? hasMonetaryScope(conn.scope) : null);
      })
      .catch(() => {
        if (cancelled) return;
        setConnected(null);
        setMonetaryScope(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      await startYouTubeOAuth();
    } catch (e: any) {
      setReconnecting(false);
      toast({
        title: 'Reconnect gagal dimulai',
        description: e?.message ?? 'Tidak bisa membuka persetujuan Google.',
        variant: 'destructive',
      });
    }
  };

  const reconnectButton = (
    <Button size="sm" onClick={handleReconnect} disabled={reconnecting}>
      {reconnecting ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <Youtube className="mr-2 h-4 w-4" />
      )}
      {reconnecting
        ? 'Mengarahkan ke Google…'
        : 'Reconnect YouTube (izin pendapatan)'}
    </Button>
  );

  const loading = sync.loading;
  const error = sync.error;
  const analytics = useMemo(() => sync.analytics ?? [], [sync.analytics]);
  const hasRevenue = analytics.some((r) => rowRevenue(r) > 0);

  // -------------------------------------------------------------------------
  // Compute all revenue data from real analytics rows
  // -------------------------------------------------------------------------
  const computed = useMemo(() => {
    if (!analytics.length) {
      return {
        daily: [],
        weekly: [],
        monthly: [],
        yearly: [],
        total28d: 0,
        avgRpm: 0,
        avgCpm: 0,
        revenuePerDay: 0,
        bestDay: null as null | { day: string; revenue: number },
      };
    }

    // Daily
    const daily = analytics.map((row) => ({
      name: formatShortDate(row.day),
      revenue: rowRevenue(row),
      views: row.views,
      rawDate: row.day,
    }));

    // Weekly aggregation
    const weeklyMap = new Map<string, { name: string; revenue: number }>();
    for (const row of analytics) {
      const wk = getWeekKey(row.day);
      const existing = weeklyMap.get(wk);
      const rev = rowRevenue(row);
      if (existing) {
        existing.revenue += rev;
      } else {
        weeklyMap.set(wk, {
          name: formatShortDate(wk),
          revenue: rev,
        });
      }
    }
    const weekly = Array.from(weeklyMap.values());

    // Monthly aggregation
    const monthlyMap = new Map<string, { name: string; revenue: number }>();
    for (const row of analytics) {
      const mk = getMonthKey(row.day);
      const existing = monthlyMap.get(mk);
      const rev = rowRevenue(row);
      if (existing) {
        existing.revenue += rev;
      } else {
        const d = new Date(row.day + 'T00:00:00');
        monthlyMap.set(mk, {
          name: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
          revenue: rev,
        });
      }
    }
    const monthly = Array.from(monthlyMap.values());

    // Yearly aggregation
    const yearlyMap = new Map<string, { name: string; revenue: number }>();
    for (const row of analytics) {
      const yk = getYearKey(row.day);
      const existing = yearlyMap.get(yk);
      const rev = rowRevenue(row);
      if (existing) {
        existing.revenue += rev;
      } else {
        yearlyMap.set(yk, { name: yk, revenue: rev });
      }
    }
    const yearly = Array.from(yearlyMap.values());

    // Total revenue 28 hari terakhir data sync (getSyncedAnalytics sudah
    // memfilter rentang itu; slice(-28) menjaga label tetap benar).
    const sorted = [...analytics].sort((a, b) => a.day.localeCompare(b.day));
    const last28 = sorted.slice(-28);
    const total28d = last28.reduce((sum, r) => sum + rowRevenue(r), 0);

    // Average RPM derived from real revenue / real views (CPM unavailable)
    const totalViews = analytics.reduce((s, r) => s + r.views, 0);
    const totalRevenue = analytics.reduce((s, r) => s + rowRevenue(r), 0);
    const avgRpm = totalViews > 0 ? (totalRevenue / totalViews) * 1000 : 0;
    const avgCpm = 0; // CPM tidak tersedia dari data sync ini; tidak ditampilkan sebagai angka

    const revenuePerDay = analytics.length > 0 ? totalRevenue / analytics.length : 0;

    // Best performing day
    let bestDay: null | { day: string; revenue: number } = null;
    for (const row of analytics) {
      const rev = rowRevenue(row);
      if (!bestDay || rev > bestDay.revenue) {
        bestDay = { day: row.day, revenue: rev };
      }
    }

    return { daily, weekly, monthly, yearly, total28d, avgRpm, avgCpm, revenuePerDay, bestDay };
  }, [analytics]);

  // -------------------------------------------------------------------------
  // Refresh handler
  // -------------------------------------------------------------------------
  const handleRefresh = () => {
    sync.refresh();
    toast({ title: 'Refreshing data', description: 'Fetching latest analytics from the database.' });
  };

  const handleSync = async () => {
    try {
      const result = await sync.triggerSync();
      toast({
        title: 'Sync selesai',
        description:
          result?.analyticsSync?.message ??
          'Data terbaru diambil dari YouTube.',
      });
    } catch (e: any) {
      toast({
        title: 'Sync failed',
        description: e?.message ?? 'Could not trigger sync.',
        variant: 'destructive',
      });
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Pendapatan"
        description="Revenue (estimatedRevenue) dari YouTube Analytics hasil sync, 28 hari terakhir. Halaman ini tidak mengarang angka dari RPM. Revenue hanya terisi setelah izin pendapatan diberikan lewat reconnect lalu sync; channel yang belum monetisasi/YPP bisa tetap $0."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={handleRefresh} disabled={loading}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Muat ulang
            </Button>
            <Button size="sm" onClick={handleSync} disabled={sync.syncing}>
              {sync.syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {sync.syncing ? 'Syncing…' : 'Sync Now'}
            </Button>
          </div>
        }
      />

      {/* Status izin pendapatan */}
      <Card className="bg-card border border-border shadow-xs p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
            <div>
              <p className="text-sm font-medium">
                {connected === false
                  ? 'YouTube belum terhubung'
                  : monetaryScope === true
                    ? 'Izin pendapatan aktif'
                    : monetaryScope === false
                      ? 'Izin pendapatan belum aktif — Revenue masih kosong karena ini'
                      : 'Status izin pendapatan belum diketahui'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {connected === false
                  ? 'Hubungkan YouTube dulu; persetujuan Google termasuk izin laporan pendapatan agar Revenue bisa ditampilkan.'
                  : monetaryScope === true
                    ? 'estimatedRevenue diambil saat sync. Klik Sync Now untuk memperbarui. Bila tetap $0, channel kemungkinan belum monetisasi/YPP, belum ada pendapatan pada rentang ini, atau data Google belum tersedia.'
                    : monetaryScope === false
                      ? 'Reconnect akan mengarahkanmu ke Google untuk menyetujui izin laporan pendapatan (yt-analytics-monetary.readonly). Koneksi lama tetap utuh sampai persetujuan baru berhasil — tidak perlu disconnect. Setelah reconnect, klik Sync Now agar Revenue terisi.'
                      : 'Status scope koneksi tidak bisa dibaca saat ini. Bila Revenue kosong, coba reconnect izin pendapatan; koneksi lama tetap utuh sampai persetujuan baru di Google berhasil, lalu sync lagi.'}
              </p>
            </div>
          </div>
          {monetaryScope !== true && reconnectButton}
        </div>
      </Card>

      {/* Loading */}
      {loading && (
        <Card className="bg-card border border-border shadow-xs p-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Loading revenue data…</span>
          </div>
        </Card>
      )}

      {/* Error */}
      {error && !loading && (
        <ErrorState message={error} onRetry={handleRefresh} />
      )}

      {/* Empty */}
      {!loading && !error && analytics.length === 0 && (
        <EmptyState
          icon={Inbox}
          title="Belum ada data analitik"
          description="Sync channel untuk melihat revenue asli (estimatedRevenue) dari YouTube Analytics. Bila izin pendapatan belum aktif, reconnect dulu lalu sync."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {monetaryScope !== true && reconnectButton}
              <Button size="sm" variant="outline" onClick={handleSync} disabled={sync.syncing}>
                {sync.syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {sync.syncing ? 'Syncing…' : 'Sync Channel'}
              </Button>
            </div>
          }
        />
      )}

      {!loading && !error && analytics.length > 0 && !hasRevenue && (
        <EmptyState
          icon={Wallet}
          title={
            monetaryScope === true
              ? 'Revenue masih $0 pada data tersync'
              : 'Revenue belum bisa diambil: izin pendapatan belum aktif'
          }
          description={
            monetaryScope === true
              ? 'Izin pendapatan sudah aktif dan analytics tersync, tapi estimatedRevenue masih 0. Ini bisa berarti channel belum monetisasi/YPP, belum ada pendapatan pada rentang ini, atau data pendapatan Google belum tersedia/terlambat. Sync ulang setelah ada pendapatan untuk memperbaruinya. Angka tidak dikarang dari RPM.'
              : 'Data analytics tersync ada, tapi estimatedRevenue semuanya 0/kosong karena izin pendapatan YouTube Analytics (yt-analytics-monetary.readonly) belum diberikan. Ini bukan bukti channel belum monetisasi atau revenue $0. Sync ulang saja tidak akan mengisinya: reconnect izin pendapatan dulu (kamu akan diarahkan ke Google; koneksi lama tetap utuh sampai persetujuan berhasil), lalu sync lagi. Angka revenue tidak dikarang dari RPM di halaman ini.'
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {monetaryScope !== true && reconnectButton}
              <Button size="sm" variant="outline" onClick={handleSync} disabled={sync.syncing}>
                {sync.syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {sync.syncing ? 'Syncing…' : 'Sync Ulang'}
              </Button>
            </div>
          }
        />
      )}

      {/* Main content */}
      {!loading && !error && analytics.length > 0 && hasRevenue && (
        <>
          {/* Stats grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total Revenue (28 hari terakhir, estimatedRevenue)"
              value={formatCurrency(computed.total28d)}
              icon={Wallet}
              color="text-success"
              bg="bg-success/10"
              delay={0}
            />
            <StatCard
              label="Avg RPM (dari revenue asli ÷ views)"
              value={`$${computed.avgRpm.toFixed(2)}`}
              icon={Gauge}
              color="text-primary"
              bg="bg-primary/10"
              delay={0.1}
            />
            <StatCard
              label="Avg CPM (belum tersedia)"
              value="—"
              icon={DollarSign}
              color="text-primary"
              bg="bg-primary/10"
              delay={0.2}
            />
            <StatCard
              label="Pendapatan / Hari"
              value={formatCurrency(computed.revenuePerDay)}
              icon={Calendar}
              color="text-info"
              bg="bg-info/10"
              delay={0.3}
            />
          </div>

          {/* Best day highlight */}
          {computed.bestDay && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.35 }}
            >
              <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-warning/10">
                      <TrendingUp className="h-5 w-5 text-warning" />
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground">Hari performa terbaik</p>
                      <p className="font-display text-lg font-semibold">
                        {new Date(computed.bestDay.day + 'T00:00:00').toLocaleDateString('en-US', {
                          weekday: 'long',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-2xl font-bold text-success">
                      {formatCurrency(computed.bestDay.revenue)}
                    </p>
                    <p className="text-xs text-muted-foreground">estimatedRevenue asli dari YouTube Analytics</p>
                  </div>
                </div>
              </Card>
            </motion.div>
          )}

          {/* Charts */}
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="bg-muted border border-border flex h-auto flex-wrap justify-start">
              <TabsTrigger value="daily">Harian</TabsTrigger>
              <TabsTrigger value="weekly">Mingguan</TabsTrigger>
              <TabsTrigger value="monthly">Bulanan</TabsTrigger>
              <TabsTrigger value="yearly">Tahunan</TabsTrigger>
            </TabsList>

            {/* Daily */}
            <TabsContent value="daily" className="space-y-4">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
              >
                <Card className="bg-card border border-border shadow-xs p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-semibold">Pendapatan Harian</h2>
                      <p className="text-sm text-muted-foreground">
                        Estimated earnings per day ({computed.daily.length} days)
                      </p>
                    </div>
                    <Badge variant="outline" className="text-xs">
                      <Eye className="mr-1 h-3 w-3" />
                      {formatNumber(
                        computed.daily.reduce((s, d) => s + d.views, 0),
                      )}{' '}
                      total views
                    </Badge>
                  </div>
                  <div className="h-[260px] sm:h-[320px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={computed.daily}>
                      <defs>
                        <linearGradient id="revDailyGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="hsl(142 71% 45%)" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="hsl(142 71% 45%)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                      <XAxis dataKey="name" stroke="hsl(240 5% 64.9%)" fontSize={12} interval="preserveStartEnd" minTickGap={24} />
                      <YAxis
                        stroke="hsl(240 5% 64.9%)"
                        fontSize={12}
                        tickFormatter={(v) => `$${v.toFixed(0)}`}
                      />
                      <Tooltip content={<ChartTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Revenue"
                        stroke="hsl(142 71% 45%)"
                        strokeWidth={2}
                        fill="url(#revDailyGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                  </div>
                </Card>
              </motion.div>
            </TabsContent>

            {/* Weekly */}
            <TabsContent value="weekly" className="space-y-4">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
              >
                <Card className="bg-card border border-border shadow-xs p-5">
                  <div className="mb-4">
                    <h2 className="font-display text-lg font-semibold">Pendapatan Mingguan</h2>
                    <p className="text-sm text-muted-foreground">
                      Estimated earnings per week ({computed.weekly.length} weeks)
                    </p>
                  </div>
                  <div className="h-[260px] sm:h-[320px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={computed.weekly}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                      <XAxis dataKey="name" stroke="hsl(240 5% 64.9%)" fontSize={12} interval="preserveStartEnd" minTickGap={24} />
                      <YAxis
                        stroke="hsl(240 5% 64.9%)"
                        fontSize={12}
                        tickFormatter={(v) => `$${v.toFixed(0)}`}
                      />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: 'hsl(240 4% 16% / 0.3)' }} />
                      <Bar
                        dataKey="revenue"
                        name="Revenue"
                        fill="hsl(346 77% 55%)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                  </div>
                </Card>
              </motion.div>
            </TabsContent>

            {/* Monthly */}
            <TabsContent value="monthly" className="space-y-4">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
              >
                <Card className="bg-card border border-border shadow-xs p-5">
                  <div className="mb-4">
                    <h2 className="font-display text-lg font-semibold">Pendapatan Bulanan</h2>
                    <p className="text-sm text-muted-foreground">
                      Estimated earnings per month ({computed.monthly.length} months)
                    </p>
                  </div>
                  <div className="h-[260px] sm:h-[320px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={computed.monthly}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                      <XAxis dataKey="name" stroke="hsl(240 5% 64.9%)" fontSize={12} interval="preserveStartEnd" minTickGap={24} />
                      <YAxis
                        stroke="hsl(240 5% 64.9%)"
                        fontSize={12}
                        tickFormatter={(v) => `$${v.toFixed(0)}`}
                      />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: 'hsl(240 4% 16% / 0.3)' }} />
                      <Bar
                        dataKey="revenue"
                        name="Revenue"
                        fill="hsl(265 83% 63%)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                  </div>
                </Card>
              </motion.div>
            </TabsContent>

            {/* Yearly */}
            <TabsContent value="yearly" className="space-y-4">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
              >
                <Card className="bg-card border border-border shadow-xs p-5">
                  <div className="mb-4">
                    <h2 className="font-display text-lg font-semibold">Pendapatan Tahunan</h2>
                    <p className="text-sm text-muted-foreground">
                      Estimated earnings per year ({computed.yearly.length} years)
                    </p>
                  </div>
                  <div className="h-[260px] sm:h-[320px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={computed.yearly}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                      <XAxis dataKey="name" stroke="hsl(240 5% 64.9%)" fontSize={12} interval="preserveStartEnd" minTickGap={24} />
                      <YAxis
                        stroke="hsl(240 5% 64.9%)"
                        fontSize={12}
                        tickFormatter={(v) => `$${v.toFixed(0)}`}
                      />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: 'hsl(240 4% 16% / 0.3)' }} />
                      <Bar
                        dataKey="revenue"
                        name="Revenue"
                        fill="hsl(217 91% 60%)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                  </div>
                </Card>
              </motion.div>
            </TabsContent>
          </Tabs>

          {/* Disclaimer */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
          >
            <Card className="bg-card border border-border shadow-xs p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  Angka di halaman ini adalah estimatedRevenue asli dari YouTube Analytics
                  hasil sync (nama metriknya memang &quot;estimated&quot; dari Google), bukan hitungan
                  RPM karangan. RPM diturunkan dari revenue asli dibagi views asli; CPM tidak
                  tersedia dari data ini. Channel yang belum monetisasi/YPP bisa tetap
                  menampilkan $0 meski izin pendapatan sudah aktif.
                </p>
              </div>
            </Card>
          </motion.div>
        </>
      )}
    </div>
  );
}
