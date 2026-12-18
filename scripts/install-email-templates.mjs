#!/usr/bin/env node
/**
 * Pasang 20 template email profesional bawaan
 * (lib/email-templates-default.mjs) ke tabel email_templates dari sisi
 * server (service-role), dedupe lewat nama sehingga aman dijalankan
 * berulang dan tidak menimpa editan Rio. UI Kotak Email > Template
 * punya tombol yang sama untuk user login; script ini untuk
 * pemasangan awal / pemeliharaan oleh Muse.
 *
 * Usage lewat wrapper surrogate Muse (key tidak pernah dicetak):
 *   python3 scripts/install-email-templates-run.py
 */

import { readFile } from 'node:fs/promises';
import { DEFAULT_EMAIL_TEMPLATES } from '../lib/email-templates-default.mjs';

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

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di environment.');
  process.exit(1);
}

const HEADERS = {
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

const existing = await call('/rest/v1/email_templates?select=id,name,subject&order=created_at.asc&limit=200');
const existingNames = new Set((existing ?? []).map((r) => String(r.name).trim().toLowerCase()));
const missing = DEFAULT_EMAIL_TEMPLATES.filter(
  (t) => !existingNames.has(t.name.trim().toLowerCase()),
);

if (missing.length > 0) {
  await call('/rest/v1/email_templates', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(
      missing.map((t) => ({
        name: t.name,
        subject: t.subject,
        body_html: t.bodyHtml,
        body_text: t.bodyText,
        updated_by: 'template-bawaan',
      })),
    ),
  });
}

const after = await call('/rest/v1/email_templates?select=name&order=created_at.asc&limit=200');
console.log(
  JSON.stringify(
    {
      installedNow: missing.map((t) => t.name),
      totalTemplates: (after ?? []).length,
      names: (after ?? []).map((r) => r.name),
    },
    null,
    2,
  ),
);
