'use client';

import { Info } from 'lucide-react';
import { Card } from '@/components/ui/card';

/**
 * Honest label for Content publish/schedule: those actions only change the
 * internal status inside CreatorOS. Nothing is uploaded or published to
 * YouTube from Content — the real upload path is Publishing (Upload Center)
 * via the youtube-publish Edge Function.
 */
export function ContentStatusNotice() {
  return (
    <Card className="glass border-info/30 p-4">
      <div className="flex items-start gap-3">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-info" />
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Status internal CreatorOS saja.</span>{' '}
          Publish/Schedule di Content hanya mengubah status di dalam CreatorOS — tidak menerbitkan
          apa pun ke YouTube dan tidak ada penjadwal otomatis yang menjalankannya. Untuk upload
          nyata ke YouTube, pakai Publishing (Upload Center).
        </p>
      </div>
    </Card>
  );
}
