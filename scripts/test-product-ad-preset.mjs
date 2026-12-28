/**
 * Uji preset Iklan Produk: gaya terdaftar, standar/QC, prompt tahap,
 * dan gerbang metadata Approval. Jalankan: node scripts/test-product-ad-preset.mjs
 */
import assert from 'node:assert';
import {
  VIDEO_STYLES, videoStyleById, styleStandard, styleQcStandard,
  renderedVideoMeetsStandard,
} from '../lib/video-standard.mjs';
import { buildStagePrompt } from '../lib/video-pipeline-engine.mjs';

const style = videoStyleById('iklan-produk');
assert.equal(style.id, 'iklan-produk');
assert.equal(style.requiresVideoModel, false, 'iklan bawaan gratis, tanpa model berbayar');
assert.ok(VIDEO_STYLES.some((s) => s.id === 'iklan-produk'));
assert.match(styleStandard('iklan-produk'), /DATA IKLAN PRODUK/);
assert.match(styleStandard('iklan-produk'), /Rp30\.000\/bulan/);
assert.match(styleQcStandard('iklan-produk'), /CTA tidak tampil/);

const notes = [
  'DATA IKLAN PRODUK (dari formulir Rio, jangan diubah):',
  '- Nama produk: Kopi Uji 200g',
  '- Harga/promo: Rp49.000',
  '- Keunggulan: sangrai segar; kemasan rapat',
  '- Target penonton: pekerja',
  '- CTA: Klik link di bio untuk pesan',
].join('\n');
for (const stage of [1, 2, 3, 4, 5, 6, 7]) {
  const prompt = buildStagePrompt(stage, {
    idea: 'Iklan produk: Kopi Uji 200g', notes,
    format: 'Shorts/Reels vertikal 30-60 detik',
    style: 'iklan-produk', platforms: ['facebook'],
  });
  assert.match(prompt, /IKLAN PRODUK/, `tahap ${stage} memuat tugas iklan`);
  assert.match(prompt, /Kopi Uji 200g/, `tahap ${stage} memuat data formulir`);
}
assert.match(buildStagePrompt(3, { idea: 'x', notes, style: 'iklan-produk' }),
  /hook 2-3 detik|Hook|adegan TERAKHIR wajib mengucapkan CTA/);

const goodPhoto = {
  visual_source: 'iklan-produk-gambar-referensi-rio-animasi-2p5d-parallax',
  voice_source: 'edge-tts-presenter-natural-id-ID-ArdiNeural',
  reference_image_count: 1, parallax_layers: 3,
  parallax_amplitudes_px: { latar: 16, subjek: 34, depan: 64 },
  product_ad: { name: 'Kopi Uji 200g', price_promo: 'Rp49.000', cta: 'Klik link di bio',
    price_on_frame: true, cta_on_frame: true, photo_count: 1 },
};
assert.equal(renderedVideoMeetsStandard(goodPhoto, 'iklan-produk'), true);
assert.equal(renderedVideoMeetsStandard(
  { ...goodPhoto, product_ad: { ...goodPhoto.product_ad, price_on_frame: false } },
  'iklan-produk'), false, 'harga tidak tampil harus ditolak');
assert.equal(renderedVideoMeetsStandard(
  { ...goodPhoto, product_ad: { ...goodPhoto.product_ad, cta_on_frame: false } },
  'iklan-produk'), false, 'CTA tidak tampil harus ditolak');
const good2d = {
  visual_source: 'iklan-produk-animasi-vektor-2d-karakter-bergerak-lipsync',
  voice_source: 'edge-tts-per-karakter', reference_image_count: 0,
  product_ad: { name: 'Kopi Uji 200g', price_promo: '', cta: 'Chat WA',
    price_on_frame: false, cta_on_frame: true, photo_count: 0 },
};
assert.equal(renderedVideoMeetsStandard(good2d, 'iklan-produk'), true);
assert.equal(renderedVideoMeetsStandard(
  { ...goodPhoto, voice_source: 'gtts-pitch-per-karakter' },
  'iklan-produk'), false, 'suara pitch kartun harus ditolak');
console.log('test-product-ad-preset: OK');
