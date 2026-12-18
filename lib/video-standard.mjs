/**
 * STANDAR VIDEO BERSAMA CreatorOS — satu sumber aturan untuk semua jalur:
 * preset agen, Pipeline Video, dialog Video baru, AI Studio, Editor/QC,
 * dan gerbang Approval final. Jangan menulis ulang aturan ini per menu;
 * impor dari sini agar tidak ada jalur lama yang menghasilkan slide teks
 * horizontal atau dubbing narator tunggal untuk naskah berdialog.
 * Standar Rio, 18 Des 2026.
 */
export const VIDEO_STANDARD =
  'STANDAR VIDEO CREATOROS (wajib semua jalur): ' +
  '(1) Format mengikat dimensi: vertikal 720x1280, horizontal 1280x720; bawaan Shorts/Reels vertikal. ' +
  '(2) Bila naskah punya tokoh/dialog, karakter adalah animasi vektor 2D yang BERGERAK: badan/kepala bergoyang, mata berkedip, tangan/daun bergerak, karakter aktif bergerak saat dialognya; BUKAN gambar diam yang digeser/zoom, BUKAN slide teks penuh. ' +
  '(3) Mulut karakter membuka-menutup mengikuti amplitudo suara dialognya (lip-sync). ' +
  '(4) Suara TTS BERBEDA per karakter (voice/pitch/kecepatan khas tiap tokoh), dialog bergantian sesuai naskah, TANPA narator tunggal yang membacakan semuanya; narator hanya bila naskah memang tanpa tokoh. ' +
  '(5) Teks di layar hanya subtitle/dialog singkat, tidak menutupi karakter. ' +
  '(6) Jujur soal batas: ini animasi vektor 2D lip-sync amplitudo, bukan animasi AI fotorealistik.';

export const VIDEO_QC_STANDARD =
  'QC WAJIB MENOLAK dan meminta render ulang bila: dimensi tidak sesuai format terpilih; ' +
  'karakter hanya gambar diam/tidak bergerak; mulut tidak bergerak mengikuti dialog; ' +
  'suara masih narator tunggal padahal naskah berdialog antar tokoh; adegan slide teks penuh; ' +
  'atau subtitle menutupi karakter.';

export const VIDEO_FORMATS = [
  'Shorts/Reels vertikal 30-60 detik',
  'Video vertikal 1-3 menit',
  'Video horizontal 3-8 menit',
  'Cerita chat vertikal 45-60 detik',
];

/**
 * GAYA VIDEO bernama. Gaya menentukan standar produksi + QC-nya.
 * - karakter-2d: gaya bawaan, dirender worker vektor 2D CreatorOS.
 * - vegetable-world: contoh Rio 18 Des 2026 (animasi 3D/2D premium
 *   dunia sayuran). Gaya ini WAJIB model video AI dari registry
 *   lib/video-models.mjs; tanpa provider terhubung pipeline berhenti
 *   jujur di tahap produksi, TIDAK turun diam-diam ke vektor 2D.
 */
export const VIDEO_STYLES = [
  {
    id: 'karakter-2d',
    label: 'Karakter 2D bergerak + dialog (bawaan)',
    requiresVideoModel: false,
    format: null,
  },
  {
    id: 'vegetable-world',
    label: 'Vegetable World — animasi premium tanpa dialog (model video AI)',
    requiresVideoModel: true,
    format: 'Video horizontal 3-8 menit',
  },
];

export const DEFAULT_VIDEO_STYLE_ID = 'karakter-2d';

export function videoStyleById(id) {
  return VIDEO_STYLES.find((s) => s.id === id) ?? VIDEO_STYLES[0];
}

