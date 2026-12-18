import { supabase, supabaseAnonKey, supabaseUrl } from "@/lib/supabase-client";

// Klien menu Pengguna (khusus pemilik) lewat Edge Function owner-users.
// Daftar pengguna dan aksi pemilik hanya dilayani server setelah
// cek allowlist pemilik; browser tidak pernah memegang kunci server.

export interface OwnerUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  lastSignInAt: string | null;
  emailConfirmed: boolean;
  disabled: boolean;
  isOwner: boolean;
  isNew: boolean;
  contentCount: number;
  projectCount: number;
}

export interface OwnerUsersList {
  users: OwnerUser[];
  newCount: number;
  notifyEmailEnabled: boolean;
  notifyEmailTo: string;
}

async function call<T>(payload: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sesi login tidak ada. Masuk lagi dulu.");
  const res = await fetch(`${supabaseUrl}/functions/v1/owner-users`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Permintaan gagal (${res.status}).`);
  }
  return body as T;
}

/** Status pemilik + jumlah pendaftar baru belum dilihat (badge sidebar). */
export async function ownerStatus(): Promise<{
  isOwner: boolean;
  newCount: number;
}> {
  try {
    return await call({ action: "status" });
  } catch {
    return { isOwner: false, newCount: 0 };
  }
}

export function listOwnerUsers(): Promise<OwnerUsersList> {
  return call({ action: "list" });
}

export function markNewUsersSeen(): Promise<{ ok: boolean; newCount: number }> {
  return call({ action: "markSeen" });
}

export function setNotifyNewUserEmail(
  enabled: boolean,
): Promise<{ ok: boolean; notifyEmailEnabled: boolean }> {
  return call({ action: "setNotify", enabled });
}

export function setUserDisabled(
  userId: string,
  disabled: boolean,
): Promise<{ ok: boolean; disabled: boolean }> {
  return call({ action: "setDisabled", userId, disabled });
}

export function deleteOwnerUser(userId: string): Promise<{ ok: boolean }> {
  return call({ action: "delete", userId });
}
