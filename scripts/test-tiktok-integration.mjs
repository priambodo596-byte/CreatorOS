/**
 * Uji integrasi TikTok: URL OAuth Login Kit, scope draft/direct,
 * rencana chunk FILE_UPLOAD, caption/disclosure AI, label status.
 * Jalankan: node scripts/test-tiktok-integration.mjs
 */
import assert from 'node:assert';
import {
  TIKTOK_SCOPES_ANALYTICS,
  TIKTOK_SCOPES_DIRECT,
  TIKTOK_SCOPES_DRAFT,
  tiktokHasAnalyticsScopes,
  tiktokAuthUrl,
  tiktokCaption,
  tiktokChunkPlan,
  tiktokChunkRange,
  tiktokStatusLabel,
  tiktokModeForKey,
  tiktokModeMismatch,
} from '../supabase/functions/_shared/tiktok.ts';

const redirect = 'https://creatoros.biz.id/dashboard/automation/integrations';
const direct = new URL(tiktokAuthUrl('key123', redirect, 'tt_state', 'direct'));
assert.equal(direct.origin + direct.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
assert.equal(direct.searchParams.get('client_key'), 'key123');
assert.equal(direct.searchParams.get('response_type'), 'code');
assert.equal(direct.searchParams.get('redirect_uri'), redirect);
assert.equal(direct.searchParams.get('state'), 'tt_state');
assert.equal(direct.searchParams.get('scope'), 'user.info.basic,video.upload,video.publish');

const draft = new URL(tiktokAuthUrl('key123', redirect, 'tt_state', 'draft'));
assert.equal(draft.searchParams.get('scope'), 'user.info.basic,video.upload');
assert.ok(TIKTOK_SCOPES_DRAFT.includes('video.upload'));
assert.ok(TIKTOK_SCOPES_DIRECT.includes('video.publish'));
const analytics = new URL(tiktokAuthUrl('key123', redirect, 'tt_state', 'analytics'));
assert.equal(
  analytics.searchParams.get('scope'),
  'user.info.basic,video.upload,video.publish,user.info.stats,video.list',
);
assert.ok(TIKTOK_SCOPES_ANALYTICS.includes('user.info.stats'));
assert.ok(TIKTOK_SCOPES_ANALYTICS.includes('video.list'));
assert.equal(tiktokHasAnalyticsScopes('user.info.basic,video.upload,video.publish'), false);
assert.equal(tiktokHasAnalyticsScopes('user.info.basic,user.info.stats,video.list'), true);
assert.equal(tiktokHasAnalyticsScopes(null), false);

// Chunk: kecil satu chunk; besar 10MB, sisa di chunk terakhir.
assert.deepEqual(tiktokChunkPlan(5_000_000), { chunkSize: 5_000_000, totalChunkCount: 1 });
const big = 95 * 1024 * 1024;
const plan = tiktokChunkPlan(big);
assert.equal(plan.chunkSize, 10 * 1024 * 1024);
assert.equal(plan.totalChunkCount, 9);
assert.deepEqual(tiktokChunkRange(big, plan.chunkSize, plan.totalChunkCount, 0),
  { start: 0, end: plan.chunkSize - 1 });
assert.deepEqual(
  tiktokChunkRange(big, plan.chunkSize, plan.totalChunkCount, plan.totalChunkCount - 1),
  { start: 8 * plan.chunkSize, end: big - 1 },
);
assert.throws(() => tiktokChunkPlan(0));

assert.match(tiktokCaption('Halo #fyp', true), /dibuat dengan bantuan AI/);
assert.equal(tiktokCaption('Halo', false), 'Halo');
assert.ok(tiktokCaption('x'.repeat(3000), true).length <= 2200);
assert.equal(tiktokStatusLabel('PUBLISH_COMPLETE'), 'Selesai terbit');
assert.equal(tiktokStatusLabel('SEND_TO_USER_INBOX'), 'Terkirim ke inbox TikTok (draft)');


// Mode Sandbox/Production: pasangan cocok tidak diperingatkan.
assert.equal(tiktokModeForKey('sbaw123'), 'sandbox');
assert.equal(tiktokModeForKey('awx123'), 'production');
assert.equal(tiktokModeForKey('lainnya'), null);
assert.equal(tiktokModeMismatch('sandbox', 'sbaw123'), null);
assert.equal(tiktokModeMismatch('production', 'awx123'), null);
assert.match(tiktokModeMismatch('sandbox', 'awx123'), /Mode Sandbox/);
assert.match(tiktokModeMismatch('production', 'sbaw123'), /Mode Production/);

console.log('test-tiktok-integration: lulus');
