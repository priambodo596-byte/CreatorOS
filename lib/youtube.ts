import { supabase, supabaseUrl, supabaseAnonKey } from './supabase-client';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface YouTubeConnection {
  id: string;
  channel_id: string;
  channel_title: string;
  channel_thumbnail: string;
  connected_at: string;
  /** Scope OAuth yang benar-benar diberikan Google (dipisah spasi).
   *  Kolom ini aman dibaca frontend; token tidak pernah ikut. */
  scope: string | null;
}

export const YOUTUBE_ANALYTICS_SCOPE =
  'https://www.googleapis.com/auth/yt-analytics.readonly';
export const YOUTUBE_MONETARY_SCOPE =
  'https://www.googleapis.com/auth/yt-analytics-monetary.readonly';

/** Cek scope per token persis (scope monetary bukan scope analytics biasa). */
export function hasYouTubeScope(
  scope: string | null | undefined,
  wanted: string,
): boolean {
  if (!scope) return false;
  return scope.split(/\s+/).includes(wanted);
}

export function hasMonetaryScope(scope: string | null | undefined): boolean {
  return hasYouTubeScope(scope, YOUTUBE_MONETARY_SCOPE);
}

export interface ChannelStats {
  viewCount: string;
  subscriberCount: string;
  videoCount: string;
  title: string;
  thumbnail: string;
  description: string;
}

export interface AnalyticsRow {
  day: string;
  views: number;
  estimatedMinutesWatched: number;
  averageViewDuration: number;
  impressions: number;
  impressionsClickThroughRate: number;
  subscribersGained: number;
  subscribersLost: number;
  likes: number;
  comments: number;
  shares: number;
  /** estimatedRevenue dari sync (USD). Hanya terisi bila izin monetary
   *  (yt-analytics-monetary.readonly) sudah diberikan lewat reconnect dan
   *  sync sesudahnya berhasil mengambilnya. 0 di sini bisa berarti izin
   *  belum ada, channel belum monetisasi/YPP, atau memang belum ada
   *  pendapatan — cek status scope koneksi, jangan menyimpulkan dari 0
   *  saja. Never fabricate from RPM. */
  estimatedRevenue: number;
}

export interface VideoInfo {
  id: string;
  title: string;
  description: string;
  thumbnail: string;
  publishedAt: string;
  duration: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
}

export interface SyncedChannel {
  channel_id: string;
  title: string;
  description: string;
  custom_url: string;
  country: string;
  published_at: string;
  subscriber_count: number;
  view_count: number;
  video_count: number;
  thumbnail_url: string;
  banner_url: string;
  keywords: string[];
  topic_categories: string[];
  uploads_playlist_id: string;
  synced_at: string;
}

export interface SyncedVideo {
  video_id: string;
  title: string;
  description: string;
  category_id: string;
  tags: string[];
  published_at: string;
  duration: string;
  thumbnail_url: string;
  view_count: number;
  like_count: number;
  favorite_count: number;
  comment_count: number;
  privacy_status: string;
  license: string;
  caption_status: string;
  made_for_kids: boolean;
  is_short: boolean;
  live_status: string;
  default_language: string;
  default_audio_language: string;
  synced_at: string;
}

export interface SyncedPlaylist {
  playlist_id: string;
  title: string;
  description: string;
  item_count: number;
  published_at: string;
  thumbnail_url: string;
}

export interface SyncedComment {
  comment_id: string;
  video_id: string;
  author: string;
  author_channel_id: string;
  text: string;
  like_count: number;
  reply_count: number;
  published_at: string;
  updated_at: string;
}

export interface SyncLog {
  id: string;
  sync_type: string;
  status: string;
  videos_synced: number;
  comments_synced: number;
  playlists_synced: number;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface AnalyticsSyncStatus {
  status:
    | 'ok'
    | 'monetary_scope_missing'
    | 'revenue_unavailable'
    | 'no_rows'
    | 'error'
    | 'skipped';
  hasMonetaryScope: boolean;
  revenueIncluded: boolean;
  message: string;
}

export interface SyncResult {
  success: boolean;
  channel: {
    title: string;
    channelId: string;
    subscriberCount: number;
    viewCount: number;
    videoCount: number;
  };
  stats: {
    videosSynced: number;
    commentsSynced: number;
    playlistsSynced: number;
  };
  /** Status jujur bagian analytics/revenue dari sync (Edge Function baru). */
  analyticsSync?: AnalyticsSyncStatus;
}

// ─── Edge Function Helper ────────────────────────────────────────────────────
// Sends the user's Supabase JWT to the edge function. The edge function
// extracts the user ID from the JWT, looks up the YouTube tokens server-side,
// refreshes them if needed, and calls the YouTube API. Tokens never reach
// the browser.

class YouTubeApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'YouTubeApiError';
  }
}

