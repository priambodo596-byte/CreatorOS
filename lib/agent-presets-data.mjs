/**
 * Preset agen AI siap pakai CreatorOS (data murni, dipakai UI browser dan
 * script pemasangan server-side).
 *
 * Semua preset memakai kotak approval: hasil run TIDAK diterbitkan
 * otomatis, melainkan masuk agent_approvals sebagai draft pending yang Rio
 * setujui / minta revisi / tolak di menu Agen AI. Prompt tiap preset
 * mewajibkan format keluaran JUDUL + USULAN_JAM + isi draft lengkap
 * (lihat APPROVAL_FORMAT_INSTRUCTION di automation-engine.mjs).
 */

import { APPROVAL_FORMAT_INSTRUCTION, nextRunAt } from './automation-engine.mjs';
import { VIDEO_STANDARD, VIDEO_QC_STANDARD } from './video-standard.mjs';
import { ANALYTICS_ROUTING_INSTRUCTION } from './analytics-routing.mjs';
import { youtubeAgentMethodForPreset } from './youtube-agent-method.mjs';

const CHANNEL_CONTEXT =
  'Konteks channel Rio: Facebook Antonius Prio, Instagram @pfri14, YouTube Pridev (@pridev_404). ' +
  'Jalur konten: pejuang rupiah (keseharian pekerja Indonesia), drama chat fiksi Indonesia, dan meme/lucu. ' +
  'Semua konten harus orisinal; jangan menyalin karya, judul, atau naskah kreator lain. ' +
  'Jangan mengarang metrik, angka performa, atau data yang tidak diberikan.';

function presetPrompt(task, presetKey = '') {
  const ytMethod = youtubeAgentMethodForPreset(presetKey);
  return `${task}${ytMethod ? `\n\n${ytMethod}` : ''}\n\n${CHANNEL_CONTEXT}\n\n${VIDEO_STANDARD}\n${VIDEO_QC_STANDARD}\n\n${APPROVAL_FORMAT_INSTRUCTION}`;
}

