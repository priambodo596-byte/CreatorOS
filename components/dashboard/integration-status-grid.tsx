'use client';

/**
 * Satu sumber status integrasi untuk Pusat Integrasi DAN Pengaturan.
 * Kedua halaman merender komponen ini, jadi status YouTube, Facebook, TikTok,
 * model AI, email, dan logo tidak pernah berbeda antarmenu: semuanya
 * dibaca dari tabel/Edge Function yang sama yang dipakai halaman
 * pengelola masing-masing, dan tombolnya menaut ke pengelola itu.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Cpu,
  Facebook,
  Image as ImageIcon,
  Loader2,
  Mail,
  Music2,
  Youtube,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase-client';
import { facebookStatus } from '@/lib/facebook';
import { tiktokStatus } from '@/lib/tiktok';
import { fetchVideoModelStatus } from '@/lib/video-model-settings';
import { emailSettingsStatus } from '@/lib/email-settings';
import { fetchAppLogoUrl } from '@/lib/landing-content';
import { TEXT_PROVIDER_LABEL } from '@/lib/text-provider';

interface StatusItem {
  key: string;
  name: string;
  icon: typeof Youtube;
  connected: boolean | null; // null = gagal dibaca
  detail: string;
  href: string;
  action: string;
}

const idr = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

// Satu sumber yang lambat/menggantung tidak boleh menahan semua kartu:
// lewat 8 detik sumber itu ditandai gagal dibaca, kartu lain tetap tampil.
function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), 8000),
    ),
  ]);
}

export function IntegrationStatusGrid() {
  const [items, setItems] = useState<StatusItem[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;

      const [yt, fb, tt, video, email, logo] = await Promise.allSettled([
        userId
          ? supabase
              .from('youtube_connections')
              .select('channel_title, connected_at')
              .eq('user_id', userId)
              .maybeSingle()
              .then((r) => {
                if (r.error) throw r.error;
                return r.data;
              })
          : Promise.resolve(null),
        withTimeout(facebookStatus()),
        withTimeout(tiktokStatus()),
        withTimeout(fetchVideoModelStatus()),
        withTimeout(emailSettingsStatus()),
        withTimeout(fetchAppLogoUrl()),
      ]);

      const next: StatusItem[] = [
        {
          key: 'youtube',
          name: 'YouTube',
          icon: Youtube,
          connected: yt.status === 'fulfilled' ? Boolean(yt.value) : null,
          detail:
            yt.status === 'fulfilled'
              ? yt.value
                ? `Channel ${yt.value.channel_title ?? 'terhubung'} — sinkronisasi, upload, dan analitik aktif.`
                : 'Belum terhubung. Hubungkan untuk sinkronisasi channel dan analitik.'
              : 'Status gagal dibaca. Buka Pusat Integrasi untuk memeriksa.',
          href: '/dashboard/automation/integrations?tab=youtube',
          action: 'Kelola di Pusat Integrasi',
        },
        {
          key: 'facebook',
          name: 'Facebook Page',
          icon: Facebook,
          connected:
            fb.status === 'fulfilled' ? Boolean(fb.value.connection) : null,
          detail:
            fb.status === 'fulfilled'
              ? fb.value.connection
                ? `Page ${fb.value.connection.selected_page_name ?? 'terhubung'} siap publish lewat API resmi.`
                : fb.value.configured
                  ? 'Aplikasi Meta sudah dikonfigurasi, Page belum terhubung. Profil pribadi tetap publish lewat Muse.'
                  : 'Belum dikonfigurasi. Profil pribadi tetap publish lewat Muse.'
              : 'Status gagal dibaca. Buka Pusat Integrasi untuk memeriksa.',
          href: '/dashboard/automation/integrations?tab=facebook',
          action: 'Kelola di Pusat Integrasi',
        },
        {
          key: 'tiktok',
          name: 'TikTok',
          icon: Music2,
          connected:
            tt.status === 'fulfilled' ? Boolean(tt.value.connection) : null,
          detail:
            tt.status === 'fulfilled'
              ? tt.value.connection
                ? `Akun ${tt.value.connection.display_name ?? 'TikTok'} terhubung. Upload draft/direct post dari Pusat Upload setelah approval-mu.`
                : tt.value.configured
                  ? 'Client key/secret tersimpan, akun TikTok belum terhubung.'
                  : 'Belum terhubung. Buat app TikTok for Developers lalu tempel client key/secret di Pusat Integrasi > TikTok.'
              : 'Status gagal dibaca. Buka Pusat Integrasi untuk memeriksa.',
          href: '/dashboard/automation/integrations?tab=tiktok',
          action: 'Kelola di Pusat Integrasi',
        },
        {
          key: 'text-ai',
          name: 'Model Teks AI',
          icon: Cpu,
          connected: true,
          detail: `Provider ${TEXT_PROVIDER_LABEL} aktif untuk agen teks (riset, naskah, analisis) lewat antrean Muse.`,
          href: '/dashboard/settings?tab=models',
          action: 'Lihat di Pengaturan > Model AI',
        },
        {
          key: 'video-ai',
          name: 'Model Video AI',
          icon: Cpu,
          connected:
            video.status === 'fulfilled' ? video.value.anyConnected : null,
          detail:
            video.status === 'fulfilled'
              ? video.value.anyConnected
                ? `Terhubung, model aktif ${video.value.activeModel}. Batas bulan ini ${idr(video.value.budget.monthlyLimitIdr)}, sisa ${idr(video.value.budget.remainingIdr)}.`
                : `Belum ada provider terhubung. Batas bulan ini ${idr(video.value.budget.monthlyLimitIdr)}, sisa ${idr(video.value.budget.remainingIdr)}; produksi memakai animasi 2D gratis.`
              : 'Status gagal dibaca. Buka Pengaturan > Model AI untuk memeriksa.',
          href: '/dashboard/settings?tab=models',
          action: 'Atur di Pengaturan > Model AI',
        },
        {
          key: 'email',
          name: 'Email Domain',
          icon: Mail,
          connected:
            email.status === 'fulfilled' ? email.value.configured : null,
          detail:
            email.status === 'fulfilled'
              ? email.value.configured
                ? `${email.value.fromAddress} terkonfigurasi${email.value.lastTest?.status ? `, tes terakhir ${email.value.lastTest.status}` : ''}. Kotak masuk dan template ada di Kotak Email.`
                : 'SMTP belum terkonfigurasi. Atur di Pengaturan Email.'
              : 'Status gagal dibaca. Buka Pengaturan Email untuk memeriksa.',
          href: '/dashboard/settings/email',
          action: 'Atur di Pengaturan Email',
        },
        {
          key: 'logo',
          name: 'Logo Aplikasi',
          icon: ImageIcon,
          connected: logo.status === 'fulfilled' ? true : null,
          detail:
            logo.status === 'fulfilled'
              ? logo.value
                ? 'Logo unggahanmu terpasang di aplikasi dan email.'
                : 'Logo bawaan CreatorOS terpasang di aplikasi dan email.'
              : 'Status gagal dibaca. Buka Pengaturan > Halaman Utama untuk memeriksa.',
          href: '/dashboard/settings/landing',
          action: 'Atur di Pengaturan > Halaman Utama',
        },
      ];
      if (!cancelled) setItems(next);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!items) {
    return (
      <div className="flex items-center gap-3 py-6">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        <span className="text-sm text-muted-foreground">
          Memuat status integrasi…
        </span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => (
        <div
          key={item.key}
          className="flex min-w-0 flex-col rounded-xl border border-border bg-muted/40 p-4"
        >
          <div className="mb-3 flex items-start justify-between gap-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
              <item.icon className="h-5 w-5" />
            </div>
            <Badge
              variant="secondary"
              className={
                item.connected
                  ? 'bg-success/15 text-success'
                  : item.connected === null
                    ? 'bg-warning/15 text-warning'
                    : ''
              }
            >
              {item.connected
                ? 'Terhubung'
                : item.connected === null
                  ? 'Gagal dibaca'
                  : 'Belum terhubung'}
            </Badge>
          </div>
          <p className="text-sm font-medium">{item.name}</p>
          <p className="mt-1 flex-1 break-words text-xs text-muted-foreground">
            {item.detail}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3 h-auto min-h-11 w-full whitespace-normal"
            asChild
          >
            <Link href={item.href}>{item.action}</Link>
          </Button>
        </div>
      ))}
    </div>
  );
}
