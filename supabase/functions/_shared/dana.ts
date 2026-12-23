// DANA Enterprise (Payment Gateway / Gapura, SNAP API).
// Dokumentasi resmi: dashboard.dana.id/api-docs-v2
// - Create Order hosted checkout:
//   POST /payment-gateway/v1.0/debit/payment-host-to-host.htm
//   scenario REDIRECT -> webRedirectUrl (QRIS/VA: paymentCode).
// - Finish Notify: POST /v1.0/debit/notify,
//   latestTransactionStatus "00" = lunas, "05" = kedaluwarsa/batal.
// - Tanda tangan asimetris X-SIGNATURE: SHA256withRSA (PKCS#1 v1.5)
//   atas "POST:<relativePath>:<sha256hex(minify(body))>:<X-TIMESTAMP>",
//   base64. Request ditandatangani private key merchant (PKCS#8,
//   pasangan public key-nya diunggah ke Merchant Portal DANA);
//   webhook diverifikasi dengan public key DANA.
// - Base URL: sandbox https://api.sandbox.dana.id,
//   produksi https://api.saas.dana.id.

export const DANA_CREATE_ORDER_PATH =
  "/payment-gateway/v1.0/debit/payment-host-to-host.htm";
export const DANA_NOTIFY_PATH = "/v1.0/debit/notify";
export const DANA_CHANNEL_ID = "95221";

export function danaBaseUrl(isProduction: boolean): string {
  return isProduction ? "https://api.saas.dana.id" : "https://api.sandbox.dana.id";
}

