/**
 * Engine Pipeline Video 9 tahap (alur Rio, 17 Des 2026).
 *
 * Dipakai bersama browser (lib/video-pipeline.ts) dan worker cron
 * (scripts/pipeline-worker.py memanggil file ini lewat node) agar prompt
 * dan definisi tahap tidak pernah beda antara UI dan worker.
 *
 * Kejujuran batas: tahap teks (1,2,3,6,7,9) jalan lewat provider teks
 * VPS Murah. Tahap 4 menghasilkan paket aset teks. Tahap 5 menghasilkan FILE
 * VIDEO MP4 nyata lewat scripts/pipeline-render.py (grafis animasi
 * dibuat sendiri, narasi TTS, subtitle terbakar, musik orisinal)
 * selama provider visual AI belum terhubung — bukan paket teks saja.
 * Hasil tiap tahap diteruskan sebagai konteks resmi ke tahap
 * berikutnya (previous results di prompt), jadi agen tidak berdiri
 * sendiri dan tidak salah alur. Tahap 8 tidak pernah menerbitkan
 * tanpa approval final Rio. TikTok adalah platform tujuan yang bisa
 * dipilih; pengiriman draft/direct post hanya dari Pusat Upload
 * setelah approval final dan konfirmasi Rio, tidak otomatis.
 */

import { agentRoleByStage, HANDOFF_INSTRUCTION } from './agent-orchestration.mjs';
import { ANALYTICS_ROUTING_INSTRUCTION } from './analytics-routing.mjs';
import { youtubeAgentMethodForStage } from './youtube-agent-method.mjs';
import {
  styleStandard,
  styleQcStandard,
  videoStyleById,
} from './video-standard.mjs';
import { videoModelById, vegetableWorldPilotText, VIDEO_AI_BUDGET_RULE, DEFAULT_VIDEO_MODEL_ID } from './video-models.mjs';

export const PIPELINE_STAGES = [
  { no: 1, key: 'research', title: 'AI Idea Research', tier: 'kualitas', gate: false, output: 'teks',
    desc: 'Riset tren, topik, audiens, kompetitor, dan referensi untuk ide ini.' },
  { no: 2, key: 'strategy', title: 'AI Content Strategist', tier: 'kualitas', gate: false, output: 'teks',
    desc: 'Menentukan konsep, sudut pandang, dan format video.' },
  { no: 3, key: 'script', title: 'AI Script & Storyboard', tier: 'kualitas', gate: true, output: 'teks',
    desc: 'Naskah, narasi, adegan, dan arahan visual. Gerbang approval Rio.' },
  { no: 4, key: 'assets', title: 'AI Asset Generation', tier: 'murah', gate: false,
    output: 'paket-teks', desc: 'Paket aset (teks): daftar footage/gambar/musik/suara yang dibutuhkan. Belum file media.' },
  { no: 5, key: 'production', title: 'AI Video Production', tier: 'murah', gate: false,
    output: 'file-video', desc: 'Agen Produksi menghasilkan FILE VIDEO MP4 nyata: gaya bawaan lewat worker render vektor 2D (karakter bergerak, lip-sync, suara per karakter); gaya Vegetable World lewat model video AI terpilih di Pengaturan > Model AI (karakter konsisten bergerak alami, tanpa dialog, musik + efek suara, 16:9). Bila model video AI belum terhubung, tahap ini berhenti jujur meminta menyambungkannya, tidak turun diam-diam ke vektor 2D.' },
  { no: 6, key: 'qc', title: 'AI Quality Control', tier: 'kualitas', gate: false, output: 'teks',
    desc: 'Memeriksa naskah/paket produksi: audio, visual, durasi, subtitle, kualitas, risiko kebijakan.' },
  { no: 7, key: 'optimization', title: 'AI Social Media Optimization', tier: 'murah', gate: true, output: 'teks',
    desc: 'Judul, deskripsi, hashtag, teks thumbnail, format per platform. Gerbang approval final Rio.' },
  { no: 8, key: 'publishing', title: 'Auto Publishing', tier: null, gate: true, output: 'publikasi',
    desc: 'Terbit hanya setelah approval final Rio. Draft siap di Pusat Upload untuk platform tujuan terpilih, termasuk TikTok (draft inbox/direct post setelah Rio tekan + konfirmasi; akun TikTok harus terhubung dulu di Pusat Integrasi).' },
  { no: 9, key: 'analytics', title: 'AI Performance Analytics', tier: 'kualitas', gate: false, output: 'teks',
    desc: 'Agen server memonitoring perkembangan channel (angka nyata YouTube/Facebook) dan merekomendasikan siklus berikutnya.' },
];

