import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/cors.ts";

// Kotak Email CreatorOS (mail.creatoros.biz.id).
//
// Keamanan (pola email-settings):
// - Hanya admin allowlist landing_editors yang boleh memakai aksi apa
//   pun, kecuali "provision" yang hanya menerima bearer persis
//   SUPABASE_SERVICE_ROLE_KEY (untuk memasang kata sandi awal dari
//   server, tanpa pernah menampilkannya).
// - Kata sandi akun mail disimpan terenkripsi AES-GCM di tabel
//   email_accounts (service_role only). Kunci enkripsi dari secret
//   Edge Function EMAIL_SETTINGS_ENCRYPTION_KEY (base64, 32 byte).
// - Kata sandi tidak pernah dikembalikan ke browser; hanya status
//   tersimpan/tidak. Pesan error dibuat bahasa awam tanpa secret.
// - IMAP TLS 993 + SMTP 587 STARTTLS, klien manual (Deno.connectTls /
//   Deno.startTls) supaya tidak bergantung paket luar.

const MAIL_HOST = "mail.creatoros.biz.id";
const IMAP_PORT = 993;
const SMTP_PORT = 587;
const ALLOWED_ACCOUNTS = new Set([
  "halo@creatoros.biz.id",
  "admin@creatoros.biz.id",
]);
const DEFAULT_DISPLAY_NAMES: Record<string, string> = {
  "halo@creatoros.biz.id": "CreatorOS",
  "admin@creatoros.biz.id": "CreatorOS Admin",
};
const ALLOWED_FOLDERS = new Set(["INBOX", "Sent"]);
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const READ_TIMEOUT_MS = 20_000;
const MAX_MESSAGE_BYTES = 25 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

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
        "Akun ini bukan admin CreatorOS, jadi kotak email tidak bisa dibuka.",
      status: 403,
    };
  }
  return { email };
}

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length || ea.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

// --- Enkripsi kata sandi (AES-GCM, sama seperti email-settings) -------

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

// --- Akun --------------------------------------------------------------

interface AccountRow {
  address: string;
  display_name: string;
  reply_to: string | null;
  signature: string | null;
  password_ciphertext: string | null;
  password_iv: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

async function loadAccounts(): Promise<AccountRow[]> {
  const { data, error } = await svc().from("email_accounts")
    .select("*").order("address");
  if (error) throw new Error(`Gagal membaca akun email: ${error.message}`);
  const rows = (data ?? []) as AccountRow[];
  // Baris seed seharusnya ada dari migrasi; buat yang kurang.
  for (const address of ALLOWED_ACCOUNTS) {
    if (!rows.some((r) => r.address === address)) {
      const { data: created, error: createErr } = await svc()
        .from("email_accounts")
        .insert({ address, display_name: DEFAULT_DISPLAY_NAMES[address] })
        .select("*").single();
      if (createErr) {
        throw new Error(`Gagal membuat akun awal: ${createErr.message}`);
      }
      rows.push(created as AccountRow);
    }
  }
  return rows.sort((a, b) => a.address.localeCompare(b.address));
}

async function loadAccount(address: string): Promise<AccountRow> {
  const rows = await loadAccounts();
  const row = rows.find((r) => r.address === address);
  if (!row) throw new Error(`Akun ${address} tidak ditemukan.`);
  return row;
}

// Kata sandi akun; fallback ke email_settings untuk halo@ bila akun
// belum punya kata sandi sendiri dan username SMTP cocok.
async function accountPassword(row: AccountRow): Promise<string | null> {
  if (row.password_ciphertext && row.password_iv) {
    return await decryptPassword(row.password_ciphertext, row.password_iv);
  }
  if (row.address === "halo@creatoros.biz.id") {
    const { data } = await svc().from("email_settings")
      .select("username,password_ciphertext,password_iv")
      .eq("id", 1).maybeSingle();
    if (
      data && String(data.username ?? "").toLowerCase() === row.address &&
      data.password_ciphertext && data.password_iv
    ) {
      return await decryptPassword(
        data.password_ciphertext,
        data.password_iv,
      );
    }
  }
  return null;
}

function publicAccount(row: AccountRow, passwordSaved: boolean) {
  return {
    address: row.address,
    displayName: row.display_name,
    replyTo: row.reply_to,
    signature: row.signature,
    passwordSaved,
  };
}

async function publicAccounts() {
  const rows = await loadAccounts();
  const out = [];
  for (const row of rows) {
    let saved = Boolean(row.password_ciphertext && row.password_iv);
    if (!saved && row.address === "halo@creatoros.biz.id") {
      saved = (await accountPassword(row).catch(() => null)) !== null;
    }
    out.push(publicAccount(row, saved));
  }
  return out;
}

// --- Validasi masukan --------------------------------------------------

function validAccount(value: unknown): string | null {
  const address = String(value ?? "").trim().toLowerCase();
  return ALLOWED_ACCOUNTS.has(address) ? address : null;
}

function validFolder(value: unknown): string | null {
  const folder = String(value ?? "").trim();
  return ALLOWED_FOLDERS.has(folder) ? folder : null;
}

function validUid(value: unknown): number | null {
  const uid = Number(value);
  return Number.isInteger(uid) && uid > 0 && uid < 2 ** 31 ? uid : null;
}

function parseAddressList(value: unknown): string[] | null {
  const raw = Array.isArray(value)
    ? value.map((v) => String(v)).join(",")
    : String(value ?? "");
  const parts = raw.split(/[,;]/).map((p) => {
    const m = p.trim().match(/<([^<>]+)>/);
    return (m ? m[1] : p).trim().toLowerCase();
  }).filter(Boolean);
  if (parts.length > 20) return null;
  if (parts.some((p) => !EMAIL_RE.test(p))) return null;
  return parts;
}

function cleanHeaderText(value: unknown, max: number): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max);
}

// --- Pengkodean header / MIME ------------------------------------------

