/**
 * Arahan Agen Analitik -> agen perbaikan CreatorOS.
 *
 * Agen Analitik (tahap 9 pipeline + Agen Analitik Channel terjadwal)
 * mengakhiri hasilnya dengan blok ARAHAN_AGEN terstruktur. Worker
 * (automation-worker.mjs / pipeline-worker.py) mem-parse blok itu dan
 * meneruskannya sebagai tugas nyata ke agen yang sesuai; hasil agen
 * tujuan tetap masuk Approval Rio, tidak ada publish otomatis.
 *
 * Format per baris:
 * - agen: <kunci> | kunci: <slug-stabil> | tugas: <tugas konkret> |
 *   bukti: <angka pendukung dari snapshot> | prioritas: tinggi|sedang|rendah
 */

export const ANALYTICS_ROUTE_TARGETS = {
  'riset-tren': 'Agen Riset Tren',
  'konten-harian-pejuang-rupiah': 'Agen Konten Harian Pejuang Rupiah',
  'cerita-chat': 'Agen Cerita Chat',
  'script-hook': 'Agen Script & Hook',
  editor: 'Agen Editor/QC',
  'pipeline-video': 'Pipeline Video',
};

/** Maksimal tugas diteruskan per siklus analitik (hemat saldo teks Rio). */
export const ANALYTICS_ROUTE_MAX = 3;
/** Tugas dengan kunci sama tidak dibuat ulang dalam jendela ini. */
export const ANALYTICS_ROUTE_DEDUPE_DAYS = 7;

export const ANALYTICS_ROUTING_INSTRUCTION =
  'ARAHAN KE AGEN PERBAIKAN (WAJIB, ini yang membuat analisismu dikerjakan agen lain, bukan berhenti jadi laporan): ' +
  'setelah rekomendasi, akhiri hasilmu dengan blok persis berjudul "ARAHAN_AGEN:" berisi 2-3 baris tugas perbaikan konkret, ' +
  'satu baris per tugas, format persis:\n' +
  '- agen: <kunci> | kunci: <slug-stabil-kecil> | tugas: <tugas konkret yang harus dikerjakan agen itu> | bukti: <angka pendukung dari snapshot> | prioritas: tinggi\n' +
  'Kunci agen yang boleh dipakai HANYA: riset-tren (pola/topik belum jelas), ' +
  'konten-harian-pejuang-rupiah (format pejuang rupiah yang terbukti jalan perlu dilanjutkan), ' +
  'cerita-chat (drama chat fiksi perlu episode/angle baru), ' +
  'script-hook (hook/retensi/judul lemah, perlu naskah+hook baru), ' +
  'editor (judul/thumbnail/caption/QC konten yang ada perlu diperbaiki), ' +
  'pipeline-video (SATU ide video utuh layak diproduksi lewat pipeline 9 tahap; jangan meminta beberapa video sekaligus). ' +
  'Pilih agen sesuai temuan angka: format yang menang diteruskan agen pembuatnya, yang lemah diperbaiki agen script/editor, ' +
  'yang belum jelas polanya diriset dulu. Maksimal 3 tugas, maksimal 1 pipeline-video, tiap tugas agen berbeda. ' +
  'kunci adalah slug stabil untuk masalah yang sama (mis. shorts-pejuang-rupiah-menang) supaya tugas sama tidak dibuat ulang tiap siklus. ' +
  'Tugas harus bisa dikerjakan agen tujuan tanpa data tambahan dan hasilnya masuk Approval Rio; jangan menyuruh publish. ' +
  'Bila snapshot tidak punya angka sama sekali, tetap beri arahan riset-tren untuk mencari pola, dengan bukti jujur "snapshot tanpa angka".';

function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Parse blok ARAHAN_AGEN dari hasil Agen Analitik.
 * Mengembalikan [{ target, targetName, key, task, evidence, priority }]
 * ter-dedupe per agen+kunci, maksimal ANALYTICS_ROUTE_MAX, maksimal
 * satu pipeline-video. Baris tidak valid diabaikan jujur (tidak dikarang).
 */
export function parseAnalyticsRoutes(resultText) {
  const text = String(resultText ?? '');
  const routes = [];
  const seen = new Set();
  let pipelineCount = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    if (!/agen\s*:/i.test(line) || !/tugas\s*:/i.test(line)) continue;
    const fields = {};
    for (const part of line.split('|')) {
      const m = part.match(/^\s*([a-z_]+)\s*:\s*(.+?)\s*$/i);
      if (m) fields[m[1].toLowerCase()] = m[2].trim();
    }
    const target = slugify(fields.agen);
    if (!ANALYTICS_ROUTE_TARGETS[target]) continue;
    const task = (fields.tugas ?? '').slice(0, 600);
    if (task.length < 10) continue;
    const key = slugify(fields.kunci) || slugify(task.split(/\s+/).slice(0, 6).join(' '));
    const dedupe = `${target}:${key}`;
    if (seen.has(dedupe)) continue;
    if (target === 'pipeline-video' && pipelineCount >= 1) continue;
    seen.add(dedupe);
    if (target === 'pipeline-video') pipelineCount += 1;
    const priority = ['tinggi', 'sedang', 'rendah'].includes(
      String(fields.prioritas ?? '').toLowerCase(),
    )
      ? String(fields.prioritas).toLowerCase()
      : 'sedang';
    routes.push({
      target,
      targetName: ANALYTICS_ROUTE_TARGETS[target],
      key,
      task,
      evidence: (fields.bukti ?? '').slice(0, 400),
      priority,
    });
    if (routes.length >= ANALYTICS_ROUTE_MAX) break;
  }
  return routes;
}

/** Kunci dedupe lintas siklus: user + agen tujuan + slug masalah. */
export function analyticsRouteDedupeKey(userId, route) {
  return `${userId}:${route.target}:${route.key}`;
}

/** Teks asal-usul yang tampil di Approval/agenda agen. */
export function analyticsOriginLabel(origin) {
  if (!origin || typeof origin !== 'object') return null;
  const from = origin.from === 'pipeline-stage-9'
    ? 'Agen Analitik tahap 9 pipeline'
    : 'Agen Analitik Channel';
  const parts = [`Tugas arahan ${from}`];
  if (origin.evidence) parts.push(`bukti: ${origin.evidence}`);
  if (origin.priority) parts.push(`prioritas ${origin.priority}`);
  return parts.join(' · ');
}
