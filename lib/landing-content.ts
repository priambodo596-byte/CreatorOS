import { supabase } from '@/lib/supabase-client';

// Konten halaman utama CreatorOS.
//
// Sumber kebenaran saat runtime adalah baris id=1 di tabel
// landing_content (Supabase), yang diedit Rio dari dashboard
// Sistem > Pengaturan > Halaman Utama. DEFAULT_LANDING_CONTENT di
// bawah identik dengan seed migrasi 20261217090000 dan dipakai
// sebagai fallback bila database kosong/gagal — halaman utama tidak
// boleh blank, dan tidak ada statistik dummy di mana pun.

export interface LandingButton {
  label: string;
  href: string;
}

export interface LandingFeature {
  icon: string;
  title: string;
  description: string;
}

export interface LandingContent {
  // Logo aplikasi hasil unggahan Rio (Pengaturan > Halaman Utama).
  // null = pakai logo bawaan (kotak primer + ikon YouTube).
  logoUrl: string | null;
  eyebrow: string;
  title: string;
  subtitle: string;
  note: string;
  primaryButton: LandingButton;
  secondaryButton: LandingButton;
  featuresTitle: string;
  featuresIntro: string;
  features: LandingFeature[];
  ctaTitle: string;
  ctaDescription: string;
  ctaPrimaryButton: LandingButton;
  ctaSecondaryButton: LandingButton;
}

// Ikon fitur yang boleh dipilih di editor. Nama harus cocok dengan
// iconMap di components/landing/landing-features.tsx.
export const LANDING_FEATURE_ICONS = [
  'TrendingUp',
  'ListChecks',
  'Scissors',
  'Captions',
  'Upload',
  'BarChart3',
  'Workflow',
  'Sparkles',
  'Video',
  'Image',
  'CalendarDays',
  'FileText',
  'Zap',
  'Search',
] as const;

export const DEFAULT_LANDING_CONTENT: LandingContent = {
  logoUrl: null,
  eyebrow: 'Workspace pribadi kreator YouTube',
  title: 'Satu workspace untuk mengelola channel YouTube-mu.',
  subtitle:
    'CreatorOS menyatukan riset tren, antrean AI Studio yang dikerjakan Muse, editor video dan clipper, transkripsi subtitle, Upload Center, analytics channel, dan automation — tanpa berpindah-pindah alat untuk satu video.',
  note: 'Workspace pribadi, bukan layanan publik — tidak ada paket berbayar atau langganan di sini.',
  primaryButton: { label: 'Masuk ke workspace', href: '/auth/sign-in' },
  secondaryButton: { label: 'Buat akun', href: '/auth/sign-up' },
  featuresTitle: 'Fitur yang benar-benar ada',
  featuresIntro:
    'Setiap fitur di samping sudah berjalan di dashboard dan dipakai untuk mengelola channel. Tidak ada fitur pajangan: yang belum ada tidak ditulis di sini.',
  features: [
    {
      icon: 'TrendingUp',
      title: 'Riset tren YouTube',
      description:
        'Lihat topik yang sedang naik, riset kata kunci, dan analisis channel lain, lalu olah hasilnya menjadi ide video dan hook.',
    },
    {
      icon: 'ListChecks',
      title: 'AI Studio',
      description:
        'Kirim pekerjaan seperti script, hook, judul, atau deskripsi ke antrean. Pekerjaan dikerjakan Muse dan hasilnya muncul kembali di halaman fitur tempat kamu memintanya, lengkap dengan statusnya.',
    },
    {
      icon: 'Scissors',
      title: 'Video Editor & AI Clipper',
      description:
        'Susun video di timeline editor, atau potong video milikmu sendiri menjadi klip vertikal pendek dari momen-momen terbaiknya.',
    },
    {
      icon: 'Captions',
      title: 'Transkripsi & subtitle',
      description:
        'Ubah suara di video menjadi teks dan file subtitle SRT/VTT berbahasa Indonesia yang siap dipakai.',
    },
    {
      icon: 'Upload',
      title: 'Upload Center',
      description:
        'Unggah video ke YouTube dari satu tempat: judul, deskripsi, thumbnail, dan subtitle diatur sebelum video diterbitkan.',
    },
    {
      icon: 'BarChart3',
      title: 'Analytics channel',
      description:
        'Pantau performa channel Pridev yang terhubung — subscriber, penayangan, dan video — dari data hasil sinkronisasi YouTube.',
    },
    {
      icon: 'Workflow',
      title: 'Automation',
      description:
        'Rangkai langkah-langkah berulang menjadi workflow, misalnya mengirim pekerjaan ke AI Studio atau memanggil webhook, dan lihat hasil setiap langkahnya.',
    },
  ],
  ctaTitle: 'Lanjutkan pekerjaan channel-mu di dashboard.',
  ctaDescription:
    'Masuk dengan akunmu untuk membuka riset, antrean AI Studio, editor video, dan analytics dalam satu tempat.',
  ctaPrimaryButton: { label: 'Masuk', href: '/auth/sign-in' },
  ctaSecondaryButton: { label: 'Buat akun', href: '/auth/sign-up' },
};

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function asButton(value: unknown, fallback: LandingButton): LandingButton {
  if (!value || typeof value !== 'object') return fallback;
  const v = value as Record<string, unknown>;
  return {
    label: asString(v.label, fallback.label),
    href: asString(v.href, fallback.href),
  };
}

