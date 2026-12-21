import { supabase, supabaseAnonKey, supabaseUrl } from './supabase-client';

/**
 * Klien Pengaturan > Model AI > Model Teks: status worker agen server
 * + API key teks VPS Murah lewat Edge Function agent-worker.
 * API key hanya dikirim ke Edge Function (tersimpan terenkripsi
 * server-side) dan tidak pernah dikembalikan; UI hanya membaca status
 * tersimpan/tidak, heartbeat worker, dan jumlah job teks menunggu.
 */

export interface TextKeyTest {
  ok: boolean;
  message: string;
  models?: number;
}

export interface AgentWorkerStatus {
  keyTest?: TextKeyTest | null;
  textKeySaved: boolean;
  textKeyUpdatedAt: string | null;
  textKeyUpdatedBy: string | null;
  textRouting: string[];
  textProviderReady: boolean;
  workerLastSeen: string | null;
  workerDetail: Record<string, unknown> | null;
  pendingTextJobs: number;
  isAdmin?: boolean;
  ownKeyRequired?: boolean;
}

async function call(payload: Record<string, unknown>): Promise<AgentWorkerStatus> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sesi login tidak ada. Masuk lagi dulu.');
  const res = await fetch(`${supabaseUrl}/functions/v1/agent-worker`, {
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
  return { ...(body.status ?? body), keyTest: body.keyTest ?? null } as AgentWorkerStatus;
}

export const fetchAgentWorkerStatus = (): Promise<AgentWorkerStatus> =>
  call({ action: 'status' });

export const saveTextModelKey = (apiKey: string): Promise<AgentWorkerStatus> =>
  call({ action: 'saveTextKey', apiKey });

export const deleteTextModelKey = (): Promise<AgentWorkerStatus> =>
  call({ action: 'deleteTextKey' });

export const testTextModelKey = (): Promise<AgentWorkerStatus> =>
  call({ action: 'testTextKey' });
