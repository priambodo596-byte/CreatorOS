/**
 * REGISTRY MODEL VIDEO AI CreatorOS — satu sumber daftar model video
 * untuk navtab Pengaturan > Model AI dan Agen Produksi Pipeline Video.
 *
 * Harga: perkiraan publik per detik output, dicek 18 Des 2026 dari
 * ringkasan harga API vendor (Nov–Des 2026). Harga berubah cepat;
 * UI wajib menyebutnya perkiraan dan Rio mengecek ulang di halaman
 * provider sebelum top-up. AIport menerima QRIS/e-wallet/transfer
 * rupiah; provider lain umumnya kartu/USD.
 *
 * Status terhubung TIDAK ditentukan file ini: status nyata dibaca
 * Edge Function video-model-settings dari tabel video_model_keys
 * (API key terenkripsi server-side). Tanpa key tersimpan, model
 * berstatus "belum terhubung" dan pipeline gaya yang membutuhkannya
 * berhenti jujur, tidak turun diam-diam ke vektor 2D.
 */

export const VIDEO_MODEL_PROVIDERS = [
  {
    id: 'aiport',
    name: 'AIport (QRIS)',
    note: 'Agregator pihak ketiga dengan top-up QRIS/e-wallet/transfer rupiah, tanpa kartu kredit. Sarankan top-up kecil saja untuk tes, jangan simpan saldo besar. Harga perkiraan, cek ulang sebelum top-up.',
    keyHint: 'API key dari dashboard AIport setelah daftar dan top-up kecil.',
  },
  {
    id: 'fal',
    name: 'fal.ai',
    note: 'Satu API key untuk Seedance, Kling, dan Veo. Pay-as-you-go USD (kartu); QRIS belum terverifikasi.',
    keyHint: 'API key dari dashboard fal.ai (Settings > API Keys).',
  },
  {
    id: 'runway',
    name: 'Runway',
    note: 'API langsung Runway (Gen-4.5). Berbayar USD (kartu); QRIS belum terverifikasi.',
    keyHint: 'API key dari dev.runwayml.com.',
  },
  {
    id: 'google-veo',
    name: 'Google Veo (Vertex AI)',
    note: 'Veo langsung dari Google Cloud. Butuh project + billing USD; QRIS belum terverifikasi.',
    keyHint: 'API key / kredensial Google Cloud untuk Vertex AI.',
  },
];

