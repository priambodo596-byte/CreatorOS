/**
 * Uji TikTok sebagai platform tujuan Video baru/Pipeline:
 * terdaftar sejajar platform lain, prompt tahap 7 meminta caption
 * TikTok siap tempel, dan caption itu bisa diambil utuh untuk
 * draft Pusat Upload.
 * Jalankan: node scripts/test-tiktok-pipeline-platform.mjs
 */
import assert from 'node:assert';
import { PIPELINE_PLATFORMS, buildStagePrompt } from '../lib/video-pipeline-engine.mjs';
import { extractTikTokCaption } from '../lib/tiktok-caption.mjs';

const keys = PIPELINE_PLATFORMS.map((p) => p.key);
assert.deepEqual(keys, ['youtube', 'facebook', 'instagram', 'tiktok']);

const prompt = buildStagePrompt(7, {
  idea: 'Kucing menunggu gajian',
  format: 'Shorts/Reels vertikal 30-60 detik',
  platforms: ['youtube', 'tiktok'],
  previous: [],
});
assert.match(prompt, /Platform tujuan: youtube, tiktok/);
assert.match(prompt, /Caption TikTok siap tempel/);
assert.match(prompt, /draft inbox\/direct post TikTok/);

const tanpaTiktok = buildStagePrompt(7, {
  idea: 'x',
  platforms: ['youtube'],
  previous: [],
});
assert.doesNotMatch(tanpaTiktok, /Caption TikTok siap tempel/);

const hasil = [
  '## Judul',
  'Kucing Menunggu Gajian',
  '',
  '## Caption TikTok siap tempel',
  'Gajian masih lama, kucingnya sudah pasrah 😴 #CatMemes #FYP',
  'Dibuat dengan bantuan AI.',
  '',
  '## Hashtag',
  '#kucing',
].join('\n');
assert.equal(
  extractTikTokCaption(hasil),
  'Gajian masih lama, kucingnya sudah pasrah 😴 #CatMemes #FYP\nDibuat dengan bantuan AI.',
);
assert.equal(extractTikTokCaption('tidak ada bagian tiktok'), null);
assert.equal(extractTikTokCaption(null), null);

console.log('test-tiktok-pipeline-platform: lulus');
