'use client';
import { useState } from 'react';
import { RemoteImage } from '@/components/ui/remote-image';

import Link from 'next/link';
import {
  TrendingUp,
  Youtube,
  Clock,
  Eye,
  Sparkles,
  PenLine,
  Image as ImageIcon,
  Wand2,
  Upload,
  Video,
  Calendar,
  ChevronRight,
  AlertCircle,
  FolderKanban,
  FileEdit,
  Trash2,
  RefreshCw,
  Plus,
  Plug,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { YouTubeConnect } from '@/components/youtube/youtube-connect';
import { useYouTubeData } from '@/hooks/use-youtube-data';
import { useDashboardSummary } from '@/hooks/use-dashboard-summary';
import { EmptyState, formatNumber, formatBytes } from '@/components/dashboard/shared';
import {
  ComposedChart,
  Area,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const QUICK_ACTIONS = [
  { label: 'Pusat Integrasi', description: 'Hubungkan Facebook, YouTube, dan layanan lain', icon: Plug, href: '/dashboard/automation/integrations?tab=facebook' },
  { label: 'Upload Video', description: 'Terbitkan ke YouTube', icon: Upload, href: '/dashboard/publishing' },
  { label: 'Buat Naskah', description: 'Generator naskah AI Studio', icon: PenLine, href: '/dashboard/ai-studio?mode=script' },
  { label: 'Buat Thumbnail', description: 'Generator thumbnail', icon: ImageIcon, href: '/dashboard/thumbnail-studio' },
  { label: 'Optimasi SEO', description: 'Judul, deskripsi, dan tag', icon: Wand2, href: '/dashboard/seo-studio' },
  { label: 'Chat AI', description: 'Minta bantuan Muse', icon: Sparkles, href: '/dashboard/ai-studio?mode=chat' },
  { label: 'Riset Tren', description: 'Topik yang sedang naik', icon: TrendingUp, href: '/dashboard/research' },
];

const ACTIVITY_ICONS: Record<string, typeof Upload> = {
  created: PenLine,
  updated: FileEdit,
  trashed: Trash2,
  restored: FileEdit,
  duplicated: FileEdit,
  archived: FolderKanban,
};

const ACTIVITY_LABELS: Record<string, string> = {
  created: 'Dibuat',
  updated: 'Diperbarui',
  trashed: 'Dibuang ke sampah',
  restored: 'Dipulihkan',
  duplicated: 'Diduplikat',
  archived: 'Diarsipkan',
};

const STATUS_LABELS: Record<string, string> = {
  published: 'Terbit',
  scheduled: 'Terjadwal',
  archived: 'Arsip',
  draft: 'Draf',
};

const CONTENT_TYPE_LABELS: Record<string, string> = {
  video: 'Video',
  short: 'Short',
  shorts: 'Short',
  live: 'Live',
  post: 'Postingan',
};

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'baru saja';
  if (mins < 60) return `${mins} menit lalu`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  return `${days} hari lalu`;
}

function formatDateId(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-base font-semibold text-foreground">{children}</h2>
      {action}
    </div>
  );
}

function MetricCard({
  label,
  value,
  context,
  icon: Icon,
  href,
}: {
  label: string;
  value: React.ReactNode;
  context: string;
  icon: typeof Eye;
  href?: string;
}) {
  const body = (
    <Card className="h-full p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">{label}</p>
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{context}</p>
    </Card>
  );
  return href ? (
    <Link
      href={href}
      className="block h-full rounded-lg transition-colors hover:[&>div]:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {body}
    </Link>
  ) : (
    body
  );
}

const RANGE_OPTIONS = [7, 28, 90] as const;

const TRAFFIC_LABELS: Record<string, string> = {
  SHORTS: 'Feed Shorts',
  YT_SEARCH: 'Penelusuran YouTube',
  RELATED_VIDEO: 'Video terkait',
  BROWSE: 'Jelajah / beranda',
  SUBSCRIBER: 'Subscriber',
  YT_CHANNEL: 'Halaman channel',
  PLAYLIST: 'Playlist',
  EXT_URL: 'Situs eksternal',
  NO_LINK_OTHER: 'Lainnya',
  NOTIFICATION: 'Notifikasi',
  END_SCREEN: 'Layar akhir',
  YT_OTHER_PAGE: 'Halaman YouTube lain',
};