export const VIDEO_MODELS = [
  {
    id: 'aiport-minimax-h3-enhanced',
    provider: 'aiport',
    name: 'MiniMax H3 Enhanced 720p via AIport',
    use: 'Pilihan pilot termurah Vegetable World: karakter bergerak per adegan, bayar QRIS.',
    priceNote: 'Perkiraan ±Rp950/detik 720p — cek ulang sebelum top-up.',
    pricePerSecondIdr: 950,
    maxClip: 'pilot 6 detik per adegan',
  },
  {
    id: 'aiport-seedance-2-0-fast',
    provider: 'aiport',
    name: 'Seedance 2.0 Fast 720p via AIport',
    use: 'Kualitas Seedance lewat QRIS bila pilot MiniMax kurang; jauh lebih mahal.',
    priceNote: 'Perkiraan ±Rp3.230/detik 720p — cek ulang sebelum top-up.',
    pricePerSecondIdr: 3230,
    maxClip: 'pilot 6 detik per adegan',
  },
  {
    id: 'fal-seedance-2-5',
    provider: 'fal',
    name: 'Seedance 2.5 (ByteDance) via fal.ai',
    use: 'Karakter konsisten + gerakan alami + audio bawaan; kuat untuk animasi karakter seperti Vegetable World.',
    priceNote: 'Perkiraan ±$0,47/detik 720p di fal (±$0,23/detik di BytePlus resmi) — cek ulang sebelum top-up.',
    maxClip: 'klip s.d. ±30 detik per generasi',
  },
  {
    id: 'fal-kling-4-0',
    provider: 'fal',
    name: 'Kling 4.0 (Kuaishou) via fal.ai',
    use: 'Nilai terbaik untuk klip panjang berkarakter dengan audio bawaan; cocok episode Vegetable World per adegan.',
    priceNote: 'Perkiraan ±$0,16/detik 720p, ±$0,24/detik 1080p — cek ulang sebelum top-up.',
    maxClip: 'klip s.d. ±30 detik per generasi',
  },
  {
    id: 'fal-veo-3-1-fast',
    provider: 'fal',
    name: 'Veo 3.1 Fast (Google) via fal.ai',
    use: 'Kualitas sinematik + audio; adegan pendek premium.',
    priceNote: 'Perkiraan ±$0,10/detik 720p dengan audio — cek ulang sebelum top-up.',
    maxClip: 'klip s.d. ±8 detik per generasi',
  },
  {
    id: 'runway-gen-4-5',
    provider: 'runway',
    name: 'Runway Gen-4.5',
    use: 'Kontrol kamera dan konsistensi gaya untuk adegan sinematik.',
    priceNote: 'Harga per detik belum terverifikasi di sini — cek halaman harga Runway sebelum menyambungkan.',
    maxClip: 'klip pendek per generasi (cek batas di Runway)',
  },
  {
    id: 'google-veo-3-1',
    provider: 'google-veo',
    name: 'Veo 3.1 (Google, langsung)',
    use: 'Kualitas tertinggi Veo + audio bawaan, tanpa perantara.',
    priceNote: 'Perkiraan ±$0,40/detik dengan audio (Fast ±$0,10, Lite ±$0,05) — cek ulang sebelum top-up.',
    maxClip: 'klip s.d. ±8 detik per generasi',
  },
];

/** Model bawaan yang dipilih Agen Produksi bila Rio belum memilih. */
export const DEFAULT_VIDEO_MODEL_ID = 'fal-kling-4-0';

/**
 * BATAS KERAS VIDEO AI BERBAYAR — keputusan Rio 18 Des 2026:
 * maksimal Rp30.000/bulan selama pemasukan monet belum masuk.
 * Nilai nyata (batas, terpakai, sisa) dibaca Edge Function
 * video-model-settings dari tabel video_ai_budget_settings +
 * video_ai_usage; konstanta ini hanya bawaan dan teks aturannya.
 * Agen Produksi dan semua jalur generate berbayar WAJIB memeriksa
 * sisa batas sebelum generate: perkiraan biaya tidak boleh melewati
 * sisa; bila tercapai, berhenti jujur dan tawarkan animasi 2D gratis.
 */
export const VIDEO_AI_MONTHLY_LIMIT_IDR = 30000;

export const VIDEO_AI_BUDGET_RULE =
  'BATAS KERAS VIDEO AI BERBAYAR: maksimal Rp30.000 per bulan ' +
  '(bisa diubah Rio di Pengaturan > Model AI). Sebelum generate berbayar apa pun, ' +
  'periksa sisa batas bulan ini di navtab itu; perkiraan biaya klip/pilot tidak boleh ' +
  'melewati sisa batas. Bila batas tercapai atau biaya tidak muat, BERHENTI jujur: ' +
  'laporkan batas bulanan tercapai, jangan generate, jangan top-up, dan tawarkan ' +
  'animasi 2D bergerak gratis sebagai gantinya. Pilot Vegetable World 30 detik ' +
  '(perkiraan ±Rp28.500) tetap butuh persetujuan Rio dan hanya jalan bila biayanya ' +
  'masuk sisa batas bulan itu.';

/** @param {number} n @returns {string} */
export function formatIdr(n) {
  return 'Rp' + Number(n || 0).toLocaleString('id-ID');
}

export function videoModelById(id) {
  return VIDEO_MODELS.find((m) => m.id === id) ?? null;
}

