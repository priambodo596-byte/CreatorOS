import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";

// Pengaturan > Email: konfigurasi SMTP CreatorOS (mail.creatoros.biz.id).
//
// Keamanan (pola facebook_app_secret):
// - Hanya admin allowlist landing_editors yang boleh baca/ubah/tes.
// - Kata sandi SMTP disimpan terenkripsi AES-GCM di tabel
//   email_settings (service_role only). Kunci enkripsi dari secret
//   Edge Function EMAIL_SETTINGS_ENCRYPTION_KEY (base64, 32 byte).
// - Kata sandi tidak pernah dikembalikan ke browser; hanya status
//   tersimpan/tidak. Pesan error dibuat bahasa awam tanpa secret.
// - Tes kirim benar-benar mengirim lewat SMTP tersimpan:
//   STARTTLS (587) atau TLS langsung (465), AUTH LOGIN.

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const HOST_RE =
  /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const ALLOWED_PORTS = new Set([25, 465, 587, 2525]);
const DEFAULT_TEST_RECIPIENT = "antoniusprio66@gmail.com";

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

async function requireAdmin(
  req: Request,
): Promise<{ email: string } | { error: string; status: number }> {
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
  const email = data.user.email.toLowerCase();
  const { data: admin } = await svc().from("landing_editors")
    .select("email").eq("email", email).maybeSingle();
  if (!admin) {
    return {
      error:
        "Akun ini bukan admin CreatorOS, jadi pengaturan email tidak bisa dibuka.",
      status: 403,
    };
  }
  return { email };
}

// --- Enkripsi kata sandi (AES-GCM) -----------------------------------

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64decode(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function encryptionKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("EMAIL_SETTINGS_ENCRYPTION_KEY") ?? "";
  if (!raw) {
    throw new Error(
      "Kunci enkripsi server belum terpasang, jadi kata sandi belum bisa disimpan dengan aman.",
    );
  }
  const bytes = b64decode(raw.trim());
  if (bytes.length !== 32) {
    throw new Error("Kunci enkripsi server tidak valid (harus 32 byte).");
  }
  return await crypto.subtle.importKey(
    "raw",
    bytes as BufferSource,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptPassword(
  password: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(password),
  );
  return { ciphertext: b64encode(new Uint8Array(cipher)), iv: b64encode(iv) };
}

async function decryptPassword(
  ciphertext: string,
  iv: string,
): Promise<string> {
  const key = await encryptionKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64decode(iv) as BufferSource },
    key,
    b64decode(ciphertext) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

// --- Baris konfigurasi ------------------------------------------------

interface EmailRow {
  host: string;
  port: number;
  security: string;
  username: string;
  password_ciphertext: string | null;
  password_iv: string | null;
  from_name: string;
  from_address: string;
  test_recipient: string | null;
  last_test_at: string | null;
  last_test_to: string | null;
  last_test_status: string | null;
  last_test_message: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

async function loadRow(): Promise<EmailRow> {
  const { data, error } = await svc().from("email_settings")
    .select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error(`Gagal membaca konfigurasi: ${error.message}`);
  if (data) return data as EmailRow;
  // Baris seed seharusnya ada dari migrasi; buat bila belum ada.
  const { data: created, error: createErr } = await svc()
    .from("email_settings").insert({ id: 1 }).select("*").single();
  if (createErr) {
    throw new Error(`Gagal membuat konfigurasi awal: ${createErr.message}`);
  }
  return created as EmailRow;
}

function publicSettings(row: EmailRow) {
  const passwordSaved = Boolean(row.password_ciphertext && row.password_iv);
  return {
    host: row.host,
    port: row.port,
    security: row.security,
    username: row.username,
    fromName: row.from_name,
    // Pengirim dikunci sama dengan akun login SMTP (anti-spoofing mail server).
    fromAddress: row.username,
    testRecipient: row.test_recipient || DEFAULT_TEST_RECIPIENT,
    passwordSaved,
    configured: passwordSaved && Boolean(row.host && row.username),
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    lastTest: row.last_test_at
      ? {
        at: row.last_test_at,
        to: row.last_test_to,
        status: row.last_test_status,
        message: row.last_test_message,
      }
      : null,
  };
}

function validateSettings(input: Record<string, unknown>) {
  const host = String(input.host ?? "").trim().toLowerCase();
  const port = Number(input.port);
  const security = String(input.security ?? "").trim();
  const username = String(input.username ?? "").trim().toLowerCase();
  const fromName = String(input.fromName ?? "").trim().slice(0, 80);
  const fromAddress = String(input.fromAddress ?? "").trim().toLowerCase();
  const testRecipient = String(input.testRecipient ?? "").trim().toLowerCase() ||
    DEFAULT_TEST_RECIPIENT;

  if (!HOST_RE.test(host) || host.endsWith(".local")) {
    return { error: "Host SMTP tidak valid. Contoh: mail.creatoros.biz.id" };
  }
  if (!ALLOWED_PORTS.has(port)) {
    return { error: "Port SMTP harus 587 (STARTTLS) atau 465 (TLS)." };
  }
  if (security !== "starttls" && security !== "tls") {
    return { error: "Pilihan keamanan harus STARTTLS atau TLS langsung." };
  }
  if (!EMAIL_RE.test(username)) {
    return {
      error:
        "Pengguna SMTP harus alamat email lengkap, contoh halo@creatoros.biz.id.",
    };
  }
  if (!fromName) return { error: "Nama pengirim wajib diisi." };
  if (/[\r\n<>"]/.test(fromName)) {
    return { error: "Nama pengirim mengandung karakter yang tidak boleh." };
  }
  if (!EMAIL_RE.test(fromAddress)) {
    return { error: "Alamat pengirim tidak valid." };
  }
  if (fromAddress !== username) {
    return {
      error:
        `Alamat pengirim ${fromAddress} ditolak: harus sama persis dengan pengguna SMTP ${username}.`,
    };
  }
  if (testRecipient && !EMAIL_RE.test(testRecipient)) {
    return { error: "Email tujuan tes tidak valid." };
  }
  return {
    value: {
      host,
      port,
      security,
      username,
      from_name: fromName,
      from_address: fromAddress,
      test_recipient: testRecipient || null,
    },
  };
}

// --- Klien SMTP -------------------------------------------------------

class SmtpError extends Error {
  code: number | null;
  stage: string;
  constructor(stage: string, message: string, code: number | null = null) {
    super(message);
    this.stage = stage;
    this.code = code;
  }
}

interface SmtpConn {
  conn: Deno.Conn;
  buffer: string;
  decoder: TextDecoder;
}

const READ_TIMEOUT_MS = 20_000;

async function readLine(s: SmtpConn, stage: string): Promise<string> {
  for (;;) {
    const idx = s.buffer.indexOf("\n");
    if (idx >= 0) {
      const line = s.buffer.slice(0, idx).replace(/\r$/, "");
      s.buffer = s.buffer.slice(idx + 1);
      return line;
    }
    const buf = new Uint8Array(4096);
    let timer: number | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new SmtpError(stage, "Server email tidak menjawab (timeout).")),
        READ_TIMEOUT_MS,
      );
    });
    let n: number | null;
    try {
      n = await Promise.race([s.conn.read(buf), timeout]);
    } finally {
      clearTimeout(timer);
    }
    if (n === null) {
      throw new SmtpError(stage, "Koneksi ke server email terputus.");
    }
    s.buffer += s.decoder.decode(buf.subarray(0, n), { stream: true });
  }
}

