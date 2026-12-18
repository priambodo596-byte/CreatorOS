/**
 * Lapisan orkestrasi antaragen CreatorOS (alur Rio, 17 Des 2026).
 *
 * Setiap agen punya peran resmi per tahap pipeline dan berkomunikasi
 * lewat kontrak handoff terstruktur, bukan teks bebas lepas:
 * keluaran tiap agen wajib diakhiri blok ```handoff berisi JSON
 * { keputusan, alasan, untuk_berikutnya[], risiko[] }.
 * Agen berikutnya (worker pipeline) memvalidasi kontrak itu; bila
 * tidak lengkap, pekerjaan DIKEMBALIKAN ke agen sebelumnya dengan
 * catatan kekurangan (maksimal 2x), bukan dilanjutkan asal. Semua
 * kiriman tercatat di tabel agent_messages dan terlihat di UI
 * Pipeline Video. Gerbang approval Rio tetap di tahap 3, 7, publish.
 */

export const AGENT_ROLES = [
  { stage: 1, key: 'research', agent: 'Agen Riset', role: 'Menggali tren, audiens, kompetitor, dan referensi untuk ide video.',
    inputs: ['ide video Rio', 'catatan Rio', 'format & platform tujuan'],
    outputs: ['sudut tren', 'profil audiens', 'pola kompetitor', 'rekomendasi sudut terkuat'] },
  { stage: 2, key: 'strategy', agent: 'Agen Strategist', role: 'Menentukan konsep, sudut pandang, format, dan hook dari hasil riset.',
    inputs: ['handoff Agen Riset'],
    outputs: ['konsep satu kalimat', 'hook 2 detik (3 pilihan)', 'struktur alur + detik'] },
  { stage: 3, key: 'script', agent: 'Agen Script & Storyboard', role: 'Menulis naskah siap rekam dan storyboard per adegan.',
    inputs: ['handoff Agen Strategist'],
    outputs: ['naskah lengkap', 'storyboard per adegan', 'daftar kebutuhan aset'] },
  { stage: 4, key: 'assets', agent: 'Agen Aset', role: 'Menyiapkan aset karakter animasi konsisten per tokoh: gerakan khas, profil suara berbeda per tokoh, latar adegan, musik; karakter wajib bergerak dan berbicara di layar.',
    inputs: ['handoff Agen Script & Storyboard'],
    outputs: ['daftar aset + sumbernya', 'prompt gambar siap pakai', 'yang belum terhubung ditandai jujur'] },
  { stage: 5, key: 'production', agent: 'Agen Produksi', role: 'Mengerjakan video lewat worker render sistem: animasi vektor 2D karakter bergerak, mulut lip-sync dialog, suara TTS berbeda per karakter tanpa narator tunggal, subtitle singkat, musik, dimensi mengikuti format.',
    inputs: ['handoff Agen Aset'],
    outputs: ['paket produksi siap eksekusi', 'file video bila worker render jalan'] },
  { stage: 6, key: 'qc', agent: 'Agen Editor / Quality Control', role: 'Memeriksa file hasil Agen Produksi: dimensi vs format, karakter benar-benar bergerak dan mulut lip-sync, suara berbeda per tokoh bukan narator tunggal, subtitle, klaim, risiko kebijakan; tolak karakter diam.',
    inputs: ['handoff Agen Produksi', 'naskah tahap 3'],
    outputs: ['temuan lolos/perlu perbaikan', 'perbaikan konkret', 'risiko yang ditandai'] },
  { stage: 7, key: 'optimization', agent: 'Agen Optimasi Sosial Media', role: 'Judul, deskripsi, hashtag, teks thumbnail, dan format per platform.',
    inputs: ['handoff Agen Editor/QC'],
    outputs: ['5 pilihan judul', 'caption per platform', 'teks thumbnail', 'usulan jam tayang'] },
  { stage: 8, key: 'publishing', agent: 'Agen Publishing', role: 'Menerbitkan hanya setelah approval final Rio ke platform terhubung.',
    inputs: ['approval final Rio', 'paket optimasi tahap 7', 'file video final'],
    outputs: ['draft publishing', 'link terbit setelah Rio memutuskan'] },
  { stage: 9, key: 'analytics', agent: 'Agen Analitik', role: 'Membaca performa nyata dan merekomendasikan siklus berikutnya.',
    inputs: ['data performa yang tersedia'],
    outputs: ['analisis jujur', 'rekomendasi siklus berikutnya'] },
];