export function videoProviderById(id) {
  return VIDEO_MODEL_PROVIDERS.find((p) => p.id === id) ?? null;
}

/**
 * PILOT VEGETABLE WORLD 30 DETIK — rencana siap jalan begitu API key
 * AIport tersambung. Belum generate apa pun: generate berbayar hanya
 * setelah Rio menyetujui pilot ini di gerbang approval, dengan batas
 * biaya di bawah. Produksi harian tetap animasi 2D bergerak bawaan.
 */
export const VEGETABLE_WORLD_PILOT = {
  id: 'vegetable-world-pilot-30d',
  label: 'Pilot Vegetable World 30 detik (5 adegan x 6 detik)',
  style: 'vegetable-world',
  provider: 'aiport',
  model: 'aiport-minimax-h3-enhanced',
  format: 'Video horizontal 3-8 menit',
  aspect: '16:9 landscape 1280x720',
  totalSeconds: 30,
  scenes: [
    { no: 1, seconds: 6, title: 'Taman pagi', prompt: 'Taman sayuran cerah pagi hari, kamera bergerak perlahan, Brokoli melompat keluar dari balik tanaman, karakter sayuran bangun dan menyapa dengan gerakan tubuh. Tanpa dialog.' },
    { no: 2, seconds: 6, title: 'Perkenalan karakter', prompt: 'Wortel berlari menghampiri Brokoli, Tomat berguling lucu, Mentimun menari, Jagung melakukan gerakan lucu, Terong berputar kreatif. Desain karakter konsisten. Tanpa dialog.' },
    { no: 3, seconds: 6, title: 'Interaksi lucu', prompt: 'Semua karakter bermain bersama mengejar kupu-kupu, melompat dan memberi reaksi lucu satu sama lain. Tanpa dialog.' },
    { no: 4, seconds: 6, title: 'Petualangan mini', prompt: 'Karakter menemukan buah bercahaya di tengah taman, penasaran dan bergerak mendekatinya bersama. Tanpa dialog.' },
    { no: 5, seconds: 6, title: 'Penutup bahagia', prompt: 'Semua karakter berkumpul menari bersama, melompat gembira, pose penutup lucu menghadap kamera. Tanpa dialog.' },
  ],
  audio: 'Musik instrumental ceria + efek suara lingkungan/gerakan saja. Tanpa dialog, voice over, dubbing, narasi, nyanyian.',
  costCapNote:
    'Batas biaya pilot: MiniMax H3 Enhanced perkiraan ±Rp950/detik x 30 detik = ±Rp28.500. ' +
    'Seedance 2.0 Fast perkiraan ±Rp3.230/detik x 30 detik = ±Rp96.900. ' +
    'Generate berbayar HANYA setelah Rio menyetujui pilot dan modelnya di gerbang approval; ' +
    'klip gagal/ulang di luar batas ini butuh persetujuan baru.',
  approvalGate:
    'Gerbang approval Rio sebelum generate berbayar: tampilkan model, 5 prompt adegan, ' +
    'dan perkiraan biaya total; agen tidak generate sebelum Rio menyetujui.',
};

export function vegetableWorldPilotText() {
  const p = VEGETABLE_WORLD_PILOT;
  return (
    `RENCANA PILOT SIAP JALAN: ${p.label}, gaya ${p.style}, provider ${p.provider}, ` +
    `model bawaan pilot ${p.model}, ${p.aspect}. Adegan: ` +
    p.scenes.map((sc) => `${sc.no}. ${sc.title} (${sc.seconds} detik): ${sc.prompt}`).join(' ') +
    ` Audio: ${p.audio} ${p.costCapNote} ${p.approvalGate} ${VIDEO_AI_BUDGET_RULE} ` +
    'Selama API key AIport belum tersambung dan Rio belum menyetujui, jangan generate; ' +
    'produksi harian tetap animasi 2D bergerak bawaan.'
  );
}
