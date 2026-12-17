#!/usr/bin/env node
/**
 * Pasang preset agen AI siap pakai (lib/agent-presets-data.mjs) untuk satu user
 * CreatorOS dari sisi server (service-role), dedupe lewat
 * config.preset_key sehingga aman dijalankan berulang. UI menu Agen AI
 * punya tombol yang sama untuk user login; script ini untuk pemasangan
 * awal akun Rio / pemeliharaan oleh Muse.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     node scripts/install-agent-presets.mjs --email rio@creatoros.local
 *
 * Lewat wrapper surrogate Muse:
 *   python3 scripts/automation-worker-run.py tidak dipakai di sini;
 *   jalankan dengan env service-role dari jalur aman, jangan cetak key.
 */

import { readFile } from 'node:fs/promises';
import { AGENT_PRESETS, presetAgentRow } from '../lib/agent-presets-data.mjs';

async function envFileValue(name) {
  try {
    const text = await readFile(new URL('../.env.local', import.meta.url), 'utf8');
    const match = text.match(new RegExp(`^${name}=(.+)$`, 'm'));
    return match ? match[1].trim().replace(/^["']|["']$/g, '') : '';
  } catch {
    return '';
  }
}

const SUPABASE_URL = (process.env.SUPABASE_URL || (await envFileValue('NEXT_PUBLIC_SUPABASE_URL'))).replace(/\/+$/, '');
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const emailArgIndex = process.argv.indexOf('--email');
const email = emailArgIndex >= 0 ? process.argv[emailArgIndex + 1] : '';

if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !email) {
  console.error(
    'Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/install-agent-presets.mjs --email <email-user>',
  );
  process.exit(1);
}

const HEADERS = {
  // apikey memakai anon key publik (gateway), otorisasi service-role di
  // Bearer — pola yang sama dengan automation-worker.mjs.
  apikey:
    process.env.SUPABASE_ANON_KEY ||
    (await envFileValue('NEXT_PUBLIC_SUPABASE_ANON_KEY')) ||
    SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};

async function call(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: { ...HEADERS, ...(options.headers || {}) },
    redirect: 'manual',
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(`${path} HTTP ${res.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
  }
  return body;
}

// Cari user lewat Auth admin (service-role).
let user = null;
for (let page = 1; page <= 10 && !user; page += 1) {
  const data = await call(`/auth/v1/admin/users?page=${page}&per_page=200`);
  const users = data?.users ?? [];
  user = users.find((u) => (u.email ?? '').toLowerCase() === email.toLowerCase()) ?? null;
  if (users.length < 200) break;
}
if (!user) {
  console.error(`User ${email} tidak ditemukan di Supabase Auth.`);
  process.exit(1);
}

const existing = await call(
  `/rest/v1/ai_agents?user_id=eq.${encodeURIComponent(user.id)}&select=id,name,type,schedule,next_run_at,config`,
);
const installedKeys = new Set(
  existing.map((a) => a.config?.preset_key).filter((k) => typeof k === 'string' && k),
);
const missing = AGENT_PRESETS.filter((preset) => !installedKeys.has(preset.preset_key));

let inserted = [];
if (missing.length > 0) {
  inserted = await call('/rest/v1/ai_agents', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(missing.map((preset) => presetAgentRow(preset, user.id))),
  });
}

const all = await call(
  `/rest/v1/ai_agents?user_id=eq.${encodeURIComponent(user.id)}&select=id,name,type,schedule,next_run_at,status,config&order=created_at.asc`,
);
console.log(
  JSON.stringify(
    {
      email,
      user_id: user.id,
      installed_now: inserted.map((a) => a.config?.preset_key ?? a.name),
      agents: all.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        preset_key: a.config?.preset_key ?? null,
        tier: a.config?.tier ?? null,
        approval: a.config?.approval === true,
        schedule: a.schedule,
        next_run_at: a.next_run_at,
        status: a.status,
      })),
    },
    null,
    2,
  ),
);
