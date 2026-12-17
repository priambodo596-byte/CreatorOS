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
 * Routing model ada di lib/automation-engine.mjs (dipakai bersama browser
 * dan worker cron, termasuk tingkat eksplisit dari preset agen) dan
 * HARUS sama dengan scripts/text-provider-worker.py.
 */
import {
  TEXT_PROVIDER_ID as ENGINE_TEXT_PROVIDER_ID,
  TEXT_TIER_MODELS as ENGINE_TEXT_TIER_MODELS,
  NON_TEXT_FEATURES as ENGINE_NON_TEXT_FEATURES,
  textRoutingForJob as engineTextRoutingForJob,
  withTextProviderParams as engineWithTextProviderParams,
} from './automation-engine.mjs';

export const TEXT_PROVIDER_ID = 'vpsmurah';
export const TEXT_PROVIDER_LABEL = 'VPS Murah';

export type TextTier = 'murah' | 'kualitas' | 'premium';

export const TEXT_TIER_LABEL: Record<TextTier, string> = {
  murah: 'Murah (harian)',
  kualitas: 'Kualitas',
  premium: 'Premium',
};

/** Model per tingkat, dari katalog VPS Murah yang terbukti ada. */
export const TEXT_TIER_MODELS = ENGINE_TEXT_TIER_MODELS as Record<TextTier, string[]>;

/**
 * Fitur antrean yang BUKAN pekerjaan teks provider: dikerjakan worker
 * khusus Muse (ffmpeg, AssemblyAI, render thumbnail, unduhan, dll).
 */
export const NON_TEXT_FEATURES = ENGINE_NON_TEXT_FEATURES;

export interface TextRouting {
  provider: typeof TEXT_PROVIDER_ID;
  tier: TextTier;
  model_chain: string[];
  max_tokens: number;
}

/**
 * Tentukan routing provider teks untuk satu job, atau null bila job ini
 * bukan pekerjaan teks (worker khusus / ada file video yang harus dibuka).
 * params.tier eksplisit (preset agen) menang atas heuristik jenis job.
 */
export function textRoutingForJob(
  kind: string,
  params: Record<string, unknown> = {},
): TextRouting | null {
  const routing = engineTextRoutingForJob(kind, params);
  if (!routing) return null;
  return {
    provider: TEXT_PROVIDER_ID,
    tier: routing.tier as TextTier,
    model_chain: routing.model_chain,
    max_tokens: routing.max_tokens,
  };
}

/** Tandai params job teks dengan routing provider (tidak menimpa pilihan eksplisit). */
export function withTextProviderParams(
  kind: string,
  params: Record<string, unknown> = {},
): Record<string, unknown> {
  return engineWithTextProviderParams(kind, params);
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

// Sanity: id provider di engine harus sama dengan label di sini.
void ENGINE_TEXT_PROVIDER_ID;
