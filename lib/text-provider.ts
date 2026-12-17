/**
 * Provider teks VPS Murah untuk Agen AI / AI Studio CreatorOS.
 *
 * Alur (sesuai permintaan Rio: Muse memantau pekerjaan Agen AI):
 * job teks masuk antrean `ai_studio_jobs` dengan params.provider =
 * "vpsmurah", pengecek antrean Muse (±2 menit) mengambilnya dan
 * menjalankan scripts/text-provider-worker.py, yang memanggil API
 * OpenAI-compatible VPS Murah (base https://my.vpsmurah.co.id/api/v1,
 * katalog 45 model teks terbukti 17 Des 2026) memakai key yang tersimpan
 * aman di Muse. Hasil + model + usage token ditulis kembali ke job.
 * Bila semua model di rantai gagal (mis. saldo habis), job dikembalikan
 * ke antrean untuk dikerjakan Muse sendiri (params.provider_fallback =
 * "muse"), bukan digagalkan diam-diam.
 *
 * Routing model di file ini HARUS sama dengan scripts/text-provider-worker.py.
 */

export const TEXT_PROVIDER_ID = 'vpsmurah';
export const TEXT_PROVIDER_LABEL = 'VPS Murah';

export type TextTier = 'murah' | 'kualitas' | 'premium';

export const TEXT_TIER_LABEL: Record<TextTier, string> = {
  murah: 'Murah (harian)',
  kualitas: 'Kualitas',
  premium: 'Premium',
};

/** Model per tingkat, dari katalog VPS Murah yang terbukti ada. */
export const TEXT_TIER_MODELS: Record<TextTier, string[]> = {
  murah: ['deepseek-v3', 'qwen3-flash', 'gpt-4o-mini'],
  kualitas: ['sonnet-55', 'gpt-6-sol', 'gemini-38'],
  premium: ['opus-5', 'sonnet-55'],
};

/**
 * Fitur antrean yang BUKAN pekerjaan teks provider: dikerjakan worker
 * khusus Muse (ffmpeg, AssemblyAI, render thumbnail, unduhan, dll).
 */
export const NON_TEXT_FEATURES = new Set([
  'video-clipper',
  'youtube-download-own',
  'scene-detect',
  'scene-export',
  'video-editor-export',
  'thumbnail-generate',
  'thumbnail',
  'subtitles',
  'transcription',
  'hook-analyzer',
  'video-analyzer',
]);

export interface TextRouting {
  provider: typeof TEXT_PROVIDER_ID;
  tier: TextTier;
  model_chain: string[];
  max_tokens: number;
}

/**
 * Tentukan routing provider teks untuk satu job, atau null bila job ini
 * bukan pekerjaan teks (worker khusus / ada file video yang harus dibuka).
 */
export function textRoutingForJob(
  kind: string,
  params: Record<string, unknown> = {},
): TextRouting | null {
  const feature = typeof params.feature === 'string' ? params.feature : '';
  if (NON_TEXT_FEATURES.has(feature)) return null;
  if (typeof params.storage_path === 'string' && params.storage_path) return null;
  if (params.provider === 'muse') return null;

  // Riset & analisis: kualitas. Script/storyboard: kualitas.
  // Hook/CTA/caption/rewrite/translate/chat harian: murah.
  const isResearch = feature.startsWith('research-');
  const automation = params.automation as Record<string, unknown> | undefined;
  const agentType = typeof automation?.agent_type === 'string' ? automation.agent_type : '';
  const qualityWork =
    isResearch ||
    kind === 'script' ||
    kind === 'storyboard' ||
    agentType === 'research' ||
    agentType === 'competitor_analysis' ||
    agentType === 'analytics_analysis' ||
    agentType === 'improvement_recommendation' ||
    agentType === 'script_generation' ||
    agentType === 'seo_optimization';

  const tier: TextTier = qualityWork ? 'kualitas' : 'murah';
  const chain = [...TEXT_TIER_MODELS[tier]];
  // Cadangan lintas tingkat: kualitas jatuh ke murah, murah naik ke kualitas
  // hanya bila semua model murah gagal (tetap dibatasi max_tokens).
  if (tier === 'kualitas') chain.push(TEXT_TIER_MODELS.murah[0]);
  else chain.push(TEXT_TIER_MODELS.kualitas[0]);

  const maxTokens =
    kind === 'hook' || kind === 'cta'
      ? 800
      : kind === 'script' || kind === 'storyboard' || isResearch
        ? 2500
        : 1500;

  return { provider: TEXT_PROVIDER_ID, tier, model_chain: chain, max_tokens: maxTokens };
}

/** Tandai params job teks dengan routing provider (tidak menimpa pilihan eksplisit). */
export function withTextProviderParams(
  kind: string,
  params: Record<string, unknown> = {},
): Record<string, unknown> {
  if (params.provider) return params;
  const routing = textRoutingForJob(kind, params);
  if (!routing) return params;
  return { ...params, ...routing };
}

export interface ProviderResultMeta {
  provider?: string;
  model?: string;
  tier?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  attempts?: Array<{ model: string; status: number | null; error?: string }>;
  fallback_from?: string;
}

/** Ambil metadata provider dari result job (bila job dikerjakan provider). */
export function providerMetaOf(job: {
  result?: Record<string, unknown> | null;
  params?: Record<string, unknown> | null;
}): ProviderResultMeta | null {
  const fromResult = job.result?.provider;
  if (fromResult && typeof fromResult === 'object') return fromResult as ProviderResultMeta;
  if (job.params?.provider === TEXT_PROVIDER_ID) {
    return {
      provider: TEXT_PROVIDER_ID,
      tier: typeof job.params.tier === 'string' ? job.params.tier : undefined,
      model: Array.isArray(job.params.model_chain)
        ? String(job.params.model_chain[0] ?? '')
        : undefined,
    };
  }
  return null;
}

export function providerBadgeText(meta: ProviderResultMeta, done: boolean): string {
  const parts = [TEXT_PROVIDER_LABEL];
  if (meta.model) parts.push(done ? meta.model : `model ${meta.model}`);
  if (meta.tier && TEXT_TIER_LABEL[meta.tier as TextTier]) {
    parts.push(TEXT_TIER_LABEL[meta.tier as TextTier]);
  }
  const total = meta.usage?.total_tokens;
  if (done && typeof total === 'number') parts.push(`${total.toLocaleString('id-ID')} token`);
  return parts.join(' · ');
}