function decodeCharset(bytes: Uint8Array, charset: string): string {
  const cs = (charset || "utf-8").trim().toLowerCase();
  try {
    return new TextDecoder(cs).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function decodeQuotedPrintableBytes(text: string): Uint8Array {
  const clean = text.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    if (
      clean[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(clean.slice(i + 1, i + 3))
    ) {
      out.push(parseInt(clean.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      out.push(clean.charCodeAt(i) & 0xff);
    }
  }
  return new Uint8Array(out);
}

// Decode encoded-word RFC 2047 (=?charset?B/Q?...?=) di header.
function decodeEncodedWords(value: string): string {
  // Encoded-word bersebelahan dipisah spasi = satu kata, tanpa spasi.
  return value.replace(/\?=\s+=\?/g, "?==?").replace(
    /=\?([^?\s]+)\?([BbQq])\?([^?]*)\?=/g,
    (_m, charset: string, enc: string, data: string) => {
      try {
        const bytes = enc.toUpperCase() === "B"
          ? b64decode(data)
          : decodeQuotedPrintableBytes(data.replace(/_/g, " "));
        return decodeCharset(bytes, charset);
      } catch {
        return data;
      }
    },
  );
}

function encodeHeaderWord(value: string): string {
  // ASCII murni dibiarkan; non-ASCII jadi encoded-word UTF-8 base64.
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const bytes = new TextEncoder().encode(value);
  const words: string[] = [];
  // Potong per ~45 byte pada batas karakter agar kata tidak kepanjangan.
  let current = "";
  for (const ch of value) {
    if (new TextEncoder().encode(current + ch).length > 45 && current) {
      words.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current) words.push(current);
  void bytes;
  return words
    .map((w) => `=?UTF-8?B?${b64encode(new TextEncoder().encode(w))}?=`)
    .join("\r\n ");
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// --- Klien IMAP manual -------------------------------------------------

class ImapError extends Error {
  stage: string;
  constructor(stage: string, message: string) {
    super(message);
    this.stage = stage;
  }
}

interface ImapResponse {
  text: string; // literal diganti placeholder \x00<n>\x00
  literals: Uint8Array[];
}

class ImapClient {
  conn: Deno.Conn;
  buffer = new Uint8Array(0);
  tagSeq = 0;

  constructor(conn: Deno.Conn) {
    this.conn = conn;
  }

  static async connect(): Promise<ImapClient> {
    let conn: Deno.Conn;
    try {
      conn = await Deno.connectTls({ hostname: MAIL_HOST, port: IMAP_PORT });
    } catch {
      throw new ImapError(
        "connect",
        `Tidak bisa terhubung ke ${MAIL_HOST}:${IMAP_PORT}. Periksa DNS dan mail server di VPS.`,
      );
    }
    const client = new ImapClient(conn);
    const greeting = await client.readResponse();
    if (!/^\* (OK|PREAUTH)/i.test(greeting.text)) {
      client.close();
      throw new ImapError("connect", "Server IMAP menolak koneksi.");
    }
    return client;
  }

  close() {
    try {
      this.conn.close();
    } catch { /* sudah tertutup */ }
  }

  private async fill(minBytes: number): Promise<void> {
    while (this.buffer.length < minBytes) {
      const buf = new Uint8Array(65536);
      let timer: number | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new ImapError("timeout", "Server email tidak menjawab (timeout)."),
            ),
          READ_TIMEOUT_MS,
        );
      });
      let n: number | null;
      try {
        n = await Promise.race([this.conn.read(buf), timeout]);
      } finally {
        clearTimeout(timer);
      }
      if (n === null) {
        throw new ImapError("closed", "Koneksi ke server email terputus.");
      }
      const merged = new Uint8Array(this.buffer.length + n);
      merged.set(this.buffer);
      merged.set(buf.subarray(0, n), this.buffer.length);
      this.buffer = merged;
    }
  }

  private async readLineBytes(): Promise<Uint8Array> {
    for (;;) {
      const idx = this.buffer.indexOf(10); // \n
      if (idx >= 0) {
        const line = this.buffer.subarray(0, idx + 1);
        this.buffer = this.buffer.slice(idx + 1);
        return line;
      }
      if (this.buffer.length > MAX_MESSAGE_BYTES) {
        throw new ImapError("size", "Balasan server email terlalu besar.");
      }
      await this.fill(this.buffer.length + 1);
    }
  }

  private async readExact(n: number): Promise<Uint8Array> {
    if (n > MAX_MESSAGE_BYTES) {
      throw new ImapError("size", "Email terlalu besar untuk dibuka di sini.");
    }
    await this.fill(n);
    const out = this.buffer.slice(0, n);
    this.buffer = this.buffer.slice(n);
    return out;
  }

  // Satu respons IMAP utuh, termasuk literal {n} di tengah baris.
  async readResponse(): Promise<ImapResponse> {
    const literals: Uint8Array[] = [];
    let text = "";
    for (;;) {
      const lineBytes = await this.readLineBytes();
      const line = new TextDecoder("utf-8").decode(lineBytes)
        .replace(/\r?\n$/, "");
      const lit = line.match(/\{(\d+)\+?\}$/);
      if (lit) {
        const literal = await this.readExact(Number(lit[1]));
        text += line.slice(0, line.length - lit[0].length) +
          `\x00${literals.length}\x00`;
        literals.push(literal);
        continue; // sisa baris menyusul setelah literal
      }
      text += line;
      return { text, literals };
    }
  }

  async command(
    stage: string,
    cmd: string,
    literal?: Uint8Array,
  ): Promise<ImapResponse[]> {
    const tag = `a${++this.tagSeq}`;
    await this.conn.write(new TextEncoder().encode(`${tag} ${cmd}\r\n`));
    const untagged: ImapResponse[] = [];
    for (;;) {
      const resp = await this.readResponse();
      if (resp.text.startsWith("+")) {
        if (!literal) {
          throw new ImapError(stage, "Server IMAP meminta data tak terduga.");
        }
        await this.conn.write(literal);
        await this.conn.write(new TextEncoder().encode("\r\n"));
        continue;
      }
      if (resp.text.startsWith(`${tag} `)) {
        const status = resp.text.slice(tag.length + 1).split(" ")[0]
          .toUpperCase();
        if (status !== "OK") {
          throw new ImapError(stage, resp.text.slice(0, 200));
        }
        return untagged;
      }
      untagged.push(resp);
    }
  }

  async login(address: string, password: string): Promise<void> {
    const quote = (s: string) =>
      `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    try {
      await this.command("auth", `LOGIN ${quote(address)} ${quote(password)}`);
    } catch (e) {
      if (e instanceof ImapError && e.stage === "auth") {
        throw new ImapError(
          "auth",
          `Login IMAP ${address} ditolak. Periksa kata sandi akun email.`,
        );
      }
      throw e;
    }
  }

  // Folder logis INBOX/Sent -> nama folder di server. Sent dicari lewat
  // special-use \Sent bila nama persis "Sent" tidak ada.
  async selectFolder(folder: string): Promise<string> {
    if (folder === "INBOX") {
      await this.command("select", `SELECT "INBOX"`);
      return "INBOX";
    }
    try {
      await this.command("select", `SELECT "Sent"`);
      return "Sent";
    } catch { /* coba cari nama lain */ }
    const listed = await this.command("list", `LIST "" "*"`);
    for (const resp of listed) {
      if (/\\Sent\b/i.test(resp.text)) {
        const m = resp.text.match(/"([^"]+)"\s*$/) ??
          resp.text.match(/\s(\S+)\s*$/);
        if (m) {
          const name = m[1];
          await this.command(
            "select",
            `SELECT "${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`,
          );
          return name;
        }
      }
    }
    // Belum ada folder terkirim: buat "Sent" supaya salinan bisa disimpan.
    await this.command("create", `CREATE "Sent"`);
    await this.command("select", `SELECT "Sent"`);
    return "Sent";
  }

  async appendSent(message: Uint8Array): Promise<void> {
    const cmd = `APPEND "Sent" (\\Seen) {${message.length}}`;
    try {
      await this.command("append", cmd, message);
    } catch {
      // Folder Sent mungkin belum ada / namanya beda: buat lalu ulangi.
      try {
        await this.command("create", `CREATE "Sent"`);
      } catch { /* mungkin sudah ada dengan nama lain */ }
      await this.command("append", cmd, message);
    }
  }

  async logout(): Promise<void> {
    try {
      await this.command("logout", "LOGOUT");
    } catch { /* abaikan */ }
    this.close();
  }
}

async function withImap<T>(
  address: string,
  password: string,
  fn: (imap: ImapClient) => Promise<T>,
): Promise<T> {
  const imap = await ImapClient.connect();
  try {
    await imap.login(address, password);
    return await fn(imap);
  } finally {
    await imap.logout();
  }
}

function friendlyImapError(e: unknown): string {
  if (e instanceof ImapError) {
    if (e.stage === "auth" || e.stage === "connect" || e.stage === "timeout") {
      return e.message;
    }
    return `Server IMAP menolak permintaan (${e.stage}). Coba lagi sebentar lagi.`;
  }
  return "Gagal menghubungi server email. Coba lagi sebentar lagi.";
}

// --- Parser MIME --------------------------------------------------------

interface MimePart {
  headers: Map<string, string[]>;
  contentType: string;
  charset: string;
  filename: string | null;
  isAttachment: boolean;
  text: string | null;
  bytes: Uint8Array | null;
  children: MimePart[];
}

function splitHeadBody(bytes: Uint8Array): {
  head: string;
  body: Uint8Array;
} {
  // Cari pemisah header/body: \r\n\r\n atau \n\n.
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (
      bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 &&
      bytes[i + 3] === 10
    ) {
      return {
        head: new TextDecoder("utf-8").decode(bytes.subarray(0, i)),
        body: bytes.subarray(i + 4),
      };
    }
  }
  for (let i = 0; i + 1 < bytes.length; i++) {
    if (bytes[i] === 10 && bytes[i + 1] === 10) {
      return {
        head: new TextDecoder("utf-8").decode(bytes.subarray(0, i)),
        body: bytes.subarray(i + 2),
      };
    }
  }
  return { head: new TextDecoder("utf-8").decode(bytes), body: new Uint8Array(0) };
}

function parseHeaders(head: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const unfolded = head.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const name = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    const list = map.get(name) ?? [];
    list.push(value);
    map.set(name, list);
  }
  return map;
}

function headerValue(
  headers: Map<string, string[]>,
  name: string,
): string | null {
  const values = headers.get(name);
  if (!values || values.length === 0) return null;
  return decodeEncodedWords(values.join(", ")).trim() || null;
}

function parseParams(value: string): {
  main: string;
  params: Map<string, string>;
} {
  const parts = value.split(";");
  const main = (parts[0] ?? "").trim().toLowerCase();
  const params = new Map<string, string>();
  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    let val = part.slice(eq + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1).replace(/\\(.)/g, "$1");
    }
    params.set(key, val);
  }
  return { main, params };
}

