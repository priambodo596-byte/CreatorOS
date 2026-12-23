'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { motion } from 'framer-motion';
import {
  Eye,
  MousePointerClick,
  Clock,
  Users,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  Globe,
  Sparkles,
  ThumbsUp,
  MessageCircle,
  Share2,
  Repeat,
  Calendar,
  Loader2,
  AlertCircle,
  RefreshCw,
  Youtube,
  Video,
  Zap,
  ListVideo,
  Hash,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { YouTubeConnect } from '@/components/youtube/youtube-connect';
import { AgentMonitoringCard } from '@/components/analytics/agent-monitoring-card';
import { useYouTubeSync } from '@/hooks/use-youtube-sync';
import { useYouTubeData } from '@/hooks/use-youtube-data';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

function parseDuration(duration: string): string {
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return '--';
  const h = match[1] ? `${match[1]}:` : '';
  const m = match[2]?.padStart(2, '0') || '00';
  const s = match[3]?.padStart(2, '0') || '00';
  return `${h}${m}:${s}`;
}

const COUNTRY_COLORS = [
  'hsl(175 77% 30%)', 'hsl(174 50% 42%)', 'hsl(173 58% 55%)',
  'hsl(240 5% 45%)', 'hsl(240 5% 60%)', 'hsl(240 5% 75%)',
];

export default function AnalyticsPage() {
  const sync = useYouTubeSync();
  const yt = useYouTubeData();

  const useSyncedData = sync.channel !== null;
  const channel = sync.channel;
  const analytics = useSyncedData ? sync.analytics : yt.analytics;
  const topVideos = useSyncedData
    ? sync.topVideos.map((v) => ({
        title: v.title,
        views: formatNumber(v.view_count),
        likeRate: `${((v.like_count / Math.max(v.view_count, 1)) * 100).toFixed(1)}%`,
        likes: formatNumber(v.like_count),
        comments: formatNumber(v.comment_count),
        isShort: v.is_short,
      }))
    : yt.videos.slice(0, 5).map((v) => ({
        title: v.title,
        views: formatNumber(v.viewCount),
        likeRate: `${((v.likeCount / Math.max(v.viewCount, 1)) * 100).toFixed(1)}%`,
        likes: formatNumber(v.likeCount),
        comments: formatNumber(v.commentCount),
        isShort: false,
      }));

  // Jendela 28 hari terakhir dari tanggal data terbaru, apa pun sumbernya
  // (sync sudah difilter getSyncedAnalytics; fallback live API ~31 hari),
  // supaya label "28 hari terakhir" selalu sesuai data yang dijumlahkan.
  const sortedAnalytics = [...analytics].sort((a, b) => a.day.localeCompare(b.day));
  const latestDay = sortedAnalytics[sortedAnalytics.length - 1]?.day;
  const windowStart = latestDay
    ? new Date(new Date(`${latestDay}T00:00:00Z`).getTime() - 27 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0]
    : '';
  const windowAnalytics = windowStart
    ? sortedAnalytics.filter((a) => a.day >= windowStart)
    : sortedAnalytics;

  const totalViews = windowAnalytics.reduce((sum, a) => sum + a.views, 0);
  const totalImpressions = windowAnalytics.reduce((sum, a) => sum + a.impressions, 0);
  // Real impressions CTR from sync, impression-weighted (not like/view).
  const avgCTR = totalImpressions > 0
    ? (windowAnalytics.reduce((sum, a) => sum + a.impressionsClickThroughRate * a.impressions, 0) / totalImpressions).toFixed(1)
    : '0';
  const totalWatchMinutes = windowAnalytics.reduce((sum, a) => sum + a.estimatedMinutesWatched, 0);
  const totalLikes = windowAnalytics.reduce((sum, a) => sum + a.likes, 0);
  const totalComments = windowAnalytics.reduce((sum, a) => sum + a.comments, 0);
  const totalShares = windowAnalytics.reduce((sum, a) => sum + a.shares, 0);
  const netSubs = windowAnalytics.reduce((sum, a) => sum + a.subscribersGained - a.subscribersLost, 0);

  const channelSubs = channel ? Number(channel.subscriber_count) : 0;
  const channelViews = channel ? Number(channel.view_count) : 0;
  const channelVideoCount = channel ? Number(channel.video_count) : 0;

  const stats = [
    {
      label: 'Subscribers',
      value: formatNumber(channelSubs),
      change: netSubs > 0 ? `+${formatNumber(netSubs)}` : formatNumber(netSubs),
      trend: netSubs >= 0 ? 'up' : 'down',
      icon: Users, color: 'text-success', bg: 'bg-success/10',
    },
    {
      label: 'Total Views',
      value: formatNumber(channelViews),
      change: `${formatNumber(totalViews)} (28 hari terakhir)`,
      trend: 'up',
      icon: Eye, color: 'text-primary', bg: 'bg-primary/10',
    },
    {
      label: 'Total Video',
      value: formatNumber(channelVideoCount),
      change: `${sync.videos.length} tersinkron`,
      trend: 'up',
      icon: Video, color: 'text-primary', bg: 'bg-primary/10',
    },
    {
      label: 'Waktu Tonton (28 hari terakhir)',
      value: `${formatNumber(totalWatchMinutes)} mnt`,
      change: 'data sync 28 hari terakhir',
      trend: 'up',
      icon: Clock, color: 'text-muted-foreground', bg: 'bg-muted',
    },
  ];

  const chartData = windowAnalytics.map((a) => ({
    name: new Date(a.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    views: a.views,
    watchTime: a.estimatedMinutesWatched,
  }));

  const subGrowthData = windowAnalytics.map((a) => ({
    name: new Date(a.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    subs: a.subscribersGained - a.subscribersLost,
  }));

  // sync.videos terurut terbaru dulu; kunci bulan harus YYYY-MM yang bisa
  // diurutkan kronologis (label "Jan 2026" tidak), lalu ambil 12 bulan
  // terakhir dalam urutan lama -> baru untuk grafik.
  const monthlyUploadData = sync.videos.length > 0
    ? Object.entries(
        sync.videos.reduce((acc: Record<string, number>, v) => {
          const key = (v.published_at || '').slice(0, 7); // YYYY-MM
          if (/^\d{4}-\d{2}$/.test(key)) acc[key] = (acc[key] || 0) + 1;
          return acc;
        }, {}),
      )
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-12)
        .map(([key, count]) => ({
          name: new Date(`${key}-01T00:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
          uploads: count,
        }))
    : [];

  // P1: kurva retention sintetis lama dihapus; tidak ada data retention per detik di sini.

  const countryData = yt.topCountries.slice(0, 6).map((c, i) => ({
    name: c.country,
    value: c.views,
    color: COUNTRY_COLORS[i % COUNTRY_COLORS.length],
  }));

  const trafficData = yt.trafficSources.map((t) => ({
    name: t.source,
    value: t.views,
  }));

  const recentVideos = sync.videos.slice(0, 6);
  const recentShorts = sync.shorts.slice(0, 6);
  const isLoading = sync.loading || yt.loading;
  const hasError = sync.error && yt.error;
  const errorMsg = sync.error || yt.error;

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between"
      >
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">
            Analitik
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Data channel dari YouTube Data API &amp; Analytics API, sesuai hasil sinkronisasi terakhir.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {sync.lastSyncAt && (
            <Badge variant="outline" className="text-xs">
              <Calendar className="mr-1 h-3 w-3" />
              Sync terakhir: {sync.lastSyncAt.toLocaleString()}
            </Badge>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => sync.triggerSync()}
            disabled={sync.syncing}
          >
            {sync.syncing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            {sync.syncing ? 'Menyinkronkan…' : 'Sinkronkan Sekarang'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => { sync.refresh(); yt.refresh(); }}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Muat ulang
          </Button>
        </div>
      </motion.div>

      <YouTubeConnect />

      <AgentMonitoringCard />

      {sync.syncing && (
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <div>
              <p className="text-sm font-medium">Menyinkronkan channel YouTube…</p>
              <p className="text-xs text-muted-foreground">
                Mengambil video, playlist, komentar, dan analitik. Channel besar bisa butuh beberapa menit.
              </p>
            </div>
          </div>
        </Card>
      )}

      {isLoading && !sync.syncing && (
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Memuat data analitik…</span>
          </div>
        </Card>
      )}

      {hasError && !isLoading && !sync.syncing && (
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-warning" />
            <div>
              <p className="text-sm font-medium">Analitik YouTube belum tersedia</p>
              <p className="text-xs text-muted-foreground">{errorMsg}. Hubungkan channel di atas untuk melihat data asli.</p>
            </div>
          </div>
        </Card>
      )}

      {!isLoading && !hasError && (channel || yt.channelStats) && (
        <>
          {/* Channel Header */}
          {channel && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <Card className="p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4">
                    <Avatar className="h-16 w-16">
                      <AvatarImage src={channel.thumbnail_url} alt={channel.title} />
                      <AvatarFallback>
                        <Youtube className="h-6 w-6" />
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <h2 className="font-display text-xl font-bold">{channel.title}</h2>
                      {channel.custom_url && (
                        <p className="text-sm text-muted-foreground">{channel.custom_url}</p>
                      )}
                      <p className="mt-1 max-w-md text-xs text-muted-foreground line-clamp-2">
                        {channel.description}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-6">
                    <div className="text-center">
                      <p className="font-display text-2xl font-bold">{formatNumber(channelSubs)}</p>
                      <p className="text-xs text-muted-foreground">Subscribers</p>
                    </div>
                    <div className="text-center">
                      <p className="font-display text-2xl font-bold">{formatNumber(channelViews)}</p>
                      <p className="text-xs text-muted-foreground">Total Views</p>
                    </div>
                    <div className="text-center">
                      <p className="font-display text-2xl font-bold">{formatNumber(channelVideoCount)}</p>
                      <p className="text-xs text-muted-foreground">Video</p>
                    </div>
                  </div>
                </div>
              </Card>
            </motion.div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {stats.map((stat, i) => (
              <motion.div key={stat.label} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.1 }}>
                <Card className="transition-colors hover:border-primary/40 p-5">
                  <div className="flex items-center justify-between">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${stat.bg}`}>
                      <stat.icon className={`h-5 w-5 ${stat.color}`} />
                    </div>
                    <span className={`flex items-center gap-1 text-xs font-medium ${stat.trend === 'up' ? 'text-success' : 'text-destructive'}`}>
                      {stat.trend === 'up' ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                      {stat.change}
                    </span>
                  </div>
                  <p className="mt-4 font-display text-2xl font-bold">{stat.value}</p>
                  <p className="text-sm text-muted-foreground">{stat.label}</p>
                </Card>
              </motion.div>
            ))}
          </div>

          <Tabs defaultValue="overview">
            <TabsList className="flex h-auto flex-wrap justify-start">
              <TabsTrigger value="overview">Ringkasan</TabsTrigger>
              <TabsTrigger value="audience">Penonton</TabsTrigger>
              <TabsTrigger value="videos">Semua Video</TabsTrigger>
              <TabsTrigger value="shorts">Shorts</TabsTrigger>
              <TabsTrigger value="playlists">Playlists</TabsTrigger>
            </TabsList>

            {/* Overview */}
            <TabsContent value="overview" className="space-y-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="p-5">
                  <h2 className="mb-4 font-display text-lg font-semibold">Views &amp; Waktu Tonton</h2>
                  {chartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height={280}>
                      <AreaChart data={chartData}>
                        <defs>
                          <linearGradient id="vGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="hsl(175 77% 30%)" stopOpacity={0.18} />
                            <stop offset="100%" stopColor="hsl(175 77% 30%)" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="wGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="hsl(240 5% 55%)" stopOpacity={0.18} />
                            <stop offset="100%" stopColor="hsl(240 5% 55%)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                        <XAxis dataKey="name" stroke="hsl(240 5% 64.9%)" fontSize={12} interval="preserveStartEnd" minTickGap={24} />
                        <YAxis stroke="hsl(240 5% 64.9%)" fontSize={12} />
                        <Tooltip contentStyle={{ background: 'hsl(240 10% 5.5%)', border: '1px solid hsl(240 4% 16%)', borderRadius: '8px' }} />
                        <Area type="monotone" dataKey="views" stroke="hsl(175 77% 30%)" strokeWidth={2} fill="url(#vGrad)" />
                        <Area type="monotone" dataKey="watchTime" stroke="hsl(240 5% 55%)" strokeWidth={2} fill="url(#wGrad)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-[280px] items-center justify-center text-sm text-muted-foreground">Belum ada data</div>
                  )}
                </Card>

                <Card className="p-5">
                  <h2 className="mb-4 font-display text-lg font-semibold">Pertumbuhan Subscriber</h2>
                  {subGrowthData.length > 0 ? (
                    <ResponsiveContainer width="100%" height={280}>
                      <AreaChart data={subGrowthData}>
                        <defs>
                          <linearGradient id="subGrowth" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="hsl(175 77% 30%)" stopOpacity={0.18} />
                            <stop offset="100%" stopColor="hsl(175 77% 30%)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                        <XAxis dataKey="name" stroke="hsl(240 5% 64.9%)" fontSize={12} interval="preserveStartEnd" minTickGap={24} />
                        <YAxis stroke="hsl(240 5% 64.9%)" fontSize={12} />
                        <Tooltip contentStyle={{ background: 'hsl(240 10% 5.5%)', border: '1px solid hsl(240 4% 16%)', borderRadius: '8px' }} />
                        <Area type="monotone" dataKey="subs" stroke="hsl(175 77% 30%)" strokeWidth={2} fill="url(#subGrowth)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-[280px] items-center justify-center text-sm text-muted-foreground">Belum ada data pertumbuhan</div>
                  )}
                </Card>
              </div>

              {/* Monthly Uploads */}
              {monthlyUploadData.length > 0 && (
                <Card className="p-5">
                  <h2 className="mb-4 font-display text-lg font-semibold">Upload per Bulan <span className="text-sm font-normal text-muted-foreground">(dari {sync.videos.length} video tersync terakhir)</span></h2>
                  <ResponsiveContainer width="100%" height={250}>
                    <BarChart data={monthlyUploadData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                      <XAxis dataKey="name" stroke="hsl(240 5% 64.9%)" fontSize={11} interval="preserveStartEnd" minTickGap={24} />
                      <YAxis stroke="hsl(240 5% 64.9%)" fontSize={12} />
                      <Tooltip contentStyle={{ background: 'hsl(240 10% 5.5%)', border: '1px solid hsl(240 4% 16%)', borderRadius: '8px' }} />
                      <Bar dataKey="uploads" fill="hsl(174 50% 42%)" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </Card>
              )}

              {/* Engagement */}
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                {[
                  { metric: 'Likes (28 hari terakhir)', value: formatNumber(totalLikes), icon: ThumbsUp, color: 'text-success' },
                  { metric: 'Komentar (28 hari terakhir)', value: formatNumber(totalComments), icon: MessageCircle, color: 'text-primary' },
                  { metric: 'Dibagikan (28 hari terakhir)', value: formatNumber(totalShares), icon: Share2, color: 'text-primary' },
                  { metric: 'Subscriber Bersih (28 hari terakhir)', value: formatNumber(netSubs), icon: Repeat, color: 'text-muted-foreground' },
                ].map((item, i) => (
                  <motion.div key={item.metric} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.1 }}>
                    <Card className="transition-colors hover:border-primary/40 p-5 text-center">
                      <item.icon className={`mx-auto mb-2 h-6 w-6 ${item.color}`} />
                      <p className="font-display text-xl font-bold">{item.value}</p>
                      <p className="text-sm text-muted-foreground">{item.metric}</p>
                    </Card>
                  </motion.div>
                ))}
              </div>
            </TabsContent>

            {/* Audience */}
            <TabsContent value="audience" className="space-y-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="p-5">
                  <h2 className="mb-4 font-display text-lg font-semibold">Negara Teratas</h2>
                  {countryData.length > 0 ? (
                    <>
                      <ResponsiveContainer width="100%" height={250}>
                        <PieChart>
                          <Pie data={countryData} cx="50%" cy="50%" outerRadius={100} dataKey="value">
                            {countryData.map((entry, i) => (
                              <Cell key={i} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip contentStyle={{ background: 'hsl(240 10% 5.5%)', border: '1px solid hsl(240 4% 16%)', borderRadius: '8px' }} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="mt-4 grid grid-cols-2 gap-2">
                        {countryData.map((c) => (
                          <div key={c.name} className="flex min-w-0 items-center justify-between gap-2 text-sm">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: c.color }} />
                              <span className="truncate text-muted-foreground">{c.name}</span>
                            </div>
                            <span className="font-medium">{formatNumber(c.value)}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="flex h-[250px] items-center justify-center text-sm text-muted-foreground">Belum ada data penonton</div>
                  )}
                </Card>

                <Card className="p-5">
                  <h2 className="mb-4 font-display text-lg font-semibold">Sumber Trafik</h2>
                  {trafficData.length > 0 ? (
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={trafficData} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(240 4% 16%)" />
                        <XAxis type="number" stroke="hsl(240 5% 64.9%)" fontSize={12} />
                        <YAxis dataKey="name" type="category" stroke="hsl(240 5% 64.9%)" fontSize={11} width={120} />
                        <Tooltip contentStyle={{ background: 'hsl(240 10% 5.5%)', border: '1px solid hsl(240 4% 16%)', borderRadius: '8px' }} />
                        <Bar dataKey="value" fill="hsl(175 77% 30%)" radius={[0, 8, 8, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-[280px] items-center justify-center text-sm text-muted-foreground">Belum ada data trafik</div>
                  )}
                </Card>
              </div>
            </TabsContent>

            {/* All Videos */}
            <TabsContent value="videos" className="space-y-4">
              {recentVideos.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {recentVideos.map((v, i) => (
                    <motion.div key={v.video_id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                      <Card className="transition-colors hover:border-primary/40 overflow-hidden p-0">
                        {v.thumbnail_url && (
                          <div className="relative aspect-video w-full overflow-hidden">
                            <RemoteImage src={v.thumbnail_url} alt={v.title} className="h-full w-full object-cover" />
                            <div className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-xs font-medium text-white">
                              {parseDuration(v.duration)}
                            </div>
                          </div>
                        )}
                        <div className="p-4">
                          <h3 className="font-medium text-sm line-clamp-2">{v.title}</h3>
                          <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{formatNumber(v.view_count)}</span>
                            <span className="flex items-center gap-1"><ThumbsUp className="h-3 w-3" />{formatNumber(v.like_count)}</span>
                            <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3" />{formatNumber(v.comment_count)}</span>
                          </div>
                          <p className="mt-2 text-xs text-muted-foreground">
                            {new Date(v.published_at).toLocaleDateString()}
                          </p>
                        </div>
                      </Card>
                    </motion.div>
                  ))}
                </div>
              ) : (
                <Card className="p-5">
                  <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
                    Belum ada video tersinkron. Klik &quot;Sinkronkan Sekarang&quot; untuk mengambil semua video.
                  </div>
                </Card>
              )}

              {/* Top Performing Videos Table */}
              {topVideos.length > 0 && (
                <Card className="p-5">
                  <h2 className="mb-4 font-display text-lg font-semibold">Video dengan Performa Terbaik</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px]">
                      <thead>
                        <tr className="border-b border-border/50 text-left text-xs uppercase text-muted-foreground">
                          <th className="pb-3 pr-4 font-medium">#</th>
                          <th className="pb-3 pr-4 font-medium">Judul</th>
                          <th className="pb-3 pr-4 font-medium">Views</th>
                          <th className="pb-3 pr-4 font-medium">Like Rate (likes/views, bukan CTR)</th>
                          <th className="pb-3 pr-4 font-medium">Likes</th>
                          <th className="pb-3 font-medium">Komentar</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topVideos.map((video, i) => (
                          <tr key={i} className="border-b border-border/30 hover:bg-muted/20">
                            <td className="py-3 pr-4 text-sm font-medium text-muted-foreground">{i + 1}</td>
                            <td className="py-3 pr-4 text-sm font-medium max-w-xs truncate">
                              {video.title}
                              {video.isShort && <Badge className="ml-2 bg-destructive/15 text-destructive text-xs">Short</Badge>}
                            </td>
                            <td className="py-3 pr-4 text-sm">{video.views}</td>
                            <td className="py-3 pr-4 text-sm">{video.likeRate}</td>
                            <td className="py-3 pr-4 text-sm">{video.likes}</td>
                            <td className="py-3 text-sm">{video.comments}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </TabsContent>

            {/* Shorts */}
            <TabsContent value="shorts" className="space-y-4">
              {recentShorts.length > 0 ? (
                <>
                  <div className="flex items-center gap-2">
                    <Zap className="h-5 w-5 text-destructive" />
                    <p className="text-sm text-muted-foreground">
                      {sync.shorts.length} Shorts terdeteksi dari channel kamu
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                    {recentShorts.map((v, i) => (
                      <motion.div key={v.video_id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                        <Card className="transition-colors hover:border-primary/40 overflow-hidden p-0">
                          {v.thumbnail_url && (
                            <div className="relative aspect-[9/16] w-full overflow-hidden">
                              <RemoteImage src={v.thumbnail_url} alt={v.title} className="h-full w-full object-cover" />
                              <div className="absolute top-2 left-2">
                                <Badge className="bg-destructive/90 text-white text-xs">
                                  <Zap className="mr-1 h-2.5 w-2.5" />Short
                                </Badge>
                              </div>
                            </div>
                          )}
                          <div className="p-3">
                            <h3 className="font-medium text-xs line-clamp-2">{v.title}</h3>
                            <div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1"><Eye className="h-3 w-3" />{formatNumber(v.view_count)}</span>
                            </div>
                          </div>
                        </Card>
                      </motion.div>
                    ))}
                  </div>
                </>
              ) : (
                <Card className="p-5">
                  <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
                    Belum ada Shorts terdeteksi. Sinkronkan channel untuk mendeteksinya otomatis.
                  </div>
                </Card>
              )}
            </TabsContent>

            {/* Playlists */}
            <TabsContent value="playlists" className="space-y-4">
              {sync.playlists.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {sync.playlists.map((p, i) => (
                    <motion.div key={p.playlist_id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                      <Card className="transition-colors hover:border-primary/40 overflow-hidden p-0">
                        {p.thumbnail_url && (
                          <div className="relative aspect-video w-full overflow-hidden">
                            <RemoteImage src={p.thumbnail_url} alt={p.title} className="h-full w-full object-cover" />
                            <div className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-xs font-medium text-white flex items-center gap-1">
                              <ListVideo className="h-3 w-3" />{p.item_count} video
                            </div>
                          </div>
                        )}
                        <div className="p-4">
                          <h3 className="font-medium text-sm line-clamp-2">{p.title}</h3>
                          {p.description && (
                            <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{p.description}</p>
                          )}
                          <p className="mt-2 text-xs text-muted-foreground">
                            {new Date(p.published_at).toLocaleDateString()}
                          </p>
                        </div>
                      </Card>
                    </motion.div>
                  ))}
                </div>
              ) : (
                <Card className="p-5">
                  <div className="flex h-[200px] items-center justify-center text-sm text-muted-foreground">
                    Belum ada playlist tersinkron. Klik &quot;Sinkronkan Sekarang&quot; untuk mengambil semua playlist.
                  </div>
                </Card>
              )}
            </TabsContent>
          </Tabs>

          {/* AI Insight */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
            <Card className="p-5">
              <div className="mb-4 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Sparkles className="h-4 w-4 text-white" />
                </div>
  <h2 className="font-display text-lg font-semibold">Ringkasan Data (bukan AI)</h2>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[
                  { title: 'Jam posting terbaik', detail: 'Belum ada data jam posting di CreatorOS; cek tab Audience di YouTube Studio.', icon: Calendar, color: 'text-primary' },
                  { title: 'Retensi', detail: 'Kurva retention per detik belum tersedia di CreatorOS; lihat YouTube Studio per video.', icon: TrendingUp, color: 'text-warning' },
                  { title: 'Likes (data sync)', detail: `${formatNumber(totalLikes)} likes pada periode data tersync.`, icon: ThumbsUp, color: 'text-success' },
                  { title: 'Sumber trafik teratas', detail: yt.trafficSources[0] ? `${yt.trafficSources[0].source} adalah sumber trafik teratas dengan ${formatNumber(yt.trafficSources[0].views)} views.` : 'Hubungkan channel untuk melihat data trafik.', icon: Globe, color: 'text-muted-foreground' },
                ].map((insight, i) => (
                  <div key={i} className="rounded-xl border border-border bg-muted/40 p-4 hover:border-primary/30 transition-colors">
                    <insight.icon className={`mb-2 h-5 w-5 ${insight.color}`} />
                    <p className="text-sm font-medium">{insight.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{insight.detail}</p>
                  </div>
                ))}
              </div>
            </Card>
          </motion.div>

          {/* Sync Status */}
          {sync.syncLogs.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-4 font-display text-lg font-semibold">Riwayat Sinkronisasi</h2>
              <div className="space-y-2">
                {sync.syncLogs.map((log) => (
                  <div key={log.id} className="flex items-center justify-between rounded-lg border border-border bg-muted/40 p-3 text-sm">
                    <div className="flex items-center gap-3">
                      <Badge className={log.status === 'completed' ? 'bg-success/15 text-success' : log.status === 'failed' ? 'bg-destructive/15 text-destructive' : 'bg-warning/15 text-warning'}>
                        {log.status}
                      </Badge>
                      <span className="text-muted-foreground">
                        {new Date(log.started_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      {log.videos_synced > 0 && <span>{log.videos_synced} video</span>}
                      {log.comments_synced > 0 && <span>{log.comments_synced} komentar</span>}
                      {log.playlists_synced > 0 && <span>{log.playlists_synced} playlist</span>}
                      {log.error_message && <span className="text-destructive">{log.error_message}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
