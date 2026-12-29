import { supabase } from './supabase-client';
import { createPipeline, type VideoPipeline } from './video-pipeline';

/**
 * Jembatan riset/rekomendasi -> Video baru (permintaan Rio 30 Des 2026):
 * selesai riset tren / ide konten / analisis, satu ketuk langsung
 * menugaskan agen pipeline membuat videonya, berhenti di gerbang
 * script Approval. Rekomendasi yang sudah jadi video ditandai lewat
 * penanda sumber di catatan pipeline supaya tidak dobel.
 */

export interface RecommendationInput {
  /** Kunci unik sumber rekomendasi, mis. agent-approval:<id>. */
  sourceKey: string;
  title: string;
  body: string;
  /** Label asal, mis. "Riset Tren", "Agen Analitik", "Ide konten". */
  originLabel: string;
}

export const RECOMMENDATION_MARKER_PREFIX = 'REKOMENDASI-SUMBER: ';

export function recommendationMarker(sourceKey: string): string {
  return `${RECOMMENDATION_MARKER_PREFIX}${sourceKey.replace(/\s+/g, '-')}`;
}

function detectFormat(text: string): string {
  const t = text.toLowerCase();
  if (t.includes('cerita chat') || t.includes('drama chat')) {
    return 'Cerita chat vertikal 45-60 detik';
  }
  if (t.includes('lagu anak')) return 'Lagu anak horizontal 2-3 menit';
  if (t.includes('horizontal') || t.includes('16:9')) {
    return 'Video horizontal 3-8 menit';
  }
  return 'Shorts/Reels vertikal 30-60 detik';
}

function detectPlatforms(text: string): string[] {
  const t = text.toLowerCase();
  const platforms = ['youtube', 'facebook', 'instagram'];
  if (t.includes('tiktok')) platforms.push('tiktok');
  return platforms;
}

export function recommendationPrefill(input: RecommendationInput): {
  idea: string;
  notes: string;
  format: string;
  platforms: string[];
} {
  const body = input.body.trim().slice(0, 6000);
  return {
    idea: input.title.trim(),
    notes: [
      recommendationMarker(input.sourceKey),
      `Dibuat dari rekomendasi ${input.originLabel}. Agen wajib memakai rekomendasi ini sebagai dasar ide, hook, dan sudut konten, lalu membuat video ORISINAL untuk channel Rio (jangan menyalin konten/judul pihak ketiga persis). Caption awal dan hashtag disiapkan agen di tahap optimasi.`,
      '',
      'ISI REKOMENDASI:',
      body,
    ].join('\n'),
    format: detectFormat(`${input.title}\n${body}`),
    platforms: detectPlatforms(`${input.title}\n${body}`),
  };
}

/** Pipeline yang sudah dibuat dari rekomendasi ini, bila ada. */
export async function findPipelineForRecommendation(
  sourceKey: string,
): Promise<VideoPipeline | null> {
  const { data, error } = await supabase
    .from('video_pipelines')
    .select('*')
    .ilike('notes', `%${recommendationMarker(sourceKey)}%`)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return (data as VideoPipeline | null) ?? null;
}

/**
 * Satu ketuk: buat pipeline Video baru dari rekomendasi dan tugaskan
 * agen (tahap 1 langsung terantre ke worker server). Idempotent:
 * rekomendasi yang sama tidak membuat pipeline kedua.
 */
export async function createVideoFromRecommendation(
  input: RecommendationInput,
): Promise<{ pipeline: VideoPipeline; alreadyExisted: boolean }> {
  const existing = await findPipelineForRecommendation(input.sourceKey);
  if (existing) return { pipeline: existing, alreadyExisted: true };
  const prefill = recommendationPrefill(input);
  const pipeline = await createPipeline({
    idea: prefill.idea,
    notes: prefill.notes,
    format: prefill.format,
    style: 'karakter-2d',
    platforms: prefill.platforms,
    voiceChoice: 'campuran',
  });
  return { pipeline, alreadyExisted: false };
}