function decodeRfc2231(value: string): string {
  // filename*=UTF-8''nama%20berkas.pdf
  const m = value.match(/^([^']*)'[^']*'(.*)$/);
  if (!m) return decodeEncodedWords(value);
  try {
    const bytes = decodeQuotedPrintableBytes(
      m[2].replace(/%([0-9A-Fa-f]{2})/g, "=$1"),
    );
    return decodeCharset(bytes, m[1] || "utf-8");
  } catch {
    return value;
  }
}

function decodeTransfer(
  body: Uint8Array,
  encoding: string,
): Uint8Array {
  const enc = encoding.trim().toLowerCase();
  if (enc === "base64") {
    const text = new TextDecoder("ascii").decode(body).replace(/\s+/g, "");
    try {
      return b64decode(text);
    } catch {
      return body;
    }
  }
  if (enc === "quoted-printable") {
    return decodeQuotedPrintableBytes(new TextDecoder("ascii").decode(body));
  }
  return body;
}

function parseMimePart(bytes: Uint8Array, depth = 0): MimePart {
  const { head, body } = splitHeadBody(bytes);
  const headers = parseHeaders(head);
  const ctRaw = headers.get("content-type")?.[0] ?? "text/plain";
  const { main: contentType, params } = parseParams(ctRaw);
  const dispRaw = headers.get("content-disposition")?.[0] ?? "";
  const disp = parseParams(dispRaw);
  const filenameRaw = disp.params.get("filename*") ??
    disp.params.get("filename") ?? params.get("name*") ?? params.get("name");
  const filename = filenameRaw
    ? (filenameRaw.includes("''")
      ? decodeRfc2231(filenameRaw)
      : decodeEncodedWords(filenameRaw))
    : null;
  const part: MimePart = {
    headers,
    contentType: contentType || "text/plain",
    charset: params.get("charset") ?? "utf-8",
    filename,
    isAttachment: disp.main === "attachment" ||
      (filename !== null && !contentType.startsWith("multipart/")),
    text: null,
    bytes: null,
    children: [],
  };

  if (contentType.startsWith("multipart/") && depth < 10) {
    const boundary = params.get("boundary");
    if (boundary) {
      const marker = new TextEncoder().encode(`--${boundary}`);
      const segments: Uint8Array[] = [];
      let start = -1;
      // Pindai per baris mencari garis boundary.
      let pos = 0;
      while (pos <= body.length) {
        let nl = body.indexOf(10, pos);
        if (nl < 0) nl = body.length;
        const line = body.subarray(pos, nl).filter((b) => b !== 13);
        const isMarker = line.length >= marker.length &&
          marker.every((b, i) => line[i] === b);
        if (isMarker) {
          if (start >= 0) segments.push(body.subarray(start, pos));
          const isEnd = line[marker.length] === 45 &&
            line[marker.length + 1] === 45;
          start = isEnd ? -1 : nl + 1;
          if (isEnd) break;
        }
        pos = nl + 1;
        if (nl === body.length) break;
      }
      if (start >= 0) segments.push(body.subarray(start));
      part.children = segments
        .map((seg) => {
          // Buang CRLF penutup sebelum boundary berikutnya.
          let end = seg.length;
          while (end > 0 && (seg[end - 1] === 10 || seg[end - 1] === 13)) {
            end--;
          }
          return parseMimePart(seg.subarray(0, end), depth + 1);
        })
        .filter((child) => child.contentType !== "");
      return part;
    }
  }

  if (contentType === "message/rfc822" && depth < 10) {
    part.children = [parseMimePart(body, depth + 1)];
    part.isAttachment = filename !== null;
    if (!part.isAttachment) return part;
  }

  const encoding = headers.get("content-transfer-encoding")?.[0] ?? "7bit";
  const decoded = decodeTransfer(body, encoding);
  part.bytes = decoded;
  if (contentType.startsWith("text/") && !part.isAttachment) {
    part.text = decodeCharset(decoded, part.charset);
  }
  return part;
}

interface ParsedMail {
  from: string;
  to: string;
  cc: string | null;
  subject: string;
  date: string | null;
  messageId: string | null;
  references: string | null;
  text: string | null;
  html: string | null;
  attachments: {
    index: number;
    filename: string;
    contentType: string;
    size: number;
    bytes: Uint8Array;
  }[];
}

function parseMail(bytes: Uint8Array): ParsedMail {
  const root = parseMimePart(bytes);
  let text: string | null = null;
  let html: string | null = null;
  const attachments: ParsedMail["attachments"] = [];
  const walk = (part: MimePart) => {
    if (part.children.length > 0 && !part.isAttachment) {
      for (const child of part.children) walk(child);
      return;
    }
    if (part.isAttachment) {
      attachments.push({
        index: attachments.length,
        filename: part.filename || `lampiran-${attachments.length + 1}`,
        contentType: part.contentType,
        size: part.bytes?.length ?? 0,
        bytes: part.bytes ?? new Uint8Array(0),
      });
      return;
    }
    if (part.contentType === "text/plain" && text === null) {
      text = part.text;
    } else if (part.contentType === "text/html" && html === null) {
      html = part.text;
    }
  };
  walk(root);
  const dateRaw = headerValue(root.headers, "date");
  const date = dateRaw && !Number.isNaN(Date.parse(dateRaw))
    ? new Date(dateRaw).toISOString()
    : dateRaw;
  return {
    from: headerValue(root.headers, "from") ?? "",
    to: headerValue(root.headers, "to") ?? "",
    cc: headerValue(root.headers, "cc"),
    subject: headerValue(root.headers, "subject") ?? "(tanpa subjek)",
    date,
    messageId: headerValue(root.headers, "message-id"),
    references: headerValue(root.headers, "references"),
    text,
    html,
    attachments,
  };
}

// --- Klien SMTP ---------------------------------------------------------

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

async function smtpReadLine(s: SmtpConn, stage: string): Promise<string> {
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
        () =>
          reject(
            new SmtpError(stage, "Server email tidak menjawab (timeout)."),
          ),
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

async function smtpReadReply(
  s: SmtpConn,
  stage: string,
): Promise<{ code: number; text: string }> {
  const lines: string[] = [];
  for (;;) {
    const line = await smtpReadLine(s, stage);
    lines.push(line);
    const m = line.match(/^(\d{3})([ -])(.*)$/);
    if (!m) {
      throw new SmtpError(stage, "Balasan server email tidak dikenali.");
    }
    if (m[2] === " ") return { code: Number(m[1]), text: lines.join("\n") };
  }
}

async function smtpCommand(
  s: SmtpConn,
  stage: string,
  line: string,
  expect: number[],
): Promise<{ code: number; text: string }> {
  await s.conn.write(new TextEncoder().encode(line + "\r\n"));
  const reply = await smtpReadReply(s, stage);
  if (!expect.includes(reply.code)) {
    throw new SmtpError(stage, reply.text.slice(0, 200), reply.code);
  }
  return reply;
}

// Hubungkan + STARTTLS + AUTH LOGIN; pemanggil melanjutkan sesi.
async function smtpConnectAuth(
  address: string,
  password: string,
): Promise<SmtpConn> {
  let conn: Deno.Conn;
  try {
    conn = await Deno.connect({ hostname: MAIL_HOST, port: SMTP_PORT });
  } catch {
    throw new SmtpError(
      "connect",
      `Tidak bisa terhubung ke ${MAIL_HOST}:${SMTP_PORT}. Periksa DNS dan mail server di VPS.`,
    );
  }
  const s: SmtpConn = { conn, buffer: "", decoder: new TextDecoder() };
  try {
    const greeting = await smtpReadReply(s, "greeting");
    if (greeting.code !== 220) {
      throw new SmtpError("greeting", greeting.text.slice(0, 200), greeting.code);
    }
    await smtpCommand(s, "ehlo", "EHLO creatoros.biz.id", [250]);
    await smtpCommand(s, "starttls", "STARTTLS", [220]);
    try {
      s.conn = await Deno.startTls(s.conn, { hostname: MAIL_HOST });
    } catch {
      throw new SmtpError(
        "starttls",
        "Koneksi aman (STARTTLS) gagal. Periksa sertifikat TLS mail server.",
      );
    }
    s.buffer = "";
    s.decoder = new TextDecoder();
    await smtpCommand(s, "ehlo", "EHLO creatoros.biz.id", [250]);
    await smtpCommand(s, "auth", "AUTH LOGIN", [334]);
    await smtpCommand(
      s,
      "auth",
      b64encode(new TextEncoder().encode(address)),
      [334],
    );
    await smtpCommand(
      s,
      "auth",
      b64encode(new TextEncoder().encode(password)),
      [235],
    );
    return s;
  } catch (e) {
    try {
      s.conn.close();
    } catch { /* sudah tertutup */ }
    throw e;
  }
}

async function smtpQuit(s: SmtpConn): Promise<void> {
  try {
    await smtpCommand(s, "quit", "QUIT", [221]);
  } catch { /* abaikan */ }
  try {
    s.conn.close();
  } catch { /* sudah tertutup */ }
}

function friendlySmtpError(e: unknown, address: string): string {
  if (e instanceof SmtpError) {
    if (e.stage === "connect" || e.stage === "starttls") return e.message;
    if (e.code === 535 || e.stage === "auth") {
      return `Login SMTP ${address} ditolak. Periksa kata sandi akun email.`;
    }
    if (e.code === 550 || e.code === 553) {
      return `Server menolak alamat email (kode ${e.code}). Periksa alamat tujuan.`;
    }
    if (e.code === 421 || e.code === 450 || e.code === 451) {
      return "Server email sedang sibuk/menunda pengiriman. Coba lagi beberapa menit lagi.";
    }
    if (e.code) {
      return `Server email menolak pada tahap ${e.stage} (kode ${e.code}).`;
    }
    return e.message;
  }
  return "Gagal menghubungi server email. Coba lagi sebentar lagi.";
}

function wrapBase64(bytes: Uint8Array): string {
  const b64 = b64encode(bytes);
  return b64.replace(/(.{76})/g, "$1\r\n").trimEnd();
}


// Logo email: logo unggahan Rio (landing_content.logoUrl) bila ada,
// selain itu logo bawaan CreatorOS dari domain publik. PNG dipakai
// karena klien email tidak mendukung SVG dengan andal.
const DEFAULT_EMAIL_LOGO_URL = "https://creatoros.biz.id/logo-creatoros.png";

async function fetchEmailLogoUrl(): Promise<string> {
  try {
    const { data } = await svc()
      .from("landing_content")
      .select("content")
      .eq("id", 1)
      .maybeSingle();
    const url = (data?.content as { logoUrl?: unknown } | null)?.logoUrl;
    if (typeof url === "string" && url.startsWith("https://")) return url;
  } catch { /* pakai logo bawaan */ }
  return DEFAULT_EMAIL_LOGO_URL;
}

function emailHeaderHtml(logoUrl: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px 0"><tr>` +
    `<td style="vertical-align:middle;padding-right:12px"><img src="${logoUrl}" alt="CreatorOS" width="44" height="44" style="display:block;border-radius:10px"></td>` +
    `<td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;color:#134e4a">CreatorOS</td>` +
    `</tr></table>`;
}

function emailSignatureHtml(
  logoUrl: string,
  displayName: string,
  address: string,
  signature: string,
): string {
  const lines = signature
    ? escapeHtml(signature).replace(/\n/g, "<br>")
    : `${escapeHtml(displayName)}<br><a href="https://creatoros.biz.id" style="color:#0f766e;text-decoration:none">creatoros.biz.id</a>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:24px;border-top:1px solid #e5e7eb;padding-top:16px"><tr>` +
    `<td style="vertical-align:top;padding-right:12px"><img src="${logoUrl}" alt="CreatorOS" width="40" height="40" style="display:block;border-radius:9px"></td>` +
    `<td style="vertical-align:top;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#374151">${lines}<br><span style="color:#6b7280">${escapeHtml(address)}</span></td>` +
    `</tr></table>`;
}

function buildMessage(opts: {
  account: AccountRow;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  html: string | null;
  inReplyTo: string | null;
  references: string | null;
  logoUrl: string;
}): string {
  const { account } = opts;
  const signature = (account.signature ?? "").trim();
  let text = opts.text;
  // Template bawaan sudah membawa tanda tangannya sendiri; jangan dobel.
  const textHasOwnSignature = text.includes("Tim CreatorOS") &&
    text.includes("creatoros.biz.id");
  if (signature && !text.includes(signature) && !textHasOwnSignature) {
    text = `${text}\n\n-- \n${signature}`;
  }
  // Versi HTML selalu ada: header berlogo + isi + tanda tangan
  // berlogo, memakai logo yang sama dengan aplikasi. Template bawaan
  // (penanda data-creatoros-template) sudah membawa header logo +
  // tanda tangan sendiri dengan variabel {{logo}} yang diganti logo
  // terkonfigurasi di sini, jadi tidak dibungkus ulang agar tidak dobel.
  const rawHtml = opts.html
    ? opts.html.replace(/\{\{\s*logo\s*\}\}/gi, opts.logoUrl)
    : null;
  const bodyHtml = rawHtml ??
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827">${
      escapeHtml(opts.text).replace(/\n/g, "<br>")
    }</div>`;
  const html = rawHtml && rawHtml.includes("data-creatoros-template")
    ? rawHtml
    : `<div style="max-width:640px;margin:0 auto;padding:24px">` +
      emailHeaderHtml(opts.logoUrl) +
      bodyHtml +
      emailSignatureHtml(
        opts.logoUrl,
        account.display_name || "CreatorOS",
        account.address,
        signature,
      ) +
      `</div>`;
  const displayName = cleanHeaderText(account.display_name, 80)
    .replace(/["<>]/g, "");
  const headers = [
    `From: ${encodeHeaderWord(displayName)} <${account.address}>`,
    `To: ${opts.to.join(", ")}`,
  ];
  if (opts.cc.length > 0) headers.push(`Cc: ${opts.cc.join(", ")}`);
  if (account.reply_to && EMAIL_RE.test(account.reply_to)) {
    headers.push(`Reply-To: <${account.reply_to}>`);
  }
  headers.push(`Subject: ${encodeHeaderWord(opts.subject)}`);
  headers.push(`Date: ${new Date().toUTCString()}`);
  headers.push(`Message-ID: <${crypto.randomUUID()}@creatoros.biz.id>`);
  if (opts.inReplyTo) headers.push(`In-Reply-To: ${opts.inReplyTo}`);
  if (opts.references) headers.push(`References: ${opts.references}`);
  headers.push("MIME-Version: 1.0");

  const textPart = [
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(new TextEncoder().encode(text)),
  ].join("\r\n");

  const boundary = `=_creatoros_${crypto.randomUUID().replace(/-/g, "")}`;
  const htmlPart = [
    'Content-Type: text/html; charset="utf-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(new TextEncoder().encode(html)),
  ].join("\r\n");
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    textPart,
    `--${boundary}`,
    htmlPart,
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

// --- Aksi ---------------------------------------------------------------

async function requireAccountPassword(
  address: string,
): Promise<{ row: AccountRow; password: string }> {
  const row = await loadAccount(address);
  let password: string | null;
  try {
    password = await accountPassword(row);
  } catch {
    throw new Error(
      "Kata sandi tersimpan tidak bisa dibuka (kunci enkripsi berubah?). Isi ulang kata sandi akun email lalu simpan.",
    );
  }
  if (!password) {
    throw new Error(
      `Kata sandi ${address} belum tersimpan. Isi kata sandi akun email di pengaturan Kotak Email dulu.`,
    );
  }
  return { row, password };
}

async function actionStatus(req: Request): Promise<Response> {
  const rows = await loadAccounts();
  const accounts = await publicAccounts();
  const imapResults: string[] = [];
  const smtpResults: string[] = [];
  let imapTested = 0;
  let imapOk = 0;
  let smtpTested = 0;
  let smtpOk = 0;

  await Promise.all(rows.map(async (row) => {
    let password: string | null = null;
    try {
      password = await accountPassword(row);
    } catch {
      imapResults.push(`${row.address}: kata sandi tersimpan tidak bisa dibuka`);
      smtpResults.push(`${row.address}: kata sandi tersimpan tidak bisa dibuka`);
      return;
    }
    if (!password) {
      imapResults.push(`${row.address}: kata sandi belum tersimpan`);
      smtpResults.push(`${row.address}: kata sandi belum tersimpan`);
      return;
    }
    imapTested++;
    smtpTested++;
    const [imapRes, smtpRes] = await Promise.allSettled([
      withImap(row.address, password, async () => {}),
      (async () => {
        const s = await smtpConnectAuth(row.address, password!);
        await smtpQuit(s);
      })(),
    ]);
    if (imapRes.status === "fulfilled") {
      imapOk++;
      imapResults.push(`${row.address}: login IMAP berhasil`);
    } else {
      imapResults.push(
        `${row.address}: ${friendlyImapError(imapRes.reason)}`,
      );
    }
    if (smtpRes.status === "fulfilled") {
      smtpOk++;
      smtpResults.push(`${row.address}: login SMTP berhasil`);
    } else {
      smtpResults.push(
        `${row.address}: ${friendlySmtpError(smtpRes.reason, row.address)}`,
      );
    }
  }));

  return json(req, {
    accounts,
    imap: {
      host: MAIL_HOST,
      port: IMAP_PORT,
      ok: imapTested > 0 && imapOk === imapTested,
      message: imapResults.sort().join(" "),
    },
    smtp: {
      host: MAIL_HOST,
      port: SMTP_PORT,
      ok: smtpTested > 0 && smtpOk === smtpTested,
      message: smtpResults.sort().join(" "),
    },
  });
}

async function actionList(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const account = validAccount(payload.account);
  const folder = validFolder(payload.folder);
  if (!account) return json(req, { error: "Akun email tidak dikenal." }, 400);
  if (!folder) return json(req, { error: "Folder tidak dikenal." }, 400);
  const search = cleanHeaderText(payload.search, 200);
  const limitRaw = Number(payload.limit ?? 30);
  const limit = Number.isInteger(limitRaw)
    ? Math.min(30, Math.max(1, limitRaw))
    : 30;
  const { password } = await requireAccountPassword(account);

  const result = await withImap(account, password, async (imap) => {
    await imap.selectFolder(folder);
    const criteria = search
      ? `TEXT "${search.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
      : "ALL";
    const searchResp = await imap.command("search", `UID SEARCH ${criteria}`);
    const uids: number[] = [];
    for (const resp of searchResp) {
      const m = resp.text.match(/^\* SEARCH\s*(.*)$/i);
      if (m) {
        for (const part of m[1].trim().split(/\s+/)) {
          const uid = Number(part);
          if (Number.isInteger(uid) && uid > 0) uids.push(uid);
        }
      }
    }
    const total = uids.length;
    const picked = uids.slice(-limit).reverse();
    if (picked.length === 0) return { messages: [], total };
    const fetchResp = await imap.command(
      "fetch",
      `UID FETCH ${picked.join(",")} (UID FLAGS BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE)] BODYSTRUCTURE)`,
    );
    const byUid = new Map<number, Record<string, unknown>>();
    for (const resp of fetchResp) {
      const uidMatch = resp.text.match(/\bUID (\d+)/i);
      if (!uidMatch) continue;
      const uid = Number(uidMatch[1]);
      const flagsMatch = resp.text.match(/FLAGS \(([^)]*)\)/i);
      const seen = /\\Seen\b/i.test(flagsMatch?.[1] ?? "");
      const hasAttachments = /"attachment"/i.test(resp.text) ||
        /"multipart" "mixed"/i.test(resp.text);
      const headerBytes = resp.literals[0] ?? new Uint8Array(0);
      const headers = parseHeaders(
        new TextDecoder("utf-8").decode(headerBytes),
      );
      const dateRaw = headerValue(headers, "date");
      byUid.set(uid, {
        uid,
        from: headerValue(headers, "from") ?? "",
        to: headerValue(headers, "to") ?? "",
        subject: headerValue(headers, "subject") ?? "(tanpa subjek)",
        date: dateRaw && !Number.isNaN(Date.parse(dateRaw))
          ? new Date(dateRaw).toISOString()
          : dateRaw,
        seen,
        hasAttachments,
      });
    }
    return {
      messages: picked.map((uid) => byUid.get(uid)).filter(Boolean),
      total,
    };
  });
  return json(req, result);
}

