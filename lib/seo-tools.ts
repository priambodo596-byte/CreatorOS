import { supabase, supabaseUrl, supabaseAnonKey } from './supabase-client';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface GeneratedTitle {
  title: string;
  seoScore: number;
  reasons: string[];
  characterCount: number;
  wordCount: number;
}

export interface TitleGenerationResult {
  titles: GeneratedTitle[];
  keyword: string;
  /** 'template' = local template variations, not AI. */
  source?: string;
  note?: string;
  generatedAt: string;
}

export interface GeneratedTag {
  tag: string;
  relevanceScore: number;
  category: string;
}

export interface TagGenerationResult {
  tags: GeneratedTag[];
  keyword: string;
  source?: string;
  note?: string;
  generatedAt: string;
}

export interface DescriptionGenerationResult {
  description: string;
  /** Local checklist score (structure only), not an AI/ranking prediction. */
  seoScore: number;
  scoreType?: string;
  hasTimestamps: boolean;
  hasLinks: boolean;
  hasHashtags: boolean;
  suggestions: string[];
  source?: string;
  note?: string;
  generatedAt: string;
}

export interface GeneratedHashtag {
  tag: string;
  relevance: 'High' | 'Medium' | 'Low';
  /** Where the tag came from: niche / topic / title word / generic. */
  source: string;
}

export interface HashtagGenerationResult {
  hashtags: GeneratedHashtag[];
  source?: string;
  note?: string;
  generatedAt: string;
}

export interface ParsedChapter {
  timestamp: string;
  label: string;
  seconds: number;
}

export interface ChaptersResult {
  chapters: ParsedChapter[];
  /** 'video-description' = parsed from the synced description; 'none' = not found. */
  source?: string;
  note?: string;
  generatedAt: string;
}

/** Honest label shared by SEO template tools. */
export const SEO_TEMPLATE_NOTE =
  'Local template, not AI: results are assembled from the words you enter. For AI-written copy, ask Muse via the AI Studio queue.';

// ─── Edge Function Helper ────────────────────────────────────────────────────

