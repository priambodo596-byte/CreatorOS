import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";

// Pengelolaan pengguna untuk pemilik CreatorOS.
//
// - Hanya admin allowlist landing_editors (akun Rio) yang boleh
//   melihat daftar pengguna dan melakukan aksi pemilik.
// - Pendaftaran baru dicatat trigger auth.users ke
//   owner_signup_notifications; badge sidebar menghitung yang
//   belum dilihat, dan email pemberitahuan dikirim ke
//   admin@creatoros.biz.id dari halo@ (SMTP yang sudah terpasang).
// - Ini pemberitahuan KE PEMILIK, bukan otomatisasi email ke
//   pengguna: sambutan dsb tetap nonaktif sesuai keputusan Rio.
//   Saklarnya ada di menu Pengguna (owner_settings).
// - Aksi "processNotifications" hanya untuk server (service role),
//   dipanggil pemeriksa antrean berkala.

const MAIL_HOST = "mail.creatoros.biz.id";
const SMTP_PORT = 587;
const NOTIFY_FROM = "halo@creatoros.biz.id";
const NOTIFY_TO = "admin@creatoros.biz.id";
const READ_TIMEOUT_MS = 20_000;

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

function svc() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
}

async function currentUser(
  req: Request,
): Promise<{ id: string; email: string } | { error: string; status: number }> {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) {
    return { error: "Sesi login tidak ada. Masuk lagi dulu.", status: 401 };
  }
  const token = h.slice(7).trim();
  const c = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    },
  );
  const { data, error } = await c.auth.getUser(token);
  if (error || !data.user?.email) {
    return { error: "Sesi login tidak valid. Masuk lagi dulu.", status: 401 };
  }
  return { id: data.user.id, email: data.user.email.toLowerCase() };
}

async function ownerEmails(): Promise<string[]> {
  const { data } = await svc().from("landing_editors").select("email");
  return (data ?? []).map((r) => String(r.email).toLowerCase());
}

async function requireOwner(
  req: Request,
): Promise<{ id: string; email: string } | { error: string; status: number }> {
  const user = await currentUser(req);
  if ("error" in user) return user;
  const owners = await ownerEmails();
  if (!owners.includes(user.email)) {
    return {
      error: "Menu Pengguna hanya untuk pemilik CreatorOS.",
      status: 403,
    };
  }
  return user;
}

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length || ea.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

function isServiceRequest(req: Request): boolean {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) return false;
  const token = h.slice(7).trim();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const secretKey = Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  if (
    (serviceKey && timingSafeEqual(token, serviceKey)) ||
    (secretKey && timingSafeEqual(token, secretKey))
  ) return true;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const payloadJson = JSON.parse(
      new TextDecoder().decode(
        b64decode(
          parts[1].replace(/-/g, "+").replace(/_/g, "/") +
            "=".repeat((4 - (parts[1].length % 4)) % 4),
        ),
      ),
    );
    return payloadJson?.role === "service_role";
  } catch {
    return false;
  }
}

// --- Pengaturan pemberitahuan -------------------------------------------

async function notifyEnabled(): Promise<boolean> {
  const { data } = await svc().from("owner_settings")
    .select("value").eq("key", "notify_new_user_email").maybeSingle();
  const v = data?.value as { enabled?: boolean } | null;
  return v?.enabled !== false;
}

async function unseenCount(): Promise<number> {
  const { count } = await svc().from("owner_signup_notifications")
    .select("id", { count: "exact", head: true }).is("seen_at", null);
  return count ?? 0;
}

// --- Daftar pengguna ------------------------------------------------------