async function callAnalyticsEdgeFunction(action: string, params?: Record<string, unknown>) {
  const { data: session } = await supabase.auth.getSession();
  const token = session?.session?.access_token;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabaseAnonKey,
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    throw new YouTubeApiError('Authentication required', 401);
  }

  const res = await fetch(`${supabaseUrl}/functions/v1/youtube-analytics`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, params: params || {} }),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const message = data.error || `YouTube API request failed (${res.status})`;
    throw new YouTubeApiError(message, res.status);
  }

  return data;
}

// ─── OAuth Functions ─────────────────────────────────────────────────────────

async function requireSessionToken(): Promise<string> {
  const { data: session } = await supabase.auth.getSession();
  const token = session?.session?.access_token;
  if (!token) {
    throw new Error('Authentication required: sign in before connecting YouTube.');
  }
  return token;
}

export async function getAuthUrl(): Promise<{
  authUrl: string;
  state: string;
  scopes?: string[];
}> {
  const token = await requireSessionToken();
  const res = await fetch(
    `${supabaseUrl}/functions/v1/youtube-oauth?action=auth-url`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
    },
  );
  if (!res.ok) throw new Error('Failed to get auth URL');
  return res.json();
}

/**
 * Mulai connect/reconnect YouTube: ambil URL OAuth dari Edge Function
 * (scope termasuk izin pendapatan, prompt consent + access offline),
 * simpan state untuk verifikasi callback, lalu arahkan browser ke Google.
 * Koneksi lama tidak disentuh di sini; ia baru diganti Edge Function
 * setelah consent baru + token exchange berhasil.
 */
export async function startYouTubeOAuth(): Promise<void> {
  const { authUrl, state } = await getAuthUrl();
  if (state) sessionStorage.setItem('youtube_oauth_state', state);
  sessionStorage.setItem('youtube-oauth-pending', 'true');
  window.location.href = authUrl;
}

export interface ExchangeCodeResult {
  success: boolean;
  channel?: { id?: string; title?: string; thumbnail?: string };
  scope?: string;
  hasMonetaryScope?: boolean;
  hasAnalyticsScope?: boolean;
}

/**
 * Tukar OAuth code. Identitas user diambil Edge Function dari session JWT
 * (Authorization header), bukan dari body. Parameter userId dipertahankan
 * hanya untuk kompatibilitas pemanggil lama dan tidak dikirim.
 */
export async function exchangeCode(
  code: string,
  _userId?: string,
): Promise<ExchangeCodeResult> {
  return callOAuthEdgeFunction('youtube-oauth', { action: 'callback', code });
}