async function callSeoTools<T>(action: string, payload: Record<string, unknown>): Promise<T> {
  const { data: session } = await supabase.auth.getSession();
  const token = session?.session?.access_token;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabaseAnonKey,
  };

  if (!token) {
    throw new Error('Authentication required: sign in before calling this feature.');
  }
  headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${supabaseUrl}/functions/v1/seo-tools`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, ...payload }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`seo-tools edge function failed (${res.status}): ${text}`);
  }

  return res.json() as Promise<T>;
}

// ─── Title Generation ─────────────────────────────────────────────────────────

export async function generateTitles(params: {
  keyword: string;
  videoTopic: string;
  count?: number;
}): Promise<TitleGenerationResult> {
  return callSeoTools<TitleGenerationResult>('generate-titles', {
    keyword: params.keyword,
    videoTopic: params.videoTopic,
    count: params.count ?? 10,
  });
}

// ─── Tag Generation ───────────────────────────────────────────────────────────

export async function generateTags(params: {
  keyword: string;
  videoTitle: string;
  count?: number;
}): Promise<TagGenerationResult> {
  return callSeoTools<TagGenerationResult>('generate-tags', {
    keyword: params.keyword,
    videoTitle: params.videoTitle,
    count: params.count ?? 20,
  });
}

// ─── Description / Hashtags / Chapters (local template / parsed, not AI) ─────

export async function generateDescription(params: {
  title: string;
  topic: string;
  keywords?: string;
  tone?: string;
}): Promise<DescriptionGenerationResult> {
  return callSeoTools<DescriptionGenerationResult>('description', {
    title: params.title,
    topic: params.topic,
    keywords: params.keywords ?? '',
    tone: params.tone ?? 'professional',
  });
}

export async function generateHashtags(params: {
  title: string;
  topic: string;
  niche?: string;
}): Promise<HashtagGenerationResult> {
  return callSeoTools<HashtagGenerationResult>('hashtags', {
    title: params.title,
    topic: params.topic,
    niche: params.niche ?? '',
  });
}

export async function fetchChapters(params: {
  videoId: string;
  title?: string;
}): Promise<ChaptersResult> {
  return callSeoTools<ChaptersResult>('chapters', {
    videoId: params.videoId,
    title: params.title ?? '',
  });
}

// ─── SEO Score Helper ─────────────────────────────────────────────────────────

export function getScoreColor(score: number): string {
  if (score >= 80) return 'text-green-500';
  if (score >= 60) return 'text-yellow-500';
  if (score >= 40) return 'text-orange-500';
  return 'text-red-500';
}

export function getScoreBadgeVariant(score: number): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (score >= 80) return 'default';
  if (score >= 60) return 'secondary';
  if (score >= 40) return 'outline';
  return 'destructive';
}

export function getScoreLabel(score: number): string {
  if (score >= 90) return 'Excellent';
  if (score >= 80) return 'Great';
  if (score >= 70) return 'Good';
  if (score >= 60) return 'Fair';
  if (score >= 40) return 'Weak';
  return 'Poor';
}

// ─── SEO hasil -> draft publishing ───────────────────────────────────────────

export interface SeoDraftPayload {
  title?: string;
  description?: string;
  /** Teks yang ditempel di akhir deskripsi draft (mis. daftar chapters),
   *  bukan mengganti deskripsi yang sudah ada. */
  appendDescription?: string;
  tags?: string[];
  hashtags?: string[];
  /** Asal hasil SEO, disimpan di metadata draft. */
  source: string;
}

export interface SeoDraftResult {
  id: string;
  created: boolean;
}

function cleanList(values: string[] | undefined, stripHash = false): string[] {
  if (!values) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const cleaned = (stripHash ? v.replace(/^#+/, '') : v).trim();
    const key = cleaned.toLowerCase();
    if (cleaned && !seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

/**
 * Pakai hasil SEO Studio di draft publishing.
 *
 * Kalau ada draft SEO (metadata.source='seo-studio', status='draft') yang
 * diubah dalam 24 jam terakhir, draft itu diperbarui (judul/deskripsi
 * diganti bila diberikan, tags/hashtags digabung tanpa duplikat) supaya
 * hasil Titles -> Descriptions -> Tags bisa dirangkai jadi satu draft.
 * Draft publishing biasa milik user tidak pernah ditimpa. Kalau tidak ada,
 * draft baru dibuat. Kembalikan id untuk redirect
 * /dashboard/publishing?draft=<id>.
 */
export async function applySeoToPublishingDraft(
  payload: SeoDraftPayload,
): Promise<SeoDraftResult> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId) throw new Error('Not authenticated: sign in before using a publishing draft.');

  const tags = cleanList(payload.tags);
  const hashtags = cleanList(payload.hashtags, true);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const { data: existing, error: findError } = await supabase
    .from('publishing_drafts')
    .select('id, title, description, tags, hashtags, metadata')
    .eq('user_id', userId)
    .eq('status', 'draft')
    .eq('metadata->>source', 'seo-studio')
    .gte('updated_at', since)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (findError) throw findError;

  if (existing) {
    const prevDescription = String(existing.description || '');
    let description = payload.description ?? prevDescription;
    if (payload.appendDescription && !description.includes(payload.appendDescription)) {
      description = description.trim()
        ? `${description.trim()}\n\n${payload.appendDescription}`
        : payload.appendDescription;
    }
    const { error } = await supabase
      .from('publishing_drafts')
      .update({
        ...(payload.title?.trim() ? { title: payload.title.trim() } : {}),
        description,
        tags: cleanList([...(existing.tags || []), ...tags]),
        hashtags: cleanList([...(existing.hashtags || []), ...hashtags], true),
        metadata: {
          ...((existing.metadata as Record<string, unknown>) || {}),
          source: 'seo-studio',
          lastSeoTool: payload.source,
        },
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('user_id', userId);
    if (error) throw error;
    return { id: existing.id, created: false };
  }

  const description = [payload.description?.trim(), payload.appendDescription]
    .filter(Boolean)
    .join('\n\n');
  const { data, error } = await supabase
    .from('publishing_drafts')
    .insert({
      user_id: userId,
      title: payload.title?.trim() || 'Untitled',
      description,
      tags,
      hashtags,
      status: 'draft',
      metadata: { source: 'seo-studio', lastSeoTool: payload.source },
    })
    .select('id')
    .single();
  if (error) throw error;
  return { id: data.id, created: true };
}
