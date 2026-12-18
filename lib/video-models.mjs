/**
 * REGISTRY MODEL VIDEO AI CreatorOS — satu sumber daftar model video
 * untuk navtab Pengaturan > Model AI dan Agen Produksi Pipeline Video.
 *
 * Harga: perkiraan publik USD/detik output, dicek 18 Des 2026 dari
 * ringkasan harga API vendor (Nov–Des 2026). Harga berubah cepat;
 * UI wajib menyebutnya perkiraan dan Rio mengecek ulang di halaman
 * provider sebelum top-up. Pembayaran provider di bawah umumnya
 * kartu/USD; QRIS/rupiah BELUM terverifikasi untuk semuanya.
 *
 * Status terhubung TIDAK ditentukan file ini: status nyata dibaca
 * Edge Function video-model-settings dari tabel video_model_keys
 * (API key terenkripsi server-side). Tanpa key tersimpan, model
 * berstatus "belum terhubung" dan pipeline gaya yang membutuhkannya
 * berhenti jujur, tidak turun diam-diam ke vektor 2D.
 */

export const VIDEO_MODEL_PROVIDERS = [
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

export function videoModelById(id) {
  return VIDEO_MODELS.find((m) => m.id === id) ?? null;
}

export function videoProviderById(id) {
  return VIDEO_MODEL_PROVIDERS.find((p) => p.id === id) ?? null;
}