export function agentRoleByStage(stage) {
  return AGENT_ROLES.find((r) => r.stage === Number(stage)) ?? null;
}

export const HANDOFF_INSTRUCTION = [
  '',
  'KONTRAK HANDOFF ANTARAGEN (wajib): akhiri jawabanmu dengan blok persis seperti ini,',
  'JSON valid di dalam pagar ```handoff:',
  '```handoff',
  '{"keputusan":"keputusan utama tahap ini dalam 1-2 kalimat","alasan":"kenapa keputusan itu diambil","untuk_berikutnya":["hal konkret yang harus dipakai/diperhatikan agen tahap berikutnya"],"risiko":["risiko atau batas data yang harus diketahui agen berikutnya"]}',
  '```',
  'Tanpa blok handoff yang lengkap, pekerjaanmu akan dikembalikan untuk dilengkapi, tidak diteruskan.',
].join('\n');

/** Ambil blok handoff JSON dari akhir keluaran agen. */
export function parseHandoff(text) {
  if (!text) return null;
  const matches = [...String(text).matchAll(/```handoff\s*([\s\S]*?)```/g)];
  if (!matches.length) return null;
  try {
    const parsed = JSON.parse(matches[matches.length - 1][1].trim());
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Validasi keluaran satu tahap sebelum diteruskan ke agen berikutnya.
 * Mengembalikan { ok, handoff, problems[] }.
 */
export function validateStageOutput(stageNo, text) {
  const problems = [];
  const body = String(text ?? '').trim();
  if (body.length < 400) {
    problems.push(`Hasil tahap ${stageNo} terlalu pendek (${body.length} karakter, minimal 400) untuk diteruskan.`);
  }
  const handoff = parseHandoff(body);
  if (!handoff) {
    problems.push('Blok handoff antaragen tidak ada atau JSON-nya tidak valid.');
  } else {
    if (!String(handoff.keputusan ?? '').trim()) problems.push('Handoff tidak berisi keputusan.');
    if (!String(handoff.alasan ?? '').trim()) problems.push('Handoff tidak berisi alasan keputusan.');
    if (!Array.isArray(handoff.untuk_berikutnya) || handoff.untuk_berikutnya.filter(Boolean).length === 0) {
      problems.push('Handoff tidak berisi arahan untuk agen berikutnya.');
    }
  }
  return { ok: problems.length === 0, handoff, problems };
}

/**
 * Peta kemampuan: fitur CreatorOS yang bisa dioperasikan AI lewat
 * antrean yang sama, dengan izin dan batasnya. status:
 * 'ai' = bisa dioperasikan agen sekarang, 'approval' = agen menyiapkan,
 * Rio memutuskan, 'belum' = belum nyata/provider belum terhubung.
 */
export const AI_CAPABILITY_MAP = [
  { feature: 'Riset tren, keyword, kompetitor', menu: 'Riset & SEO', status: 'ai',
    how: 'Agen Riset menjalankan riset Indonesia dan analisis pola lewat antrean.', limit: 'Kuota YouTube API; jangan spam riset dalam sehari.' },
  { feature: 'Konten & ide', menu: 'Konten', status: 'ai',
    how: 'Agen menyimpan ide dan draft hasil riset/script ke Content.', limit: 'Draft saja; publish tetap approval Rio.' },
  { feature: 'AI Studio (script, hook, caption, rewrite)', menu: 'AI Studio', status: 'ai',
    how: 'Job teks dijalankan worker server: DeepSeek utama, Gemini cadangan, lewat VPS Murah.', limit: 'Saldo VPS Murah dan key teks di navtab; gagal diteruskan ke Muse. AIport khusus video.' },
  { feature: 'Agen AI terjadwal + approval', menu: 'Agen AI', status: 'approval',
    how: 'Agen bekerja sesuai jadwal, hasil masuk kotak approval.', limit: 'Rio menyetujui, minta revisi, atau menolak.' },
  { feature: 'Pipeline Video 9 tahap', menu: 'Pipeline Video', status: 'approval',
    how: 'Agen per tahap berkomunikasi lewat handoff terstruktur dan saling mengoreksi.', limit: 'Gerbang approval Rio di script, hasil akhir, publish.' },
  { feature: 'AI Clipper', menu: 'Video Studio', status: 'ai',
    how: 'Worker memotong klip vertikal dari video unggahan Rio sendiri.', limit: 'Hanya video milik Rio / berhak; bukan unduhan karya orang.' },
  { feature: 'Scene & Video Editor', menu: 'Video Studio', status: 'ai',
    how: 'Deteksi scene, trim, gabung klip, ekspor MP4 lewat worker ffmpeg.', limit: 'Belum ada transisi/efek/teks di timeline.' },
  { feature: 'Subtitle / transkripsi', menu: 'Video Studio', status: 'ai',
    how: 'AssemblyAI mentranskripsi unggahan Rio jadi SRT/VTT.', limit: 'Kredit AssemblyAI; bahasa Indonesia didukung.' },
  { feature: 'Thumbnail', menu: 'Thumbnail Studio', status: 'ai',
    how: 'Render thumbnail 1280x720 dan simpan ke pustaka aset.', limit: 'Visual AI generatif belum terhubung.' },
  { feature: 'Upload Center YouTube', menu: 'Publikasi', status: 'approval',
    how: 'Agen menyiapkan judul, thumbnail, playlist, subtitle, jadwal.', limit: 'Publish hanya setelah approval Rio.' },
  { feature: 'Automation workflow', menu: 'Otomasi', status: 'ai',
    how: 'Langkah AI, webhook, delay, dan notifikasi dieksekusi worker.', limit: 'Langkah tak didukung gagal jujur, tidak dipalsukan.' },
  { feature: 'Analitik channel', menu: 'Analitik', status: 'ai',
    how: 'Agen membaca data YouTube Analytics dan merangkum rekomendasi.', limit: 'Data Analytics tertunda 2-3 hari dari Google.' },
  { feature: 'Pustaka aset & unggahan', menu: 'Aset', status: 'ai',
    how: 'Hasil agen tersimpan dan bisa dipilih menu lain dari pustaka yang sama.', limit: 'Berkas besar memakai unggahan chunked.' },
  { feature: 'Kalender & tugas', menu: 'Kalender', status: 'approval',
    how: 'Agen mengusulkan jadwal tayang dan tugas tindak lanjut.', limit: 'Jadwal final keputusan Rio.' },
  { feature: 'Editor halaman utama', menu: 'Pengaturan', status: 'approval',
    how: 'Agen bisa mengusulkan teks halaman utama lewat draft.', limit: 'Hanya akun Rio yang bisa menyimpan perubahan.' },
  { feature: 'Visual AI, video AI, voice-over provider', menu: 'Produksi', status: 'belum',
    how: 'Belum ada provider terhubung; agen menandai jujur dan memberi alternatif.', limit: 'Menunggu pilihan provider dan saldo Rio.' },
  { feature: 'Publish TikTok', menu: 'Publikasi', status: 'belum',
    how: 'Akun TikTok belum terhubung ke CreatorOS.', limit: 'Menunggu koneksi TikTok Rio.' },
];
