#!/usr/bin/env node
/**
 * AI Studio personal queue worker CLI — for Muse (Rio's personal agent).
 *
 * CreatorOS AI Studio does not call an AI provider. The UI inserts pending
 * rows into `ai_studio_jobs`; Muse reads them here, does the work, and
 * writes the result back. See scripts/README-ai-studio-jobs.md.
 *
 * Required environment (never commit or print these):
 *   SUPABASE_URL                e.g. https://<project-ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY   service-role key (bypasses RLS)
 *
 * Usage:
 *   node scripts/ai-studio-jobs.mjs list [--status pending] [--limit 20]
 *   node scripts/ai-studio-jobs.mjs claim <job-id>
 *   node scripts/ai-studio-jobs.mjs complete <job-id> --file result.md
 *   node scripts/ai-studio-jobs.mjs complete <job-id> --stdin < result.md
 *   node scripts/ai-studio-jobs.mjs complete <job-id> --text "..." [--json-file result.json]
 *   node scripts/ai-studio-jobs.mjs fail <job-id> --message "alasan"
 */

import { readFile } from 'node:fs/promises';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  fail(
    'SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di environment. ' +
      'Minta Rio menyediakannya lewat jalur aman (bukan chat), lalu jalankan lagi. ' +
      'Contoh: SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node scripts/ai-studio-jobs.mjs list',
  );
}

const REST = `${SUPABASE_URL}/rest/v1/ai_studio_jobs`;
const HEADERS = {
  apikey: SERVICE_ROLE_KEY,
  Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
};

async function request(path, options = {}) {
  const res = await fetch(`${REST}${path}`, {
    ...options,
    headers: { ...HEADERS, ...(options.headers || {}) },
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const detail = typeof body === 'string' ? body : JSON.stringify(body);
    fail(`Supabase REST ${res.status}: ${detail}`);
  }
  return body;
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      if (key === 'stdin') {
        flags.stdin = true;
      } else {
        flags[key] = argv[i + 1];
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function patchJob(id, patch, onlyFromStatus) {
  const statusFilter = onlyFromStatus ? `&status=eq.${onlyFromStatus}` : '';
  const rows = await request(`?id=eq.${encodeURIComponent(id)}${statusFilter}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(patch),
  });
  if (!Array.isArray(rows) || rows.length === 0) {
    fail(
      onlyFromStatus
        ? `Job ${id} tidak ditemukan atau statusnya bukan "${onlyFromStatus}" (mungkin sudah diambil/dikerjakan).`
        : `Job ${id} tidak ditemukan.`,
    );
  }
  return rows[0];
}

const [command, ...rest] = process.argv.slice(2);
const { positional, flags } = parseArgs(rest);

switch (command) {
  case 'list': {
    const status = flags.status || 'pending';
    const limit = Number(flags.limit || 20);
    const rows = await request(
      `?status=eq.${encodeURIComponent(status)}&order=created_at.asc&limit=${limit}` +
        '&select=id,kind,prompt,params,status,created_at,user_id',
    );
    console.log(JSON.stringify(rows, null, 2));
    break;
  }

  case 'claim': {
    const id = positional[0];
    if (!id) fail('claim butuh <job-id>.');
    const job = await patchJob(
      id,
      { status: 'in_progress', started_at: new Date().toISOString(), error_message: null },
      'pending',
    );
    console.log(JSON.stringify(job, null, 2));
    break;
  }

  case 'complete': {
    const id = positional[0];
    if (!id) fail('complete butuh <job-id>.');
    let resultText = null;
    if (flags.file) resultText = await readFile(flags.file, 'utf8');
    else if (flags.stdin) resultText = await readStdin();
    else if (flags.text !== undefined) resultText = flags.text;

    let result = null;
    if (flags['json-file']) {
      result = JSON.parse(await readFile(flags['json-file'], 'utf8'));
    }

    if (!resultText && !result) {
      fail('complete butuh hasil: --file <path>, --stdin, --text "...", dan/atau --json-file <path>.');
    }

    const job = await patchJob(id, {
      status: 'done',
      result_text: resultText,
      result,
      error_message: null,
      completed_at: new Date().toISOString(),
    });
    console.log(JSON.stringify({ id: job.id, status: job.status, completed_at: job.completed_at }, null, 2));
    break;
  }

  case 'fail': {
    const id = positional[0];
    if (!id) fail('fail butuh <job-id>.');
    if (!flags.message) fail('fail butuh --message "alasan".');
    const job = await patchJob(id, {
      status: 'failed',
      error_message: flags.message,
      completed_at: new Date().toISOString(),
    });
    console.log(JSON.stringify({ id: job.id, status: job.status, error_message: job.error_message }, null, 2));
    break;
  }

  default:
    console.error(
      'Usage:\n' +
        '  node scripts/ai-studio-jobs.mjs list [--status pending] [--limit 20]\n' +
        '  node scripts/ai-studio-jobs.mjs claim <job-id>\n' +
        '  node scripts/ai-studio-jobs.mjs complete <job-id> --file result.md | --stdin | --text "..." [--json-file result.json]\n' +
        '  node scripts/ai-studio-jobs.mjs fail <job-id> --message "alasan"',
    );
    process.exit(command ? 1 : 0);
}
