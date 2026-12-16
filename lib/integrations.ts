import { supabase } from './supabase-client';

// Catatan koneksi manual yang dikelola pemilik akun (RLS per-user).
// Ini bukan koneksi OAuth dan tidak membuktikan akun benar-benar terhubung.
// Kolom sensitif (ai_provider_keys.api_key) write-only: tidak pernah
// dibaca kembali ke browser, jadi semua select memakai kolom eksplisit.

export interface GoogleConnectionRow {
  id: string; user_id: string; provider: string;
  account_email: string | null; status: string; scopes: string[];
  created_at: string; updated_at: string;
}
export interface AIProviderKeyRow {
  id: string; user_id: string; provider: string; name: string;
  status: string; is_active: boolean;
  quota_used: number | null; quota_limit: number | null;
  last_used_at: string | null; created_at: string; updated_at: string;
}
export interface SocialConnectionRow {
  id: string; user_id: string; platform: string;
  account_name: string | null; account_id: string | null;
  status: string; created_at: string; updated_at: string;
}
export interface AutomationConnectionRow {
  id: string; user_id: string; name: string; provider: string;
  status: string; health_status: string | null;
  last_sync_at: string | null; created_at: string; updated_at: string;
}
export interface NotificationChannelRow {
  id: string; user_id: string; name: string; type: string;
  target: string | null; events: string[]; is_active: boolean;
  created_at: string; updated_at: string;
}

export type IntegrationTable =
  | 'google_connections' | 'ai_provider_keys' | 'social_connections'
  | 'automation_connections' | 'notification_channels';

const SAFE_COLUMNS: Record<IntegrationTable, string> = {
  google_connections: 'id,user_id,provider,account_email,status,scopes,created_at,updated_at',
  // api_key sengaja tidak termasuk: write-only.
  ai_provider_keys: 'id,user_id,provider,name,status,is_active,quota_used,quota_limit,last_used_at,created_at,updated_at',
  social_connections: 'id,user_id,platform,account_name,account_id,status,created_at,updated_at',
  automation_connections: 'id,user_id,name,provider,status,health_status,last_sync_at,created_at,updated_at',
  notification_channels: 'id,user_id,name,type,target,events,is_active,created_at,updated_at',
};

async function fetchRows<T>(table: IntegrationTable): Promise<T[]> {
  const { data, error } = await supabase
    .from(table)
    .select(SAFE_COLUMNS[table])
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

export const fetchGoogleConnections = () => fetchRows<GoogleConnectionRow>('google_connections');
export const fetchAIProviderKeys = () => fetchRows<AIProviderKeyRow>('ai_provider_keys');
export const fetchSocialConnections = () => fetchRows<SocialConnectionRow>('social_connections');
export const fetchAutomationConnections = () => fetchRows<AutomationConnectionRow>('automation_connections');
export const fetchNotificationChannels = () => fetchRows<NotificationChannelRow>('notification_channels');

export async function insertIntegrationRow(
  table: IntegrationTable,
  row: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) throw new Error('Kamu harus login dulu.');
  const { data, error } = await supabase
    .from(table)
    .insert({ ...row, user_id: user.id })
    .select(SAFE_COLUMNS[table])
    .single();
  if (error) throw new Error(error.message);
  return data as unknown as Record<string, unknown>;
}

export async function updateIntegrationRow(
  table: IntegrationTable,
  id: string,
  updates: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase
    .from(table)
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(SAFE_COLUMNS[table])
    .single();
  if (error) throw new Error(error.message);
  return data as unknown as Record<string, unknown>;
}

export async function deleteIntegrationRow(
  table: IntegrationTable,
  id: string,
): Promise<void> {
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) throw new Error(error.message);
}
