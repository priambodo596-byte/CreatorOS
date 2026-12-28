/**
 * Uji ambil data produk dari link marketplace: parser metadata publik,
 * allowlist host, dan harga tidak dikarang bila tidak tampil.
 * Jalankan: node scripts/test-product-link.mjs
 */
import assert from 'node:assert';
import {
  parseProductHtml,
  validateProductUrl,
  validateProductImageUrl,
} from '../supabase/functions/_shared/product-link.ts';

assert.equal(
  validateProductUrl('https://vt.tokopedia.com/t/ZS9mjvEMAWxwx-QZB7N/').hostname,
  'vt.tokopedia.com',
);
assert.throws(() => validateProductUrl('https://example.com/produk'), /belum didukung/);
assert.throws(() => validateProductUrl('http://tokopedia.com/x'), /harus https/);
assert.throws(() => validateProductImageUrl('https://127.0.0.1/x.jpg'), /tidak didukung/);

const html = `<html><head>
<title>Sepatu Saganext Phoenix Running - Shop | Tokopedia</title>
<meta property="og:title" content="Sepatu Saganext Phoenix Running Ringan TPU Plat Series Lari Outdoor">
<meta property="og:description" content="Desain sporty meningkatkan kenyamanan saat berlari. Kenyamanan maksimal untuk berbagai jarak lari. Cocok untuk pemula dan penggemar lari.">
<meta property="og:image" content="https://p16-oec-sg.ibyteimg.com/tos-alisg-i-aphluv4xwc-sg/abc~tplv-aphluv4xwc-resize-webp:800:1000.webp?dr=1">
<script type="application/ld+json">{"@type":"Product","name":"Sepatu Saganext Phoenix","offers":{"price":138990},"image":["https://p16-oec-sg.ibyteimg.com/x/def.webp"]}</script>
</head><body>Harga Rp138.990</body></html>`;

const product = parseProductHtml(html, 'https://vt.tokopedia.com/t/x/', 'https://www.tokopedia.com/p');
assert.equal(product.name, 'Sepatu Saganext Phoenix');
assert.equal(product.pricePromo, 'Rp138.990');
assert.ok(product.benefits.length >= 2);
assert.equal(product.imageUrls.length, 2);

const noPrice = parseProductHtml(
  '<title>Produk Tanpa Harga - Tokopedia</title><meta property="og:description" content="Deskripsi produk yang cukup panjang untuk keunggulan.">',
  'https://vt.tokopedia.com/t/y/',
  'https://www.tokopedia.com/q',
);
assert.equal(noPrice.pricePromo, '', 'harga tidak tampil harus kosong, bukan karangan');

console.log('test-product-link: OK');
