import { NAV_SECTIONS, type NavItem } from '@/lib/nav-config';

/**
 * Lapisan presentasi navigasi dashboard.
 *
 * Sumber menu tetap `lib/nav-config.ts` (href & ikon tidak diubah di sini).
 * File ini hanya mengelompokkan ulang menu yang benar-benar ada dan memberi
 * label Bahasa Indonesia yang jelas untuk sidebar, breadcrumb topbar, dan
 * palet perintah (Ctrl+K) agar ketiganya selalu konsisten.
 *
 * Menu baru di nav-config yang belum terpetakan tidak akan hilang: ia
 * otomatis muncul di grup "Sistem" dengan label aslinya sampai dipetakan.
 */

export interface NavGroupItem extends NavItem {
  /** Label tampilan Bahasa Indonesia. */
  label: string;
}

export interface NavSubGroup {
  /** Judul sub-grup; kosong berarti item langsung di bawah grup. */
  title: string;
  items: NavGroupItem[];
}

export interface NavGroup {
  title: string;
  subGroups: NavSubGroup[];
}

/** [href, label Bahasa Indonesia] — href harus sama persis dengan nav-config. */
type ItemSpec = readonly [href: string, label: string];

const GROUP_SPECS: { title: string; subGroups: { title: string; items: ItemSpec[] }[] }[] = [
  {
    title: 'Utama',
    subGroups: [
      {
        title: '',
        items: [
          ['/dashboard', 'Dashboard'],
          ['/dashboard/approval', 'Approval'],
          ['/dashboard/email', 'Kotak Email'],
          // Khusus pemilik; sidebar menyembunyikannya untuk akun lain.
          ['/dashboard/users', 'Pengguna'],
          // Di grup Utama agar ketemu dari HP tanpa scroll jauh ke Sistem.
          ['/dashboard/automation/integrations', 'Pusat Integrasi'],
          ['/dashboard/projects', 'Proyek'],
          ['/dashboard/calendar', 'Kalender Konten'],
          ['/dashboard/tasks', 'Tugas'],
        ],
      },
    ],
  },
  {
    title: 'Konten',
    subGroups: [
      {
        title: '',
        items: [
          ['/dashboard/content', 'Semua Konten'],
          ['/dashboard/content/draft', 'Draf'],
          ['/dashboard/content/scheduled', 'Terjadwal'],
          ['/dashboard/content/published', 'Sudah Terbit'],
          ['/dashboard/content/archived', 'Arsip'],
          ['/dashboard/content/categories', 'Kategori'],
          ['/dashboard/content/tags', 'Tag'],
          ['/dashboard/content/playlists', 'Playlist'],
          ['/dashboard/content/trash', 'Sampah'],
        ],
      },
    ],
  },
  {
    title: 'Produksi',
    subGroups: [
      {
        title: 'AI Studio',
        items: [
          ['/dashboard/ai-studio?mode=chat', 'Chat AI'],
          ['/dashboard/ai-studio?mode=script', 'Generator Naskah'],
          ['/dashboard/ai-studio?mode=storyboard', 'Storyboard'],
          ['/dashboard/ai-studio?mode=hooks', 'Generator Hook'],
          ['/dashboard/ai-studio?mode=cta', 'Generator CTA'],
          ['/dashboard/ai-studio?mode=rewrite', 'Tulis Ulang Naskah'],
          ['/dashboard/ai-studio?mode=translate', 'Terjemahkan Naskah'],
        ],
      },
      {
        title: 'Video Studio',
        items: [
          ['/dashboard/video-studio', 'Editor Video'],
          ['/dashboard/video-studio/trending', 'Video Tren'],
          ['/dashboard/video-studio/analyzer', 'Analisis Video'],
          ['/dashboard/video-studio/clipper', 'AI Clipper'],
          ['/dashboard/video-studio/viral-finder', 'Pencari Momen Viral'],
          ['/dashboard/video-studio/hook-analyzer', 'Analisis Hook'],
          ['/dashboard/video-studio/scene-editor', 'Editor Adegan'],
          ['/dashboard/video-studio/subtitles', 'Subtitle'],
          ['/dashboard/video-studio/voiceover', 'Voice Over'],
          ['/dashboard/video-studio/broll', 'Pustaka B-Roll'],
          ['/dashboard/video-studio/music', 'Pustaka Musik'],
          ['/dashboard/video-studio/download', 'Unduh & Simpan Video'],
        ],
      },
      {
        title: 'Thumbnail Studio',
        items: [
          ['/dashboard/thumbnail-studio', 'Generator Thumbnail'],
          ['/dashboard/thumbnail-studio/editor', 'Editor Thumbnail'],
          ['/dashboard/thumbnail-studio/ab-testing', 'Uji A/B'],
          ['/dashboard/thumbnail-studio/brand-kit', 'Brand Kit'],
          ['/dashboard/thumbnail-studio/asset-library', 'Pustaka Aset'],
        ],
      },
      {
        title: 'Aset',
        items: [
          ['/dashboard/assets', 'Pustaka Media'],
          ['/dashboard/assets/brand', 'Aset Brand'],
          ['/dashboard/assets/templates', 'Template'],
          ['/dashboard/assets/exports', 'Ekspor'],
        ],
      },
    ],
  },
  {
    title: 'Riset & SEO',
    subGroups: [
      {
        title: 'Riset',
        items: [
          ['/dashboard/research', 'Topik Tren'],
          ['/dashboard/research/keywords', 'Riset Kata Kunci'],
          ['/dashboard/research/competitors', 'Analisis Kompetitor'],
          ['/dashboard/research/viral-score', 'Skor Viral'],
        ],
      },
      {
        title: 'SEO Studio',
        items: [
          ['/dashboard/seo-studio', 'Optimasi SEO'],
          ['/dashboard/seo-studio/titles', 'Generator Judul'],
          ['/dashboard/seo-studio/descriptions', 'Generator Deskripsi'],
          ['/dashboard/seo-studio/tags', 'Generator Tag'],
          ['/dashboard/seo-studio/hashtags', 'Generator Hashtag'],
          ['/dashboard/seo-studio/chapters', 'Generator Bab'],
          ['/dashboard/seo-studio/keywords', 'Kata Kunci SEO'],
          ['/dashboard/seo-studio/analytics', 'Analitik SEO'],
        ],
      },
    ],
  },
  {
    title: 'Publikasi & Analitik',
    subGroups: [
      {
        title: 'Publikasi',
        items: [
          ['/dashboard/publishing', 'Upload Center'],
          ['/dashboard/publishing/schedule', 'Jadwal Publikasi'],
        ],
      },
      {
        title: 'Analitik',
        items: [
          ['/dashboard/analytics', 'Ringkasan Analitik'],
          ['/dashboard/analytics/revenue', 'Pendapatan'],
          ['/dashboard/analytics/audience', 'Audiens'],
          ['/dashboard/analytics/retention', 'Retensi Penonton'],
        ],
      },
    ],
  },
  {
    title: 'Sistem',
    subGroups: [
      {
        title: 'Otomasi',
        items: [
          ['/dashboard/automation', 'Pembuat Workflow'],
          ['/dashboard/automation/agent', 'Agen AI'],
          ['/dashboard/automation/pipeline', 'Pipeline Video'],
          ['/dashboard/automation/jobs', 'Job Terjadwal'],
          ['/dashboard/automation/webhooks', 'Webhook'],
          ['/dashboard/automation/logs', 'Log Aktivitas'],
        ],
      },
      {
        title: 'Pengaturan',
        items: [
          ['/dashboard/settings', 'Pengaturan'],
          ['/dashboard/settings/email', 'Pengaturan Email'],
          ['/dashboard/settings/landing', 'Halaman Utama'],
          ['/dashboard/settings/team', 'Manajemen Tim'],
          ['/dashboard/settings/api-keys', 'API Key'],
          ['/dashboard/settings/audit-logs', 'Log Audit'],
          ['/dashboard/settings/storage', 'Penyimpanan'],
          ['/dashboard/help', 'Bantuan'],
        ],
      },
    ],
  },
];