export default function DashboardPage() {
  const [rangeDays, setRangeDays] = useState<number>(28);
  const yt = useYouTubeData(rangeDays);
  const dash = useDashboardSummary();

  const todayLabel = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const watchMinutes = yt.analytics.reduce((sum, a) => sum + a.estimatedMinutesWatched, 0);
  const stats = yt.channelStats
    ? [
        {
          label: 'Total penayangan',
          value: formatNumber(Number(yt.channelStats.viewCount)),
          context: 'Sepanjang waktu di channel',
          icon: Eye,
        },
        {
          label: 'Subscriber',
          value: formatNumber(Number(yt.channelStats.subscriberCount)),
          context: 'Jumlah saat ini',
          icon: Youtube,
        },
        {
          label: 'Video',
          value: yt.channelStats.videoCount,
          context: 'Total video di channel',
          icon: Video,
        },
        {
          label: 'Waktu tonton',
          value: watchMinutes > 0 ? `${formatNumber(watchMinutes)} menit` : '—',
          context: `${rangeDays} hari terakhir (Analytics)`,
          icon: Clock,
        },
      ]
    : null;

  const chartData =
    yt.analytics.length > 0
      ? yt.analytics.map((a) => ({
          name: new Date(a.day).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
          penayangan: a.views,
          subscriber: a.subscribersGained - a.subscribersLost,
        }))
      : [];

  const ws = dash.workspace;
  const workspaceCards = ws
    ? [
        {
          label: 'Proyek aktif',
          value: (
            <>
              {ws.activeProjects}
              <span className="text-sm font-normal text-muted-foreground"> / {ws.totalProjects}</span>
            </>
          ),
          context: 'Dari total proyek',
          icon: FolderKanban,
          href: '/dashboard/projects',
        },
        {
          label: 'Konten draf',
          value: ws.draftContent,
          context: 'Belum diterbitkan',
          icon: FileEdit,
          href: '/dashboard/content/draft',
        },
        {
          label: 'Terjadwal',
          value: ws.scheduledContent,
          context: 'Menunggu jadwal terbit',
          icon: Calendar,
          href: '/dashboard/content/scheduled',
        },
        {
          label: 'Sudah terbit',
          value: ws.publishedContent,
          context: 'Konten yang sudah tayang',
          icon: Video,
          href: '/dashboard/content/published',
        },
      ]
    : [];

  const analyticsEmptyMessage =
    yt.connectionState === 'not_connected'
      ? 'Hubungkan YouTube untuk melihat data analitik channel Anda.'
      : yt.connectionState === 'connected_loading'
        ? 'Memuat data analitik…'
        : yt.connectionState === 'permission_missing'
          ? 'Izin YouTube Analytics belum diberikan. Hubungkan ulang akun YouTube Anda.'
          : yt.connectionState === 'token_expired'
            ? 'Token YouTube sedang diperbarui…'
            : yt.connectionState === 'api_error'
              ? 'Data analitik belum bisa diambil saat ini.'
              : 'Akun YouTube sudah terhubung, tetapi data analitik belum tersedia.';

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:p-6 lg:p-8">
      {/* Kepala halaman */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {todayLabel}
            {yt.channelStats && (
              <>
                {' · Channel '}
                <span className="font-medium text-foreground">{yt.channelStats.title}</span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center gap-1 rounded-md border border-border bg-card p-1" role="group" aria-label="Rentang analitik">
            <Calendar className="ml-1.5 h-4 w-4 text-muted-foreground" aria-hidden />
            {RANGE_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRangeDays(days)}
                aria-pressed={rangeDays === days}
                className={`h-7 min-w-11 rounded px-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  rangeDays === days
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {days} hari
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => yt.refresh()}
            disabled={yt.loading}
            title="Ambil angka channel terkini dan data analitik terbaru"
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${yt.loading ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </Button>
          <Button asChild size="sm" className="h-9">
            <Link href="/dashboard/ai-studio?mode=chat" title="Buka AI Studio — permintaan masuk antrean Muse">
              <Sparkles className="mr-2 h-4 w-4" aria-hidden />
              Buat dengan AI
            </Link>
          </Button>
        </div>
      </div>

      {/* Koneksi YouTube */}
      <YouTubeConnect />

      {/* Memuat data YouTube */}
      {yt.loading && (
        <div aria-busy="true" aria-label="Memuat data YouTube">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="p-5">
                <div className="h-4 w-24 animate-pulse rounded bg-muted" />
                <div className="mt-3 h-7 w-20 animate-pulse rounded bg-muted" />
                <div className="mt-2 h-3 w-28 animate-pulse rounded bg-muted/70" />
              </Card>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">Mengambil data YouTube…</p>
        </div>
      )}

      {/* Keadaan error / info YouTube */}
      {yt.error && !yt.loading && (
        <Card className="p-4 sm:p-5" role="status">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <AlertCircle
              className={`h-5 w-5 shrink-0 ${
                yt.connectionState === 'permission_missing' || yt.connectionState === 'token_expired'
                  ? 'text-warning'
                  : 'text-muted-foreground'
              }`}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              {yt.connectionState === 'permission_missing' ? (
                <>
                  <p className="text-sm font-medium text-foreground">Izin YouTube Analytics diperlukan</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    Hubungkan ulang akun YouTube Anda dan centang izin analitik agar data channel tampil di sini.
                  </p>
                  <Button asChild variant="outline" size="sm" className="mt-3">
                    <Link href="/dashboard/settings">Hubungkan ulang di Pengaturan</Link>
                  </Button>
                </>
              ) : yt.connectionState === 'token_expired' ? (
                <>
                  <p className="text-sm font-medium text-foreground">Token YouTube perlu diperbarui</p>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">{yt.error}</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => yt.refresh()}>
                    <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden /> Coba lagi
                  </Button>
                </>
              ) : yt.connectionState === 'api_error' ? (
                <>
                  <p className="text-sm font-medium text-foreground">Gagal mengambil data YouTube</p>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">{yt.error}</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => yt.refresh()}>
                    <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden /> Coba lagi
                  </Button>
                </>
              ) : yt.connectionState === 'connected_with_data' ? (
                <>
                  <p className="text-sm font-medium text-foreground">Menampilkan data dari sinkronisasi terakhir</p>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">{yt.error}</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => yt.refresh()}>
                    <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden /> Ambil data terbaru
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium text-foreground">Data YouTube belum tersedia</p>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">{yt.error}</p>
                </>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Metrik channel */}
      {stats && (
        <section aria-label="Metrik channel YouTube">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {stats.map((stat) => (
              <MetricCard key={stat.label} {...stat} />
            ))}
          </div>
        </section>
      )}

      {/* Ringkasan ruang kerja */}
      <section aria-label="Ringkasan ruang kerja">
        <SectionTitle>Ringkasan ruang kerja</SectionTitle>
        {dash.loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="p-5">
                <div className="h-4 w-24 animate-pulse rounded bg-muted" />
                <div className="mt-3 h-7 w-16 animate-pulse rounded bg-muted" />
                <div className="mt-2 h-3 w-28 animate-pulse rounded bg-muted/70" />
              </Card>
            ))}
          </div>
        ) : ws ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {workspaceCards.map((card) => (
              <MetricCard key={card.label} {...card} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={FolderKanban}
            title="Ruang kerja masih kosong"
            description="Buat proyek atau konten pertama Anda, ringkasannya akan muncul di sini."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild size="sm">
                  <Link href="/dashboard/projects">
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden /> Buat proyek
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href="/dashboard/content">Buat konten</Link>
                </Button>
              </div>
            }
          />
        )}
      </section>

      {/* Aksi cepat */}
      <section aria-label="Aksi cepat">
        <SectionTitle>Aksi cepat</SectionTitle>
        <Card className="p-2 sm:p-3">
          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {QUICK_ACTIONS.map((action) => (
              <li key={action.label}>
                <Link
                  href={action.href}
                  className="flex min-h-11 items-center gap-3 rounded-md px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                    <action.icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{action.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{action.description}</span>
                  </span>
                  <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      {/* Grafik + sumber trafik */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4 sm:p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">Penayangan &amp; subscriber</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {rangeDays} hari terakhir dari YouTube Analytics · data Analytics
                tertunda ±2–3 hari dari YouTube, angka channel di atas terkini
                saat halaman dibuka
              </p>
            </div>
            <Link
              href="/dashboard/analytics"
              className="inline-flex items-center gap-0.5 text-sm font-medium text-primary hover:underline"
            >
              Lihat analitik <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
          {chartData.length > 0 ? (
            <>
              <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded bg-primary" aria-hidden /> Penayangan
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded bg-muted-foreground" aria-hidden /> Subscriber bersih
                </span>
              </div>
              <ResponsiveContainer width="100%" height={260}>
                <ComposedChart data={chartData} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                    axisLine={{ stroke: 'hsl(var(--border))' }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={40}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'hsl(var(--popover))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: '8px',
                      color: 'hsl(var(--popover-foreground))',
                      fontSize: 13,
                    }}
                    labelStyle={{ color: 'hsl(var(--muted-foreground))' }}
                    formatter={(value: number, name: string) => [
                      formatNumber(value),
                      name === 'penayangan' ? 'Penayangan' : 'Subscriber bersih',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="penayangan"
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    fill="hsl(var(--primary))"
                    fillOpacity={0.12}
                  />
                  <Line
                    type="monotone"
                    dataKey="subscriber"
                    stroke="hsl(var(--muted-foreground))"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </>
          ) : (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 px-4 text-center">
              <p className="max-w-sm text-sm text-muted-foreground">{analyticsEmptyMessage}</p>
              {(yt.connectionState === 'not_connected' || yt.connectionState === 'permission_missing') && (
                <Button asChild size="sm" variant="outline">
                  <Link href="/dashboard/settings">
                    {yt.connectionState === 'not_connected' ? 'Hubungkan YouTube' : 'Hubungkan ulang YouTube'}
                  </Link>
                </Button>
              )}
            </div>
          )}
        </Card>

        <Card className="p-4 sm:p-5">
          <h2 className="text-base font-semibold text-foreground">Sumber trafik</h2>
          <p className="mb-4 mt-0.5 text-sm text-muted-foreground">{rangeDays} hari terakhir</p>
          {yt.trafficSources.length > 0 ? (
            <ul className="space-y-3.5">
              {yt.trafficSources.slice(0, 6).map((source) => {
                const max = yt.trafficSources[0]?.views || 1;
                return (
                  <li key={source.source}>
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate text-muted-foreground">{TRAFFIC_LABELS[source.source] ?? source.source}</span>
                      <span className="shrink-0 font-medium tabular-nums text-foreground">
                        {formatNumber(source.views)}
                      </span>
                    </div>
                    <Progress value={(source.views / max) * 100} className="h-1.5" />
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 px-2 text-center">
              <p className="text-sm text-muted-foreground">
                {yt.connectionState === 'not_connected'
                  ? 'Hubungkan YouTube untuk melihat sumber trafik penonton.'
                  : yt.connectionState === 'connected_loading'
                    ? 'Memuat sumber trafik…'
                    : yt.connectionState === 'permission_missing'
                      ? 'Izin analitik diperlukan. Hubungkan ulang akun YouTube Anda.'
                      : yt.connectionState === 'token_expired'
                        ? 'Token YouTube sedang diperbarui…'
                        : yt.connectionState === 'api_error'
                          ? 'Sumber trafik belum bisa diambil saat ini.'
                          : 'Akun YouTube sudah terhubung, tetapi data trafik belum tersedia.'}
              </p>
              {(yt.connectionState === 'not_connected' || yt.connectionState === 'permission_missing') && (
                <Button asChild size="sm" variant="outline">
                  <Link href="/dashboard/settings">
                    {yt.connectionState === 'not_connected' ? 'Hubungkan YouTube' : 'Hubungkan ulang YouTube'}
                  </Link>
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Konten terakhir + aktivitas */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4 sm:p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-foreground">Konten terakhir</h2>
            <Link
              href="/dashboard/content"
              className="inline-flex items-center gap-0.5 text-sm font-medium text-primary hover:underline"
            >
              Lihat semua <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
          {dash.loading ? (
            <div className="space-y-2" aria-busy="true">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-md bg-muted/60" />
              ))}
            </div>
          ) : dash.recentContent.length > 0 ? (
            <ul className="divide-y divide-border">
              {dash.recentContent.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/dashboard/content/detail?id=${item.id}`}
                    className="flex items-center gap-3 rounded-md px-2 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-4"
                  >
                    <span className="relative block h-12 w-20 shrink-0 overflow-hidden rounded-md bg-muted sm:h-14 sm:w-24">
                      {item.thumbnail_url ? (
                        <RemoteImage src={item.thumbnail_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center">
                          <Video className="h-5 w-5 text-muted-foreground" aria-hidden />
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {formatDateId(item.updated_at)} ·{' '}
                        {CONTENT_TYPE_LABELS[item.content_type] ?? item.content_type}
                      </span>
                    </span>
                    <Badge
                      variant="secondary"
                      className={
                        'hidden shrink-0 font-normal sm:inline-flex ' +
                        (item.status === 'published'
                          ? 'bg-success/10 text-success'
                          : item.status === 'scheduled'
                            ? 'bg-primary/10 text-primary'
                            : item.status === 'archived'
                              ? 'bg-muted text-muted-foreground'
                              : 'bg-warning/10 text-warning')
                      }
                    >
                      {STATUS_LABELS[item.status] ?? item.status}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
              <p className="max-w-sm text-sm text-muted-foreground">
                Belum ada konten. Buat konten pertama Anda agar muncul di sini.
              </p>
              <Button asChild size="sm">
                <Link href="/dashboard/content">
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden /> Buat konten
                </Link>
              </Button>
            </div>
          )}
        </Card>

        <Card className="p-4 sm:p-5">
          <h2 className="mb-3 text-base font-semibold text-foreground">Aktivitas terakhir</h2>
          {dash.loading ? (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-md bg-muted/60" />
              ))}
            </div>
          ) : dash.activities.length > 0 ? (
            <ul className="space-y-4">
              {dash.activities.map((activity) => {
                const Icon = ACTIVITY_ICONS[activity.action] || FileEdit;
                const label = ACTIVITY_LABELS[activity.action] ?? activity.action;
                return (
                  <li key={activity.id} className="flex gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm text-foreground">
                        <span className="font-medium">{label}</span>
                        {activity.content_title ? `: ${activity.content_title}` : ''}
                      </span>
                      {activity.detail && (
                        <span className="mt-0.5 block text-xs text-muted-foreground">{activity.detail}</span>
                      )}
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {timeAgo(activity.created_at)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Belum ada aktivitas. Perubahan konten akan tercatat di sini.
            </p>
          )}
        </Card>
      </div>

      {/* Jadwal, antrean AI, penyimpanan */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-foreground">Jadwal terdekat</h2>
            <Link href="/dashboard/calendar" className="text-sm font-medium text-primary hover:underline">
              Kalender
            </Link>
          </div>
          {dash.loading ? (
            <div className="space-y-2" aria-busy="true">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded-md bg-muted/60" />
              ))}
            </div>
          ) : dash.upcoming.length > 0 ? (
            <ul className="space-y-1">
              {dash.upcoming.map((item) => (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    className="flex min-h-11 items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex h-10 w-12 shrink-0 items-center justify-center rounded-md bg-muted px-1 text-center text-[11px] font-medium leading-tight text-foreground">
                      {item.scheduled_date
                        ? new Date(item.scheduled_date).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                          })
                        : '—'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {item.scheduled_date
                          ? `${new Date(item.scheduled_date).toLocaleTimeString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })} · `
                          : ''}
                        {CONTENT_TYPE_LABELS[item.type] ?? item.type}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
              <p className="text-sm text-muted-foreground">Belum ada jadwal terbit.</p>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/calendar">Buka kalender konten</Link>
              </Button>
            </div>
          )}
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-foreground">Antrean AI Studio</h2>
            <Link href="/dashboard/ai-studio" className="text-sm font-medium text-primary hover:underline">
              Buka AI Studio
            </Link>
          </div>
          {dash.aiUsage ? (
            <div className="space-y-3">
              <Link
                href="/dashboard/ai-studio"
                className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-2.5 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-medium text-foreground">Menunggu Muse</span>
                <span className="text-lg font-semibold tabular-nums text-primary">
                  {formatNumber(dash.aiUsage.pending)}
                </span>
              </Link>
              <dl className="space-y-2 text-sm">
                {[
                  { label: 'Sedang dikerjakan', used: dash.aiUsage.inProgress },
                  { label: 'Selesai', used: dash.aiUsage.done },
                  { label: 'Gagal', used: dash.aiUsage.failed },
                  { label: 'Total pekerjaan', used: dash.aiUsage.total },
                ].map((usage) => (
                  <div key={usage.label} className="flex items-center justify-between">
                    <dt className="text-muted-foreground">{usage.label}</dt>
                    <dd className="font-medium tabular-nums text-foreground">{formatNumber(usage.used)}</dd>
                  </div>
                ))}
              </dl>
              {dash.aiUsage.byKind.length > 0 && (
                <div className="border-t border-border pt-3">
                  <p className="mb-2 text-xs font-medium text-muted-foreground">Per jenis pekerjaan</p>
                  <dl className="space-y-1.5 text-sm">
                    {dash.aiUsage.byKind.map((k) => (
                      <div key={k.kind} className="flex items-center justify-between">
                        <dt className="capitalize text-muted-foreground">{k.kind}</dt>
                        <dd className="font-medium tabular-nums text-foreground">{formatNumber(k.count)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
              <p className="text-sm text-muted-foreground">
                Belum ada pekerjaan AI. Minta Muse membuat naskah, hook, atau thumbnail dari AI Studio.
              </p>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/ai-studio?mode=chat">Mulai dari Chat AI</Link>
              </Button>
            </div>
          )}
        </Card>

        <Card className="p-4 sm:p-5">
          <h2 className="mb-3 text-base font-semibold text-foreground">Penyimpanan aset</h2>
          {dash.storage && dash.storage.totalBytes > 0 ? (
            <>
              <div className="mb-4 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Total aset tercatat</span>
                <span className="font-medium tabular-nums text-foreground">
                  {formatBytes(dash.storage.totalBytes)}
                </span>
              </div>
              <ul className="space-y-3 text-sm">
                {[
                  { label: 'Video', size: dash.storage.video, bar: 'bg-primary' },
                  { label: 'Gambar', size: dash.storage.image, bar: 'bg-muted-foreground/70' },
                  { label: 'Audio', size: dash.storage.audio, bar: 'bg-muted-foreground/45' },
                  { label: 'Lainnya', size: dash.storage.other, bar: 'bg-muted-foreground/25' },
                ].map((item) => {
                  const share = Math.round((item.size / dash.storage!.totalBytes) * 100);
                  return (
                    <li key={item.label}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${item.bar}`} aria-hidden />
                          {item.label}
                        </span>
                        <span className="font-medium tabular-nums text-foreground">
                          {formatBytes(item.size)}{' '}
                          <span className="text-xs font-normal text-muted-foreground">({share}%)</span>
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className={`h-full rounded-full ${item.bar}`} style={{ width: `${share}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                Batang menunjukkan porsi dari total aset tercatat, bukan kuota penyimpanan (kuota tidak
                diketahui dari data ini).
              </p>
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
              <p className="text-sm text-muted-foreground">Belum ada aset yang diunggah.</p>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/assets">Buka pustaka media</Link>
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