export const PIPELINE_PLATFORMS = [
  { key: 'youtube', label: 'YouTube Pridev', connected: true },
  { key: 'facebook', label: 'Facebook Antonius Prio', connected: true },
  { key: 'instagram', label: 'Instagram @pfri14', connected: true },
  { key: 'tiktok', label: 'TikTok', connected: true },
];

const STAGE_TASKS = {
  research:
    'Lakukan riset ide: sudut tren yang relevan, siapa audiensnya dan masalah/keinginannya, pola kompetitor/format sejenis yang umum (tanpa meniru karya siapa pun), kata kunci yang mungkin dicari penonton, dan 3 referensi sudut bahasan. Jujur: kamu tidak punya data tren live di prompt ini, jadi tandai mana yang dugaan berbasis pola umum dan mana yang perlu dicek Rio/Muse di menu Riset. Akhiri dengan rekomendasi sudut paling kuat.',
  strategy:
    'Tentukan strategi konten: konsep utama satu kalimat, sudut pandang unik, format video (durasi, vertikal/horizontal, gaya penyampaian), hook 2 detik pertama (3 pilihan), struktur alur per bagian dengan perkiraan detik, dan alasan format ini cocok untuk platform tujuan.',
  script:
    'Tulis naskah lengkap siap dibacakan/direkam, storyboard per adegan (visual, narasi/dialog, teks di layar, durasi), dan arahan visual tiap adegan. WAJIB: bila cerita punya tokoh, sebutkan daftar karakter di awal dan tulis dialog dengan format Nama: "..." agar Agen Aset/Produksi menampilkan karakter itu di layar; narasi tanpa tokoh hanya bila ide memang bukan cerita berkarakter. Format terpilih mengikat: vertikal berarti adegan 9:16, horizontal 16:9. Hook harus muncul di 2 detik pertama. Teks di layar hanya subtitle/dialog singkat, bukan slide teks penuh. Bila cerita fiksi, disclosure fiksi hanya di caption, bukan di video.',
  assets:
    'WAJIB siapkan aset KARAKTER ANIMASI untuk tiap tokoh di naskah: nama, ciri visual konsisten, warna khas, gerakan khas (goyang badan, kedip mata, gerak tangan/daun), profil suara khas tiap tokoh (voice/pitch/kecepatan berbeda), dan latar adegan; karakter harus BERGERAK dan BERBICARA di video, bukan gambar diam dan bukan hanya disebut di teks. Dimensi aset mengikuti format terpilih (vertikal 720x1280, horizontal 1280x720). Buat paket aset yang benar-benar bisa dikerjakan: daftar tiap aset yang dibutuhkan storyboard (footage, gambar, musik, suara, teks), sumber realistisnya dari kemampuan CreatorOS yang ada (pustaka aset/media Rio, render thumbnail, musik orisinal, rekaman sendiri), dan tandai jujur yang BELUM TERHUBUNG (footage stok berbayar, visual AI, video AI, voice-over provider) sebagai tugas manual/Muse beserta alternatif gratisnya. Beri prompt gambar siap pakai untuk aset visual yang perlu dibuat.',
  production:
    'Kamu Agen Produksi. Model video yang kamu pakai ditentukan registry Pengaturan > Model AI (disebut di konteks prompt ini); jangan memilih model di luar registry itu. Bila gaya terpilih Vegetable World dan model video AI belum terhubung, BERHENTI jujur: laporkan tahap produksi menunggu Rio menyambungkan API key model video di Pengaturan > Model AI, dan jangan mengganti hasilnya dengan animasi vektor 2D. Untuk gaya bawaan, kamu mengerjakan videonya lewat worker render sistem CreatorOS. WAJIB: hasil MP4 menampilkan karakter animasi vektor 2D yang BERGERAK: badan/kepala bergoyang, mata berkedip, tangan/daun bergerak, karakter aktif bergerak saat dialognya, mulut membuka-menutup mengikuti amplitudo suara dialognya (lip-sync), dan suara TTS BERBEDA per karakter bergantian sesuai naskah TANPA narator tunggal yang membacakan semuanya; BUKAN gambar diam yang digeser/zoom dan BUKAN slide teks penuh; dimensi persis mengikuti format terpilih (vertikal 720x1280, horizontal 1280x720) dan sebutkan dimensi itu di paketmu untuk diverifikasi QC. Buat paket produksi siap eksekusi: naskah voice-over final per adegan dengan timing, rencana editing (potongan, transisi, efek, teks), rencana subtitle (AssemblyAI dari audio/video Rio), musik latar orisinal, dan langkah rendering di Video Editor CreatorOS (resolusi, fps, ekspor). Tandai jujur bagian yang butuh file video/audio dari Rio atau provider yang belum terhubung, jangan berpura-pura video sudah dirender.',
  qc:
    'Lakukan quality control atas naskah, paket produksi, dan metadata file video di konteks: TOLAK/laporkan perlu render ulang bila format vertikal tetapi MP4 horizontal (atau sebaliknya), bila adegan hanya slide teks tanpa karakter visual padahal naskah berkarakter, bila karakter hanya gambar diam/tidak bergerak, bila mulut tidak bergerak mengikuti dialog, bila suara masih narator tunggal padahal naskah berdialog antar tokoh, subtitle/balon dialog menutupi wajah, ada teks internal/prompt tampil di frame (mis. banner MASTER PRODUCTION PROMPT, label tahap, instruksi agen), warna pakaian/rambut karakter tidak sesuai spek cerita, latar generik tidak sesuai lokasi cerita, atau durasi di bawah rentang format. Periksa juga periksa kejelasan audio/narasi, konsistensi visual, total durasi vs format, kebutuhan subtitle, hook, klaim yang berlebihan/tidak terbukti, risiko kebijakan platform, dan hak cipta aset. Beri daftar temuan (lolos/perlu perbaikan) dan perbaikan konkretnya. Jujur: kamu memeriksa dokumennya, bukan file video final, kecuali file disebut di konteks.',
  optimization:
    'Buat paket optimasi media sosial: 5 pilihan judul, deskripsi/caption panjang siap tempel per platform tujuan, hashtag, 3 pilihan teks thumbnail besar, jam tayang usulan (WIB) beserta alasannya, dan penyesuaian format per platform. Untuk video buatan AI sertakan baris disclosure AI di caption. Jangan menjanjikan tanggal lanjutan yang belum terjadwal.',
  analytics:
    'Kamu Agen Analitik CreatorOS yang memonitoring perkembangan channel Rio. Snapshot monitoring berisi angka nyata dari agen server ada di konteks (tanggal cek, YouTube 28 hari vs sebelumnya, Shorts vs video panjang, video teratas/terbaru, Facebook bila terhubung). WAJIB: sebut tanggal cek, pakai angka itu apa adanya (jangan mengarang), bandingkan periode dan format, nilai performa pipeline/video ini dibanding pola channel, dan sebut platform yang tidak terukur apa adanya. Akhiri dengan rekomendasi konkret siklus produksi berikutnya: satu ide lanjutan, perubahan format/hook/jam tayang, yang diteruskan, dan yang harus dihentikan.',
};