interface OwnerUser {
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

async function countByUser(table: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const { data, error } = await svc().from(table).select("user_id").limit(10000);
  if (error) return counts;
  for (const row of data ?? []) {
    const uid = String((row as { user_id: string }).user_id);
    counts.set(uid, (counts.get(uid) ?? 0) + 1);
  }
  return counts;
}

async function listUsers(): Promise<OwnerUser[]> {
  const owners = await ownerEmails();
  const { data: unseen } = await svc().from("owner_signup_notifications")
    .select("user_id").is("seen_at", null);
  const newIds = new Set(
    (unseen ?? []).map((r) => String(r.user_id)),
  );
  const [contentCounts, projectCounts] = await Promise.all([
    countByUser("content_items"),
    countByUser("projects"),
  ]);

  const users: OwnerUser[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await svc().auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw new Error(`Gagal membaca pengguna: ${error.message}`);
    for (const u of data.users) {
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
      const bannedUntil = (u as { banned_until?: string }).banned_until;
      users.push({
        id: u.id,
        email: u.email ?? "",
        name: String(meta.full_name ?? meta.name ?? ""),
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at ?? null,
        emailConfirmed: Boolean(u.email_confirmed_at),
        disabled: Boolean(
          bannedUntil && new Date(bannedUntil).getTime() > Date.now(),
        ),
        isOwner: owners.includes((u.email ?? "").toLowerCase()),
        isNew: newIds.has(u.id),
        contentCount: contentCounts.get(u.id) ?? 0,
        projectCount: projectCounts.get(u.id) ?? 0,
      });
    }
    if (data.users.length < 200) break;
  }
  return users.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// --- Email pemberitahuan ke pemilik (SMTP halo@) --------------------------

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64decode(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decryptPassword(
  ciphertext: string,
  iv: string,
): Promise<string> {
  const raw = Deno.env.get("EMAIL_SETTINGS_ENCRYPTION_KEY") ?? "";
  if (!raw) throw new Error("Kunci enkripsi server belum terpasang.");
  const bytes = b64decode(raw.trim());
  if (bytes.length !== 32) throw new Error("Kunci enkripsi server tidak valid.");
  const key = await crypto.subtle.importKey(
    "raw",
    bytes as BufferSource,
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(iv) as BufferSource },
    key,
    b64decode(ciphertext) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

async function senderPassword(): Promise<string> {
  const { data } = await svc().from("email_accounts")
    .select("password_ciphertext,password_iv")
    .eq("address", NOTIFY_FROM).maybeSingle();
  if (data?.password_ciphertext && data?.password_iv) {
    return await decryptPassword(data.password_ciphertext, data.password_iv);
  }
  const { data: settings } = await svc().from("email_settings")
    .select("username,password_ciphertext,password_iv")
    .eq("id", 1).maybeSingle();
  if (
    settings &&
    String(settings.username ?? "").toLowerCase() === NOTIFY_FROM &&
    settings.password_ciphertext && settings.password_iv
  ) {
    return await decryptPassword(
      settings.password_ciphertext,
      settings.password_iv,
    );
  }
  throw new Error(`Kata sandi SMTP ${NOTIFY_FROM} belum tersimpan.`);
}

interface SmtpConn {
  conn: Deno.Conn;
  buffer: string;
  decoder: TextDecoder;
}

async function smtpReadReply(
  s: SmtpConn,
): Promise<{ code: number; text: string }> {
  const lines: string[] = [];
  for (;;) {
    let line = "";
    for (;;) {
      const idx = s.buffer.indexOf("\n");
      if (idx >= 0) {
        line = s.buffer.slice(0, idx).replace(/\r$/, "");
        s.buffer = s.buffer.slice(idx + 1);
        break;
      }
      const buf = new Uint8Array(4096);
      let timer: number | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Server email tidak menjawab (timeout).")),
          READ_TIMEOUT_MS,
        );
      });
      let n: number | null;
      try {
        n = await Promise.race([s.conn.read(buf), timeout]);
      } finally {
        clearTimeout(timer);
      }
      if (n === null) throw new Error("Koneksi ke server email terputus.");
      s.buffer += s.decoder.decode(buf.subarray(0, n), { stream: true });
    }
    lines.push(line);
    const m = line.match(/^(\d{3})([ -])(.*)$/);
    if (!m) throw new Error("Balasan server email tidak dikenali.");
    if (m[2] === " ") return { code: Number(m[1]), text: lines.join("\n") };
  }
}

async function smtpCommand(
  s: SmtpConn,
  line: string,
  expect: number[],
): Promise<void> {
  await s.conn.write(new TextEncoder().encode(line + "\r\n"));
  const reply = await smtpReadReply(s);
  if (!expect.includes(reply.code)) {
    throw new Error(`Server email menolak (kode ${reply.code}).`);
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function sendNotifyEmail(
  subject: string,
  bodyText: string,
): Promise<void> {
  const password = await senderPassword();
  let conn = await Deno.connect({ hostname: MAIL_HOST, port: SMTP_PORT });
  const s: SmtpConn = { conn, buffer: "", decoder: new TextDecoder() };
  try {
    const greeting = await smtpReadReply(s);
    if (greeting.code !== 220) {
      throw new Error(`Server email menolak (kode ${greeting.code}).`);
    }
    await smtpCommand(s, "EHLO creatoros.biz.id", [250]);
    await smtpCommand(s, "STARTTLS", [220]);
    s.conn = await Deno.startTls(s.conn, { hostname: MAIL_HOST });
    conn = s.conn;
    s.buffer = "";
    s.decoder = new TextDecoder();
    await smtpCommand(s, "EHLO creatoros.biz.id", [250]);
    await smtpCommand(s, "AUTH LOGIN", [334]);
    await smtpCommand(s, b64encode(new TextEncoder().encode(NOTIFY_FROM)), [334]);
    await smtpCommand(s, b64encode(new TextEncoder().encode(password)), [235]);
    await smtpCommand(s, `MAIL FROM:<${NOTIFY_FROM}>`, [250]);
    await smtpCommand(s, `RCPT TO:<${NOTIFY_TO}>`, [250, 251]);
    await smtpCommand(s, "DATA", [354]);
    const bodyHtml = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f2937">` +
      bodyText.split("\n").map((l) =>
        l.trim() ? `<p style="margin:0 0 12px">${escapeHtml(l)}</p>` : ""
      ).join("") +
      `</div>`;
    const boundary = `creatoros-${crypto.randomUUID()}`;
    const message = [
      `From: CreatorOS <${NOTIFY_FROM}>`,
      `To: <${NOTIFY_TO}>`,
      `Subject: ${subject}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      b64encode(new TextEncoder().encode(bodyText))
        .replace(/(.{76})/g, "$1\r\n"),
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      b64encode(new TextEncoder().encode(bodyHtml))
        .replace(/(.{76})/g, "$1\r\n"),
      `--${boundary}--`,
      ".",
      "",
    ].join("\r\n");
    await smtpCommand(s, message.replace(/\r\n$/, ""), [250]);
    await smtpCommand(s, "QUIT", [221]).catch(() => undefined);
  } finally {
    try {
      conn.close();
    } catch { /* sudah tertutup */ }
  }
}

async function processNotifications(): Promise<{
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
}> {
  const { data: pending, error } = await svc()
    .from("owner_signup_notifications")
    .select("id,email,signed_up_at")
    .eq("source", "signup")
    .is("email_sent_at", null)
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) throw new Error(`Gagal membaca pemberitahuan: ${error.message}`);
  const rows = pending ?? [];
  if (rows.length === 0) {
    return { processed: 0, sent: 0, skipped: 0, failed: 0 };
  }
  if (!(await notifyEnabled())) {
    // Saklar mati: tandai selesai tanpa mengirim, badge tetap jalan.
    for (const row of rows) {
      await svc().from("owner_signup_notifications")
        .update({ email_sent_at: new Date().toISOString(), email_error: "Pemberitahuan email dimatikan pemilik." })
        .eq("id", row.id);
    }
    return { processed: rows.length, sent: 0, skipped: rows.length, failed: 0 };
  }
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    const when = new Date(row.signed_up_at).toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      dateStyle: "full",
      timeStyle: "short",
    });
    try {
      await sendNotifyEmail(
        "Pengguna baru daftar di CreatorOS",
        [
          "Halo Rio,",
          "",
          `Ada pengguna baru yang daftar di CreatorOS: ${row.email}`,
          `Waktu daftar: ${when} WIB.`,
          "",
          "Lihat dan kelola di menu Pengguna: https://creatoros.biz.id/dashboard/users",
          "",
          "Pemberitahuan ini bisa dimatikan di menu Pengguna.",
        ].join("\n"),
      );
      await svc().from("owner_signup_notifications")
        .update({ email_sent_at: new Date().toISOString(), email_error: null })
        .eq("id", row.id);
      sent++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await svc().from("owner_signup_notifications")
        .update({ email_error: msg.slice(0, 300) })
        .eq("id", row.id);
      failed++;
    }
  }
  return { processed: rows.length, sent, skipped: 0, failed };
}

// --- Aksi -----------------------------------------------------------------

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, { error: "Metode tidak didukung." }, 405);
  }
  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(req, { error: "Permintaan tidak valid." }, 400);
  }
  const action = String(payload.action ?? "status");

  try {
    if (action === "processNotifications") {
      if (!isServiceRequest(req)) {
        return json(
          req,
          { error: "Memproses pemberitahuan hanya untuk server." },
          403,
        );
      }
      return json(req, { ok: true, ...(await processNotifications()) });
    }

    if (action === "status") {
      // Untuk badge sidebar: pengguna biasa cukup tahu bukan pemilik.
      const user = await currentUser(req);
      if ("error" in user) return json(req, { isOwner: false, newCount: 0 });
      const owners = await ownerEmails();
      if (!owners.includes(user.email)) {
        return json(req, { isOwner: false, newCount: 0 });
      }
      // Kesempatan mengirim email pemberitahuan yang tertunda.
      processNotifications().catch(() => undefined);
      return json(req, { isOwner: true, newCount: await unseenCount() });
    }

    const owner = await requireOwner(req);
    if ("error" in owner) return json(req, { error: owner.error }, owner.status);

    switch (action) {
      case "list": {
        const [users, enabled] = await Promise.all([
          listUsers(),
          notifyEnabled(),
        ]);
        return json(req, {
          users,
          newCount: await unseenCount(),
          notifyEmailEnabled: enabled,
          notifyEmailTo: NOTIFY_TO,
        });
      }
      case "markSeen": {
        const { error } = await svc().from("owner_signup_notifications")
          .update({ seen_at: new Date().toISOString() })
          .is("seen_at", null);
        if (error) throw new Error(`Gagal menandai dilihat: ${error.message}`);
        return json(req, { ok: true, newCount: 0 });
      }
      case "setNotify": {
        const enabled = payload.enabled === true;
        const { error } = await svc().from("owner_settings").upsert({
          key: "notify_new_user_email",
          value: { enabled },
          updated_at: new Date().toISOString(),
          updated_by: owner.email,
        });
        if (error) throw new Error(`Gagal menyimpan pengaturan: ${error.message}`);
        return json(req, { ok: true, notifyEmailEnabled: enabled });
      }
      case "setDisabled": {
        const userId = String(payload.userId ?? "");
        const disabled = payload.disabled === true;
        const { data: target, error: getErr } = await svc().auth.admin
          .getUserById(userId);
        if (getErr || !target.user) {
          return json(req, { error: "Pengguna tidak ditemukan." }, 404);
        }
        const owners = await ownerEmails();
        if (owners.includes((target.user.email ?? "").toLowerCase())) {
          return json(
            req,
            { error: "Akun pemilik tidak bisa dinonaktifkan." },
            400,
          );
        }
        const { error } = await svc().auth.admin.updateUserById(userId, {
          ban_duration: disabled ? "876000h" : "none",
        });
        if (error) throw new Error(`Gagal mengubah status akun: ${error.message}`);
        return json(req, { ok: true, disabled });
      }
      case "delete": {
        const userId = String(payload.userId ?? "");
        const { data: target, error: getErr } = await svc().auth.admin
          .getUserById(userId);
        if (getErr || !target.user) {
          return json(req, { error: "Pengguna tidak ditemukan." }, 404);
        }
        const owners = await ownerEmails();
        if (owners.includes((target.user.email ?? "").toLowerCase())) {
          return json(req, { error: "Akun pemilik tidak bisa dihapus." }, 400);
        }
        const { error } = await svc().auth.admin.deleteUser(userId);
        if (error) throw new Error(`Gagal menghapus akun: ${error.message}`);
        await svc().from("owner_signup_notifications")
          .delete().eq("user_id", userId);
        return json(req, { ok: true });
      }
      default:
        return json(req, { error: "Aksi tidak dikenal." }, 400);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(req, { error: msg.slice(0, 300) }, 500);
  }
});
