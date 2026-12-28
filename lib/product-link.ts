import { supabase } from './supabase-client';

export interface ProductLinkData {
  name: string;
  pricePromo: string;
  benefits: string[];
  description: string;
  imageUrls: string[];
  sourceUrl: string;
  finalUrl: string;
}

export interface ImportedProductImage {
  url: string;
  path: string;
  name: string;
  size: number;
}

async function invokeProductLink<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('product-link', { body });
  if (error) {
    // Pesan error Edge Function ada di body respons; tampilkan apa adanya
    // supaya Rio tahu sebabnya, bukan "non-2xx" generik.
    const context = (error as { context?: Response }).context;
    if (context) {
      const payload = await context.json().catch(() => null);
      if (payload?.error) throw new Error(String(payload.error));
    }
    throw new Error(error.message || 'Gagal mengambil data produk dari link.');
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

/** Ambil nama/harga/keunggulan/foto dari link produk marketplace. */
export async function fetchProductFromLink(url: string): Promise<ProductLinkData> {
  const data = await invokeProductLink<{ product: ProductLinkData }>({
    action: 'fetch',
    url: url.trim(),
  });
  return data.product;
}

/** Simpan foto produk dari link ke Asset Library user (bucket sendiri). */
export async function importProductImages(
  imageUrls: string[],
): Promise<ImportedProductImage[]> {
  const data = await invokeProductLink<{ imported: ImportedProductImage[] }>({
    action: 'import-images',
    imageUrls: imageUrls.slice(0, 6),
  });
  return data.imported;
}
