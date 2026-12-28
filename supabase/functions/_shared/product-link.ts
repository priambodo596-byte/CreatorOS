// Parser data produk dari link marketplace (preset Iklan Produk).
// Hanya membaca metadata publik halaman (OpenGraph, JSON-LD, teks harga
// yang memang tampil). Harga/klaim tidak pernah dikarang: bila tidak
// ditemukan, field dikosongkan supaya Rio mengisi sendiri.

export interface ProductLinkData {
  name: string;
  pricePromo: string;
  benefits: string[];
  description: string;
  imageUrls: string[];
  sourceUrl: string;
  finalUrl: string;
}

const ALLOWED_HOST_SUFFIXES = [
  "tokopedia.com",
  "tokopedia.link",
  "shopee.co.id",
  "shopee.com",
  "lazada.co.id",
  "blibli.com",
  "bukalapak.com",
  "tiktok.com",
  "tokopedia.net",
];

const ALLOWED_IMAGE_HOST_SUFFIXES = [
  "ibyteimg.com",
  "tokopedia.net",
  "tokopedia.com",
  "susercontent.com",
  "lazcdn.com",
  "blibli.com",
  "bukalapak.com",
  "akamaized.net",
  "cloudfront.net",
  "googleusercontent.com",
];

function hostAllowed(hostname: string, suffixes: string[]): boolean {
  const host = hostname.toLowerCase();
  return suffixes.some((s) => host === s || host.endsWith(`.${s}`));
}

export function validateProductUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Link produk tidak valid. Tempel link produk yang lengkap (https://…).");
  }
  if (url.protocol !== "https:") {
    throw new Error("Link produk harus https.");
  }
  if (!hostAllowed(url.hostname, ALLOWED_HOST_SUFFIXES)) {
    throw new Error(
      "Link dari situs itu belum didukung. Yang didukung: Tokopedia, Shopee, Lazada, Blibli, Bukalapak, TikTok Shop. Isi data produk manual di bawah.",
    );
  }
  return url;
}

export function validateProductImageUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("URL foto produk tidak valid.");
  }
  if (url.protocol !== "https:" || !hostAllowed(url.hostname, ALLOWED_IMAGE_HOST_SUFFIXES)) {
    throw new Error("Foto produk dari host itu tidak didukung.");
  }
  return url;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\\u002F/g, "/")
    .replace(/\\\//g, "/");
}

function clean(text: unknown, max = 300): string {
  if (typeof text !== "string") return "";
  const decoded = decodeEntities(text);
  // Judul Tokopedia/TikTok Shop kadang URL-encoded dengan tanda +.
  const spaced = (decoded.match(/\+/g) ?? []).length >= 3
    ? decoded.replace(/\+/g, " ")
    : decoded;
  return spaced.replace(/\s+/g, " ").trim().slice(0, max);
}

function embeddedDescription(html: string): string {
  const text = decodeEntities(html);
  const candidates: string[] = [];
  const re = /"(?:description|desc|productDescription)"\s*:\s*"((?:[^"\\]|\\.){40,3000})"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    try {
      candidates.push(clean(JSON.parse(`"${m[1]}"`), 1500));
    } catch {
      candidates.push(clean(m[1], 1500));
    }
  }
  return candidates
    .filter((c) => !/on TikTok Shop|Discover great prices|Shop now for exclusive|Follow your favorite accounts|explore new trends/i.test(c))
    .sort((a, b) => b.length - a.length)[0] ?? "";
}

function metaContent(html: string, keys: string[]): string {
  for (const key of keys) {
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']*)["']`, "i"),
      new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${key}["']`, "i"),
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m?.[1]) return clean(m[1], 1000);
    }
  }
  return "";
}

function allMetaImages(html: string): string[] {
  const urls: string[] = [];
  const re = /<meta[^>]+(?:property|name)=["'](?:og:image(?::url)?|twitter:image)["'][^>]+content=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) urls.push(decodeEntities(m[1]));
  return urls;
}

function jsonLdProducts(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed) ? parsed : [parsed, ...(parsed?.["@graph"] ?? [])];
      for (const item of items) {
        if (item && typeof item === "object") out.push(item as Record<string, unknown>);
      }
    } catch {
      // JSON-LD rusak: abaikan, metadata lain tetap dipakai.
    }
  }
  return out;
}

function formatRupiah(value: unknown): string {
  const num = typeof value === "number" ? value : Number(String(value ?? "").replace(/[^\d.]/g, ""));
  if (!Number.isFinite(num) || num <= 0) return "";
  return `Rp${Math.round(num).toLocaleString("id-ID")}`;
}

