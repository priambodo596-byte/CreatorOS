/**
 * Uji jembatan rekomendasi -> Video baru: tombol terpasang di Riset,
 * hasil ide/hook, Approval agen, dan kartu Analitik; satu ketuk
 * membuat pipeline (idempotent lewat penanda sumber), Edit dulu
 * membuka Video baru terisi.
 * Jalankan: node scripts/test-recommendation-to-video.mjs
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const lib = read('lib/recommendation-video.ts');
assert.match(lib, /REKOMENDASI-SUMBER: /);
assert.match(lib, /alreadyExisted: true/);
assert.match(lib, /createPipeline\(/);
assert.match(lib, /jangan menyalin konten\/judul pihak ketiga persis/);

const button = read('components/dashboard/recommendation-to-video.tsx');
assert.match(button, /Buat video dari rekomendasi ini/);
assert.match(button, /Edit dulu/);
assert.match(button, /Sudah jadi video/);
assert.match(button, /recommendationPrefill\(input\)/);

for (const file of [
  'components/research/research-actions.tsx',
  'components/ai-studio/job-queue.tsx',
  'app/dashboard/approval/page.tsx',
  'components/analytics/agent-monitoring-card.tsx',
]) {
  assert.match(read(file), /<RecommendationToVideo/, `${file} belum ada tombol rekomendasi`);
}

const dialog = read('components/dashboard/new-video-idea-dialog.tsx');
assert.match(dialog, /initial\?: \{ idea: string; notes: string/);
assert.match(dialog, /useState\(initial\?\.idea \?\? ""\)/);

console.log('test-recommendation-to-video: OK');