async function readReply(
  s: SmtpConn,
  stage: string,
): Promise<{ code: number; text: string }> {
  const lines: string[] = [];
  for (;;) {
    const line = await readLine(s, stage);
    lines.push(line);
    const m = line.match(/^(\d{3})([ -])(.*)$/);
    if (!m) {
      throw new SmtpError(stage, `Balasan server email tidak dikenali: ${line.slice(0, 120)}`);
    }
    if (m[2] === " ") {
      return { code: Number(m[1]), text: lines.join("\n") };
    }
  }
}

async function command(
  s: SmtpConn,
  stage: string,
  line: string,
  expect: number[],
): Promise<{ code: number; text: string }> {
  await s.conn.write(new TextEncoder().encode(line + "\r\n"));
  const reply = await readReply(s, stage);
  if (!expect.includes(reply.code)) {
    throw new SmtpError(stage, reply.text.slice(0, 200), reply.code);
  }
  return reply;
}

async function sendTestEmail(
  row: EmailRow,
  password: string,
  recipient: string,
): Promise<void> {
  let conn: Deno.Conn;
  try {
    conn = row.security === "tls"
      ? await Deno.connectTls({ hostname: row.host, port: row.port })
      : await Deno.connect({ hostname: row.host, port: row.port });
  } catch (e) {
    throw new SmtpError(
      "connect",
      e instanceof Error ? e.message : String(e),
    );
  }
  const s: SmtpConn = { conn, buffer: "", decoder: new TextDecoder() };
  try {
    const greeting = await readReply(s, "greeting");
    if (greeting.code !== 220) {
      throw new SmtpError("greeting", greeting.text.slice(0, 200), greeting.code);
    }
    await command(s, "ehlo", "EHLO creatoros.biz.id", [250]);
    if (row.security === "starttls") {
      await command(s, "starttls", "STARTTLS", [220]);
      try {
        s.conn = await Deno.startTls(s.conn, { hostname: row.host });
      } catch (e) {
        throw new SmtpError(
          "starttls",
          e instanceof Error ? e.message : String(e),
        );
      }
      s.buffer = "";
      s.decoder = new TextDecoder();
      await command(s, "ehlo", "EHLO creatoros.biz.id", [250]);
    }
    // AUTH LOGIN: server meminta pengguna lalu kata sandi (base64).
    await command(s, "auth", "AUTH LOGIN", [334]);
    await command(
      s,
      "auth",
      b64encode(new TextEncoder().encode(row.username)),
      [334],
    );
    await command(
      s,
      "auth",
      b64encode(new TextEncoder().encode(password)),
      [235],
    );
    await command(s, "mail-from", `MAIL FROM:<${row.from_address}>`, [250]);
    await command(s, "rcpt", `RCPT TO:<${recipient}>`, [250, 251]);
    await command(s, "data", "DATA", [354]);
    const now = new Date();
    const logoUrl = "https://creatoros.biz.id/logo-creatoros.png";
    const boundary = `=_creatoros_${crypto.randomUUID().replace(/-/g, "")}`;
    const textBody = [
      "Halo,",
      "",
      "Ini email tes dari CreatorOS (Pengaturan > Email).",
      `Dikirim dari ${row.from_address} lewat ${row.host}:${row.port}.`,
      "Kalau email ini sampai, konfigurasi SMTP sudah bekerja.",
      "",
      "— CreatorOS",
    ].join("\r\n");
    const htmlBody =
      `<div style="max-width:640px;margin:0 auto;padding:24px;font-family:Arial,Helvetica,sans-serif">` +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px 0"><tr>` +
      `<td style="vertical-align:middle;padding-right:12px"><img src="${logoUrl}" alt="CreatorOS" width="44" height="44" style="display:block;border-radius:10px"></td>` +
      `<td style="vertical-align:middle;font-size:20px;font-weight:bold;color:#134e4a">CreatorOS</td></tr></table>` +
      `<p style="font-size:15px;line-height:1.6;color:#111827">Halo,<br><br>Ini email tes dari CreatorOS (Pengaturan &gt; Email).<br>` +
      `Dikirim dari ${row.from_address} lewat ${row.host}:${row.port}.<br>` +
      `Kalau email ini sampai, konfigurasi SMTP sudah bekerja.</p>` +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:24px;border-top:1px solid #e5e7eb;padding-top:16px"><tr>` +
      `<td style="vertical-align:top;padding-right:12px"><img src="${logoUrl}" alt="CreatorOS" width="40" height="40" style="display:block;border-radius:9px"></td>` +
      `<td style="vertical-align:top;font-size:13px;line-height:1.5;color:#374151">CreatorOS<br>` +
      `<a href="https://creatoros.biz.id" style="color:#0f766e;text-decoration:none">creatoros.biz.id</a><br>` +
      `<span style="color:#6b7280">${row.from_address}</span></td></tr></table></div>`;
    const body = [
      `From: "${row.from_name}" <${row.from_address}>`,
      `To: <${recipient}>`,
      "Subject: Tes email CreatorOS berhasil",
      `Date: ${now.toUTCString()}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="utf-8"',
      "",
      textBody,
      `--${boundary}`,
      'Content-Type: text/html; charset="utf-8"',
      "",
      htmlBody,
      `--${boundary}--`,
      "",
    ].join("\r\n").replace(/^\./gm, "..");
    await command(s, "data-body", body + "\r\n.", [250]);
    try {
      await command(s, "quit", "QUIT", [221]);
    } catch { /* email sudah diterima server; QUIT gagal tidak membatalkan */ }
  } finally {
    try {
      s.conn.close();
    } catch { /* sudah tertutup */ }
  }
}

function friendlySmtpError(e: unknown, row: EmailRow, recipient: string): string {
  if (e instanceof SmtpError) {
    if (e.stage === "connect") {
      return `Tidak bisa terhubung ke ${row.host}:${row.port}. Periksa DNS (record A mail.creatoros.biz.id), host, port, dan apakah mail server di VPS sudah jalan.`;
    }
    if (e.stage === "starttls") {
      return "Koneksi aman (STARTTLS) gagal. Periksa sertifikat TLS mail server, atau coba port 465 dengan TLS langsung.";
    }
    if (e.code === 535 || e.stage === "auth") {
      return "Login SMTP ditolak. Periksa pengguna dan kata sandi akun email (halo@creatoros.biz.id), lalu simpan ulang.";
    }
    if (e.code === 550 || e.code === 553) {
      const detail = e.message.split("\n").pop()?.replace(/^\d{3}[ -]/, "").trim();
      return `Server menolak alamat pada tahap ${e.stage}: pengirim ${row.from_address}, tujuan ${recipient} (kode ${e.code}${detail ? `, ${detail}` : ""}).`;
    }
    if (e.code === 421 || e.code === 450 || e.code === 451) {
      return "Server email sedang sibuk/menunda pengiriman. Coba lagi beberapa menit lagi.";
    }
    if (e.code) {
      return `Server email menolak pada tahap ${e.stage} (kode ${e.code}). Periksa konfigurasi dan log mail server.`;
    }
    return e.message;
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (/decrypt|operation/i.test(msg)) {
    return "Kata sandi tersimpan tidak bisa dibuka (kunci enkripsi berubah?). Isi ulang kata sandi SMTP lalu simpan.";
  }
  return `Tes gagal: ${msg.slice(0, 200)}`;
}

// --- Handler ----------------------------------------------------------

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }
  if (req.method !== "POST") {
    return json(req, { error: "Metode tidak didukung." }, 405);
  }
  const admin = await requireAdmin(req);
  if ("error" in admin) return json(req, { error: admin.error }, admin.status);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json(req, { error: "Permintaan tidak valid." }, 400);
  }
  const action = String(payload.action ?? "status");

  try {
    if (action === "status") {
      const row = await loadRow();
      return json(req, { settings: publicSettings(row) });
    }

    if (action === "save") {
      const checked = validateSettings(payload);
      if ("error" in checked) return json(req, { error: checked.error }, 400);
      const update: Record<string, unknown> = {
        ...checked.value,
        updated_at: new Date().toISOString(),
        updated_by: admin.email,
      };
      const password = typeof payload.password === "string"
        ? payload.password
        : "";
      if (password) {
        const enc = await encryptPassword(password);
        update.password_ciphertext = enc.ciphertext;
        update.password_iv = enc.iv;
      }
      const { data, error } = await svc().from("email_settings")
        .update(update).eq("id", 1).select("*").single();
      if (error) throw new Error(`Gagal menyimpan: ${error.message}`);
      return json(req, { settings: publicSettings(data as EmailRow) });
    }

    if (action === "test") {
      const row = await loadRow();
      const recipient = String(
        payload.recipient ?? row.test_recipient ?? DEFAULT_TEST_RECIPIENT,
      ).trim().toLowerCase() || DEFAULT_TEST_RECIPIENT;
      // Konfigurasi lama bisa menyimpan pengirim berbeda dari akun login;
      // mail server menolaknya (553 not owned by user), jadi samakan dulu.
      if (row.from_address.toLowerCase() !== row.username.toLowerCase()) {
        row.from_address = row.username;
        await svc().from("email_settings")
          .update({ from_address: row.username }).eq("id", 1);
      }
      if (!EMAIL_RE.test(recipient)) {
        return json(req, {
          error: "Isi email tujuan tes yang valid dulu.",
        }, 400);
      }
      if (!row.password_ciphertext || !row.password_iv) {
        return json(req, {
          error:
            "Kata sandi SMTP belum tersimpan. Isi kata sandi akun email, klik Simpan, lalu tes kirim.",
        }, 400);
      }
      // Jeda singkat antar-tes agar tidak jadi spam bila tombol ditekan berulang.
      if (
        row.last_test_at &&
        Date.now() - new Date(row.last_test_at).getTime() < 10_000
      ) {
        return json(req, {
          error: "Tunggu 10 detik sebelum tes kirim lagi.",
        }, 429);
      }
      let ok = false;
      let message: string;
      try {
        const password = await decryptPassword(
          row.password_ciphertext,
          row.password_iv,
        );
        await sendTestEmail(row, password, recipient);
        ok = true;
        message =
          `Email tes terkirim ke ${recipient} dari ${row.from_address}. Periksa kotak masuk (dan folder spam).`;
      } catch (e) {
        message = friendlySmtpError(e, row, recipient);
      }
      const { data, error } = await svc().from("email_settings")
        .update({
          test_recipient: recipient,
          last_test_at: new Date().toISOString(),
          last_test_to: recipient,
          last_test_status: ok ? "sukses" : "gagal",
          last_test_message: message.slice(0, 300),
        })
        .eq("id", 1).select("*").single();
      if (error) throw new Error(`Gagal mencatat hasil tes: ${error.message}`);
      return json(req, {
        ok,
        message,
        settings: publicSettings(data as EmailRow),
      });
    }

    return json(req, { error: "Aksi tidak dikenal." }, 400);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(req, { error: msg.slice(0, 300) }, 500);
  }
});