async function fetchRawMessage(
  account: string,
  folder: string,
  uid: number,
): Promise<Uint8Array> {
  const { password } = await requireAccountPassword(account);
  return await withImap(account, password, async (imap) => {
    await imap.selectFolder(folder);
    const resp = await imap.command(
      "fetch",
      `UID FETCH ${uid} (UID FLAGS BODY.PEEK[])`,
    );
    for (const item of resp) {
      if (item.literals.length > 0) return item.literals[0];
    }
    throw new Error("Email tidak ditemukan di folder ini.");
  });
}

async function actionRead(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const account = validAccount(payload.account);
  const folder = validFolder(payload.folder);
  const uid = validUid(payload.uid);
  if (!account) return json(req, { error: "Akun email tidak dikenal." }, 400);
  if (!folder) return json(req, { error: "Folder tidak dikenal." }, 400);
  if (!uid) return json(req, { error: "Email tidak dikenal." }, 400);
  const { password } = await requireAccountPassword(account);

  const raw = await withImap(account, password, async (imap) => {
    await imap.selectFolder(folder);
    const resp = await imap.command(
      "fetch",
      `UID FETCH ${uid} (UID FLAGS BODY.PEEK[])`,
    );
    let found: Uint8Array | null = null;
    for (const item of resp) {
      if (item.literals.length > 0) found = item.literals[0];
    }
    if (!found) throw new Error("Email tidak ditemukan di folder ini.");
    try {
      await imap.command("store", `UID STORE ${uid} +FLAGS.SILENT (\\Seen)`);
    } catch { /* menandai terbaca gagal tidak membatalkan baca */ }
    return found;
  });
  const parsed = parseMail(raw);
  return json(req, {
    message: {
      uid,
      from: parsed.from,
      to: parsed.to,
      cc: parsed.cc,
      subject: parsed.subject,
      date: parsed.date,
      messageId: parsed.messageId,
      references: parsed.references,
      text: parsed.text,
      html: parsed.html,
      attachments: parsed.attachments.map((a) => ({
        index: a.index,
        filename: a.filename,
        contentType: a.contentType,
        size: a.size,
      })),
    },
  });
}