const ITEM_BY_HREF = new Map<string, NavItem>(
  NAV_SECTIONS.flatMap((section) => section.items).map((item) => [item.href, item]),
);

function buildGroups(): NavGroup[] {
  const mapped = new Set<string>();
  const groups: NavGroup[] = GROUP_SPECS.map((group) => ({
    title: group.title,
    subGroups: group.subGroups.map((sub) => ({
      title: sub.title,
      items: sub.items.flatMap(([href, label]) => {
        const source = ITEM_BY_HREF.get(href);
        if (!source) return [];
        mapped.add(href);
        // Badge "New" lama dibuang: bukan informasi yang berguna lagi.
        return [{ ...source, label, badge: undefined }];
      }),
    })),
  }));

  const unmapped = [...ITEM_BY_HREF.values()].filter((item) => !mapped.has(item.href));
  if (unmapped.length > 0) {
    groups[groups.length - 1].subGroups.push({
      title: 'Lainnya',
      items: unmapped.map((item) => ({ ...item, badge: undefined })),
    });
  }
  return groups;
}

export const NAV_GROUPS: NavGroup[] = buildGroups();

export interface ActiveNav {
  groupTitle: string;
  subGroupTitle: string;
  item: NavGroupItem;
}

function splitHref(href: string): { path: string; query: string } {
  const [path, query = ''] = href.split('?');
  return { path, query };
}

/**
 * Menentukan menu aktif dari pathname + query string saat ini.
 * Kecocokan terpanjang menang, jadi /dashboard/content/draft mengaktifkan
 * "Draf" (bukan "Semua Konten"), dan mode AI Studio dibedakan dari query.
 */
export function findActiveNav(pathname: string, search: string): ActiveNav | null {
  let best: (ActiveNav & { score: number }) | null = null;

  for (const group of NAV_GROUPS) {
    for (const sub of group.subGroups) {
      for (const item of sub.items) {
        const { path, query } = splitHref(item.href);
        let score = -1;
        if (query) {
          if (pathname === path && search.replace(/^\?/, '') === query) score = path.length + query.length;
        } else if (path === '/dashboard') {
          if (pathname === path) score = path.length;
        } else if (pathname === path || pathname.startsWith(`${path}/`)) {
          score = path.length;
        }
        if (score >= 0 && (!best || score > best.score)) {
          best = { groupTitle: group.title, subGroupTitle: sub.title, item, score };
        }
      }
    }
  }

  if (!best) return null;
  const { score: _score, ...active } = best;
  return active;
}