export const VEGETABLE_WORLD_STANDARD =
  'GAYA VEGETABLE WORLD (contoh Rio, wajib bila gaya ini dipilih): ' +
  'animasi 3D/2D berkualitas tinggi dunia sayuran hidup; karakter utama ' +
  'Brokoli (ceria, pintar), Wortel (lincah, berlari/melompat), Tomat ' +
  '(lucu, ekspresif, jahil), Mentimun (santai, menari), Jagung (percaya ' +
  'diri, aksi lucu), Terong (kreatif, gerakan unik) — desain, warna, ' +
  'wajah, dan ukuran tiap karakter KONSISTEN dari awal sampai akhir, ' +
  'tidak berubah antaradegan. Semua karakter benar-benar bergerak alami: ' +
  'berjalan, berlari, melompat, menari, berputar, berinteraksi; mata ' +
  'berkedip natural; ekspresi berubah mengikuti situasi; tangan/kaki ' +
  'bergerak; BUKAN karakter diam atau sekadar bergoyang, BUKAN kumpulan ' +
  'gambar statis diberi zoom. Alur 5 adegan: taman pagi (kamera bergerak ' +
  'perlahan), perkenalan karakter, interaksi lucu (mengejar kupu-kupu), ' +
  'petualangan mini (buah bercahaya), penutup bahagia menari bersama. ' +
  'Visual premium: warna cerah, pencahayaan indah, bayangan natural, ' +
  'gerakan kamera sinematik, menarik sejak 5 detik pertama, tanpa ' +
  'kekerasan/horor. AUDIO TANPA dialog, voice over, dubbing, narasi, ' +
  'atau nyanyian: hanya musik instrumental ceria + efek suara lingkungan ' +
  '(burung, angin, daun) dan gerakan ringan/komedi. Format 16:9 ' +
  'landscape 1920x1080 (minimal 1280x720), 24-30 fps, target episode ' +
  '3-5 menit yang dirakit dari klip per adegan model video AI terpilih ' +
  'di Pengaturan > Model AI.';

export const VEGETABLE_WORLD_QC_STANDARD =
  'QC GAYA VEGETABLE WORLD WAJIB MENOLAK bila: hasil bukan dari model ' +
  'video AI terpilih (mis. vektor 2D/slide teks); desain karakter ' +
  'berubah antaradegan; karakter diam/hanya bergoyang/tidak berinteraksi; ' +
  'ada dialog, voice over, dubbing, atau narasi; dimensi bukan 16:9 ' +
  'landscape; atau musik/efek suara menutupi adegan.';

/** Standar produksi untuk gaya terpilih (dipakai prompt semua tahap). */
export function styleStandard(styleId) {
  return videoStyleById(styleId).id === 'vegetable-world'
    ? VEGETABLE_WORLD_STANDARD
    : VIDEO_STANDARD;
}

/** Standar QC untuk gaya terpilih. */
export function styleQcStandard(styleId) {
  return videoStyleById(styleId).id === 'vegetable-world'
    ? VEGETABLE_WORLD_QC_STANDARD
    : VIDEO_QC_STANDARD;
}

/**
 * Metadata render yang membuktikan standar gaya terpilih terpenuhi.
 * Vegetable World hanya lolos bila visual dari model video AI dan
 * audio tanpa dialog; gaya bawaan seperti sebelumnya.
 */
export function renderedVideoMeetsStandard(video, styleId) {
  if (!video) return false;
  const visual = String(video.visual_source || '');
  const voice = String(video.voice_source || '');
  // Klip model video AI yang valid (tanpa dialog/dubbing, musik+SFX)
  // lolos di gaya apa pun. Ini penting untuk klip tes/pilot yang
  // pipeline-nya sempat tercatat gaya bawaan: metadata hasil nyata
  // tidak boleh kalah oleh label gaya yang salah catat.
  const validAiVideo =
    visual.includes('video-ai') &&
    (voice.includes('tanpa-dialog') || voice.includes('musik-sfx'));
  if (videoStyleById(styleId).id === 'vegetable-world') {
    return validAiVideo;
  }
  return (
    validAiVideo ||
    (visual.includes('animasi') &&
      visual.includes('lipsync') &&
      (voice.includes('per-karakter') || voice === 'tanpa-suara'))
  );
}
