'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  Users,
  Eye,
  Video,
  TrendingUp,
  Clock,
  ThumbsUp,
  MessageCircle,
  Search,
  RefreshCw,
  Youtube,
  Calendar,
  Gauge,
  Activity,
  ExternalLink,
  Play,
  MapPin,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  formatNumber,
  parseDuration,
} from '@/components/dashboard/shared';
import {
  fetchCompetitorData,
  formatDuration,
  type CompetitorChannel,
  type CompetitorVideo,
} from '@/lib/youtube-research';
import { ResearchActions } from '@/components/research/research-actions';
import { JobQueue } from '@/components/ai-studio/job-queue';
import {
  RESEARCH_JOB_FEATURES,
  formatResearchFetchedAt,
  type ResearchItem,
} from '@/lib/research-processing';

export default function CompetitorAnalysisPage() {
  const [channelInput, setChannelInput] = useState('');
  const [channel, setChannel] = useState<CompetitorChannel | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const handleAnalyze = useCallback(async () => {
    const trimmed = channelInput.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);
    setHasSearched(true);
    setChannel(null);

    try {
      const result = await fetchCompetitorData(trimmed);
      setChannel(result.channel);
      setFetchedAt(result.fetchedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil data kompetitor');
    } finally {
      setLoading(false);
    }
  }, [channelInput]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleAnalyze();
  };

  const engagementColor = channel
    ? channel.engagementRate >= 5
      ? 'text-success'
      : channel.engagementRate >= 2
        ? 'text-warning'
        : 'text-destructive'
    : '';

  const scopeLabel = channel
    ? `Competitor Analysis channel ${channel.title}; engagement/frekuensi upload/durasi rata-rata dihitung dari 50 upload terakhir`
    : 'Competitor Analysis';
  const itemFetchedAt = fetchedAt ?? new Date().toISOString();

  const channelResearchItem = (ch: CompetitorChannel): ResearchItem => ({
    source: 'competitor',
    title: ch.title,
    url: ch.customUrl
      ? `https://www.youtube.com/${ch.customUrl.replace(/^\//, '')}`
      : `https://www.youtube.com/channel/${ch.channelId}`,
    channelTitle: ch.title,
    publishedAt: ch.publishedAt,
    metrics: {
      subscribers: ch.subscriberCount,
      total_views: ch.viewCount,
      jumlah_video: ch.videoCount,
      rata_rata_views_per_video: Math.round(ch.avgViewsPerVideo),
      engagement_rate_persen_50_upload_terakhir: Number(ch.engagementRate.toFixed(2)),
      upload_per_minggu_50_upload_terakhir: Number(ch.uploadFrequencyPerWeek.toFixed(1)),
      durasi_rata_rata_50_upload_terakhir: formatDuration(ch.avgDurationSeconds),
      ...(ch.country ? { negara: ch.country } : {}),
    },
    description: ch.description,
    tags: ch.keywords,
    fetchedAt: itemFetchedAt,
    scopeLabel,
  });

  const videoResearchItem = (
    video: Pick<CompetitorVideo, 'videoId' | 'title' | 'publishedAt' | 'viewCount' | 'likeCount' | 'commentCount'> &
      Partial<Pick<CompetitorVideo, 'duration'>>,
    note: string,
  ): ResearchItem => ({
    source: 'competitor',
    title: video.title,
    url: `https://www.youtube.com/watch?v=${video.videoId}`,
    channelTitle: channel?.title,
    publishedAt: video.publishedAt,
    metrics: {
      views: video.viewCount,
      likes: video.likeCount,
      comments: video.commentCount,
      ...(video.duration ? { durasi: parseDuration(video.duration) } : {}),
    },
    description: note,
    fetchedAt: itemFetchedAt,
    scopeLabel,
  });

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Analisis Kompetitor"
        description="Lihat performa channel YouTube mana pun dari data publik: subscriber, views, frekuensi upload, engagement, dan video teratas."
      />

      {/* Search Input */}
      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative w-full min-w-0 sm:flex-1">
            <Youtube className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={channelInput}
              onChange={(e) => setChannelInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="URL atau handle channel (mis. @mkbhd, youtube.com/@channel)…"
              className="pl-9"
            />
          </div>
          <Button onClick={handleAnalyze} disabled={loading || !channelInput.trim()}>
            {loading ? (
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Search className="mr-2 h-4 w-4" />
            )}
            {loading ? 'Analyzing...' : 'Analyze'}
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Supports: @handle, youtube.com/@handle, youtube.com/channel/UC..., or channel name
        </p>
      </Card>

      {/* States */}
      {loading && (
        <>
          <LoadingState message="Mengambil data channel kompetitor dari YouTube…" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="p-5">
                <div className="mb-4 h-10 w-10 animate-pulse rounded-xl bg-muted/40" />
                <div className="mb-2 h-7 w-20 animate-pulse rounded bg-muted/40" />
                <div className="h-4 w-24 animate-pulse rounded bg-muted/30" />
              </Card>
            ))}
          </div>
        </>
      )}

      {!loading && error && (
        <ErrorState message={error} onRetry={handleAnalyze} />
      )}

      {!loading && !error && !hasSearched && (
        <EmptyState
          icon={Search}
          title="Analisis channel kompetitor"
          description="Masukkan URL atau handle channel YouTube di atas untuk melihat subscriber, views, frekuensi upload, engagement, video terlaris, dan upload terakhirnya."
        />
      )}

      {!loading && !error && hasSearched && !channel && !error && (
        <EmptyState
          icon={Youtube}
          title="Channel tidak ditemukan"
          description="Channel tidak ditemukan. Periksa URL atau handle-nya lalu coba lagi."
          action={
            <Button variant="outline" size="sm" onClick={handleAnalyze}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Retry
            </Button>
          }
        />
      )}

      {/* Results */}
      {!loading && !error && channel && (
        <>
          <p className="text-xs text-muted-foreground">
            Cakupan: {scopeLabel}
            {fetchedAt && <> · data diambil {formatResearchFetchedAt(fetchedAt)}</>}
          </p>

          {/* Channel Header */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <Card className="p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                  <Avatar className="h-16 w-16">
                    <AvatarImage src={channel.thumbnailUrl} alt={channel.title} />
                    <AvatarFallback>
                      <Youtube className="h-6 w-6" />
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <h2 className="break-words font-display text-xl font-bold">{channel.title}</h2>
                    {channel.customUrl && (
                      <a
                        href={`https://www.youtube.com/${channel.customUrl}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-primary transition-colors"
                      >
                        {channel.customUrl}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <p className="mt-1 max-w-md text-xs text-muted-foreground line-clamp-2">
                      {channel.description}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {channel.country && (
                        <Badge variant="outline" className="text-xs">
                          <MapPin className="mr-1 h-3 w-3" />
                          {channel.country}
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-xs">
                        <Calendar className="mr-1 h-3 w-3" />
                        Joined {new Date(channel.publishedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short' })}
                      </Badge>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 sm:gap-6">
                  <div className="text-center">
                    <p className="font-display text-2xl font-bold">{formatNumber(channel.subscriberCount)}</p>
                    <p className="text-xs text-muted-foreground">Subscribers</p>
                  </div>
                  <div className="text-center">
                    <p className="font-display text-2xl font-bold">{formatNumber(channel.viewCount)}</p>
                    <p className="text-xs text-muted-foreground">Total Views</p>
                  </div>
                  <div className="text-center">
                    <p className="font-display text-2xl font-bold">{formatNumber(channel.videoCount)}</p>
                    <p className="text-xs text-muted-foreground">Videos</p>
                  </div>
                </div>
              </div>

              {/* Olah riset channel */}
              <ResearchActions
                item={channelResearchItem(channel)}
                className="mt-4 border-t border-border/50 pt-4"
              />
            </Card>
          </motion.div>

          {/* Stats Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: 'Rata-rata Views / Video',
                value: formatNumber(channel.avgViewsPerVideo),
                icon: Eye,
                color: 'text-primary',
                bg: 'bg-primary/10',
              },
              {
                label: 'Tingkat Engagement (50 upload terakhir)',
                value: `${channel.engagementRate.toFixed(2)}%`,
                icon: Activity,
                color: engagementColor,
                bg: 'bg-success/10',
              },
              {
                label: 'Upload / Minggu (dari 50 upload terakhir)',
                value: channel.uploadFrequencyPerWeek.toFixed(1),
                icon: Calendar,
                color: 'text-primary',
                bg: 'bg-primary/10',
              },
              {
                label: 'Rata-rata Durasi (50 upload terakhir)',
                value: formatDuration(channel.avgDurationSeconds),
                icon: Clock,
                color: 'text-muted-foreground',
                bg: 'bg-muted',
              },
            ].map((stat, i) => (
              <motion.div key={stat.label} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.1 }}>
                <Card className="transition-colors hover:border-primary/40 p-5">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${stat.bg}`}>
                    <stat.icon className={`h-5 w-5 ${stat.color}`} />
                  </div>
                  <p className="mt-4 font-display text-2xl font-bold">{stat.value}</p>
                  <p className="text-sm text-muted-foreground">{stat.label}</p>
                </Card>
              </motion.div>
            ))}
          </div>

          {/* Most Viewed Video */}
          {channel.mostViewedVideo.videoId && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
              <Card className="p-5">
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-warning" />
                  <h2 className="font-display text-lg font-semibold">Video Terlaris dari 50 Upload Terakhir</h2>
                  <Badge variant="outline" className="text-xs">bukan all-time</Badge>
                </div>
                <div className="flex flex-col gap-4 sm:flex-row">
                  {channel.mostViewedVideo.thumbnail && (
                    <a
                      href={`https://www.youtube.com/watch?v=${channel.mostViewedVideo.videoId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="relative block aspect-video w-full shrink-0 overflow-hidden rounded-lg sm:w-48 lg:w-64"
                    >
                      <RemoteImage
                        src={channel.mostViewedVideo.thumbnail}
                        alt={channel.mostViewedVideo.title}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity hover:opacity-100">
                        <Play className="h-10 w-10 text-white" fill="white" />
                      </div>
                    </a>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-medium">{channel.mostViewedVideo.title}</h3>
                    <div className="mt-3 flex flex-wrap gap-4 text-sm">
                      <span className="flex items-center gap-1.5">
                        <Eye className="h-4 w-4 text-primary" />
                        {formatNumber(channel.mostViewedVideo.viewCount)} views
                      </span>
                      <span className="flex items-center gap-1.5">
                        <ThumbsUp className="h-4 w-4 text-success" />
                        {formatNumber(channel.mostViewedVideo.likeCount)} likes
                      </span>
                      <span className="flex items-center gap-1.5">
                        <MessageCircle className="h-4 w-4 text-primary" />
                        {formatNumber(channel.mostViewedVideo.commentCount)} comments
                      </span>
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <Calendar className="h-4 w-4" />
                        {new Date(channel.mostViewedVideo.publishedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <a
                      href={`https://www.youtube.com/watch?v=${channel.mostViewedVideo.videoId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1 text-sm text-primary hover:underline"
                    >
                      Watch on YouTube <ExternalLink className="h-3 w-3" />
                    </a>

                    {/* Olah riset video terlaris */}
                    <ResearchActions
                      item={videoResearchItem(
                        channel.mostViewedVideo,
                        'Video terlaris di antara 50 upload terakhir channel ini (bukan all-time).',
                      )}
                      className="mt-4 border-t border-border/50 pt-4"
                    />
                  </div>
                </div>
              </Card>
            </motion.div>
          )}

          {/* Recent Uploads */}
          {channel.recentUploads.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
              <Card className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Video className="h-5 w-5 text-primary" />
                    <h2 className="font-display text-lg font-semibold">Recent Uploads (10 dari 50 upload terakhir yang dianalisis)</h2>
                  </div>
                  <Badge variant="outline">{channel.recentUploads.length} videos</Badge>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {channel.recentUploads.map((video, i) => (
                    <motion.div
                      key={video.videoId}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.05 }}
                    >
                      {/* Bukan <a> pembungkus: tombol olah riset tidak boleh
                          bersarang di dalam anchor. */}
                      <div className="border border-border bg-muted/40 hover:border-primary/40 overflow-hidden rounded-lg">
                        {video.thumbnail && (
                          <a
                            href={`https://www.youtube.com/watch?v=${video.videoId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="relative block aspect-video w-full overflow-hidden"
                          >
                            <RemoteImage
                              src={video.thumbnail}
                              alt={video.title}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                            <div className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-xs font-medium text-white">
                              {parseDuration(video.duration)}
                            </div>
                          </a>
                        )}
                        <div className="p-3">
                          <h3 className="mb-2 text-xs font-medium line-clamp-2">
                            <a
                              href={`https://www.youtube.com/watch?v=${video.videoId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-primary transition-colors"
                            >
                              {video.title}
                            </a>
                          </h3>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Eye className="h-3 w-3" />
                              {formatNumber(video.viewCount)}
                            </span>
                            <span className="flex items-center gap-1">
                              <ThumbsUp className="h-3 w-3" />
                              {formatNumber(video.likeCount)}
                            </span>
                            <span className="flex items-center gap-1">
                              <MessageCircle className="h-3 w-3" />
                              {formatNumber(video.commentCount)}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            {new Date(video.publishedAt).toLocaleDateString()}
                          </p>

                          {/* Olah riset */}
                          <ResearchActions
                            item={videoResearchItem(
                              video,
                              'Salah satu upload terbaru channel kompetitor ini (dari 50 upload terakhir yang dianalisis).',
                            )}
                            className="mt-3 border-t border-border/50 pt-3"
                          />
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </Card>
            </motion.div>
          )}

          {/* Channel Keywords */}
          {channel.keywords.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
              <Card className="p-5">
                <div className="mb-3 flex items-center gap-2">
                  <Gauge className="h-5 w-5 text-primary" />
                  <h2 className="font-display text-lg font-semibold">Kata Kunci Channel</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  {channel.keywords.map((kw) => (
                    <Badge key={kw} variant="secondary">{kw}</Badge>
                  ))}
                </div>
              </Card>
            </motion.div>
          )}
        </>
      )}

      <JobQueue
        feature={RESEARCH_JOB_FEATURES}
        title="Hasil olah riset dari agen server"
      />
    </div>
  );
}