async function actionMarkRead(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const account = validAccount(payload.account);
  const folder = validFolder(payload.folder);
  const uid = validUid(payload.uid);
  if (!account) return json(req, { error: "Akun email tidak dikenal." }, 400);
  if (!folder) return json(req, { error: "Folder tidak dikenal." }, 400);
  if (!uid) return json(req, { error: "Email tidak dikenal." }, 400);
  const seen = payload.seen !== false;
  const { password } = await requireAccountPassword(account);
  await withImap(account, password, async (imap) => {
    await imap.selectFolder(folder);
    await imap.command(
      "store",
      `UID STORE ${uid} ${seen ? "+" : "-"}FLAGS.SILENT (\\Seen)`,
    );
  });
  return json(req, { ok: true });
}

async function actionAttachment(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const account = validAccount(payload.account);
  const folder = validFolder(payload.folder);
  const uid = validUid(payload.uid);
  const index = Number(payload.index);
  if (!account) return json(req, { error: "Akun email tidak dikenal." }, 400);
  if (!folder) return json(req, { error: "Folder tidak dikenal." }, 400);
  if (!uid || !Number.isInteger(index) || index < 0 || index > 100) {
    return json(req, { error: "Lampiran tidak dikenal." }, 400);
  }
  const raw = await fetchRawMessage(account, folder, uid);
  const parsed = parseMail(raw);
  const att = parsed.attachments[index];
  if (!att) return json(req, { error: "Lampiran tidak ditemukan." }, 404);
  if (att.bytes.length > MAX_ATTACHMENT_BYTES) {
    return json(req, {
      error: "Lampiran lebih dari 10 MB, terlalu besar untuk diunduh di sini.",
    }, 413);
  }
  return json(req, {
    filename: att.filename,
    contentType: att.contentType,
    base64: b64encode(att.bytes),
  });
}

async function deliverMail(opts: {
  account: string;
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  html?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  sentBy: string;
}): Promise<{ ok: boolean; message: string }> {
  const cc = opts.cc ?? [];
  const { row, password } = await requireAccountPassword(opts.account);
  const message = buildMessage({
    account: row,
    to: opts.to,
    cc,
    subject: opts.subject,
    text: opts.text || "(lihat versi HTML)",
    html: opts.html ?? null,
    inReplyTo: opts.inReplyTo ?? null,
    references: opts.references ?? null,
    logoUrl: await fetchEmailLogoUrl(),
  });
  let ok = false;
  let resultMessage: string;
  try {
    const s = await smtpConnectAuth(opts.account, password);
    try {
      await smtpCommand(s, "mail-from", `MAIL FROM:<${opts.account}>`, [250]);
      for (const rcpt of [...opts.to, ...cc]) {
        await smtpCommand(s, "rcpt", `RCPT TO:<${rcpt}>`, [250, 251]);
      }
      await smtpCommand(s, "data", "DATA", [354]);
      const stuffed = message.replace(/^\./gm, "..");
      await smtpCommand(s, "data-body", stuffed + ".", [250]);
    } finally {
      await smtpQuit(s);
    }
    ok = true;
    resultMessage = `Email terkirim ke ${opts.to.join(", ")} dari ${opts.account}.`;
  } catch (e) {
    resultMessage = friendlySmtpError(e, opts.account);
  }
  if (ok) {
    try {
      await withImap(opts.account, password, async (imap) => {
        await imap.appendSent(new TextEncoder().encode(message));
      });
    } catch { /* salinan Sent gagal, email tetap terkirim */ }
  }
  try {
    await svc().from("email_sent_log").insert({
      from_address: opts.account,
      to_addresses: [...opts.to, ...cc].join(", "),
      subject: opts.subject,
      status: ok ? "sukses" : "gagal",
      message: resultMessage.slice(0, 500),
      sent_by: opts.sentBy,
    });
  } catch { /* log gagal tidak mengubah hasil kirim */ }
  return { ok, message: resultMessage };
}

