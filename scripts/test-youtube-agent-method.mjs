/**
 * Uji metode youtube-agent di agent CreatorOS (31 Des 2026).
 * Jalankan: node scripts/test-youtube-agent-method.mjs
 */
import assert from 'node:assert';
import { buildAgentAi } from '../lib/automation-engine.mjs';
import { buildStagePrompt } from '../lib/video-pipeline-engine.mjs';
import { AGENT_PRESETS } from '../lib/agent-presets-data.mjs';

// Preset baru: hanya Analitik/Riset Tren/Script & Hook yang memuat metode.
for (const preset of AGENT_PRESETS) {
  const expected = ['analitik-channel', 'riset-tren', 'script-hook'].includes(preset.preset_key);
  assert.equal(
    preset.prompt.includes('METODE YOUTUBE-AGENT'),
    expected,
    `preset ${preset.preset_key}`,
  );
}

// Agent lama di database (prompt tanpa metode) tetap tersuntik saat run.
for (const [presetKey, type] of [
  ['analitik-channel', 'analytics_analysis'],
  ['riset-tren', 'research'],
  ['script-hook', 'script_generation'],
]) {
  const built = buildAgentAi({
    name: 'Agent lama',
    type,
    description: '',
    config: { preset_key: presetKey, approval: true, prompt: 'Tugas lama tanpa metode.' },
  });
  assert.equal(built.ok, true, presetKey);
  assert.ok(built.prompt.includes('METODE YOUTUBE-AGENT'), `run ${presetKey} tersuntik`);
  assert.equal(built.prompt.split('METODE YOUTUBE-AGENT').length - 1, 1, `run ${presetKey} tidak dobel`);
}

// Agent di luar cakupan tidak disuntik.
const cerita = buildAgentAi({
  name: 'Agen Cerita Chat',
  type: 'script_generation',
  description: '',
  config: { preset_key: 'cerita-chat', approval: true, prompt: 'Tulis cerita.' },
});
assert.ok(!cerita.prompt.includes('METODE YOUTUBE-AGENT'), 'cerita-chat tidak disuntik');

// Pipeline: tahap 1,2,3,7,9 memuat metode; tahap 4,5,6 tidak.
for (const no of [1, 2, 3, 7, 9]) {
  const prompt = buildStagePrompt(no, { idea: 'uji', platforms: ['youtube'] });
  assert.ok(prompt.includes('METODE YOUTUBE-AGENT'), `tahap ${no} memuat metode`);
}
for (const no of [4, 5, 6]) {
  const prompt = buildStagePrompt(no, { idea: 'uji', platforms: ['youtube'] });
  assert.ok(!prompt.includes('METODE YOUTUBE-AGENT'), `tahap ${no} tanpa metode`);
}

console.log('OK: metode youtube-agent terpasang di Analitik/Riset Tren/Script & Hook + Pipeline tahap 1,2,3,7,9');
