/**
 * Engine Pipeline Video 9 tahap (alur Rio, 17 Des 2026).
 *
 * Dipakai bersama browser (lib/video-pipeline.ts) dan worker cron
 * (scripts/pipeline-worker.py memanggil file ini lewat node) agar prompt
 * dan definisi tahap tidak pernah beda antara UI dan worker.
 *
 * Kejujuran batas: tahap teks (1,2,3,6,7,9) jalan lewat provider teks
 * VPS Murah. Tahap 4/5 menghasilkan paket aset/produksi nyata yang bisa
 * dikerjakan dengan kemampuan yang ada (thumbnail render, pustaka aset,
 * Video Editor, subtitle AssemblyAI), dan menandai footage stok, visual
 * AI, video AI, dan voice-over provider sebagai BELUM TERHUBUNG bila
 * providernya belum ada — bukan dummy. Tahap 8 tidak pernah menerbitkan
 * tanpa approval final Rio; TikTok belum terhubung.
 */

export const PIPELINE_STAGES = [
  { no: 1, key: 'research', title: 'AI Idea Research', tier: 'kualitas', gate: false,
    desc: 'Riset tren, topik, audiens, kompetitor, dan referensi untuk ide ini.' },
  { no: 2, key: 'strategy', title: 'AI Content Strategist', tier: 'kualitas', gate: false,
    desc: 'Menentukan konsep, sudut pandang, dan format video.' },
  { no: 3, key: 'script', title: 'AI Script & Storyboard', tier: 'kualitas', gate: true,
    desc: 'Naskah, narasi, adegan, dan arahan visual. Gerbang approval Rio.' },
  { no: 4, key: 'assets', title: 'AI Asset Generation', tier: 'murah', gate: false,
    desc: 'Paket aset: daftar footage/gambar/musik/suara yang dibutuhkan dan cara mendapatkannya dengan kemampuan yang ada.' },
  { no: 5, key: 'production', title: 'AI Video Production', tier: 'murah', gate: false,
    desc: 'Paket produksi: voice-over, editing, subtitle, transisi, efek, rendering.' },
  { no: 6, key: 'qc', title: 'AI Quality Control', tier: 'kualitas', gate: false,
    desc: 'Memeriksa naskah/paket produksi: audio, visual, durasi, subtitle, kualitas, risiko kebijakan.' },
  { no: 7, key: 'optimization', title: 'AI Social Media Optimization', tier: 'murah', gate: true,
    desc: 'Judul, deskripsi, hashtag, teks thumbnail, format per platform. Gerbang approval final Rio.' },
  { no: 8, key: 'publishing', title: 'Auto Publishing', tier: null, gate: true,
    desc: 'Terbit hanya setelah approval final Rio. YouTube/Facebook/Instagram terhubung; TikTok belum terhubung.' },
  { no: 9, key: 'analytics', title: 'AI Performance Analytics', tier: 'kualitas', gate: false,
    desc: 'Analisis performa nyata yang tersedia dan rekomendasi siklus berikutnya.' },
];

export const PIPELINE_PLATFORMS = [
  { key: 'youtube', label: 'YouTube Pridev', connected: true },
  { key: 'facebook', label: 'Facebook Antonius Prio', connected: true },
  { key: 'instagram', label: 'Instagram @pfri14', connected: true },
  { key: 'tiktok', label: 'TikTok', connected: false },
];

