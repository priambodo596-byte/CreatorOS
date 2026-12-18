import { supabase, supabaseAnonKey, supabaseUrl } from './supabase-client';

/**
 * Klien Pengaturan > Model AI > Model Video AI.
 * API key provider video hanya dikirim ke Edge Function
 * video-model-settings (tersimpan terenkripsi server-side) dan tidak
 * pernah dikembalikan; yang dibaca UI hanya status tersimpan/tidak.
 */

export interface VideoProviderStatus {
  provider: string;
  keySaved: boolean;
  connected: boolean;
  selectedModel: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface VideoAiBudget {
  monthlyLimitIdr: number;
  usedIdr: number;
  remainingIdr: number;
}

export interface VideoModelStatus {
  budget: VideoAiBudget;
  providers: VideoProviderStatus[];
  anyConnected: boolean;
  activeModel: string;
}

async function call(payload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesi login tidak ada. Masuk lagi dulu.');
  const res = await fetch(`${supabaseUrl}/functions/v1/video-model-settings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Permintaan gagal (${res.status}).`);
  return body;
}

export const fetchVideoModelStatus = async (): Promise<VideoModelStatus> =>
  (await call({ action: 'status' })).status;

export const saveVideoModelKey = async (input: {
  provider: string;
  model: string;
  apiKey?: string;
}): Promise<VideoModelStatus> =>
  (await call({ action: 'save', ...input })).status;

export const saveVideoAiBudget = async (
  monthlyLimitIdr: number,
): Promise<VideoModelStatus> =>
  (await call({ action: 'save-budget', monthlyLimitIdr })).status;

export const deleteVideoModelKey = async (
  provider: string,
): Promise<VideoModelStatus> =>
  (await call({ action: 'delete', provider })).status;