/**
 * Tugas khusus gaya Lagu Anak 2D per tahap. Brief ketat Rio
 * 21 Des 2026: agen yang bekerja, karakter/lirik/gaya konsisten,
 * hasil ngawur dikembalikan, bukan diteruskan ke Approval.
 */
const KIDS_STAGE_TASKS = {
  research:
    'Riset pola lagu anak yang umum (bait berulang, satu variabel berganti, recap) tanpa menyalin karya siapa pun. Rekomendasikan 5 hewan/kendaraan dari daftar yang diizinkan standar gaya, urutannya, dan bunyi masing-masing. Karakter tetap Nara dan Bimo persis seperti standar; jangan mengusulkan tokoh lain.',
  strategy:
    'Strategi wajib mengikuti struktur standar: 1 bait pembuka + 5 bait hewan/kendaraan + 1 bait recap, horizontal 16:9, durasi total 2-3 menit. Sebutkan urutan 5 hewan/kendaraan final dan bunyinya; urutan ini mengikat tahap berikutnya dan tidak boleh berubah.',
  script:
    'Tulis LIRIK LENGKAP lagu anak orisinal persis format standar gaya: tepat 7 bait (Pembuka, 5 bait hewan/kendaraan sesuai urutan strategi, Recap), tiap bait judul "## BAIT <nomor> — <Nama> (<bunyinya>)" dan tepat 4 baris lirik blockquote > **Nara:** "..." / > **Bimo:** "..." / > **Semua:** "..." / > **<NamaHewan/Kendaraan>:** "<bunyinya diulang>". Maksimal 7 kata per baris, bahasa sederhana untuk anak 2-5 tahun, rima sederhana, satu variabel berganti tiap bait, bait recap menyebut kelima hewan/kendaraan. Lirik ini yang dinyanyikan dan tampil karaoke, jadi tulis final, jangan beri alternatif. Setelah lirik, storyboard singkat per bait (visual sama: Nara dan Bimo konsisten + hewan/kendaraan bait itu).',
  assets:
    'Paket aset wajib menyebut persis: Nara (rambut hitam kuncir dua ikat merah, kaus kuning, celana biru) dan Bimo (topi hijau, kaus oranye, celana cokelat) sebagai karakter vektor 2D yang sama di semua bait, daftar hewan/kendaraan per bait sesuai lirik tahap 3, latar taman cerah yang sama, musik orisinal ceria hasil generate sistem, nyanyian TTS per karakter (Nara pitch lebih tinggi, Bimo lebih rendah), lirik karaoke besar di bawah. Tandai jujur vokal TTS bukan penyanyi manusia.',
  production:
    'Produksi lewat worker render lagu anak CreatorOS: 1280x720, karakter Nara/Bimo sama persis tiap bait bergerak mengikuti irama (bounce, tepuk tangan, lambaian, kedip, lip-sync nyanyian), hewan/kendaraan tampil sesuai bait, lirik karaoke besar sama persis dengan lirik tahap 3 dan yang dinyanyikan, musik orisinal, durasi 2-3 menit. Sebutkan di paketmu: judul lagu, urutan bait, dan bahwa file MP4 dirender worker sistem (jangan berpura-pura sudah menonton file-nya).',
  qc:
    'Periksa konsistensi terhadap standar lagu anak: karakter tetap, urutan bait dan hewan/kendaraan sama dengan lirik tahap 3, lirik karaoke sama dengan yang dinyanyikan, 7 bait x 4 baris, durasi 2-3 menit, 1280x720. Bukti resmi tahap ini adalah metadata file render tahap 5 di prompt plus catatan verifikasi frame/audio dari Muse sebagai monitor (kamu memang tidak menonton file-nya; jangan memblokir hanya karena itu bila bukti monitor menyebut frame tiap bait, audio, dan karaoke sudah dicek). scene_count metadata adalah jumlah baris lirik, bukan jumlah adegan storyboard. Bila metadata/bukti monitor tidak cocok (dimensi/durasi/sumber visual/suara/karakter/bait), nyatakan TIDAK LOLOS dan sebutkan perbaikan persisnya; jangan meloloskan yang ngawur.',
  optimization:
    'Judul wajib menyebut lagu anak + hewan/kendaraan utama bait, deskripsi untuk orang tua (usia 2-5 tahun), hashtag lagu anak Indonesia, teks thumbnail maksimal 3 kata. Caption sertakan disclosure lagu dan animasi dibuat dengan bantuan AI. Tandai video ini dibuat untuk anak (made for kids) bila diterbitkan nanti, keputusan publish tetap Rio.',
};