const STAGE_TASKS = {
  research:
    'Lakukan riset ide: sudut tren yang relevan, siapa audiensnya dan masalah/keinginannya, pola kompetitor/format sejenis yang umum (tanpa meniru karya siapa pun), kata kunci yang mungkin dicari penonton, dan 3 referensi sudut bahasan. Jujur: kamu tidak punya data tren live di prompt ini, jadi tandai mana yang dugaan berbasis pola umum dan mana yang perlu dicek Rio/Muse di menu Riset. Akhiri dengan rekomendasi sudut paling kuat.',
  strategy:
    'Tentukan strategi konten: konsep utama satu kalimat, sudut pandang unik, format video (durasi, vertikal/horizontal, gaya penyampaian), hook 2 detik pertama (3 pilihan), struktur alur per bagian dengan perkiraan detik, dan alasan format ini cocok untuk platform tujuan.',
  script:
    'Tulis naskah lengkap siap dibacakan/direkam, storyboard per adegan (visual, narasi/dialog, teks di layar, durasi), dan arahan visual tiap adegan. Hook harus muncul di 2 detik pertama. Tandai bagian yang butuh footage/gambar/suara. Bila cerita fiksi, disclosure fiksi hanya di caption, bukan di video.',
  assets:
    'Buat paket aset yang benar-benar bisa dikerjakan: daftar tiap aset yang dibutuhkan storyboard (footage, gambar, musik, suara, teks), sumber realistisnya dari kemampuan CreatorOS yang ada (pustaka aset/media Rio, render thumbnail, musik orisinal, rekaman sendiri), dan tandai jujur yang BELUM TERHUBUNG (footage stok berbayar, visual AI, video AI, voice-over provider) sebagai tugas manual/Muse beserta alternatif gratisnya. Beri prompt gambar siap pakai untuk aset visual yang perlu dibuat.',
  production:
    'Buat paket produksi siap eksekusi: naskah voice-over final per adegan dengan timing, rencana editing (potongan, transisi, efek, teks), rencana subtitle (AssemblyAI dari audio/video Rio), musik latar orisinal, dan langkah rendering di Video Editor CreatorOS (resolusi, fps, ekspor). Tandai jujur bagian yang butuh file video/audio dari Rio atau provider yang belum terhubung, jangan berpura-pura video sudah dirender.',
  qc:
    'Lakukan quality control atas naskah dan paket produksi di konteks: periksa kejelasan audio/narasi, konsistensi visual, total durasi vs format, kebutuhan subtitle, hook, klaim yang berlebihan/tidak terbukti, risiko kebijakan platform, dan hak cipta aset. Beri daftar temuan (lolos/perlu perbaikan) dan perbaikan konkretnya. Jujur: kamu memeriksa dokumennya, bukan file video final, kecuali file disebut di konteks.',
  optimization:
    'Buat paket optimasi media sosial: 5 pilihan judul, deskripsi/caption panjang siap tempel per platform tujuan, hashtag, 3 pilihan teks thumbnail besar, jam tayang usulan (WIB) beserta alasannya, dan penyesuaian format per platform. Untuk video buatan AI sertakan baris disclosure AI di caption. Jangan menjanjikan tanggal lanjutan yang belum terjadwal.',
  analytics:
    'Analisis performa berdasarkan data nyata di konteks saja; bila data performa belum tersedia, katakan jujur dan buat rencana pengukuran (metrik apa yang dicek, kapan, ambang keputusan). Akhiri dengan rekomendasi konkret untuk siklus produksi berikutnya: satu ide lanjutan, perubahan format/hook, dan yang harus dihentikan.',
};

export function stageByNo(no) {
  return PIPELINE_STAGES.find((s) => s.no === Number(no)) ?? null;
}

/**
 * Prompt satu tahap. ctx: { idea, notes, format, platforms, previous:
 * [{no,title,result}], revisionNote, analyticsContext }
 */
export function buildStagePrompt(stageNo, ctx = {}) {
  const stage = stageByNo(stageNo);
  if (!stage) throw new Error(`Tahap pipeline tidak dikenal: ${stageNo}`);
  const lines = [
    `PIPELINE VIDEO — Tahap ${stage.no}/9: ${stage.title}`,
    `Ide video: ${ctx.idea ?? ''}`,
  ];
  if (ctx.notes) lines.push(`Catatan Rio: ${ctx.notes}`);
  if (ctx.format) lines.push(`Format: ${ctx.format}`);
  if (Array.isArray(ctx.platforms) && ctx.platforms.length) {
    lines.push(`Platform tujuan: ${ctx.platforms.join(', ')}`);
  }
  for (const prev of ctx.previous ?? []) {
    if (prev?.result) {
      lines.push('', `--- Hasil tahap ${prev.no} (${prev.title}) ---`, String(prev.result).slice(0, 6000));
    }
  }
  if (ctx.analyticsContext) {
    lines.push('', '--- Data performa yang tersedia ---', String(ctx.analyticsContext).slice(0, 4000));
  }
  if (ctx.revisionNote) {
    lines.push('', `CATATAN REVISI DARI RIO (wajib diikuti): ${ctx.revisionNote}`);
  }
  lines.push('', 'TUGAS TAHAP INI:', STAGE_TASKS[stage.key] ?? stage.desc);
  lines.push(
    '',
    'Jawab Bahasa Indonesia, terstruktur dengan judul bagian yang jelas, ' +
      'langsung bisa dipakai tahap berikutnya. Jangan mengarang metrik atau data live.',
  );
  return lines.join('\n');
}