async function actionSend(
  req: Request,
  payload: Record<string, unknown>,
  adminEmail: string,
): Promise<Response> {
  const account = validAccount(payload.account);
  if (!account) return json(req, { error: "Akun email tidak dikenal." }, 400);
  const to = parseAddressList(payload.to);
  const cc = payload.cc ? parseAddressList(payload.cc) : [];
  if (!to || to.length === 0) {
    return json(req, { error: "Alamat email tujuan tidak valid." }, 400);
  }
  if (!cc) return json(req, { error: "Alamat email CC tidak valid." }, 400);
  const subject = cleanHeaderText(payload.subject, 300);
  const text = String(payload.text ?? "").slice(0, 100_000);
  const htmlRaw = typeof payload.html === "string" && payload.html.trim()
    ? payload.html.slice(0, 200_000)
    : null;
  if (!subject) return json(req, { error: "Subjek wajib diisi." }, 400);
  if (!text.trim() && !htmlRaw) {
    return json(req, { error: "Isi email wajib diisi." }, 400);
  }
  const inReplyTo = cleanHeaderText(payload.inReplyTo, 500) || null;
  const references = cleanHeaderText(payload.references, 2000) || null;
  if (
    (inReplyTo && !/^<[^<>\s]+>$/.test(inReplyTo)) ||
    (references && !/^(<[^<>\s]+>\s*)+$/.test(references))
  ) {
    return json(req, { error: "Referensi balasan tidak valid." }, 400);
  }
  const result = await deliverMail({
    account,
    to,
    cc,
    subject,
    text,
    html: htmlRaw,
    inReplyTo,
    references,
    sentBy: adminEmail,
  });

  // Pemicu follow-up: hanya email penawaran yang benar-benar terkirim
  // memakai template Penawaran Kerja Sama Brand, dan hanya bila aturan
  // sudah disetujui + diaktifkan Rio.
  let followupQueued = 0;
  const templateName = cleanHeaderText(payload.templateName, 120);
  if (
    result.ok &&
    templateName.toLowerCase() === "penawaran kerja sama brand"
  ) {
    try {
      const rule = await loadAutomationRule("offer_followup");
      if (rule?.enabled && rule.approved_at && rule.available) {
        const brandMatch = subject.match(/kerja sama\s+(.+?)\s+x\s+creatoros/i);
        const brand = cleanHeaderText(
          payload.brand ?? brandMatch?.[1] ?? "brand Anda",
          120,
        );
        for (const recipient of to) {
          const queued = await queueAutomationJob({
            ruleKey: "offer_followup",
            recipient,
            recipientName: cleanHeaderText(payload.recipientName, 120),
            variables: {
              nama: cleanHeaderText(payload.recipientName, 120) || "Bapak/Ibu",
              brand,
            },
            sourceType: "offer_email",
            sourceId: crypto.randomUUID(),
            scheduledFor: new Date(
              Date.now() + Number(rule.delay_minutes || 0) * 60_000,
            ),
          });
          if (queued) followupQueued++;
        }
      }
    } catch { /* email utama sudah terkirim; follow-up gagal antre dicatat di riwayat bila ada */ }
  }
  return json(req, {
    ...result,
    followupQueued,
    message: followupQueued
      ? `${result.message} Follow-up otomatis terantre ${followupQueued} email.`
      : result.message,
  });
}

// --- Otomatisasi email ---------------------------------------------------

type AutomationRule = Record<string, any>;
type AutomationJob = Record<string, any>;

async function loadAutomationRule(key: string): Promise<AutomationRule | null> {
  const { data, error } = await svc().from("email_automation_rules")
    .select("*").eq("key", key).maybeSingle();
  if (error) throw new Error(`Gagal membaca aturan otomatisasi: ${error.message}`);
  return data as AutomationRule | null;
}

async function loadAutomationRules(): Promise<AutomationRule[]> {
  const { data, error } = await svc().from("email_automation_rules")
    .select("*").order("created_at", { ascending: true });
  if (error) throw new Error(`Gagal membaca otomatisasi: ${error.message}`);
  return (data ?? []) as AutomationRule[];
}

function publicAutomationRule(row: AutomationRule) {
  return {
    key: row.key,
    name: row.name,
    triggerType: row.trigger_type,
    description: row.description,
    templateId: row.template_id,
    templateName: row.template_name,
    sender: row.sender,
    delayMinutes: row.delay_minutes,
    enabled: row.enabled,
    available: row.available,
    unavailableReason: row.unavailable_reason,
    approvedAt: row.approved_at,
    lastRunAt: row.last_run_at,
    updatedAt: row.updated_at,
  };
}

function publicAutomationJob(row: AutomationJob) {
  return {
    id: row.id,
    ruleKey: row.rule_key,
    recipient: row.recipient,
    recipientName: row.recipient_name,
    sourceType: row.source_type,
    scheduledFor: row.scheduled_for,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    sentAt: row.sent_at,
    createdAt: row.created_at,
  };
}

async function queueAutomationJob(opts: {
  ruleKey: string;
  recipient: string;
  recipientName?: string;
  variables?: Record<string, string>;
  sourceType: string;
  sourceId?: string;
  scheduledFor: Date;
}): Promise<AutomationJob | null> {
  const sourceId = opts.sourceId || crypto.randomUUID();
  const { data, error } = await svc().from("email_automation_jobs")
    .insert({
      rule_key: opts.ruleKey,
      recipient: opts.recipient.toLowerCase(),
      recipient_name: opts.recipientName ?? "",
      variables: opts.variables ?? {},
      source_type: opts.sourceType,
      source_id: sourceId,
      dedupe_key: `${opts.ruleKey}:${sourceId}`,
      scheduled_for: opts.scheduledFor.toISOString(),
    })
    .select("*").maybeSingle();
  if (error) {
    if (/duplicate|unique/i.test(error.message)) return null;
    throw new Error(`Gagal mengantre email otomatis: ${error.message}`);
  }
  return data as AutomationJob | null;
}

function renderAutomationText(
  text: string,
  variables: Record<string, unknown>,
): { rendered: string; missing: string[] } {
  const missing: string[] = [];
  const rendered = String(text ?? "").replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (whole, name: string) => {
      if (name.toLowerCase() === "logo") return whole;
      const value = variables[name] ?? variables[name.toLowerCase()];
      if (value === undefined || value === null || String(value).trim() === "") {
        missing.push(name);
        return whole;
      }
      return String(value);
    },
  );
  return { rendered, missing: [...new Set(missing)] };
}

async function templateForRule(rule: AutomationRule) {
  let query = svc().from("email_templates").select("*");
  query = rule.template_id
    ? query.eq("id", rule.template_id)
    : query.ilike("name", rule.template_name);
  const { data, error } = await query.limit(1).maybeSingle();
  if (error) throw new Error(`Gagal membaca template otomatisasi: ${error.message}`);
  return data as Record<string, any> | null;
}

async function processAutomationJob(jobId: string): Promise<AutomationJob | null> {
  const { data: claimed, error: claimError } = await svc()
    .from("email_automation_jobs")
    .update({ status: "sending", updated_at: new Date().toISOString() })
    .eq("id", jobId).eq("status", "pending")
    .select("*").maybeSingle();
  if (claimError) throw new Error(`Gagal mengambil antrean otomatisasi: ${claimError.message}`);
  if (!claimed) return null;
  const job = claimed as AutomationJob;
  const finish = async (patch: Record<string, unknown>) => {
    const { data } = await svc().from("email_automation_jobs")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", job.id).select("*").maybeSingle();
    return data as AutomationJob | null;
  };
  try {
    const rule = await loadAutomationRule(job.rule_key);
    if (!rule) return await finish({ status: "failed", last_error: "Aturan tidak ditemukan." });
    if (!rule.available) {
      return await finish({
        status: "skipped",
        last_error: rule.unavailable_reason || "Aturan belum tersedia.",
      });
    }
    if (!rule.enabled || !rule.approved_at) {
      return await finish({
        status: "skipped",
        last_error: "Aturan belum disetujui/diaktifkan Rio.",
      });
    }
    const template = await templateForRule(rule);
    if (!template) {
      return await finish({
        status: "failed",
        attempts: Number(job.attempts || 0) + 1,
        last_error: `Template "${rule.template_name}" tidak ditemukan. Pasang template bawaan dulu.`,
      });
    }
    const variables = {
      ...(job.variables ?? {}),
      nama: job.recipient_name || job.variables?.nama || "Bapak/Ibu",
    };
    const subject = renderAutomationText(template.subject, variables);
    const text = renderAutomationText(template.body_text, variables);
    const html = template.body_html
      ? renderAutomationText(template.body_html, variables)
      : null;
    const missing = [...new Set([
      ...subject.missing,
      ...text.missing,
      ...(html?.missing ?? []),
    ])];
    if (missing.length) {
      return await finish({
        status: "failed",
        attempts: Number(job.attempts || 0) + 1,
        last_error: `Variabel template belum lengkap: ${missing.join(", ")}.`,
      });
    }
    const result = await deliverMail({
      account: rule.sender,
      to: [job.recipient],
      subject: subject.rendered,
      text: text.rendered,
      html: html?.rendered ?? null,
      sentBy: `otomatisasi:${rule.key}`,
    });
    await svc().from("email_automation_rules")
      .update({ last_run_at: new Date().toISOString() })
      .eq("key", rule.key);
    return await finish({
      status: result.ok ? "sent" : "failed",
      attempts: Number(job.attempts || 0) + 1,
      last_error: result.ok ? null : result.message,
      sent_at: result.ok ? new Date().toISOString() : null,
    });
  } catch (e) {
    return await finish({
      status: "failed",
      attempts: Number(job.attempts || 0) + 1,
      last_error: e instanceof Error ? e.message.slice(0, 500) : "Gagal mengirim email otomatis.",
    });
  }
}

