import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

import { getCorsHeaders } from "../_shared/cors.ts";
import {
  parseProductHtml,
  validateProductImageUrl,
  validateProductUrl,
} from "../_shared/product-link.ts";

// Ambil data produk dari link marketplace untuk preset Iklan Produk.
// - action "fetch": baca metadata publik halaman produk (nama, harga
//   bila tampil, deskripsi/keunggulan, foto). Tidak mengarang harga.
// - action "import-images": unduh foto produk pilihan user dan simpan
//   ke bucket creatoros-assets milik user itu, supaya visual iklan
//   tidak bergantung URL CDN marketplace yang bisa kedaluwarsa.
// Host dibatasi allowlist marketplace + CDN gambarnya (anti-SSRF),
// redirect diikuti manual dan divalidasi tiap lompatan.

const UA =
  "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36 CreatorOS/1.0";

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

async function fetchFollowingRedirects(
  start: URL,
  validate: (raw: string) => URL,
  maxBytes: number,
): Promise<{ response: Response; finalUrl: string }> {
  let current = start;
  for (let hop = 0; hop <= 5; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    try {
      response = await fetch(current.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,image/*" },
      });
    } finally {
      clearTimeout(timer);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Link produk mengalihkan tanpa tujuan.");
      current = validate(new URL(location, current).toString());
      continue;
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > maxBytes) throw new Error("Halaman/foto produk terlalu besar.");
    return { response, finalUrl: current.toString() };
  }
  throw new Error("Link produk terlalu banyak mengalihkan.");
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Halaman/foto produk terlalu besar.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: getCorsHeaders(req) });
  }
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      },
    );
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length).trim()
      : "";
    const { data: { user } } = token
      ? await supabase.auth.getUser(token)
      : { data: { user: null } };
    if (!user) return json(req, 401, { error: "Kamu harus login dulu." });

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "fetch");

    if (action === "fetch") {
      const url = validateProductUrl(String(body.url ?? ""));
      const { response, finalUrl } = await fetchFollowingRedirects(
        url,
        validateProductUrl,
        3_000_000,
      );
      if (!response.ok) {
        return json(req, 502, {
          error: `Halaman produk tidak bisa dibaca (HTTP ${response.status}). Mungkin link butuh login aplikasi; isi data produk manual di bawah.`,
        });
      }
      const html = new TextDecoder().decode(await readCapped(response, 3_000_000));
      const product = parseProductHtml(html, url.toString(), finalUrl);
      if (!product.name && !product.imageUrls.length) {
        return json(req, 502, {
          error:
            "Data produk tidak ditemukan di link itu (halaman mungkin terblokir/login). Isi data produk manual di bawah.",
        });
      }
      return json(req, 200, { product });
    }

    if (action === "import-images") {
      const rawUrls = Array.isArray(body.imageUrls) ? body.imageUrls.slice(0, 6) : [];
      if (!rawUrls.length) return json(req, 400, { error: "Tidak ada foto produk untuk diimpor." });
      const imported: { url: string; path: string; name: string; size: number }[] = [];
      for (const [index, raw] of rawUrls.entries()) {
        const url = validateProductImageUrl(String(raw));
        const { response } = await fetchFollowingRedirects(
          url,
          validateProductImageUrl,
          8_000_000,
        );
        if (!response.ok) continue;
        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.startsWith("image/")) continue;
        const bytes = await readCapped(response, 8_000_000);
        const ext = contentType.includes("png")
          ? "png"
          : contentType.includes("webp")
            ? "webp"
            : "jpg";
        const name = `foto-produk-link-${Date.now()}-${index + 1}.${ext}`;
        const path = `${user.id}/reference-images/${name}`;
        const { error } = await supabase.storage
          .from("creatoros-assets")
          .upload(path, bytes, { contentType, upsert: false });
        if (error) continue;
        const { data } = supabase.storage.from("creatoros-assets").getPublicUrl(path);
        imported.push({ url: data.publicUrl, path, name, size: bytes.byteLength });
      }
      if (!imported.length) {
        return json(req, 502, {
          error: "Foto produk dari link gagal diimpor. Unggah foto produk manual, atau lanjut tanpa foto.",
        });
      }
      return json(req, 200, { imported });
    }

    return json(req, 400, { error: "Aksi tidak dikenal." });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Gagal mengambil data produk.";
    return json(req, 400, { error: message });
  }
});