function findPrice(html: string, products: Record<string, unknown>[]): string {
  for (const p of products) {
    const offers = p.offers as Record<string, unknown> | Record<string, unknown>[] | undefined;
    const offer = Array.isArray(offers) ? offers[0] : offers;
    const formatted = formatRupiah(offer?.price ?? offer?.lowPrice);
    if (formatted) return formatted;
  }
  const metaPrice = metaContent(html, ["product:price:amount", "og:price:amount"]);
  if (metaPrice) return formatRupiah(metaPrice) || clean(metaPrice, 60);
  // Harga yang memang tampil di halaman/JSON tertanam, mis. "Rp138.990"
  // atau "priceText":"Rp138.990". Ambil kemunculan pertama yang wajar.
  const text = decodeEntities(html);
  const labelled = text.match(/"(?:priceText|price_text|formattedPrice)"\s*:\s*"(Rp\s?[\d.]+)"/i);
  if (labelled) return labelled[1].replace(/\s/g, "");
  const plain = text.match(/Rp\s?\d{1,3}(?:\.\d{3})+(?!\d)/);
  if (plain) return plain[0].replace(/\s/g, "");
  return "";
}

function benefitsFromDescription(description: string): string[] {
  if (!description) return [];
  const parts = description
    .split(/(?:\n|•|·|;|\.\s+)/)
    .map((s) => clean(s, 140))
    .filter((s) => s.length >= 12 && s.length <= 140)
    .filter((s) => !/^(fitur utama|spesifikasi|kesimpulan|series|jenis|penggunaan)\b/i.test(s))
    .filter((s) => !/on TikTok Shop|Discover great prices|Shop now for exclusive|free shipping on eligible|Follow your favorite accounts|explore new trends/i.test(s));
  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.some((u) => u.toLowerCase() === part.toLowerCase())) unique.push(part);
    if (unique.length >= 5) break;
  }
  return unique;
}

function benefitsFromName(name: string): string[] {
  const lower = name.toLowerCase();
  const points: string[] = [];
  if (lower.includes("ringan")) points.push("Ringan dipakai berlari");
  if (lower.includes("tpu")) points.push("Plat TPU");
  if (lower.includes("running") || lower.includes("lari")) points.push("Untuk lari dan aktivitas outdoor");
  if (lower.includes("empuk")) points.push("Sol empuk");
  if (lower.includes("mesh")) points.push("Upper mesh");
  return points.slice(0, 5);
}

export function parseProductHtml(html: string, sourceUrl: string, finalUrl: string): ProductLinkData {
  const products = jsonLdProducts(html);
  const product = products.find((p) => String(p["@type"] ?? "").toLowerCase().includes("product")) ?? products[0];
  const titleTag = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "", 300)
    .replace(/\s*[-|]\s*(Shop\s*\|\s*)?(Tokopedia|Shopee|Lazada|Blibli|Bukalapak).*$/i, "")
    .replace(/\+/g, " ")
    .trim();
  const name = clean(product?.name, 200) || metaContent(html, ["og:title", "twitter:title"]) || titleTag;
  const metaDescription = metaContent(html, ["og:description", "twitter:description", "description"]);
  const description =
    clean(product?.description, 1500) ||
    embeddedDescription(html) ||
    (/on TikTok Shop|Discover great prices|Follow your favorite accounts/i.test(metaDescription) ? "" : metaDescription);
  const images = new Set<string>();
  const productImages = product?.image;
  for (const img of Array.isArray(productImages) ? productImages : [productImages]) {
    if (typeof img === "string") images.add(decodeEntities(img));
    else if (img && typeof img === "object" && typeof (img as Record<string, unknown>).url === "string") {
      images.add(decodeEntities(String((img as Record<string, unknown>).url)));
    }
  }
  for (const img of allMetaImages(html)) images.add(img);
  // Foto produk lain yang tertanam di halaman marketplace (CDN resmi).
  const embedded = decodeEntities(html).match(
    /https:\/\/[a-z0-9.-]*(?:ibyteimg\.com|tokopedia\.net|susercontent\.com|lazcdn\.com)[^"'\\\s<>]+?\.(?:jpg|jpeg|png|webp)(?:\?[^"'\\\s<>]*)?/gi,
  ) ?? [];
  for (const img of embedded) images.add(img);

  const seenImageKeys = new Set<string>();
  const imageUrls = [...images]
    .filter((u) => {
      const key = u.split("/").pop()?.split("~")[0] ?? u;
      if (seenImageKeys.has(key)) return false;
      seenImageKeys.add(key);
      return true;
    })
    .filter((u) => {
      try {
        validateProductImageUrl(u);
        return true;
      } catch {
        return false;
      }
    })
    .slice(0, 6);

  const benefits = benefitsFromDescription(description);
  return {
    name,
    pricePromo: findPrice(html, products),
    // Bila deskripsi asli tidak tampil di halaman publik, poin awal
    // diturunkan hanya dari kata di nama produk (Rio tetap mengeditnya),
    // bukan klaim baru.
    benefits: benefits.length ? benefits : benefitsFromName(name),
    description,
    imageUrls,
    sourceUrl,
    finalUrl,
  };
}