const PRODUCT_AD_STAGE_TASKS = {
  research:
    'Riset iklan produk dari DATA IKLAN PRODUK di catatan Rio saja: masalah target penonton, alasan membeli, keberatan yang mungkin muncul, dan sudut hook yang jujur. JANGAN mengarang harga, diskon, testimoni, angka penjualan, atau klaim khasiat/manfaat di luar keunggulan yang ditulis Rio. Bila foto produk terlampir, catat bahwa foto itu wajib jadi dasar visual konsisten.',
  strategy:
    'Strategi iklan 30-60 detik (atau format terpilih): hook masalah/manfaat 2-3 detik pertama (3 pilihan singkat), urutan keunggulan formulir satu per adegan, titik harga/promo tampil, dan CTA persis formulir di akhir. Sebutkan orientasi/dimensi format terpilih dan platform tujuan. Jangan mengubah nama produk, harga/promo, atau CTA.',
  script:
    'Tulis naskah iklan final 6-8 adegan, total dialog sekitar 70-100 kata untuk 30-60 detik. WAJIB format dialog yang bisa dirender, satu baris per adegan persis: > **Presenter:** "..." (boleh tambah > **Pembeli:** "..." bila perlu, suara berbeda). Adegan 1 adalah hook 2-3 detik pertama. Adegan berikutnya satu keunggulan formulir per adegan, tanpa klaim baru. Satu adegan menyebut harga/promo persis formulir bila diisi. Adegan TERAKHIR wajib mengucapkan CTA persis dari formulir. Setelah dialog, storyboard singkat: visual foto produk/karakter, teks layar nama produk + harga/promo + CTA. Disclosure AI/iklan hanya di caption tahap optimasi, bukan dialog.',
  assets:
    'Paket aset iklan: foto produk Rio (bila ada) sebagai dasar visual 2.5D parallax yang sama di semua adegan, jangan diganti produk generik; bila tidak ada foto, karakter Presenter 2D konsisten bergerak + lip-sync. Sebutkan teks layar persis: nama produk, harga/promo (bila diisi), CTA akhir, subtitle singkat. Musik orisinal gratis. Tandai jujur: bukan fotorealistik, mulut di foto tidak lip-sync, model video AI berbayar tidak dipakai.',
  production:
    'Produksi lewat worker render gratis CreatorOS: foto produk jadi animasi 2.5D parallax (latar/subjek/depan beda kecepatan) atau karakter 2D bergerak + lip-sync bila tanpa foto; overlay nama produk + harga/promo terbaca di layar dan kartu CTA persis formulir di adegan terakhir; dimensi mengikuti format terpilih (vertikal 720x1280, horizontal 1280x720). Jangan memakai model video AI berbayar. Sebutkan di paketmu nama produk, harga/promo, CTA, dan bahwa MP4 dirender worker sistem.',
  qc:
    'QC iklan produk: cocokkan nama produk, harga/promo, keunggulan, dan CTA dengan DATA IKLAN PRODUK formulir persis; tolak bila ada klaim/angka/testimoni tambahan, harga yang diisi tidak tampil terbaca, CTA tidak di adegan terakhir, foto produk tidak dipakai konsisten/2.5D, hook lewat dari 3 detik, durasi/dimensi di luar format, atau teks internal di frame. Bukti resmi adalah metadata render tahap 5 di prompt; nyatakan LOLOS/TIDAK LOLOS dengan perbaikan persisnya.',
  optimization:
    'Paket optimasi iklan: judul menyebut nama produk + manfaat utama formulir, caption siap tempel per platform berisi keunggulan formulir, harga/promo persis (bila diisi), CTA persis formulir, hashtag relevan, teks thumbnail maksimal 4 kata (nama produk/harga/CTA). Caption WAJIB baris disclosure: iklan dibuat dengan bantuan AI. Ingatkan label AI bawaan Facebook saat publish. Jangan menambah promo/klaim baru.',
  analytics:
    'Nilai performa iklan ini terhadap snapshot channel: hook, retensi/format, dan CTA sebagai variabel uji berikutnya. Jangan mengarang penjualan/konversi; platform tanpa data disebut tidak terukur. Rekomendasi siklus berikutnya tetap memakai data produk dari Rio, bukan klaim baru.',
};

