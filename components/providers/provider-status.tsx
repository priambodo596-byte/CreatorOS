'use client';

import * as React from 'react';
import { PlugZap, Unplug } from 'lucide-react';

import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  PROVIDER_CAPABILITIES,
  fetchProviderStatus,
  type ProviderCapability,
  type ProviderStatus,
} from '@/lib/providers';

/**
 * Status provider yang jujur untuk halaman fitur (Voice Over / Subtitles /
 * Thumbnail). Membaca konfigurasi ai_provider_keys lewat lib/providers.ts:
 * mengisi kunci + capability di Integrations Center nanti mengubah status
 * ini tanpa mengubah UI halaman fitur. Selama belum terhubung, dinyatakan
 * terang-terangan + batas pengganti antrean Muse di mesin ini.
 */
export function ProviderStatusCard({ capability }: { capability: ProviderCapability }) {
  const info = PROVIDER_CAPABILITIES[capability];
  const [status, setStatus] = React.useState<ProviderStatus | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    void fetchProviderStatus(capability).then((s) => {
      if (!cancelled) setStatus(s);
    });
    return () => {
      cancelled = true;
    };
  }, [capability]);

  const connected = status?.kind === 'key_stored_unverified';

  return (
    <Card className="bg-card border border-border shadow-xs space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {connected ? (
          <PlugZap className="h-4 w-4 text-warning" />
        ) : (
          <Unplug className="h-4 w-4 text-muted-foreground" />
        )}
        <h3 className="text-sm font-semibold">Provider {info.label}</h3>
        <Badge variant={connected ? 'outline' : 'secondary'} className="text-xs">
          {status
            ? connected
              ? 'Kunci tersimpan — belum terverifikasi'
              : capability === 'transcription'
                ? 'AssemblyAI aktif — key terverifikasi'
                : 'Belum terhubung'
            : 'Memeriksa…'}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {status?.label ?? 'Memeriksa konfigurasi provider…'}
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">{info.localFallback}</p>
      <p className="text-xs text-muted-foreground">
        {capability === 'transcription'
          ? 'Dipilih: AssemblyAI — $0,15/jam audio (Universal-2, 99 bahasa termasuk Indonesia); $50 kredit gratis. Key terpasang lewat kartu aman; belum ada yang dibayar.'
          : `Pilihan nanti (belum didaftarkan/dibayar): ${info.candidates.map((c) => `${c.name} — ${c.priceNote}`).join(' · ')}`}
      </p>
    </Card>
  );
}
