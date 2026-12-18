import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase-client";

// Klien Pengaturan > Email lewat Edge Function email-settings.
// Kata sandi SMTP hanya dikirim ke server (disimpan terenkripsi)
// dan tidak pernah dikembalikan ke browser.

export interface EmailLastTest {
  at: string;
  to: string | null;
  status: "sukses" | "gagal" | null;
  message: string | null;
}

export interface EmailSettings {
  host: string;
  port: number;
  security: "starttls" | "tls";
  username: string;
  fromName: string;
  fromAddress: string;
  testRecipient: string;
  passwordSaved: boolean;
  configured: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  lastTest: EmailLastTest | null;
}

export interface EmailSettingsInput {
  host: string;
  port: number;
  security: "starttls" | "tls";
  username: string;
  /** Kosong = kata sandi tersimpan tidak diganti. */
  password: string;
  fromName: string;
  fromAddress: string;
  testRecipient: string;
}

async function call(payload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sesi login tidak ada. Masuk lagi dulu.");
  const res = await fetch(`${supabaseUrl}/functions/v1/email-settings`, {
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

export const emailSettingsStatus = async (): Promise<EmailSettings> =>
  (await call({ action: "status" })).settings;

export const saveEmailSettings = async (
  input: EmailSettingsInput,
): Promise<EmailSettings> =>
  (await call({ action: "save", ...input })).settings;

export const sendEmailTest = async (
  recipient: string,
): Promise<{ ok: boolean; message: string; settings: EmailSettings }> =>
  call({ action: "test", recipient });
