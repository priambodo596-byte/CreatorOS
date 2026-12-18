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

/** Metadata render yang membuktikan standar animasi berbicara terpenuhi. */
export function renderedVideoMeetsStandard(video) {
  if (!video) return false;
  const visual = String(video.visual_source || '');
  const voice = String(video.voice_source || '');
  return (
    visual.includes('animasi') &&
    visual.includes('lipsync') &&
    (voice.includes('per-karakter') || voice === 'tanpa-suara')
  );
}
