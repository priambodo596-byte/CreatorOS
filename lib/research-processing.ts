import {
  enqueueAIStudioJob,
  type AIStudioJob,
  type AIStudioJobKind,
} from './ai-studio-jobs';
import { createContent, type ContentItem } from './content';

/**
 * Pengolahan hasil riset (Research / Trending / Viral Finder / Keyword /
 * Competitor) menjadi pekerjaan antrean Muse atau bookmark Content.
 *
 * Data riset adalah metadata pihak ketiga dari YouTube. Ia hanya boleh
 * dipakai untuk menganalisis pola (format, sudut, struktur judul/hook),
 * bukan untuk mengunduh, mengklip, atau meniru persis konten orang lain.
 * Hasil olahan selalu orisinal untuk channel Pridev Rio.
 */

export type ResearchSource =
  | 'trending'
  | 'viral-finder'
  | 'keyword'
  | 'competitor'
  | 'research';

export interface ResearchItem {
  source: ResearchSource;
  title: string;
  url?: string;
  channelTitle?: string;
  publishedAt?: string;
  metrics?: Record<string, string | number>;
  description?: string;
  tags?: string[];
  /** ISO timestamp kapan data ini diambil dari sumbernya (fetch/cache). */
  fetchedAt: string;
  /** Label cakupan data, mis. "Trending YouTube region US, kategori semua". */
  scopeLabel: string;
}

export type ResearchAction = 'pattern' | 'ideas' | 'hook';

export const RESEARCH_ACTION_FEATURE: Record<ResearchAction, string> = {
  pattern: 'research-pattern',
  ideas: 'research-ideas',
  hook: 'research-hook',
};

/** Feature tags panel hasil olah riset (JobQueue) di halaman-halaman riset. */
export const RESEARCH_JOB_FEATURES: string[] = [
  RESEARCH_ACTION_FEATURE.pattern,
  RESEARCH_ACTION_FEATURE.ideas,
  RESEARCH_ACTION_FEATURE.hook,
];

export const RESEARCH_ACTION_LABEL: Record<ResearchAction, string> = {
  pattern: 'Analisis pola',
  ideas: 'Buat ide konten',
  hook: 'Hook orisinal',
};

const RESEARCH_ACTION_KIND: Record<ResearchAction, AIStudioJobKind> = {
  pattern: 'chat',
  ideas: 'chat',
  hook: 'hook',
};

const RESEARCH_SOURCE_LABEL: Record<ResearchSource, string> = {
  trending: 'Trending Videos',
  'viral-finder': 'Viral Finder',
  keyword: 'Keyword Research',
  competitor: 'Competitor Analysis',
  research: 'Research (Trending Topics)',
};

