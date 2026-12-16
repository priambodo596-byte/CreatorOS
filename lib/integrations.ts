import { supabase } from './supabase-client';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface GoogleConnectionRow {
  id: string;
  user_id: string;
  provider: string;
  account_email: string | null;
  status: string;
  scopes: string[];
  created_at: string;
  updated_at: string;
}

export interface AIProviderKeyRow {
  id: string;
  user_id: string;
  provider: string;
  name: string;
  api_key: string | null;
  status: string;
  is_active: boolean;
  quota_used: number | null;
  quota_limit: number | null;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SocialConnectionRow {
  id: string;
  user_id: string;
  platform: string;
  account_name: string | null;
  account_id: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface AutomationConnectionRow {
  id: string;
  user_id: string;
  name: string;
  provider: string;
  status: string;
  health_status: string | null;
  last_sync_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface NotificationChannelRow {
  id: string;
  user_id: string;
  name: string;
  type: string;
  target: string | null;
  events: string[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Generic fetch helpers (owner-scoped via RLS) ─────────────────────────────

export async function fetchGoogleConnections(): Promise<GoogleConnectionRow[]> {
  const { data, error } = await supabase
    .from('google_connections')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as GoogleConnectionRow[];
}

export async function fetchAIProviderKeys(): Promise<AIProviderKeyRow[]> {
  const { data, error } = await supabase
    .from('ai_provider_keys')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AIProviderKeyRow[];
}

export async function fetchSocialConnections(): Promise<SocialConnectionRow[]> {
  const { data, error } = await supabase
    .from('social_connections')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as SocialConnectionRow[];
}

export async function fetchAutomationConnections(): Promise<AutomationConnectionRow[]> {
  const { data, error } = await supabase
    .from('automation_connections')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AutomationConnectionRow[];
}

export async function fetchNotificationChannels(): Promise<NotificationChannelRow[]> {
  const { data, error } = await supabase
    .from('notification_channels')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as NotificationChannelRow[];
}

// ─── Generic CRUD (one set of helpers per table, typed loosely on purpose) ────

export async function insertIntegrationRow(
  table:
    | 'google_connections'
    | 'ai_provider_keys'
    | 'social_connections'
    | 'automation_connections'
    | 'notification_channels',
  row: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase
    .from(table)
    .insert(row)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as Record<string, unknown>;
}

export async function updateIntegrationRow(
  table:
    | 'google_connections'
    | 'ai_provider_keys'
    | 'social_connections'
    | 'automation_connections'
    | 'notification_channels',
  id: string,
  updates: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data, error } = await supabase
    .from(table)
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as Record<string, unknown>;
}

export async function deleteIntegrationRow(
  table:
    | 'google_connections'
    | 'ai_provider_keys'
    | 'social_connections'
    | 'automation_connections'
    | 'notification_channels',
  id: string,
): Promise<void> {
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) throw new Error(error.message);
}
