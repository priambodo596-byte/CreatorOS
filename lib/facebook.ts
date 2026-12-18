import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase-client";

// Klien Facebook Page (Meta Graph API) lewat Edge Function.
// Token tidak pernah sampai browser; profil pribadi tidak bisa
// dipublish lewat API resmi, hanya Page yang dikelola user.

export interface FacebookPage { id: string; name: string }
export interface FacebookStatus {
  configured: boolean;
  appIdConfigured: boolean;
  configIdConfigured: boolean;
  secretSource: "env" | "stored" | null;
  canManageSecret: boolean;
  redirectUri: string;
  scopes: string[];
  lastAttempt: { stage: string; error_message: string | null; created_at: string } | null;
  connection: {
    fb_user_name: string | null;
    pages: FacebookPage[];
    selected_page_id: string | null;
    selected_page_name: string | null;
    status: string;
    connected_at: string;
  } | null;
}

async function call(fn: string, payload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sesi login tidak ada. Masuk lagi dulu.");
  const res = await fetch(`${supabaseUrl}/functions/v1/${fn}`, {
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

export const facebookStatus = (): Promise<FacebookStatus> =>
  call("facebook-oauth", { action: "status" });

export async function startFacebookOAuth(mode: "system" | "user" = "system") {
  const { authUrl, state } = await call("facebook-oauth", { action: "auth-url", mode });
  sessionStorage.setItem("facebook_oauth_state", state);
  window.location.href = authUrl;
}

export const reportFacebookCallbackError = (errorCode: string, errorMessage: string) =>
  call("facebook-oauth", { action: "callback-error", errorCode, errorMessage }).catch(() => null);

export const exchangeFacebookCode = (code: string) =>
  call("facebook-oauth", { action: "callback", code });

export const selectFacebookPage = (pageId: string) =>
  call("facebook-oauth", { action: "select-page", pageId });

export const disconnectFacebook = () =>
  call("facebook-oauth", { action: "disconnect" });

// App Secret ditempel admin dari HP; nilai hanya dikirim ke server
// dan tidak pernah dikembalikan ke browser.
export const saveFacebookAppSecret = (appSecret: string) =>
  call("facebook-oauth", { action: "save-secret", appSecret });

export const deleteFacebookAppSecret = () =>
  call("facebook-oauth", { action: "delete-secret" });

// Configuration ID Facebook Login for Business (bukan secret).
export const saveFacebookConfigId = (configId: string) =>
  call("facebook-oauth", { action: "save-config-id", configId });

export interface FacebookPublishResult {
  published: boolean;
  scheduled: boolean;
  videoId: string;
  url: string;
  note: string;
}

export const publishToFacebookPage = (input: {
  pageId: string;
  videoUrl: string;
  title?: string;
  caption: string;
  scheduledAt?: string | null;
  aiLabel: boolean;
}): Promise<FacebookPublishResult> => call("facebook-publish", { ...input });