export function stageByNo(no) {
  return PIPELINE_STAGES.find((s) => s.no === Number(no)) ?? null;
}

/**
 * Prompt satu tahap. ctx: { idea, notes, format, platforms, style,
 * videoModel, previous: [{no,title,result}], revisionNote, analyticsContext }
 */
export function buildStagePrompt(stageNo, ctx = {}) {
  const stage = stageByNo(stageNo);
  if (!stage) throw new Error(`Tahap pipeline tidak dikenal: ${stageNo}`);
  const role = agentRoleByStage(stage.no);
  const lines = [
    `PIPELINE VIDEO — Tahap ${stage.no}/9: ${stage.title}`,
    `Peranmu: ${role?.agent ?? stage.title}. ${role?.role ?? ''}`,
    `Masukan yang kamu terima: ${(role?.inputs ?? []).join('; ')}.`,
    `Keluaran yang wajib kamu hasilkan: ${(role?.outputs ?? []).join('; ')}.`,
    `Ide video: ${ctx.idea ?? ''}`,
  ];
  if (ctx.notes) lines.push(`Catatan Rio: ${ctx.notes}`);
  if (ctx.format) lines.push(`Format: ${ctx.format}`);
  const style = videoStyleById(ctx.style);
  lines.push(`Gaya video: ${style.label} (${style.id})`);
  if (style.requiresVideoModel) {
    const model = videoModelById(ctx.videoModel || DEFAULT_VIDEO_MODEL_ID);
    lines.push(
      `Model video AI dari registry Pengaturan > Model AI: ${model?.name ?? ctx.videoModel} ` +
        `(${model?.id ?? ''}). Agen Produksi wajib memakai model ini per adegan; ` +
        'bila API key provider-nya belum terhubung, tahap produksi berhenti jujur ' +
        'meminta Rio menyambungkannya di navtab itu, bukan turun ke vektor 2D.',
    );
    lines.push(vegetableWorldPilotText());
    lines.push(VIDEO_AI_BUDGET_RULE);
  }
  if (Array.isArray(ctx.platforms) && ctx.platforms.length) {
    lines.push(`Platform tujuan: ${ctx.platforms.join(', ')}`);
  }
  if (stage.key === 'optimization' && (ctx.platforms ?? []).includes('tiktok')) {
    lines.push(
      'TikTok termasuk platform tujuan: WAJIB sertakan bagian persis ' +
      '"## Caption TikTok siap tempel" berisi SATU caption TikTok final ' +
      '(hook di kalimat pertama, maksimal sekitar 300 karakter sebelum hashtag, ' +
      '3-6 hashtag relevan, baris disclosure AI bila video buatan AI, dan CTA ' +
      'bila ada). Caption itu dibawa apa adanya ke draft Pusat Upload untuk ' +
      'dikirim Rio sebagai draft inbox/direct post TikTok setelah approval ' +
      'final; jangan tulis penjelasan/alternatif di dalam bagian itu.',
    );
  }
  // Bukti file + catatan revisi di DEPAN hasil tahap sebelumnya:
  // worker teks memotong prompt di 24.000 karakter, jadi bukti yang
  // ditaruh di akhir tidak pernah sampai ke Agen QC.
  if (ctx.videoEvidence) {
    lines.push('', '--- Bukti file video hasil render tahap 5 ---',
      String(ctx.videoEvidence).slice(0, 3000));
  }
  if (ctx.revisionNote) {
    lines.push('', `CATATAN REVISI (wajib diikuti): ${ctx.revisionNote}`);
  }
  // Snapshot monitoring channel di DEPAN hasil tahap sebelumnya:
  // worker teks memotong prompt 24.000 karakter, data angka nyata
  // tahap 9 tidak boleh hilang terpotong (kasus uji 23 Des 2026).
  if (ctx.analyticsContext) {
    lines.push('', '--- Snapshot monitoring channel (angka nyata agen server) ---',
      String(ctx.analyticsContext).slice(0, 4500));
  }
  for (const prev of ctx.previous ?? []) {
    if (prev?.handoff && Object.keys(prev.handoff).length) {
      lines.push(
        '',
        `--- Handoff terstruktur dari ${agentRoleByStage(prev.no)?.agent ?? `tahap ${prev.no}`} ---`,
        JSON.stringify(prev.handoff),
      );
    }
    if (prev?.result) {
      lines.push('', `--- Hasil tahap ${prev.no} (${prev.title}) ---`, String(prev.result).slice(0, stage.no === 9 ? 1200 : 6000));
    }
  }
  lines.push('', styleStandard(ctx.style));
  if (stage.key === 'qc') lines.push(styleQcStandard(ctx.style));
  lines.push('', 'TUGAS TAHAP INI:', STAGE_TASKS[stage.key] ?? stage.desc);
  // Metode youtube-agent per tahap (riset/strategi/naskah/optimasi/
  // analitik); tahap lain tidak disuntik.
  const ytMethod = youtubeAgentMethodForStage(stage.key);
  if (ytMethod) lines.push('', ytMethod);
  if (stage.key === 'analytics') {
    lines.push('', ANALYTICS_ROUTING_INSTRUCTION);
  }
  if (style.id === 'iklan-produk' && PRODUCT_AD_STAGE_TASKS[stage.key]) {
    lines.push('', 'TUGAS KHUSUS IKLAN PRODUK (mengikat, data formulir jangan diubah):',
      PRODUCT_AD_STAGE_TASKS[stage.key]);
  }
  if (style.id === 'lagu-anak-2d' && KIDS_STAGE_TASKS[stage.key]) {
    lines.push('', 'TUGAS KHUSUS LAGU ANAK 2D (mengikat, jangan ngawur):',
      KIDS_STAGE_TASKS[stage.key]);
  }
  lines.push(
    '',
    'Jawab Bahasa Indonesia, terstruktur dengan judul bagian yang jelas, ' +
      'langsung bisa dipakai tahap berikutnya. Jangan mengarang metrik atau data live.',
    HANDOFF_INSTRUCTION,
  );
  return lines.join('\n');
}
