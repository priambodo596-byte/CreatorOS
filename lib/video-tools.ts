import { supabase, supabaseUrl, supabaseAnonKey } from './supabase-client';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface SubtitleResult {
  srt: string;
  vtt: string;
  language: string;
  segmentCount: number;
  durationSeconds: number;
}

export interface VoiceoverResult {
  audioUrl: string;
  audioBase64?: string;
  durationSeconds: number;
  voiceModel: string;
  sampleRate: number;
}

export interface ABTestResult {
  thumbnailA: {
    predictedCtr: number;
    clickProbability: number;
    strengths: string[];
    weaknesses: string[];
  };
  thumbnailB: {
    predictedCtr: number;
    clickProbability: number;
    strengths: string[];
    weaknesses: string[];
  };
  winner: 'A' | 'B';
  confidenceScore: number;
  recommendation: string;
  improvementTips: string[];
}

export interface AssetItem {
  id: string;
  user_id?: string;
  name: string;
  type: 'video' | 'audio' | 'image';
  url: string;
  size: number;
  size_bytes?: number;
  category?: string;
  storage_path?: string | null;
  duration?: number;
  thumbnail_url?: string;
  created_at: string;
  metadata?: Record<string, unknown>;
}

// ─── Edge Function Helper ────────────────────────────────────────────────────

async function callVideoTools<T>(action: string, payload: Record<string, unknown>): Promise<T> {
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

  const res = await fetch(`${supabaseUrl}/functions/v1/video-tools`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, ...payload }),
  });

  if (!res.ok) {
    // Surface the function's honest message (e.g. 501 "belum tersedia")
    // instead of raw JSON, so the UI never shows a fake success.
    const text = await res.text();
    let message = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch { /* keep raw text */ }
    throw new Error(message || `video-tools edge function failed (${res.status})`);
  }

  return res.json() as Promise<T>;
}

// NOTE (P1): subtitles/voiceover/ab-testing have no real provider yet;
// the video-tools Edge Function returns an honest 501 for these actions.
// UI should route requests to the ai_studio_jobs queue (Muse) instead
// of presenting placeholder output. Types below describe the future
// provider response shape only.

// ─── Subtitles ────────────────────────────────────────────────────────────────

export async function generateSubtitles(params: {
  videoId: string;
  language?: string;
  videoUrl?: string;
}): Promise<SubtitleResult> {
  return callVideoTools<SubtitleResult>('subtitles', {
    videoId: params.videoId,
    language: params.language ?? 'en',
    videoUrl: params.videoUrl,
  });
}

// ─── Voice Over ───────────────────────────────────────────────────────────────

export async function generateVoiceover(params: {
  text: string;
  voiceModel: string;
  speed: number;
  pitch: number;
}): Promise<VoiceoverResult> {
  return callVideoTools<VoiceoverResult>('voiceover', {
    text: params.text,
    voiceModel: params.voiceModel,
    speed: params.speed,
    pitch: params.pitch,
  });
}

// ─── A/B Thumbnail Testing ────────────────────────────────────────────────────

export async function analyzeThumbnails(params: {
  thumbnailAUrl: string;
  thumbnailBUrl: string;
  videoTitle: string;
  targetAudience?: string;
}): Promise<ABTestResult> {
  return callVideoTools<ABTestResult>('ab-testing', {
    thumbnailAUrl: params.thumbnailAUrl,
    thumbnailBUrl: params.thumbnailBUrl,
    videoTitle: params.videoTitle,
    targetAudience: params.targetAudience ?? '',
  });
}

// ─── Upload thumbnail to Supabase Storage ─────────────────────────────────────

export async function uploadThumbnail(file: File, slot: 'a' | 'b'): Promise<string> {
  const { data: session } = await supabase.auth.getSession();
  const userId = session?.session?.user?.id;
  if (!userId) throw new Error('User not authenticated');

  const fileExt = file.name.split('.').pop() ?? 'png';
  const fileName = `ab-test/${userId}/${slot}-${Date.now()}.${fileExt}`;

  const { error } = await supabase.storage
    .from('thumbnails')
    .upload(fileName, file, { upsert: true });

  if (error) throw new Error(`Upload failed: ${error.message}`);

  const { data: publicUrlData } = supabase.storage
    .from('thumbnails')
    .getPublicUrl(fileName);

  return publicUrlData.publicUrl;
}

// ─── Asset Library (B-Roll & Music) ───────────────────────────────────────────

export async function fetchAssets(type: 'video' | 'audio'): Promise<AssetItem[]> {
  const { data, error } = await supabase
    .from('assets')
    .select('*')
    .eq('type', type)
    .order('created_at', { ascending: false });

  if (error) throw new Error(`Failed to fetch ${type} assets: ${error.message}`);
  return (data || []) as AssetItem[];
}

export async function uploadAsset(
  file: File,
  type: 'video' | 'audio',
  category?: string,
): Promise<AssetItem> {
  const { data: session } = await supabase.auth.getSession();
  const userId = session?.session?.user?.id;
  if (!userId) throw new Error('User not authenticated');

  const fileExt = file.name.split('.').pop() ?? 'bin';
  const fileName = `${type}s/${userId}/${Date.now()}-${file.name}`;

  const { error: uploadError } = await supabase.storage
    .from('assets')
    .upload(fileName, file, { upsert: false });

  if (uploadError) throw new Error(`Upload failed: ${uploadError.message}`);

  const { data: publicUrlData } = supabase.storage
    .from('assets')
    .getPublicUrl(fileName);

  const chosenCategory = category?.trim() || 'general';
  const { data, error: insertError } = await supabase
    .from('assets')
    .insert({
      user_id: userId,
      name: file.name,
      type,
      url: publicUrlData.publicUrl,
      size: file.size,
      size_bytes: file.size,
      category: chosenCategory,
      storage_path: fileName,
      metadata: {
        mime_type: file.type,
        category: chosenCategory,
        storage_bucket: 'assets',
        storage_path: fileName,
      },
    })
    .select('*')
    .single();

  if (insertError) {
    await supabase.storage.from('assets').remove([fileName]).catch(() => undefined);
    throw new Error(`Database insert failed: ${insertError.message}`);
  }
  return data as AssetItem;
}

export async function deleteAsset(id: string, storagePath?: string | null): Promise<void> {
  if (storagePath) {
    const { error: storageError } = await supabase.storage.from('assets').remove([storagePath]);
    if (storageError) throw new Error(`Storage delete failed: ${storageError.message}`);
  }
  const { error } = await supabase.from('assets').delete().eq('id', id);
  if (error) throw new Error(`Delete failed: ${error.message}`);
}
