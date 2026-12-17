'use client';

import { useState, useCallback, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  Video,
  Loader2,
  Clock,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { useYouTubeSync } from '@/hooks/use-youtube-sync';
import { PageHeader, LoadingState, ErrorState, EmptyState } from '@/components/dashboard/shared';

interface CalendarEvent {
  id: string;
  title: string;
  type: string;
  scheduled_date: string;
  video_id: string | null;
  project_id: string | null;
  /** Sumber item: calendar_events, content terjadwal, draft publishing, atau YouTube tersinkron. */
  source?: 'calendar' | 'content' | 'publishing' | 'youtube';
  href?: string;
}

const TYPE_COLORS: Record<string, string> = {
  draft: 'bg-muted/30 text-muted-foreground border-muted/40',
  scheduled: 'bg-primary/15 text-primary border-primary/30',
  published: 'bg-success/15 text-success border-success/30',
  content: 'bg-info/15 text-info border-info/30',
  publishing: 'bg-warning/15 text-warning border-warning/30',
};

const SOURCE_LABELS: Record<string, string> = {
  calendar: 'Kalender',
  content: 'Content terjadwal',
  publishing: 'Draft publishing',
  youtube: 'YouTube',
};

type ViewMode = 'month' | 'week' | 'day';

export default function CalendarPage() {
  const { toast } = useToast();
  const sync = useYouTubeSync();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [createOpen, setCreateOpen] = useState(false);
  const [newEvent, setNewEvent] = useState({ title: '', type: 'draft', scheduledDate: '' });
  const [creating, setCreating] = useState(false);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [eventsRes, contentRes, draftsRes] = await Promise.all([
        supabase
          .from('calendar_events')
          .select('id, title, type, scheduled_date, video_id, project_id')
          .order('scheduled_date', { ascending: true }),
        supabase
          .from('content_items')
          .select('id, title, scheduled_at')
          .is('deleted_at', null)
          .eq('status', 'scheduled')
          .not('scheduled_at', 'is', null)
          .order('scheduled_at', { ascending: true }),
        supabase
          .from('publishing_drafts')
          .select('id, title, status, scheduled_at')
          .eq('scheduled', true)
          .neq('status', 'published')
          .not('scheduled_at', 'is', null)
          .order('scheduled_at', { ascending: true }),
      ]);
      if (eventsRes.error) throw eventsRes.error;
      if (contentRes.error) throw contentRes.error;
      if (draftsRes.error) throw draftsRes.error;
      setEvents([
        ...(eventsRes.data || []).map((e: any) => ({ ...e, source: 'calendar' as const })),
        ...(contentRes.data || []).map((c: any) => ({
          id: `content-${c.id}`,
          title: c.title,
          type: 'content',
          scheduled_date: c.scheduled_at,
          video_id: null,
          project_id: null,
          source: 'content' as const,
          href: `/dashboard/content/detail?id=${c.id}`,
        })),
        ...(draftsRes.data || []).map((d: any) => ({
          id: `publishing-${d.id}`,
          title: d.title,
          type: 'publishing',
          scheduled_date: d.scheduled_at,
          video_id: null,
          project_id: null,
          source: 'publishing' as const,
          href: `/dashboard/publishing?draft=${d.id}`,
        })),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  // Merge synced YouTube videos as calendar events
  const allEvents = useMemo(() => {
    const syncedVideoEvents: CalendarEvent[] = sync.videos.map((v) => ({
      id: `yt-${v.video_id}`,
      title: v.title,
      type: v.privacy_status === 'public' ? 'published' : 'draft',
      scheduled_date: v.published_at,
      video_id: v.video_id,
      project_id: null,
      source: 'youtube' as const,
    }));
    return [...events, ...syncedVideoEvents];
  }, [events, sync.videos]);

  const handleCreate = async () => {
    if (!newEvent.title.trim() || !newEvent.scheduledDate) return;
    setCreating(true);
    try {
      const { data, error: err } = await supabase
        .from('calendar_events')
        .insert({
          title: newEvent.title,
          type: newEvent.type,
          scheduled_date: new Date(newEvent.scheduledDate).toISOString(),
        })
        .select()
        .single();
      if (err) throw err;
      setEvents((prev) => [...prev, data]);
      setNewEvent({ title: '', type: 'draft', scheduledDate: '' });
      setCreateOpen(false);
      toast({ title: 'Event created', description: `"${data.title}" scheduled.` });
    } catch (err) {
      toast({ title: 'Failed to create event', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const getDaysInMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const getFirstDayOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1).getDay();

  const daysInMonth = getDaysInMonth(currentDate);
  const firstDay = getFirstDayOfMonth(currentDate);

  const getEventsForDay = (day: number) => {
    const dateStr = new Date(currentDate.getFullYear(), currentDate.getMonth(), day).toDateString();
    return allEvents.filter((e) => e.scheduled_date && new Date(e.scheduled_date).toDateString() === dateStr);
  };

  const navigateMonth = (dir: number) => {
    setCurrentDate((d) => new Date(d.getFullYear(), d.getMonth() + dir, 1));
  };

  const getWeekDays = () => {
    const start = new Date(currentDate);
    const day = start.getDay();
    start.setDate(start.getDate() - day);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      return d;
    });
  };

  const isToday = (day: number) => {
    const today = new Date();
    return (
      currentDate.getMonth() === today.getMonth() &&
      currentDate.getFullYear() === today.getFullYear() &&
      day === today.getDate()
    );
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Kalender Konten"
        description="Acara kalender, konten terjadwal, draf publikasi terjadwal, dan video YouTube tersinkron dalam satu kalender."
        actions={
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="bg-primary text-primary-foreground">
                <Plus className="mr-2 h-4 w-4" />
                Acara Baru
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Jadwalkan Konten Baru</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="title">Judul</Label>
                  <Input id="title" value={newEvent.title} onChange={(e) => setNewEvent((p) => ({ ...p, title: e.target.value }))} placeholder="Judul video atau acara" />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Jenis</Label>
                    <Select value={newEvent.type} onValueChange={(v) => setNewEvent((p) => ({ ...p, type: v }))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="draft">Draf</SelectItem>
                        <SelectItem value="scheduled">Terjadwal</SelectItem>
                        <SelectItem value="published">Terbit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="date">Tanggal</Label>
                    <Input id="date" type="date" value={newEvent.scheduledDate} onChange={(e) => setNewEvent((p) => ({ ...p, scheduledDate: e.target.value }))} />
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setCreateOpen(false)}>Batal</Button>
                <Button onClick={handleCreate} disabled={creating || !newEvent.title.trim() || !newEvent.scheduledDate}>
                  {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Schedule
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />

      {/* View Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="ghost" size="icon" aria-label="Sebelumnya" className="h-10 w-10 shrink-0 sm:h-9 sm:w-9" onClick={() => navigateMonth(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <h2 className="min-w-0 flex-1 truncate text-center font-display text-base font-semibold sm:min-w-[140px] sm:flex-none sm:text-lg">
            {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
          </h2>
          <Button variant="ghost" size="icon" aria-label="Berikutnya" className="h-10 w-10 shrink-0 sm:h-9 sm:w-9" onClick={() => navigateMonth(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" className="min-h-10 sm:min-h-9" onClick={() => setCurrentDate(new Date())}>
            Hari Ini
          </Button>
        </div>
        <div className="flex w-full gap-1 rounded-lg bg-card border border-border shadow-xs p-1 sm:w-auto">
          {(['day', 'week', 'month'] as ViewMode[]).map((m) => (
            <Button
              key={m}
              variant={viewMode === m ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setViewMode(m)}
              className="min-h-10 flex-1 capitalize sm:min-h-9 sm:flex-none"
            >
              {m}
            </Button>
          ))}
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading calendar..." />
      ) : error ? (
        <ErrorState message={error} onRetry={fetchEvents} />
      ) : viewMode === 'month' ? (
        <Card className="bg-card border border-border shadow-xs p-2 sm:p-4">
          <div className="grid grid-cols-7 gap-1 mb-2">
            {dayNames.map((d) => (
              <div key={d} className="text-center text-xs font-medium text-muted-foreground py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstDay }).map((_, i) => (
              <div key={`empty-${i}`} className="min-h-[52px] rounded-lg bg-muted/10 sm:min-h-[80px]" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dayEvents = getEventsForDay(day);
              return (
                <motion.div
                  key={day}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: i * 0.01 }}
                  className={`min-w-0 min-h-[52px] rounded-lg border p-1 transition-colors hover:bg-muted/20 sm:min-h-[80px] sm:p-1.5 ${
                    isToday(day) ? 'border-primary/50 bg-primary/5' : 'border-border/30'
                  }`}
                >
                  <span className={`text-xs ${isToday(day) ? 'font-bold text-primary' : 'text-muted-foreground'}`}>
                    {day}
                  </span>
                  <div className="mt-1 space-y-1">
                    {dayEvents.slice(0, 3).map((e) => {
                      const chipClass = `flex items-center justify-center rounded px-1 py-0.5 text-[10px] font-medium border sm:block sm:truncate sm:px-1.5 ${TYPE_COLORS[e.type] || TYPE_COLORS.draft}`;
                      const chipTitle = `${e.title} · ${SOURCE_LABELS[e.source || 'calendar']}`;
                      const chipInner = (
                        <>
                          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current sm:hidden" />
                          <span className="sr-only sm:not-sr-only">{e.title}</span>
                        </>
                      );
                      return e.href ? (
                        <Link key={e.id} href={e.href} title={chipTitle} aria-label={chipTitle} className={chipClass}>
                          {chipInner}
                        </Link>
                      ) : (
                        <div key={e.id} title={chipTitle} className={chipClass}>
                          {chipInner}
                        </div>
                      );
                    })}
                    {dayEvents.length > 3 && (
                      <p className="px-1 text-center text-[10px] text-muted-foreground sm:text-left">+{dayEvents.length - 3}<span className="hidden sm:inline"> more</span></p>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </Card>
      ) : viewMode === 'week' ? (
        <Card className="bg-card border border-border shadow-xs overflow-x-auto p-2 sm:p-4">
          <div className="grid min-w-[560px] grid-cols-7 gap-2 sm:min-w-0">
            {getWeekDays().map((d, i) => {
              const dayEvents = allEvents.filter((e) => e.scheduled_date && new Date(e.scheduled_date).toDateString() === d.toDateString());
              return (
                <div key={i} className="min-h-[200px] min-w-0 rounded-lg border border-border/30 p-2">
                  <div className="text-xs font-medium text-muted-foreground mb-1">
                    {dayNames[d.getDay()]} {d.getDate()}
                  </div>
                  <div className="space-y-1">
                    {dayEvents.map((e) => {
                      const chipClass = `block truncate rounded px-1.5 py-1 text-xs border ${TYPE_COLORS[e.type] || TYPE_COLORS.draft}`;
                      return e.href ? (
                        <Link key={e.id} href={e.href} title={`${e.title} · ${SOURCE_LABELS[e.source || 'calendar']}`} className={chipClass}>
                          {e.title}
                        </Link>
                      ) : (
                        <div key={e.id} className={chipClass}>{e.title}</div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : (
        <Card className="bg-card border border-border shadow-xs p-2 sm:p-4">
          <div className="space-y-2">
            {allEvents
              .filter((e) => e.scheduled_date && new Date(e.scheduled_date).toDateString() === currentDate.toDateString())
              .map((e) => (
                <div key={e.id} className="flex items-center gap-3 rounded-lg bg-card border border-border shadow-xs p-3">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    {e.href ? (
                      <Link href={e.href} className="text-sm font-medium hover:underline">{e.title}</Link>
                    ) : (
                      <p className="text-sm font-medium">{e.title}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {new Date(e.scheduled_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      {' · '}{SOURCE_LABELS[e.source || 'calendar']}
                    </p>
                  </div>
                  <Badge variant="secondary" className={`hidden shrink-0 sm:inline-flex ${TYPE_COLORS[e.type] || ''}`}>{e.type}</Badge>
                </div>
              ))}
            {allEvents.filter((e) => e.scheduled_date && new Date(e.scheduled_date).toDateString() === currentDate.toDateString()).length === 0 && (
              <EmptyState icon={CalendarDays} title="Tidak ada acara hari ini" description="Jadwalkan konten untuk hari ini." />
            )}
          </div>
        </Card>
      )}

      {/* Summary */}
      {!loading && !error && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
          {[
            { label: 'Draf', count: allEvents.filter((e) => e.type === 'draft').length, color: 'text-muted-foreground' },
            { label: 'Terjadwal', count: allEvents.filter((e) => e.type === 'scheduled').length, color: 'text-primary' },
            { label: 'Content Terjadwal', count: allEvents.filter((e) => e.source === 'content').length, color: 'text-info' },
            { label: 'Draft Publishing', count: allEvents.filter((e) => e.source === 'publishing').length, color: 'text-warning' },
            { label: 'Terbit', count: allEvents.filter((e) => e.type === 'published').length, color: 'text-success' },
          ].map((s) => (
            <Card key={s.label} className="bg-card border border-border shadow-xs min-w-0 p-3 text-center sm:p-4">
              <p className={`font-display text-2xl font-bold ${s.color}`}>{s.count}</p>
              <p className="break-words text-xs text-muted-foreground sm:text-sm">{s.label}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
