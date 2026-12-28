import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase-client";

// Klien TikTok (Login Kit + Content Posting API) lewat Edge Function.
// Client secret dan token tidak pernah sampai browser.

export interface TikTokUploadRow {
  id: string;
  publish_id: string | null;
  mode: "draft" | "direct";
  title: string | null;
  caption: string | null;
  privacy_level: string | null;
  status: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export type TikTokAppMode = "sandbox" | "production";

export interface TikTokStatus {
  configured: boolean;
  clientKey: string | null;
  mode: TikTokAppMode;
  canManageCredentials: boolean;
  redirectUri: string;
  scopesDraft: string[];
  scopesDirect: string[];
  scopesAnalytics: string[];
  analyticsReady: boolean;
  connection: {
    open_id: string | null;
    display_name: string | null;
    avatar_url: string | null;
    scopes: string | null;
    app_mode: TikTokAppMode | null;
    status: string;
    connected_at: string;
  } | null;
  uploads: TikTokUploadRow[];
}

async function call(payload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sesi login tidak ada. Masuk lagi dulu.");
  const res = await fetch(`${supabaseUrl}/functions/v1/tiktok-oauth`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Permintaan gagal (${res.status}).`);
  return body;
}

export const tiktokStatus = (): Promise<TikTokStatus> =>
  call({ action: "status" });

export const saveTikTokCredentials = (
  clientKey: string,
  clientSecret: string,
  mode: TikTokAppMode,
): Promise<{ saved: boolean; mode: TikTokAppMode; connectionReset: boolean }> =>
  call({ action: "save-credentials", clientKey, clientSecret, mode });

export const deleteTikTokCredentials = () =>
  call({ action: "delete-credentials" });

export async function startTikTokOAuth(
  mode: "draft" | "direct" | "analytics" = "direct",
) {
  const { authUrl, state } = await call({ action: "auth-url", mode });
  sessionStorage.setItem("tiktok_oauth_state", state);
  window.location.href = authUrl;
}

export const exchangeTikTokCode = (code: string) =>
  call({ action: "callback", code });

export const disconnectTikTok = () => call({ action: "disconnect" });

export interface TikTokUploadResult {
  uploaded: boolean;
  mode: "draft" | "direct";
  publishId: string;
  status: string;
  caption?: string;
  note: string;
}

export const uploadToTikTok = (input: {
  mode: "draft" | "direct";
  videoUrl: string;
  caption: string;
  privacyLevel?: string;
  aiLabel: boolean;
}): Promise<TikTokUploadResult> => call({ action: "upload", ...input });

export const tiktokUploadStatus = (publishId: string) =>
  call({ action: "upload-status", publishId });