async function processDueAutomationJobs(limit = 20) {
  const { data, error } = await svc().from("email_automation_jobs")
    .select("id").eq("status", "pending")
    .lte("scheduled_for", new Date().toISOString())
    .order("scheduled_for", { ascending: true }).limit(limit);
  if (error) throw new Error(`Gagal membaca antrean otomatisasi: ${error.message}`);
  const results = [];
  for (const row of data ?? []) {
    const job = await processAutomationJob(row.id);
    if (job) results.push(publicAutomationJob(job));
  }
  return results;
}

async function actionAutomation(req: Request): Promise<Response> {
  const rules = await loadAutomationRules();
  const { data, error } = await svc().from("email_automation_jobs")
    .select("*").order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`Gagal membaca riwayat otomatisasi: ${error.message}`);
  return json(req, {
    rules: rules.map(publicAutomationRule),
    jobs: (data ?? []).map((r) => publicAutomationJob(r)),
  });
}

async function actionAutomationSave(
  req: Request,
  payload: Record<string, unknown>,
  adminEmail: string,
): Promise<Response> {
  const key = cleanHeaderText(payload.key, 80);
  const rule = await loadAutomationRule(key);
  if (!rule) return json(req, { error: "Aturan otomatisasi tidak dikenal." }, 404);
  const sender = validAccount(payload.sender ?? rule.sender);
  if (!sender) return json(req, { error: "Pengirim tidak dikenal." }, 400);
  const delayRaw = Number(payload.delayMinutes ?? rule.delay_minutes);
  if (!Number.isInteger(delayRaw) || delayRaw < 0 || delayRaw > 43200) {
    return json(req, { error: "Jeda waktu tidak valid." }, 400);
  }
  const templateId = typeof payload.templateId === "string" && payload.templateId
    ? payload.templateId
    : rule.template_id;
  if (templateId && !/^[0-9a-f-]{36}$/i.test(templateId)) {
    return json(req, { error: "Template tidak dikenal." }, 400);
  }
  let templateName = rule.template_name;
  if (templateId) {
    const { data: template } = await svc().from("email_templates")
      .select("id,name").eq("id", templateId).maybeSingle();
    if (!template) return json(req, { error: "Template tidak ditemukan." }, 404);
    templateName = template.name;
  }
  const enabled = payload.enabled === true;
  if (enabled && !rule.available) {
    return json(req, {
      error: rule.unavailable_reason || "Aturan ini belum bisa diaktifkan.",
    }, 400);
  }
  if (enabled && !rule.approved_at && payload.approve !== true) {
    return json(req, {
      error: "Setujui aturan ini dulu sebelum mengaktifkannya.",
    }, 400);
  }
  const update: Record<string, unknown> = {
    template_id: templateId,
    template_name: templateName,
    sender,
    delay_minutes: delayRaw,
    enabled,
    updated_at: new Date().toISOString(),
    updated_by: adminEmail,
  };
  if (enabled && payload.approve === true) {
    update.approved_at = new Date().toISOString();
    update.approved_by = adminEmail;
  }
  const { data, error } = await svc().from("email_automation_rules")
    .update(update).eq("key", key).select("*").single();
  if (error) throw new Error(`Gagal menyimpan otomatisasi: ${error.message}`);
  return json(req, { rule: publicAutomationRule(data) });
}

async function actionAutomationTest(
  req: Request,
  payload: Record<string, unknown>,
  adminEmail: string,
): Promise<Response> {
  const key = cleanHeaderText(payload.key, 80);
  const rule = await loadAutomationRule(key);
  if (!rule) return json(req, { error: "Aturan otomatisasi tidak dikenal." }, 404);
  if (!rule.available) {
    return json(req, { error: rule.unavailable_reason || "Aturan belum tersedia." }, 400);
  }
  const recipients = parseAddressList(payload.recipient);
  if (!recipients || recipients.length !== 1) {
    return json(req, { error: "Alamat email tes tidak valid." }, 400);
  }
  const recipientName = cleanHeaderText(payload.recipientName, 120) || "Rio";
  const variables: Record<string, string> = {
    nama: recipientName,
    brand: "Brand Tes",
    tanggal_meeting: new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta" }),
    waktu_meeting: "10.00",
    media_meeting: "Google Meet",
    agenda_meeting: "Tes otomatisasi email CreatorOS",
    tautan_meeting: "https://creatoros.biz.id/dashboard/email",
    nomor_invoice: "TES-001",
    layanan: "CreatorOS",
    periode: "tes",
    total_tagihan: "Rp0",
    jatuh_tempo: new Date().toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta" }),
    tautan_invoice: "https://creatoros.biz.id/dashboard/email",
  };
  // Tes eksplisit admin: aktifkan sesaat hanya untuk job tes ini bila
  // aturan belum aktif, lalu kembalikan statusnya. Persetujuan aturan
  // tetap keputusan Rio di tombol Setujui & aktifkan.
  const wasEnabled = Boolean(rule.enabled && rule.approved_at);
  if (!wasEnabled) {
    await svc().from("email_automation_rules").update({
      enabled: true,
      approved_at: new Date().toISOString(),
      approved_by: `tes:${adminEmail}`,
    }).eq("key", key);
  }
  try {
    const queued = await queueAutomationJob({
      ruleKey: key,
      recipient: recipients[0],
      recipientName,
      variables,
      sourceType: "test",
      scheduledFor: new Date(),
    });
    if (!queued) return json(req, { error: "Job tes tidak terantre." }, 500);
    const job = await processAutomationJob(queued.id);
    return json(req, {
      ok: job?.status === "sent",
      job: job ? publicAutomationJob(job) : null,
      message: job?.status === "sent"
        ? `Email tes ${rule.name} terkirim ke ${recipients[0]}.`
        : job?.last_error || "Email tes gagal terkirim.",
    });
  } finally {
    if (!wasEnabled) {
      await svc().from("email_automation_rules").update({
        enabled: false,
        approved_at: null,
        approved_by: null,
      }).eq("key", key);
    }
  }
}

async function actionAutomationSchedule(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const key = cleanHeaderText(payload.key, 80);
  if (key !== "meeting_reminder" && key !== "payment_reminder") {
    return json(req, { error: "Jadwal manual hanya untuk meeting dan pembayaran." }, 400);
  }
  const rule = await loadAutomationRule(key);
  if (!rule) return json(req, { error: "Aturan tidak dikenal." }, 404);
  if (!rule.enabled || !rule.approved_at) {
    return json(req, {
      error: "Setujui dan aktifkan aturan ini dulu sebelum menjadwalkan pengingat.",
    }, 400);
  }
  const recipients = parseAddressList(payload.recipient);
  if (!recipients || recipients.length !== 1) {
    return json(req, { error: "Alamat penerima tidak valid." }, 400);
  }
  const eventAt = new Date(String(payload.eventAt ?? ""));
  if (Number.isNaN(eventAt.getTime()) || eventAt.getTime() <= Date.now()) {
    return json(req, { error: "Tanggal/jam acara atau jatuh tempo harus di masa depan." }, 400);
  }
  const recipientName = cleanHeaderText(payload.recipientName, 120) || "Bapak/Ibu";
  const rawVariables = (payload.variables ?? {}) as Record<string, unknown>;
  const variables: Record<string, string> = { nama: recipientName };
  for (const [name, value] of Object.entries(rawVariables)) {
    if (/^[a-zA-Z0-9_]+$/.test(name)) {
      variables[name] = cleanHeaderText(value, 500);
    }
  }
  const scheduledFor = new Date(
    eventAt.getTime() - Number(rule.delay_minutes || 0) * 60_000,
  );
  const queued = await queueAutomationJob({
    ruleKey: key,
    recipient: recipients[0],
    recipientName,
    variables,
    sourceType: key === "meeting_reminder" ? "meeting_schedule" : "invoice_schedule",
    scheduledFor: scheduledFor.getTime() < Date.now() ? new Date() : scheduledFor,
  });
  return json(req, {
    ok: Boolean(queued),
    job: queued ? publicAutomationJob(queued) : null,
    message: queued
      ? `Pengingat terantre untuk ${queued.scheduled_for}.`
      : "Pengingat yang sama sudah terantre.",
  });
}

