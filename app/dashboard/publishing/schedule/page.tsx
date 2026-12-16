'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Calendar,
  Clock,
  RefreshCw,
  Loader2,
  Youtube,
  Video,
  CheckCircle2,
  XCircle,
  AlertCircle,
  CalendarClock,
  ListVideo,
} from 'lucide-react';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  SearchInput,
  formatNumber,
} from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/lib/auth-context';
import { getSyncedVideos, triggerFullSync, type SyncedVideo } from '@/lib/youtube';
import { supabase } from '@/lib/supabase-client';

// Kolom asli calendar_events: scheduled_date + type (bukan scheduled_at/status).
interface CalendarEvent {
  id: string;
  title: string;
  type: string;
  scheduled_date: string | null;
  video_id: string | null;
  created_at: string;
}

interface PublishingDraftRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  platform: string | null;
  scheduled: boolean;
  scheduled_at: string | null;
}

export default function SchedulePage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [videos, setVideos] = useState<SyncedVideo[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [drafts, setDrafts] = useState<PublishingDraftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [videosData, eventsData, draftsData] = await Promise.all([
        getSyncedVideos(50),
        supabase
          .from('calendar_events')
          .select('id, title, type, scheduled_date, video_id, created_at')
          .order('scheduled_date', { ascending: true })
          .then(({ data, error: e }) => {
            if (e) throw e;
            return (data || []) as CalendarEvent[];
          }),
        supabase
          .from('publishing_drafts')
          .select('id, title, description, status, platform, scheduled, scheduled_at')
          .eq('scheduled', true)
          .not('scheduled_at', 'is', null)
          .order('scheduled_at', { ascending: true })
          .then(({ data, error: e }) => {
            if (e) throw e;
            return (data || []) as PublishingDraftRow[];
          }),
      ]);
      setVideos(videosData);
      setEvents(eventsData);
      setDrafts(draftsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load scheduled content');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSync = async () => {
    if (!user) return;
    setSyncing(true);
    try {
      await triggerFullSync(user.id, { syncComments: false, syncAnalytics: false });
      toast({ title: 'Sync complete', description: 'Synced video list refreshed (read-only view)' });
      await loadData();
    } catch (err) {
      toast({
        title: 'Sync failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSyncing(false);
    }
  };

  // Filter videos that are scheduled or have privacy_status indicating scheduled
  const scheduledVideos = videos.filter(
    (v) =>
      v.privacy_status === 'scheduled' ||
      v.privacy_status === 'private' ||
      v.live_status === 'upcoming',
  );

  const filteredVideos = scheduledVideos.filter((v) =>
    v.title.toLowerCase().includes(search.toLowerCase()),
  );

  const filteredEvents = events.filter((e) =>
    e.title.toLowerCase().includes(search.toLowerCase()),
  );

  const filteredDrafts = drafts.filter((d) =>
    d.title.toLowerCase().includes(search.toLowerCase()),
  );

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'scheduled':
        return (
          <Badge className="bg-success text-success-foreground">
            <CheckCircle2 className="mr-1 h-3 w-3" />
            Terjadwal
          </Badge>
        );
      case 'published':
        return (
          <Badge className="bg-success text-success-foreground">
            <CheckCircle2 className="mr-1 h-3 w-3" />
            Terbit
          </Badge>
        );
      case 'ready':
      case 'publishing':
        return (
          <Badge variant="secondary">
            <Clock className="mr-1 h-3 w-3" />
            {status === 'ready' ? 'Ready' : 'Publishing'}
          </Badge>
        );
      case 'private':
        return (
          <Badge variant="secondary">
            <Clock className="mr-1 h-3 w-3" />
            Pribadi
          </Badge>
        );
      case 'draft':
        return (
          <Badge variant="outline">
            <AlertCircle className="mr-1 h-3 w-3" />
            Draf
          </Badge>
        );
      case 'failed':
        return (
          <Badge variant="destructive">
            <XCircle className="mr-1 h-3 w-3" />
            Gagal
          </Badge>
        );
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Jadwal Publikasi"
        description="Daftar video privat/mendatang tersinkron, acara kalender, dan draf terjadwal. Jadwal draft bisa dibatalkan di sini; mengatur jadwal upload tetap di Upload Center."
        actions={
          <Button onClick={handleSync} disabled={syncing || !user}>
            {syncing ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Syncing...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-4 w-4" />
                Sync with YouTube
              </>
            )}
          </Button>
        }
      />

      <p className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
        Halaman ini hanya menampilkan (read-only). Video private di daftar ini belum tentu terjadwal —
        bisa juga private biasa. Untuk menjadwalkan upload, pakai Publishing (Upload Center).
      </p>

      {/* Search */}
      <SearchInput value={search} onChange={setSearch} placeholder="Cari konten terjadwal..." />

      {loading ? (
        <Card className="bg-card border border-border shadow-xs p-8">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Loading scheduled content...</span>
          </div>
        </Card>
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : scheduledVideos.length === 0 && events.length === 0 && drafts.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="Belum ada konten terjadwal"
          description="Synced private/upcoming YouTube videos, calendar events, and scheduled publishing drafts will appear here (read-only). Schedule an upload from Publishing (Upload Center)."
          action={
            <Button onClick={handleSync} disabled={syncing}>
              <Youtube className="mr-2 h-4 w-4" />
              Sinkronisasi Sekarang
            </Button>
          }
        />
      ) : (
        <Tabs defaultValue={scheduledVideos.length > 0 ? 'videos' : drafts.length > 0 ? 'drafts' : 'events'}>
          <TabsList className="flex h-auto flex-wrap justify-start">
            <TabsTrigger value="videos" className="gap-2">
              <Video className="h-4 w-4" />
              YouTube Videos ({filteredVideos.length})
            </TabsTrigger>
            <TabsTrigger value="events" className="gap-2">
              <Calendar className="h-4 w-4" />
              Calendar Events ({filteredEvents.length})
            </TabsTrigger>
            <TabsTrigger value="drafts" className="gap-2">
              <CalendarClock className="h-4 w-4" />
              Draft Publishing ({filteredDrafts.length})
            </TabsTrigger>
          </TabsList>

          {/* YouTube Videos tab */}
          <TabsContent value="videos">
            {filteredVideos.length === 0 ? (
              <EmptyState
                icon={ListVideo}
                title={search ? 'No matching videos' : 'Belum ada video terjadwal'}
                description={
                  search
                    ? 'Try a different search term.'
                    : 'Videos with privacy_status "scheduled" or "private" will appear here.'
                }
              />
            ) : (
              <div className="space-y-3">
                <AnimatePresence>
                  {filteredVideos.map((video, i) => (
                    <motion.div
                      key={video.video_id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ delay: i * 0.05 }}
                    >
                      <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 p-4">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                          {/* Thumbnail */}
                          <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-muted sm:aspect-auto sm:h-16 sm:w-28">
                            {video.thumbnail_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <RemoteImage
                                src={video.thumbnail_url}
                                alt={video.title}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center">
                                <Youtube className="h-5 w-5 text-muted-foreground" />
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-sm font-medium" title={video.title}>
                              {video.title}
                            </h3>
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <Calendar className="h-3 w-3" />
                                Published: {new Date(video.published_at).toLocaleDateString()}
                              </span>
                              <span>{formatNumber(video.view_count)} views</span>
                              <span>{video.is_short ? 'Short' : 'Video'}</span>
                            </div>
                          </div>

                          {/* Status */}
                          <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:flex-col sm:items-end">
                            {getStatusBadge(video.privacy_status)}
                            {video.live_status === 'upcoming' && (
                              <Badge variant="outline" className="text-xs">
                                <CalendarClock className="mr-1 h-3 w-3" />
                                Akan Datang
                              </Badge>
                            )}
                          </div>
                        </div>
                      </Card>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </TabsContent>

          {/* Calendar Events tab */}
          <TabsContent value="events">
            {filteredEvents.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title={search ? 'Tidak ada acara yang cocok' : 'Belum ada acara kalender'}
                description={
                  search
                    ? 'Try a different search term.'
                    : 'Calendar events from your Supabase calendar_events table will appear here.'
                }
              />
            ) : (
              <div className="space-y-3">
                <AnimatePresence>
                  {filteredEvents.map((event, i) => (
                    <motion.div
                      key={event.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ delay: i * 0.05 }}
                    >
                      <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 p-4">
                        <div className="flex flex-wrap items-start gap-4">
                          {/* Icon */}
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                            <CalendarClock className="h-5 w-5 text-primary" />
                          </div>

                          {/* Info */}
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate text-sm font-medium" title={event.title}>
                              {event.title}
                            </h3>
                            <p className="mt-1 text-xs capitalize text-muted-foreground">{event.type}</p>
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {event.scheduled_date ? new Date(event.scheduled_date).toLocaleString() : 'Belum ada tanggal'}
                              </span>
                              {event.video_id && (
                                <span className="flex items-center gap-1">
                                  <Video className="h-3 w-3" />
                                  Linked video
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Status */}
                          <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:flex-col sm:items-end">
                            {getStatusBadge(event.type)}
                          </div>
                        </div>
                      </Card>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </TabsContent>

          {/* Scheduled publishing drafts tab */}
          <TabsContent value="drafts">
            {filteredDrafts.length === 0 ? (
              <EmptyState
                icon={CalendarClock}
                title={search ? 'Tidak ada draf yang cocok' : 'Belum ada draf publikasi terjadwal'}
                description={
                  search
                    ? 'Try a different search term.'
                    : 'Draft di Publishing yang dijadwalkan (scheduled) akan muncul di sini.'
                }
              />
            ) : (
              <div className="space-y-3">
                {filteredDrafts.map((draft) => (
                  <Card key={draft.id} className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 p-4">
                    <div className="flex flex-wrap items-start gap-4">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                        <CalendarClock className="h-5 w-5 text-primary" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/dashboard/publishing?draft=${draft.id}`}
                          className="block truncate text-sm font-medium hover:underline"
                          title={draft.title}
                        >
                          {draft.title}
                        </Link>
                        {draft.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{draft.description}</p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {draft.scheduled_at ? new Date(draft.scheduled_at).toLocaleString() : 'Belum ada tanggal'}
                          </span>
                          {draft.platform && <span>{draft.platform}</span>}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:flex-col sm:items-end">
                        {getStatusBadge(draft.status)}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