export function formatResearchFetchedAt(fetchedAt: string): string {
  const d = new Date(fetchedAt);
  if (Number.isNaN(d.getTime())) return fetchedAt;
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function truncate(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function itemMetadataLines(item: ResearchItem): string[] {
  const lines: string[] = [
    `- Sumber halaman: ${RESEARCH_SOURCE_LABEL[item.source]} (${item.source})`,
    `- Cakupan data: ${item.scopeLabel}`,
    `- Waktu ambil data: ${item.fetchedAt} (${formatResearchFetchedAt(item.fetchedAt)} waktu lokal)`,
    `- Judul: ${item.title}`,
  ];
  if (item.channelTitle) lines.push(`- Channel: ${item.channelTitle}`);
  if (item.url) lines.push(`- URL: ${item.url}`);
  if (item.publishedAt) lines.push(`- Tanggal terbit: ${item.publishedAt}`);
  if (item.metrics && Object.keys(item.metrics).length > 0) {
    lines.push('- Metrik saat data diambil:');
    for (const [key, value] of Object.entries(item.metrics)) {
      lines.push(`  - ${key}: ${value}`);
    }
  }
  if (item.tags && item.tags.length > 0) {
    lines.push(`- Tag terkait: ${item.tags.slice(0, 15).join(', ')}`);
  }
  if (item.description?.trim()) {
    lines.push(`- Deskripsi (potongan): ${truncate(item.description, 800)}`);
  }
  return lines;
}

const GUARDRAILS = [
  'Aturan wajib:',
  '- Metadata di atas adalah milik pihak ketiga dan HANYA untuk analisis pola (format, sudut pandang, struktur judul/hook, ritme topik). Jangan mengunduh, mengklip, menyalin, atau meniru persis video/judul/deskripsi pihak ketiga itu.',
  '- Hasil harus orisinal untuk channel Pridev milik Rio: konten pejuang rupiah (keseharian pekerja, lelah kerja, gaji, perjuangan ekonomi) dan/atau drama chat fiksi berbahasa Indonesia. Sesuaikan sudutnya ke audiens itu, bukan menyalin niche aslinya mentah-mentah.',
  '- Jangan mengarang metrik, skor, volume pencarian, atau angka performa apa pun. Hanya pakai angka yang tercantum di metadata; angka berlabel estimasi/heuristik harus disebut sebagai estimasi, bukan metrik resmi YouTube.',
  '- Sebutkan cakupan data dan waktu ambil data di awal hasil, supaya jelas data ini potret sesaat, bukan kebenaran permanen.',
].join('\n');

export function buildResearchPrompt(action: ResearchAction, item: ResearchItem): string {
  const header = [
    `Olah hasil riset berikut (${RESEARCH_ACTION_LABEL[action]}).`,
    '',
    'Metadata item riset:',
    ...itemMetadataLines(item),
    '',
    GUARDRAILS,
    '',
  ];

  if (action === 'pattern') {
    return [
      ...header,
      'Tugas — analisis pola:',
      '1. Jelaskan pola yang terlihat dari metadata ini: format/sudut topik, struktur judul, pemicu rasa penasaran, dan kenapa pola itu masuk akal bekerja (tanpa mengarang angka di luar metadata).',
      '2. Pisahkan dengan jujur mana yang fakta dari metadata dan mana yang tafsiranmu.',
      '3. Tutup dengan 3-5 pelajaran pola yang bisa diterapkan secara orisinal ke konten Pridev (pejuang rupiah / drama chat fiksi), masing-masing satu kalimat konkret.',
      'Tulis hasil sebagai teks Bahasa Indonesia yang ringkas dan bisa langsung dipakai Rio.',
    ].join('\n');
  }

  if (action === 'ideas') {
    return [
      ...header,
      'Tugas — buat ide konten orisinal:',
      '1. Buat MINIMAL 3 ide konten orisinal untuk Pridev yang terinspirasi pola item riset ini (bukan tiruan judul/topik persisnya). Tiap ide: judul kerja, deskripsi singkat konsep + sudut pejuang rupiah/drama chat fiksinya, dan tag.',
      '2. Simpan tiap ide ke Content (content_items) sebagai draft lewat jalur worker yang tersedia, lalu cantumkan id-nya.',
      '3. Tulis ringkasan ide-ide itu sebagai teks hasil (result_text) Bahasa Indonesia.',
      '4. WAJIB isi result JSON persis dengan bentuk ini:',
      '{"ideas":[{"title":"...","description":"...","tags":["..."]}],"saved_content_ids":["<id content_items>", "..."]}',
      'saved_content_ids hanya boleh berisi id yang benar-benar berhasil kamu simpan; bila penyimpanan gagal, kosongkan array itu dan jelaskan kegagalannya di result_text — jangan mengarang id.',
    ].join('\n');
  }

  return [
    ...header,
    'Tugas — hook/judul orisinal:',
    '1. Buat 3-5 hook/judul orisinal Bahasa Indonesia untuk Pridev yang memakai pola pemicu penasaran dari item riset ini, tanpa meniru judul aslinya. Tiap hook: judul, deskripsi singkat arah isi videonya, dan tag.',
    '2. Tulis daftar hook itu sebagai teks hasil (result_text) beserta alasan singkat tiap hook.',
    '3. WAJIB isi result JSON persis dengan bentuk ini:',
    '{"hooks":[{"title":"...","description":"...","tags":["..."]}]}',
    'Jangan mengarang skor CTR/retention atau prediksi performa untuk hook-hook ini.',
  ].join('\n');
}

/**
 * Masukkan pengolahan item riset ke antrean ai_studio_jobs. Modal proses
 * global dibuka oleh enqueueAIStudioJob; hasil muncul di panel JobQueue
 * ber-feature research-* di halaman asal.
 */
export async function enqueueResearchAction(
  action: ResearchAction,
  item: ResearchItem,
): Promise<AIStudioJob> {
  const params: Record<string, unknown> = {
    feature: RESEARCH_ACTION_FEATURE[action],
    research_action: action,
    research_item: item,
  };
  if (action === 'ideas') params.save_to = 'content';
  if (action === 'hook') params.save_to = 'publishing_draft';

  return enqueueAIStudioJob({
    kind: RESEARCH_ACTION_KIND[action],
    prompt: buildResearchPrompt(action, item),
    params,
  });
}

/**
 * Simpan item riset sebagai bookmark draft di Content
 * (content_type 'research', tag ['riset', source]) beserta catatan Rio,
 * metadata, URL, sumber, cakupan, dan waktu ambil data.
 */
export async function saveResearchBookmark(
  item: ResearchItem,
  note?: string,
): Promise<ContentItem> {
  const lines: string[] = [];
  if (note?.trim()) {
    lines.push(`Catatan Rio: ${note.trim()}`, '');
  }
  lines.push(
    `Bookmark riset dari ${RESEARCH_SOURCE_LABEL[item.source]} (${item.source}).`,
    `Cakupan data: ${item.scopeLabel}`,
    `Waktu ambil data: ${item.fetchedAt} (${formatResearchFetchedAt(item.fetchedAt)} waktu lokal)`,
  );
  if (item.url) lines.push(`URL: ${item.url}`);
  if (item.channelTitle) lines.push(`Channel: ${item.channelTitle}`);
  if (item.publishedAt) lines.push(`Tanggal terbit: ${item.publishedAt}`);
  if (item.metrics && Object.keys(item.metrics).length > 0) {
    lines.push('', 'Metrik saat data diambil:');
    for (const [key, value] of Object.entries(item.metrics)) {
      lines.push(`- ${key}: ${value}`);
    }
  }
  if (item.tags && item.tags.length > 0) {
    lines.push('', `Tag terkait: ${item.tags.slice(0, 20).join(', ')}`);
  }
  if (item.description?.trim()) {
    lines.push('', 'Deskripsi sumber (potongan):', truncate(item.description, 1500));
  }
  lines.push(
    '',
    'Catatan: metadata pihak ketiga ini hanya untuk analisis pola; jangan diunduh/diklip/ditiru persis.',
  );

  return createContent({
    title: truncate(`Riset: ${item.title}`, 200),
    description: lines.join('\n'),
    content_type: 'research',
    status: 'draft',
    visibility: 'private',
    channel_name: item.channelTitle ?? null,
    tags: ['riset', item.source],
  });
}