export const AGENT_PRESETS = [
  {
    preset_key: 'riset-tren',
    name: 'Agen Riset Tren',
    type: 'research',
    tier: 'kualitas',
    schedule: 'daily@06:00',
    description:
      'Riset tren dan ide konten pagi hari: pola topik yang layak dieksekusi hari ini untuk pejuang rupiah dan drama chat fiksi, lengkap dengan rekomendasi prioritas.',
    tags: ['agen-ai', 'riset-tren'],
    prompt: presetPrompt(
      'Tugasmu: riset tren konten pagi ini untuk channel Rio dan hasilkan SATU draft brief riset yang siap Rio setujui. ' +
        'Catatan jujur: kamu tidak punya akses data YouTube/TikTok live pada run ini, jadi JANGAN mengarang angka views, skor viral, atau daftar video trending spesifik. ' +
        'Bekerja dari pola yang masuk akal untuk audiens pekerja Indonesia (hari, tanggal, momen gajian/tanggal tua, musim, hari besar yang dekat bila kamu yakin tanggalnya) dan nyatakan dengan jelas mana yang perkiraan pola, bukan data. ' +
        'Isi draft wajib memuat: (1) 3 angle topik paling layak dieksekusi hari ini beserta alasan pola dan format yang cocok (Shorts/Reels 30-60 detik, drama chat, atau meme), ' +
        '(2) untuk angle terkuat: hook 3 detik pertama + garis besar isi + CTA, siap dijadikan naskah, ' +
        '(3) kata kunci/judul kerja orisinal yang layak dicoba, ' +
        '(4) hal yang sebaiknya dihindari hari ini (topik jenuh/berisiko) dan alasannya, ' +
        '(5) rekomendasi satu konten prioritas untuk dibuat lebih dulu. ' +
        'USULAN_JAM adalah jam tayang yang kamu usulkan untuk konten prioritas itu.',
      'riset-tren'
    ),
  },
  {
    preset_key: 'script-hook',
    name: 'Agen Script & Hook',
    type: 'script_generation',
    tier: 'kualitas',
    schedule: 'manual',
    description:
      'Satu naskah video pendek siap rekam lengkap dengan hook 3 detik pertama, isi per bagian, caption, dan hashtag. Jalankan manual kapan pun butuh naskah baru.',
    tags: ['agen-ai', 'script-hook'],
    prompt: presetPrompt(
      'Tugasmu: buatkan SATU naskah video pendek (30-60 detik) yang benar-benar siap rekam untuk channel Rio, pilih sendiri topik pejuang rupiah/keseharian pekerja yang paling kuat dan orisinal. ' +
        'Isi draft wajib memuat: (1) hook 3 detik pertama (kalimat persis yang diucapkan/ditampilkan), plus 2 alternatif hook, ' +
        '(2) naskah lengkap per bagian dengan penanda waktu kasar (0-3 dtk, 3-15 dtk, dst.) termasuk teks yang tampil di layar, ' +
        '(3) CTA penutup yang natural, ' +
        '(4) caption siap tempel yang panjang dan mengundang komentar (cerita singkat + pertanyaan untuk penonton), ' +
        '(5) 5-8 hashtag relevan. ' +
        'Bahasa sehari-hari pekerja Indonesia, hangat dan membumi, tanpa clickbait menipu dan tanpa janji hasil yang tidak bisa dibuktikan.',
      'script-hook'
    ),
  },
  {
    preset_key: 'konten-harian-pejuang-rupiah',
    name: 'Agen Konten Harian Pejuang Rupiah',
    type: 'script_generation',
    tier: 'murah',
    schedule: 'daily@05:30',
    description:
      'Satu konten pejuang rupiah siap pakai setiap pagi: hook, naskah pendek, caption panjang, dan hashtag, dengan sudut pandang yang berganti tiap hari.',
    tags: ['agen-ai', 'pejuang-rupiah', 'konten-harian'],
    prompt: presetPrompt(
      'Tugasmu: buatkan SATU konten harian pejuang rupiah yang siap Rio setujui pagi ini. ' +
        'Pilih sudut pandang yang segar dan spesifik (mis. ongkos sebelum gajian, bekal dari rumah, lembur, hujan di jalan pulang, kirim uang ke orang tua, tanggal tua, semangat pagi sebelum berangkat) — jangan generik, buat terasa nyata dan dekat dengan keseharian pekerja Indonesia. ' +
        'Isi draft wajib memuat: (1) hook 3 detik pertama, ' +
        '(2) naskah pendek 30-45 detik per bagian dengan teks layar, ' +
        '(3) caption panjang siap tempel yang bercerita dan mengundang penonton ikut bercerita di komentar, ' +
        '(4) 5-8 hashtag. ' +
        'Nada hangat, jujur, sedikit humor bila pas; tanpa mengarang angka gaji/harga spesifik seolah fakta, dan tanpa clickbait menipu.',
    ),
  },
  {
    preset_key: 'cerita-chat',
    name: 'Agen Cerita Chat',
    type: 'script_generation',
    tier: 'kualitas',
    schedule: 'daily@17:30',
    description:
      'Satu episode cerita chat fiksi orisinal per sore: dialog per pesan dengan indikator mengetik, cliffhanger di akhir, dan caption berisi disclosure fiksi.',
    tags: ['agen-ai', 'cerita-chat', 'fiksi'],
    prompt: presetPrompt(
      'Tugasmu: tulis SATU episode cerita chat FIKSI orisinal (karakter dan kejadian karanganmu sendiri; boleh memakai dunia Sintia & Dicka yang memang karakter fiksi Rio, atau karakter fiksi baru) yang siap dijadikan video chat muncul pesan demi pesan. ' +
        'Isi draft wajib memuat: (1) daftar pesan chat berurutan, format per baris "Nama: isi pesan", dengan penanda [mengetik...] sebelum pesan yang menegangkan, total sekitar 25-40 pesan, bahasa chat Indonesia yang natural, ' +
        '(2) akhir episode WAJIB cliffhanger yang membuat penonton penasaran, tetapi JANGAN menjanjikan tanggal/jam episode lanjutan (tidak ada janji "besok" atau tanggal tertentu), ' +
        '(3) caption siap tempel yang panjang dan mengundang komentar, dan caption itu WAJIB memuat disclosure bahwa ini cerita fiksi (mis. "Cerita fiksi untuk hiburan") — disclosure hanya di caption, bukan di dalam pesan chat, ' +
        '(4) usulan musik latar bebas hak cipta yang cocok (sebut jenis/suasana, bukan lagu berhak cipta tertentu). ' +
        'Cerita harus orisinal, tidak meniru chat viral atau karya orang lain, dan tidak disajikan seolah kejadian nyata.',
    ),
  },
  {
    preset_key: 'editor',
    name: 'Agen Editor',
    type: 'content_editing',
    tier: 'kualitas',
    schedule: 'manual',
    description:
      'Tahap Quality Control (langkah 6 pipeline konten Rio, setelah produksi dan sebelum optimasi media sosial): menyunting draft yang sudah ada (script, caption, cerita chat, hook) menjadi versi siap tayang — bahasa dan alur diperbaiki, hook ditajamkan, 3 pilihan judul dan teks thumbnail, bagian berisiko ditandai, plus catatan perubahan. Tempel draft saat menjalankan; hasil masuk kotak approval.',
    tags: ['agen-ai', 'editor', 'sunting'],
    prompt: presetPrompt(
      'Tugasmu: SUNTING draft yang diberikan Rio pada run ini menjadi versi siap tayang. Draft aslinya ada di bagian "Draft yang harus disunting" pada prompt ini; bila bagian itu kosong/tidak ada, katakan terus terang di isi draft bahwa tidak ada draft yang diberikan dan jangan mengarang draft pengganti. ' +
        'Aturan sunting: (1) perbaiki bahasa, ejaan, dan alur supaya enak dibaca/didengar, tanpa mengubah makna, fakta, dan gaya khas penulisnya; jangan menambah fakta, angka, atau klaim baru yang tidak ada di draft. ' +
        '(2) Tajamkan hook 2 detik pertama: kalimat pembuka harus langsung menarik tanpa clickbait menipu. ' +
        '(3) Rapikan caption menjadi caption panjang siap tempel yang bercerita dan mengundang komentar; untuk cerita chat fiksi, caption WAJIB memuat disclosure fiksi (mis. "Cerita fiksi untuk hiburan") hanya di caption, bukan di dalam pesan chat, dan akhir cerita tetap cliffhanger tanpa janji tanggal/jam lanjutan. ' +
        '(4) Beri 3 pilihan judul orisinal dan 1 usulan teks thumbnail singkat (maksimal 5 kata). ' +
        '(5) Tandai bagian berisiko bila ada: klaim berlebihan/tidak terbukti, janji tanggal, kata yang bisa memicu kebijakan platform, atau bagian yang terasa meniru karya orang lain — sebutkan kutipannya dan saran perbaikannya, dan hasil editmu harus sudah menerapkan perbaikan itu. ' +
        'Isi draft hasil edit wajib memuat berurutan: (a) hasil edit lengkap siap tayang (script/dialog/caption sesuai bentuk draft aslinya), (b) 3 pilihan judul + teks thumbnail, (c) bagian berisiko yang ditemukan (atau nyatakan tidak ada), (d) catatan perubahan singkat: apa saja yang kamu ubah dan kenapa. ' +
        'JUDUL adalah judul pilihan terkuatmu. USULAN_JAM adalah jam tayang yang kamu usulkan untuk konten hasil edit ini.',
    ),
  },
  {
    preset_key: 'analitik-channel',
    name: 'Agen Analitik Channel',
    type: 'analytics_analysis',
    tier: 'kualitas',
    schedule: 'weekly@1 07:00',
    description:
      'Monitoring mingguan channel setiap Senin pagi oleh agen server: membaca angka nyata YouTube Pridev (28 hari vs sebelumnya, Shorts vs panjang) dan Facebook Page bila terhubung, lalu merekomendasikan siklus berikutnya. Instagram/profil pribadi dinyatakan jujur bila tidak terukur.',
    tags: ['agen-ai', 'analitik-channel'],
    prompt: presetPrompt(
      'Tugasmu: buat draft tinjauan analitik mingguan channel Rio (Facebook Antonius Prio, Instagram @pfri14, YouTube Pridev) yang siap Rio setujui Senin pagi. ' +
        'Agen server CreatorOS menyuntikkan SNAPSHOT MONITORING CHANNEL berisi angka nyata (YouTube segar dari API, Facebook Page bila terhubung) ke prompt run ini. WAJIB: sebut tanggal cek snapshot, pakai angkanya apa adanya, bandingkan 28 hari terakhir vs 28 hari sebelumnya, bandingkan Shorts vs video panjang (total dan median views), sebut video teratas dan upload terbaru, dan nilai apakah format/judul/hook yang jalan perlu diteruskan. ' +
        'Untuk platform yang snapshot nyatakan tidak ada angka (mis. Instagram/profil pribadi Facebook), katakan jujur tidak terukur di CreatorOS dan jangan mengarang angka. ' +
        'Akhiri dengan: (1) 3 eksperimen konten konkret minggu ini (hipotesis, format, jam tayang WIB yang dicoba, tanda berhasil dari angka), (2) yang harus dihentikan/diubah, (3) satu prioritas utama minggu ini, (4) rekomendasi siklus produksi berikutnya yang konkret. ' +
        'USULAN_JAM adalah jam yang kamu usulkan Rio membaca/menindaklanjuti tinjauan ini. ' +
        ANALYTICS_ROUTING_INSTRUCTION,
      'analitik-channel'
    ),
  },
];

/** ai_agents insert row for one preset (browser adds nothing; user_id explicit). */
export function presetAgentRow(preset, userId, from = new Date()) {
  return {
    user_id: userId,
    name: preset.name,
    type: preset.type,
    description: preset.description,
    config: {
      preset_key: preset.preset_key,
      approval: true,
      tier: preset.tier,
      tags: preset.tags,
      prompt: preset.prompt,
    },
    schedule: preset.schedule,
    next_run_at: nextRunAt(preset.schedule, from),
    status: 'idle',
    progress: 0,
  };
}

export function presetByKey(presetKey) {
  return AGENT_PRESETS.find((p) => p.preset_key === presetKey) ?? null;
}