function isServiceRequest(req: Request): boolean {
  const h = req.headers.get("Authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const secretKey = Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  if (
    timingSafeEqual(token, serviceKey) ||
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

async function actionAutomationRun(req: Request): Promise<Response> {
  if (!isServiceRequest(req)) {
    return json(req, { error: "Menjalankan antrean otomatisasi hanya untuk server." }, 403);
  }
  const jobs = await processDueAutomationJobs(20);
  return json(req, {
    ok: true,
    processed: jobs.length,
    sent: jobs.filter((j) => j.status === "sent").length,
    failed: jobs.filter((j) => j.status === "failed").length,
    skipped: jobs.filter((j) => j.status === "skipped").length,
    jobs,
  });
}

function publicTemplate(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    subject: row.subject,
    bodyHtml: row.body_html,
    bodyText: row.body_text,
    updatedAt: row.updated_at,
  };
}

async function actionTemplates(req: Request): Promise<Response> {
  const { data, error } = await svc().from("email_templates")
    .select("*").order("updated_at", { ascending: false }).limit(100);
  if (error) throw new Error(`Gagal membaca template: ${error.message}`);
  return json(req, {
    templates: (data ?? []).map((r) => publicTemplate(r)),
  });
}

async function actionTemplateSave(
  req: Request,
  payload: Record<string, unknown>,
  adminEmail: string,
): Promise<Response> {
  const name = cleanHeaderText(payload.name, 120);
  const subject = cleanHeaderText(payload.subject, 300);
  const bodyHtml = String(payload.bodyHtml ?? "").slice(0, 200_000);
  const bodyText = String(payload.bodyText ?? "").slice(0, 100_000);
  if (!name) return json(req, { error: "Nama template wajib diisi." }, 400);
  const id = typeof payload.id === "string" && payload.id ? payload.id : null;
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) {
    return json(req, { error: "Template tidak dikenal." }, 400);
  }
  const values = {
    name,
    subject,
    body_html: bodyHtml,
    body_text: bodyText,
    updated_at: new Date().toISOString(),
    updated_by: adminEmail,
  };
  const query = id
    ? svc().from("email_templates").update(values).eq("id", id)
    : svc().from("email_templates").insert(values);
  const { data, error } = await query.select("*").single();
  if (error) throw new Error(`Gagal menyimpan template: ${error.message}`);
  return json(req, { template: publicTemplate(data) });
}

async function actionTemplateDelete(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const id = String(payload.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return json(req, { error: "Template tidak dikenal." }, 400);
  }
  const { error } = await svc().from("email_templates")
    .delete().eq("id", id);
  if (error) throw new Error(`Gagal menghapus template: ${error.message}`);
  return json(req, { ok: true });
}

async function actionSaveAccount(
  req: Request,
  payload: Record<string, unknown>,
  adminEmail: string,
): Promise<Response> {
  const address = validAccount(payload.address);
  if (!address) return json(req, { error: "Akun email tidak dikenal." }, 400);
  const displayName = cleanHeaderText(payload.displayName, 80)
    .replace(/["<>]/g, "") || DEFAULT_DISPLAY_NAMES[address];
  const replyTo = String(payload.replyTo ?? "").trim().toLowerCase();
  if (replyTo && !EMAIL_RE.test(replyTo)) {
    return json(req, { error: "Alamat Reply-To tidak valid." }, 400);
  }
  const signature = String(payload.signature ?? "").slice(0, 2000);
  const update: Record<string, unknown> = {
    display_name: displayName,
    reply_to: replyTo || null,
    signature: signature || null,
    updated_at: new Date().toISOString(),
    updated_by: adminEmail,
  };
  const password = typeof payload.password === "string"
    ? payload.password
    : "";
  if (password) {
    if (password.length > 200) {
      return json(req, { error: "Kata sandi terlalu panjang." }, 400);
    }
    const enc = await encryptPassword(password);
    update.password_ciphertext = enc.ciphertext;
    update.password_iv = enc.iv;
  }
  await loadAccount(address); // pastikan baris ada
  const { error } = await svc().from("email_accounts")
    .update(update).eq("address", address);
  if (error) throw new Error(`Gagal menyimpan akun: ${error.message}`);
  return json(req, { accounts: await publicAccounts() });
}

async function actionProvision(
  req: Request,
  payload: Record<string, unknown>,
): Promise<Response> {
  const h = req.headers.get("Authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const secretKey = Deno.env.get("SUPABASE_SECRET_KEY") ?? "";
  // Selain kecocokan persis dengan kunci server, terima JWT service_role:
  // platform sudah memverifikasi tanda tangannya (verify_jwt = true saat
  // deploy), jadi klaim role di payload tidak bisa dipalsukan. Kunci
  // terdaftar di konektor bisa berformat sb_secret_ yang tidak sama
  // persis dengan SUPABASE_SERVICE_ROLE_KEY (JWT lama) di env function.
  let jwtServiceRole = false;
  const parts = token.split(".");
  if (parts.length === 3) {
    try {
      const payloadJson = JSON.parse(
        new TextDecoder().decode(
          b64decode(
            parts[1].replace(/-/g, "+").replace(/_/g, "/") +
              "=".repeat((4 - (parts[1].length % 4)) % 4),
          ),
        ),
      );
      jwtServiceRole = payloadJson?.role === "service_role";
    } catch { /* bukan JWT */ }
  }
  if (
    !timingSafeEqual(token, serviceKey) &&
    !(secretKey && timingSafeEqual(token, secretKey)) &&
    !jwtServiceRole
  ) {
    return json(req, { error: "Provision hanya untuk server." }, 403);
  }
  const accounts = Array.isArray(payload.accounts) ? payload.accounts : [];
  if (accounts.length === 0 || accounts.length > 2) {
    return json(req, { error: "Daftar akun tidak valid." }, 400);
  }
  let provisioned = 0;
  const checks: Record<string, { imap: boolean; smtp: boolean }> = {};
  for (const item of accounts) {
    const rec = (item ?? {}) as Record<string, unknown>;
    const address = validAccount(rec.address);
    const password = typeof rec.password === "string" ? rec.password : "";
    if (!address || !password || password.length > 200) {
      return json(req, { error: "Akun atau kata sandi tidak valid." }, 400);
    }
    const enc = await encryptPassword(password);
    await loadAccount(address); // pastikan baris ada, nama tampilan utuh
    const { error } = await svc().from("email_accounts").update({
      password_ciphertext: enc.ciphertext,
      password_iv: enc.iv,
      updated_at: new Date().toISOString(),
      updated_by: "provision",
    }).eq("address", address);
    if (error) throw new Error(`Gagal provision akun: ${error.message}`);
    provisioned++;
    // Buktikan kata sandi yang baru disimpan benar-benar bisa login;
    // hasil hanya boolean, tanpa detail error/kata sandi.
    const [imapRes, smtpRes] = await Promise.allSettled([
      withImap(address, password, async () => {}),
      (async () => {
        const s = await smtpConnectAuth(address, password);
        await smtpQuit(s);
      })(),
    ]);
    checks[address] = {
      imap: imapRes.status === "fulfilled",
      smtp: smtpRes.status === "fulfilled",
    };
  }
  return json(req, { ok: true, provisioned, checks });
}

// --- Handler ------------------------------------------------------------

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
    if (action === "provision") {
      return await actionProvision(req, payload);
    }
    if (action === "automationRun") {
      return await actionAutomationRun(req);
    }
    const admin = await requireAdmin(req);
    if ("error" in admin) return json(req, { error: admin.error }, admin.status);

    switch (action) {
      case "status":
        return await actionStatus(req);
      case "list":
        return await actionList(req, payload);
      case "read":
        return await actionRead(req, payload);
      case "markRead":
        return await actionMarkRead(req, payload);
      case "attachment":
        return await actionAttachment(req, payload);
      case "send":
        return await actionSend(req, payload, admin.email);
      case "templates":
        return await actionTemplates(req);
      case "templateSave":
        return await actionTemplateSave(req, payload, admin.email);
      case "templateDelete":
        return await actionTemplateDelete(req, payload);
      case "saveAccount":
        return await actionSaveAccount(req, payload, admin.email);
      case "automation":
        return await actionAutomation(req);
      case "automationSave":
        return await actionAutomationSave(req, payload, admin.email);
      case "automationTest":
        return await actionAutomationTest(req, payload, admin.email);
      case "automationSchedule":
        return await actionAutomationSchedule(req, payload);
      default:
        return json(req, { error: "Aksi tidak dikenal." }, 400);
    }
  } catch (e) {
    if (e instanceof ImapError) {
      return json(req, { error: friendlyImapError(e) }, 502);
    }
    const msg = e instanceof Error ? e.message : String(e);
    return json(req, { error: msg.slice(0, 300) }, 500);
  }
});
