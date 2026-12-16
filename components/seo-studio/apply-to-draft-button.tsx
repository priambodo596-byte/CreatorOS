'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { applySeoToPublishingDraft, type SeoDraftPayload } from '@/lib/seo-tools';

/**
 * Tombol "Pakai di draft publishing": membuat/memperbarui publishing_drafts
 * dari hasil SEO lalu redirect ke /dashboard/publishing?draft=<id>.
 * getPayload mengembalikan null bila belum ada hasil yang bisa dipakai.
 */
export function ApplyToDraftButton({
  getPayload,
  disabled,
  size = 'sm',
  variant = 'default',
  label = 'Pakai di draft publishing',
}: {
  getPayload: () => SeoDraftPayload | null;
  disabled?: boolean;
  size?: 'sm' | 'default';
  variant?: 'default' | 'outline' | 'secondary';
  label?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    const payload = getPayload();
    if (!payload) {
      toast({ title: 'Belum ada hasil SEO untuk dipakai', variant: 'destructive' });
      return;
    }
    setBusy(true);
    try {
      const { id, created } = await applySeoToPublishingDraft(payload);
      toast({
        title: created ? 'Draft publishing dibuat dari hasil SEO' : 'Draft publishing SEO diperbarui',
        description: 'Membuka draft di Publishing…',
      });
      router.push(`/dashboard/publishing?draft=${id}`);
    } catch (err) {
      toast({
        title: 'Gagal memakai hasil SEO di draft',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
      setBusy(false);
    }
  };

  return (
    <Button size={size} variant={variant} onClick={handleClick} disabled={disabled || busy}>
      {busy ? (
        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
      ) : (
        <Send className="mr-2 h-3.5 w-3.5" />
      )}
      {label}
    </Button>
  );
}
