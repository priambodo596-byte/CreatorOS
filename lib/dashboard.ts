import { supabase } from './supabase-client';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface WorkspaceSummary {
  totalProjects: number;
  activeProjects: number;
  totalContent: number;
  draftContent: number;
  scheduledContent: number;
  publishedContent: number;
  openTasks: number;
}

export interface AiUsageSummary {
  /** Total job di antrean ai_studio_jobs (yang dikerjakan Muse). */
  total: number;
  pending: number;
  inProgress: number;
  done: number;
  failed: number;
  byKind: { kind: string; count: number }[];
}

export interface StorageBreakdown {
  totalBytes: number;
  video: number;
  image: number;
  audio: number;
  other: number;
}

export interface RecentActivityRow {
  id: string;
  action: string;
  detail: string | null;
  created_at: string;
  content_title?: string;
}

export interface UpcomingItem {
  id: string;
  title: string;
  type: string;
  scheduled_date: string | null;
  source: 'calendar' | 'content' | 'publishing';
  href: string;
}

// ─── Workspace Summary ─────────────────────────────────────────────────────────

export async function getWorkspaceSummary(): Promise<WorkspaceSummary> {
  const [projects, activeProjects, content, draft, scheduled, published, tasks] = await Promise.all([
    supabase.from('projects').select('id', { count: 'exact', head: true }),
    supabase.from('projects').select('id', { count: 'exact', head: true }).in('status', ['planning', 'in_progress', 'review']),
    supabase.from('content_items').select('id', { count: 'exact', head: true }).is('deleted_at', null),
    supabase.from('content_items').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'draft'),
    supabase.from('content_items').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'scheduled'),
    supabase.from('content_items').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', 'published'),
    supabase.from('tasks').select('id', { count: 'exact', head: true }).neq('status', 'done'),
  ]);

  return {
    totalProjects: projects.count || 0,
    activeProjects: activeProjects.count || 0,
    totalContent: content.count || 0,
    draftContent: draft.count || 0,
    scheduledContent: scheduled.count || 0,
    publishedContent: published.count || 0,
    openTasks: tasks.count || 0,
  };
}

// ─── AI Usage ──────────────────────────────────────────────────────────────────

export async function getAiUsageSummary(): Promise<AiUsageSummary> {
  // Sumber kebenaran AI Studio adalah antrean ai_studio_jobs (dikerjakan
  // Muse), bukan ai_documents/ai_messages lama yang tidak mencerminkan
  // pemakaian antrean. Skala personal, jadi agregasi di klien aman.
  const { data, error } = await supabase
    .from('ai_studio_jobs')
    .select('kind, status')
    .limit(5000);
  if (error) throw error;

  const out: AiUsageSummary = { total: 0, pending: 0, inProgress: 0, done: 0, failed: 0, byKind: [] };
  const kinds = new Map<string, number>();
  (data || []).forEach((row: { kind: string; status: string }) => {
    out.total += 1;
    if (row.status === 'pending') out.pending += 1;
    else if (row.status === 'in_progress') out.inProgress += 1;
    else if (row.status === 'done') out.done += 1;
    else if (row.status === 'failed') out.failed += 1;
    kinds.set(row.kind, (kinds.get(row.kind) || 0) + 1);
  });
  out.byKind = Array.from(kinds.entries())
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count);
  return out;
}

// ─── Storage ────────────────────────────────────────────────────────────────

export async function getStorageBreakdown(): Promise<StorageBreakdown> {
  const { data, error } = await supabase.from('assets').select('type, size_bytes');
  if (error) throw error;

  const out: StorageBreakdown = { totalBytes: 0, video: 0, image: 0, audio: 0, other: 0 };
  (data || []).forEach((row: { type: string; size_bytes: number }) => {
    const size = row.size_bytes || 0;
    out.totalBytes += size;
    if (row.type?.startsWith('video')) out.video += size;
    else if (row.type?.startsWith('image')) out.image += size;
    else if (row.type?.startsWith('audio')) out.audio += size;
    else out.other += size;
  });
  return out;
}

// ─── Recent Activity ────────────────────────────────────────────────────────

export async function getRecentActivities(limit = 6): Promise<RecentActivityRow[]> {
  const { data, error } = await supabase
    .from('content_activities')
    .select('id, action, detail, created_at, content_items(title)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;

  return (data || []).map((row: any) => ({
    id: row.id,
    action: row.action,
    detail: row.detail,
    created_at: row.created_at,
    content_title: row.content_items?.title,
  }));
}

// ─── Upcoming (calendar_events + content terjadwal + draft publishing) ──────

export async function getUpcomingItems(limit = 5): Promise<UpcomingItem[]> {
  const now = new Date().toISOString();
  const [events, content, drafts] = await Promise.all([
    supabase
      .from('calendar_events')
      .select('id, title, type, scheduled_date')
      .gte('scheduled_date', now)
      .order('scheduled_date', { ascending: true })
      .limit(limit),
    supabase
      .from('content_items')
      .select('id, title, scheduled_at')
      .is('deleted_at', null)
      .eq('status', 'scheduled')
      .gte('scheduled_at', now)
      .order('scheduled_at', { ascending: true })
      .limit(limit),
    supabase
      .from('publishing_drafts')
      .select('id, title, status, scheduled_at')
      .eq('scheduled', true)
      .neq('status', 'published')
      .gte('scheduled_at', now)
      .order('scheduled_at', { ascending: true })
      .limit(limit),
  ]);
  if (events.error) throw events.error;
  if (content.error) throw content.error;
  if (drafts.error) throw drafts.error;

  const items: UpcomingItem[] = [
    ...(events.data || []).map((e: any) => ({
      id: `calendar-${e.id}`,
      title: e.title,
      type: e.type || 'calendar',
      scheduled_date: e.scheduled_date,
      source: 'calendar' as const,
      href: '/dashboard/calendar',
    })),
    ...(content.data || []).map((c: any) => ({
      id: `content-${c.id}`,
      title: c.title,
      type: 'content terjadwal (internal)',
      scheduled_date: c.scheduled_at,
      source: 'content' as const,
      href: `/dashboard/content/detail?id=${c.id}`,
    })),
    ...(drafts.data || []).map((d: any) => ({
      id: `publishing-${d.id}`,
      title: d.title,
      type: `draft publishing · ${d.status}`,
      scheduled_date: d.scheduled_at,
      source: 'publishing' as const,
      href: `/dashboard/publishing?draft=${d.id}`,
    })),
  ];

  return items
    .filter((i) => i.scheduled_date)
    .sort((a, b) => new Date(a.scheduled_date!).getTime() - new Date(b.scheduled_date!).getTime())
    .slice(0, limit);
}