async function callOAuthEdgeFunction(name: string, body: unknown) {
  const token = await requireSessionToken();
  const res = await fetch(`${supabaseUrl}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      apikey: supabaseAnonKey,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
    const msg = typeof data?.error === 'string' ? data.error : '';
    throw new Error(
      msg && !/YOUTUBE_API_KEY|Edge Function|secret/i.test(msg)
        ? msg
        : 'Koneksi YouTube sedang bermasalah. Coba hubungkan ulang di menu Integrasi.',
    );
  }
  return res.json();
}

export async function getConnection(): Promise<YouTubeConnection | null> {
  // Kolom aman saja: access_token/refresh_token tidak pernah dibaca frontend.
  const { data, error } = await supabase
    .from('youtube_connections')
    .select('id, channel_id, channel_title, channel_thumbnail, connected_at, scope')
    .maybeSingle();

  if (error) throw error;
  return data as YouTubeConnection | null;
}

// ─── Live API Functions (via edge function, tokens handled server-side) ──────

export async function fetchChannelStats(): Promise<ChannelStats> {
  const data = await callAnalyticsEdgeFunction('channel-stats');

  const channel = data.items?.[0];
  if (!channel) throw new YouTubeApiError('No channel data found', 404);

  return {
    viewCount: channel.statistics?.viewCount ?? '0',
    subscriberCount: channel.statistics?.subscriberCount ?? '0',
    videoCount: channel.statistics?.videoCount ?? '0',
    title: channel.snippet?.title ?? 'Unknown',
    thumbnail: channel.snippet?.thumbnails?.default?.url ?? '',
    description: channel.snippet?.description ?? '',
  };
}

export async function fetchAnalytics(
  startDate?: string,
  endDate?: string,
): Promise<AnalyticsRow[]> {
  const data = await callAnalyticsEdgeFunction('analytics', { startDate, endDate });

  if (!data.rows) return [];

  const headers = data.columnHeaders?.map((h: { name: string }) => h.name) || [];
  return data.rows.map((row: (string | number)[]) => {
    const obj: Record<string, string | number> = {};
    headers.forEach((h: string, i: number) => { obj[h] = row[i]; });
    return {
      day: String(obj.day || ''),
      views: Number(obj.views || 0),
      estimatedMinutesWatched: Number(obj.estimatedMinutesWatched || 0),
      averageViewDuration: Number(obj.averageViewDuration || 0),
      impressions: Number(obj.impressions || 0),
      impressionsClickThroughRate: Number(obj.impressionsClickThroughRate || 0),
      subscribersGained: Number(obj.subscribersGained || 0),
      subscribersLost: Number(obj.subscribersLost || 0),
      likes: Number(obj.likes || 0),
      comments: Number(obj.comments || 0),
      shares: Number(obj.shares || 0),
      estimatedRevenue: Number(obj.estimatedRevenue || 0),
    };
  });
}

export async function fetchVideos(maxResults = 10): Promise<VideoInfo[]> {
  const data = await callAnalyticsEdgeFunction('videos', { maxResults });

  if (!data.items) return [];

  return data.items.map((v: {
    id: string;
    snippet?: { title?: string; description?: string; publishedAt?: string; thumbnails?: { medium?: { url?: string } } };
    contentDetails?: { duration?: string };
    statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  }) => ({
    id: v.id,
    title: v.snippet?.title ?? '',
    description: v.snippet?.description ?? '',
    thumbnail: v.snippet?.thumbnails?.medium?.url ?? '',
    publishedAt: v.snippet?.publishedAt ?? '',
    duration: v.contentDetails?.duration ?? '',
    viewCount: Number(v.statistics?.viewCount ?? 0),
    likeCount: Number(v.statistics?.likeCount ?? 0),
    commentCount: Number(v.statistics?.commentCount ?? 0),
  }));
}

export async function fetchTrafficSources(
  startDate?: string,
  endDate?: string,
): Promise<{ source: string; views: number }[]> {
  const data = await callAnalyticsEdgeFunction('traffic-sources', { startDate, endDate });

  if (!data.rows) return [];
  return data.rows.map((r: string[]) => ({ source: r[0], views: Number(r[1]) }));
}

export async function fetchTopCountries(
  startDate?: string,
  endDate?: string,
): Promise<{ country: string; views: number }[]> {
  const data = await callAnalyticsEdgeFunction('top-countries', { startDate, endDate });

  if (!data.rows) return [];
  return data.rows.map((r: string[]) => ({ country: r[0], views: Number(r[1]) }));
}

// ─── Full Sync (via youtube-sync edge function) ──────────────────────────────

/** Parameter userId dipertahankan untuk kompatibilitas pemanggil lama;
 *  identitas diambil Edge Function dari session JWT, tidak dikirim di body. */
export async function triggerFullSync(
  _userId: string,
  options?: {
    syncComments?: boolean;
    syncAnalytics?: boolean;
    analyticsStartDate?: string;
    analyticsEndDate?: string;
  },
): Promise<SyncResult> {
  const token = await requireSessionToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabaseAnonKey,
    Authorization: `Bearer ${token}`,
  };

  const res = await fetch(`${supabaseUrl}/functions/v1/youtube-sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      syncComments: options?.syncComments ?? true,
      syncAnalytics: options?.syncAnalytics ?? true,
      analyticsStartDate: options?.analyticsStartDate,
      analyticsEndDate: options?.analyticsEndDate,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Sync failed (${res.status}): ${text}`);
  }

  return res.json();
}

// ─── Synced Data from Database ───────────────────────────────────────────────

export async function getSyncedChannel(): Promise<SyncedChannel | null> {
  const { data, error } = await supabase
    .from('youtube_channels')
    .select('*')
    .maybeSingle();

  if (error) throw error;
  return data as SyncedChannel | null;
}

export async function getSyncedVideos(limit = 50, offset = 0): Promise<SyncedVideo[]> {
  const { data, error } = await supabase
    .from('youtube_videos')
    .select('*')
    .order('published_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) throw error;
  return (data || []) as SyncedVideo[];
}

export async function getSyncedShorts(limit = 20): Promise<SyncedVideo[]> {
  const { data, error } = await supabase
    .from('youtube_videos')
    .select('*')
    .eq('is_short', true)
    .order('published_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data || []) as SyncedVideo[];
}

export async function getTopVideos(limit = 10): Promise<SyncedVideo[]> {
  const { data, error } = await supabase
    .from('youtube_videos')
    .select('*')
    .order('view_count', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data || []) as SyncedVideo[];
}

export async function getSyncedPlaylists(): Promise<SyncedPlaylist[]> {
  const { data, error } = await supabase
    .from('youtube_playlists')
    .select('*')
    .order('published_at', { ascending: false });

  if (error) throw error;
  return (data || []) as SyncedPlaylist[];
}

export async function getSyncedComments(videoId?: string, limit = 50): Promise<SyncedComment[]> {
  let query = supabase
    .from('youtube_comments')
    .select('*')
    .order('published_at', { ascending: false })
    .limit(limit);

  if (videoId) {
    query = query.eq('video_id', videoId);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data || []) as SyncedComment[];
}

/**
 * Analytics harian tersync. Tanpa rentang eksplisit, default-nya 28 hari
 * terakhir DARI DATA TERSYNC (dihitung dari tanggal terbaru di tabel, bukan
 * hari ini, supaya sync lama tidak tampil kosong) — label UI harus "28 hari
 * terakhir", bukan 30d/all-time. Sync menyimpan sejak 2000-01-01, jadi
 * tanpa filter ini total all-time akan salah dilabeli rentang pendek.
 * Beri startDate/endDate eksplisit untuk rentang lain.
 */
export async function getSyncedAnalytics(startDate?: string, endDate?: string): Promise<AnalyticsRow[]> {
  let effectiveStart = startDate;
  if (!effectiveStart && !endDate) {
    const { data: latest, error: latestError } = await supabase
      .from('youtube_analytics_daily')
      .select('date')
      .order('date', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestError) throw latestError;
    if (latest?.date) {
      const start = new Date(`${latest.date}T00:00:00Z`);
      start.setUTCDate(start.getUTCDate() - 27);
      effectiveStart = start.toISOString().split('T')[0];
    }
  }

  let query = supabase
    .from('youtube_analytics_daily')
    .select('*')
    .order('date', { ascending: true });

  if (effectiveStart) query = query.gte('date', effectiveStart);
  if (endDate) query = query.lte('date', endDate);

  const { data, error } = await query;
  if (error) throw error;

  return (data || []).map((row: Record<string, unknown>) => ({
    day: String(row.date || ''),
    views: Number(row.views || 0),
    estimatedMinutesWatched: Number(row.estimated_minutes_watched || 0),
    averageViewDuration: Number(row.average_view_duration || 0),
    impressions: Number(row.impressions || 0),
    impressionsClickThroughRate: Number(row.impressions_ctr || 0),
    subscribersGained: Number(row.subscribers_gained || 0),
    subscribersLost: Number(row.subscribers_lost || 0),
    likes: Number(row.likes || 0),
    comments: Number(row.comments || 0),
    shares: Number(row.shares || 0),
    estimatedRevenue: Number(row.estimated_revenue || 0),
  }));
}

export async function getSyncLogs(limit = 5): Promise<SyncLog[]> {
  const { data, error } = await supabase
    .from('youtube_sync_logs')
    .select('*')
    .order('started_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data || []) as SyncLog[];
}

export async function disconnectYouTube() {
  const { data: session } = await supabase.auth.getSession();
  const userId = session?.session?.user?.id;
  if (!userId) throw new Error('Authentication required');

  const { error } = await supabase
    .from('youtube_connections')
    .delete()
    .eq('user_id', userId);

  if (error) throw error;
}