/** Timestamp GMT+7 format SNAP: YYYY-MM-DDTHH:mm:ss+07:00. */
export function danaTimestamp(date: Date = new Date()): string {
  const jkt = new Date(date.getTime() + 7 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${jkt.getUTCFullYear()}-${p(jkt.getUTCMonth() + 1)}-${p(jkt.getUTCDate())}` +
    `T${p(jkt.getUTCHours())}:${p(jkt.getUTCMinutes())}:${p(jkt.getUTCSeconds())}+07:00`
  );
}

function b64encode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function pemToDer(pem: string): { label: string; der: Uint8Array } {
  const text = String(pem ?? "").trim();
  const match = text.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  const label = match ? match[1].trim() : "";
  const b64 = (match ? match[2] : text).replace(/[^A-Za-z0-9+/=]/g, "");
  if (!b64) throw new Error("Format kunci tidak dikenal.");
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    throw new Error("Format kunci tidak dikenal (bukan PEM/base64 yang valid).");
  }
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  return { label, der };
}

// Pembungkus DER minimal untuk mengubah kunci PKCS#1 menjadi
// PKCS#8 (private) / SPKI (public) yang bisa diimpor WebCrypto.
function derLength(len: number): number[] {
  if (len < 128) return [len];
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return [0x80 | bytes.length, ...bytes];
}
function derWrap(tag: number, content: Uint8Array): Uint8Array {
  return new Uint8Array([tag, ...derLength(content.length), ...content]);
}
const RSA_ALG_ID = new Uint8Array([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01,
  0x01, 0x05, 0x00,
]);
function pkcs1PrivateToPkcs8(der: Uint8Array): Uint8Array {
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const octet = derWrap(0x04, der);
  const body = new Uint8Array([...version, ...RSA_ALG_ID, ...octet]);
  return derWrap(0x30, body);
}
function pkcs1PublicToSpki(der: Uint8Array): Uint8Array {
  const bitString = derWrap(0x03, new Uint8Array([0x00, ...der]));
  const body = new Uint8Array([...RSA_ALG_ID, ...bitString]);
  return derWrap(0x30, body);
}

export async function importDanaPrivateKey(pem: string): Promise<CryptoKey> {
  const { label, der } = pemToDer(pem);
  const pkcs8 = label === "RSA PRIVATE KEY" ? pkcs1PrivateToPkcs8(der) : der;
  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      pkcs8 as BufferSource,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
  } catch {
    throw new Error(
      "Private key DANA tidak valid. Tempel private key RSA 2048 format PEM PKCS#8 dari Merchant Portal/sandbox DANA.",
    );
  }
}

export async function importDanaPublicKey(pem: string): Promise<CryptoKey> {
  const { label, der } = pemToDer(pem);
  const spki = label === "RSA PUBLIC KEY" ? pkcs1PublicToSpki(der) : der;
  try {
    return await crypto.subtle.importKey(
      "spki",
      spki as BufferSource,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
  } catch {
    throw new Error(
      "Public key DANA tidak valid. Tempel public key DANA format PEM dari Merchant Portal/sandbox DANA.",
    );
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function danaStringToSign(
  method: string,
  relativePath: string,
  minifiedBody: string,
  timestamp: string,
): Promise<string> {
  return `${method.toUpperCase()}:${relativePath}:${await sha256Hex(minifiedBody)}:${timestamp}`;
}

export async function signDanaRequest(
  privateKeyPem: string,
  method: string,
  relativePath: string,
  minifiedBody: string,
  timestamp: string,
): Promise<string> {
  const key = await importDanaPrivateKey(privateKeyPem);
  const stringToSign = await danaStringToSign(method, relativePath, minifiedBody, timestamp);
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(stringToSign),
  );
  return b64encode(new Uint8Array(signature));
}

/**
 * Verifikasi X-SIGNATURE webhook DANA dengan public key DANA.
 * Body mentah dicoba dulu (DANA mengirim JSON minified), lalu
 * bentuk minify ulang, supaya beda spasi tidak menggagalkan.
 */
export async function verifyDanaSignature(
  publicKeyPem: string,
  method: string,
  relativePath: string,
  rawBody: string,
  timestamp: string,
  signatureB64: string,
): Promise<boolean> {
  if (!timestamp || !signatureB64) return false;
  let key: CryptoKey;
  try {
    key = await importDanaPublicKey(publicKeyPem);
  } catch {
    return false;
  }
  let signature: Uint8Array;
  try {
    const bin = atob(signatureB64.trim());
    signature = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) signature[i] = bin.charCodeAt(i);
  } catch {
    return false;
  }
  const candidates = [rawBody];
  try {
    const minified = JSON.stringify(JSON.parse(rawBody));
    if (minified !== rawBody) candidates.push(minified);
  } catch {
    // body bukan JSON: hanya bentuk mentah yang dicoba
  }
  for (const body of candidates) {
    const stringToSign = await danaStringToSign(method, relativePath, body, timestamp);
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      signature as BufferSource,
      new TextEncoder().encode(stringToSign),
    );
    if (ok) return true;
  }
  return false;
}

export interface DanaOrderInput {
  partnerReferenceNo: string;
  merchantId: string;
  subMerchantId?: string;
  externalStoreId?: string;
  amountIdr: number;
  orderTitle: string;
  payReturnUrl: string;
  notificationUrl: string;
  mcc?: string;
  validUpTo: string;
}

export function buildDanaCreateOrderBody(input: DanaOrderInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    partnerReferenceNo: input.partnerReferenceNo,
    merchantId: input.merchantId,
    amount: { value: `${Math.round(input.amountIdr)}.00`, currency: "IDR" },
    validUpTo: input.validUpTo,
    urlParams: [
      { url: input.payReturnUrl, type: "PAY_RETURN", isDeeplink: "Y" },
      { url: input.notificationUrl, type: "NOTIFICATION", isDeeplink: "Y" },
    ],
    additionalInfo: {
      order: { orderTitle: input.orderTitle.slice(0, 128), scenario: "REDIRECT" },
      ...(input.mcc ? { mcc: input.mcc } : {}),
      envInfo: { sourcePlatform: "IPG", terminalType: "SYSTEM" },
    },
  };
  if (input.subMerchantId) body.subMerchantId = input.subMerchantId;
  if (input.externalStoreId) body.externalStoreId = input.externalStoreId;
  return body;
}

export interface DanaCreateOrderResult {
  paymentUrl: string | null;
  paymentCode: string | null;
  referenceNo: string;
}

export async function createDanaOrder(args: {
  isProduction: boolean;
  clientId: string;
  privateKeyPem: string;
  origin: string;
  order: DanaOrderInput;
}): Promise<DanaCreateOrderResult> {
  const body = buildDanaCreateOrderBody(args.order);
  const minified = JSON.stringify(body);
  const timestamp = danaTimestamp();
  const signature = await signDanaRequest(
    args.privateKeyPem,
    "POST",
    DANA_CREATE_ORDER_PATH,
    minified,
    timestamp,
  );
  const externalId = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    String(b % 10),
  ).join("");
  const res = await fetch(`${danaBaseUrl(args.isProduction)}${DANA_CREATE_ORDER_PATH}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-TIMESTAMP": timestamp,
      "X-SIGNATURE": signature,
      "X-PARTNER-ID": args.clientId,
      "X-EXTERNAL-ID": externalId,
      "CHANNEL-ID": DANA_CHANNEL_ID,
      ORIGIN: args.origin,
    },
    body: minified,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const responseCode = String(data.responseCode ?? "");
  if (!res.ok || responseCode !== "2005400") {
    const message = String(data.responseMessage ?? "").trim();
    throw new Error(
      `DANA menolak transaksi (${responseCode || res.status}${message ? `: ${message}` : ""}). ` +
        "Periksa Merchant ID, Client ID, private key, dan mode sandbox/produksi.",
    );
  }
  const additionalInfo = (data.additionalInfo ?? {}) as Record<string, unknown>;
  return {
    paymentUrl: typeof data.webRedirectUrl === "string" ? data.webRedirectUrl : null,
    paymentCode:
      typeof additionalInfo.paymentCode === "string" ? additionalInfo.paymentCode : null,
    referenceNo: String(data.referenceNo ?? ""),
  };
}