function asFeatures(value: unknown): LandingFeature[] {
  if (!Array.isArray(value)) return DEFAULT_LANDING_CONTENT.features;
  const features = value
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object',
    )
    .map((item) => ({
      icon: asString(item.icon, 'Sparkles'),
      title: typeof item.title === 'string' ? item.title : '',
      description:
        typeof item.description === 'string' ? item.description : '',
    }))
    .filter((item) => item.title.trim() && item.description.trim());
  return features.length > 0 ? features : DEFAULT_LANDING_CONTENT.features;
}

// Gabungkan konten dari database dengan bawaan per-field, supaya baris
// yang tidak lengkap tidak pernah membuat halaman kosong.
export function normalizeLandingContent(raw: unknown): LandingContent {
  const d = DEFAULT_LANDING_CONTENT;
  if (!raw || typeof raw !== 'object') return d;
  const v = raw as Record<string, unknown>;
  return {
    logoUrl:
      typeof v.logoUrl === 'string' && v.logoUrl.startsWith('https://')
        ? v.logoUrl
        : null,
    eyebrow: asString(v.eyebrow, d.eyebrow),
    title: asString(v.title, d.title),
    subtitle: asString(v.subtitle, d.subtitle),
    note: asString(v.note, d.note),
    primaryButton: asButton(v.primaryButton, d.primaryButton),
    secondaryButton: asButton(v.secondaryButton, d.secondaryButton),
    featuresTitle: asString(v.featuresTitle, d.featuresTitle),
    featuresIntro: asString(v.featuresIntro, d.featuresIntro),
    features: asFeatures(v.features),
    ctaTitle: asString(v.ctaTitle, d.ctaTitle),
    ctaDescription: asString(v.ctaDescription, d.ctaDescription),
    ctaPrimaryButton: asButton(v.ctaPrimaryButton, d.ctaPrimaryButton),
    ctaSecondaryButton: asButton(v.ctaSecondaryButton, d.ctaSecondaryButton),
  };
}

export async function fetchLandingContent(): Promise<LandingContent> {
  try {
    const { data, error } = await supabase
      .from('landing_content')
      .select('content')
      .eq('id', 1)
      .maybeSingle();
    if (error || !data) return DEFAULT_LANDING_CONTENT;
    return normalizeLandingContent(data.content);
  } catch {
    return DEFAULT_LANDING_CONTENT;
  }
}

export async function saveLandingContent(
  content: LandingContent,
  editorEmail: string | null,
): Promise<{ error: string | null }> {
  const { error } = await supabase.from('landing_content').upsert(
    {
      id: 1,
      content,
      updated_at: new Date().toISOString(),
      updated_by: editorEmail,
    },
    { onConflict: 'id' },
  );
  return { error: error ? error.message : null };
}

// Apakah akun yang sedang login boleh mengubah halaman utama.
// RLS landing_editors hanya mengembalikan baris email sendiri.
export async function fetchIsLandingEditor(
  email: string | null | undefined,
): Promise<boolean> {
  if (!email) return false;
  try {
    const { data, error } = await supabase
      .from('landing_editors')
      .select('email')
      .eq('email', email)
      .maybeSingle();
    return !error && Boolean(data);
  } catch {
    return false;
  }
}

// ─── Logo aplikasi ────────────────────────────────────────────────────
// File logo disimpan di bucket publik creatoros-assets pada folder
// <user_id>/app-logo/ (konvensi policy storage: tulis hanya folder
// sendiri; migrasi 20261218160000 membatasi folder app-logo hanya
// untuk landing editor). URL publiknya disimpan di logoUrl konten
// halaman utama, yang hanya bisa diubah landing editor (RLS).
// Publik hanya membaca URL gambarnya.

export const APP_LOGO_ACCEPT = 'image/png,image/jpeg,image/svg+xml,image/webp';
export const APP_LOGO_MAX_BYTES = 2 * 1024 * 1024;

export async function uploadAppLogo(
  file: File,
  userId: string,
): Promise<{ url: string | null; error: string | null }> {
  if (!APP_LOGO_ACCEPT.split(',').includes(file.type)) {
    return { url: null, error: 'Format logo harus PNG, JPG, SVG, atau WebP.' };
  }
  if (file.size > APP_LOGO_MAX_BYTES) {
    return { url: null, error: 'Ukuran logo maksimal 2 MB.' };
  }
  const ext = (file.name.split('.').pop() ?? 'png').toLowerCase();
  const path = `${userId}/app-logo/logo-${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from('creatoros-assets')
    .upload(path, file, { upsert: false, contentType: file.type });
  if (error) return { url: null, error: error.message };
  const { data } = supabase.storage.from('creatoros-assets').getPublicUrl(path);
  return { url: data.publicUrl, error: null };
}

// Hapus file logo lama dari storage berdasarkan URL publiknya.
// Kegagalan hapus tidak menggagalkan perubahan logo (file yatim kecil).
export async function deleteAppLogoByUrl(url: string | null): Promise<void> {
  if (!url) return;
  const marker = '/storage/v1/object/public/creatoros-assets/';
  const index = url.indexOf(marker);
  if (index < 0) return;
  const path = decodeURIComponent(url.slice(index + marker.length));
  await supabase.storage.from('creatoros-assets').remove([path]).catch(() => undefined);
}

// Cache logo dalam satu sesi halaman + event supaya semua BrandMark
// dan favicon berubah bersamaan setelah Rio mengganti logo.
let logoCache: string | null | undefined;
export const APP_LOGO_EVENT = 'creatoros:app-logo';

export async function fetchAppLogoUrl(): Promise<string | null> {
  if (logoCache !== undefined) return logoCache;
  const content = await fetchLandingContent();
  logoCache = content.logoUrl;
  return logoCache;
}

export function setAppLogoCache(url: string | null): void {
  logoCache = url;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APP_LOGO_EVENT, { detail: url }));
  }
}
