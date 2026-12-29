'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Lightbulb,
  Loader2,
  PenLine,
  ScanSearch,
  Clapperboard,
  Image as ImageIcon,
  Scissors,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { RecommendationToVideo } from '@/components/dashboard/recommendation-to-video';
import {
  RESEARCH_ACTION_LABEL,
  enqueueResearchAction,
  formatResearchFetchedAt,
  saveResearchBookmark,
  type ResearchAction,
  type ResearchItem,
} from '@/lib/research-processing';

type Busy = ResearchAction | 'bookmark' | null;

interface Status {
  kind: 'success' | 'error';
  message: string;
  /** Link tujuan bila relevan (mis. item Content hasil bookmark). */
  href?: string;
  hrefLabel?: string;
}

const ACTION_BUTTONS: { action: ResearchAction; icon: typeof ScanSearch }[] = [
  { action: 'pattern', icon: ScanSearch },
  { action: 'ideas', icon: Lightbulb },
  { action: 'hook', icon: PenLine },
  { action: 'script', icon: Clapperboard },
  { action: 'thumbnail', icon: ImageIcon },
  { action: 'shorts', icon: Scissors },
];

/**
 * Tombol mengolah satu item riset: analisis pola / ide konten / hook
 * orisinal lewat agen server CreatorOS (naskah/rencana Shorts masuk
 * Approval, thumbnail dirender worker), atau simpan bookmark riset di
 * Content. Status yang ditampilkan jujur: "masuk antrean" bukan "selesai",
 * dan kegagalan ditampilkan apa adanya.
 */
export function ResearchActions({
  item,
  className,
}: {
  item: ResearchItem;
  className?: string;
}) {
  const [busy, setBusy] = React.useState<Busy>(null);
  const [note, setNote] = React.useState('');
  const [status, setStatus] = React.useState<Status | null>(null);
  const [savedContentId, setSavedContentId] = React.useState<string | null>(null);

  const runAction = async (action: ResearchAction) => {
    if (busy) return;
    setBusy(action);
    setStatus(null);
    try {
      await enqueueResearchAction(action, item);
      const toApproval = action === 'script' || action === 'shorts';
      setStatus({
        kind: 'success',
        message: toApproval
          ? `“${RESEARCH_ACTION_LABEL[action]}” dikerjakan agen server. Draftnya masuk menu Approval untuk kamu setujui/revisi/tolak; tidak publish otomatis.`
          : action === 'thumbnail'
            ? '“Ide thumbnail” dikerjakan agen server, konsep terbaik dirender jadi gambar 1280x720 di Saved Thumbnails + Asset Library. Hasilnya muncul di panel hasil di halaman ini.'
            : `“${RESEARCH_ACTION_LABEL[action]}” dikerjakan agen server. Hasilnya muncul di panel hasil olah riset di halaman ini.`,
        href: toApproval ? '/dashboard/approval' : undefined,
        hrefLabel: toApproval ? 'Buka Approval' : undefined,
      });
    } catch (e) {
      setStatus({
        kind: 'error',
        message: e instanceof Error ? e.message : 'Gagal mengirim ke agen server.',
      });
    } finally {
      setBusy(null);
    }
  };

  const runBookmark = async () => {
    if (busy || savedContentId) return;
    setBusy('bookmark');
    setStatus(null);
    try {
      const saved = await saveResearchBookmark(item, note);
      setSavedContentId(saved.id);
      setStatus({
        kind: 'success',
        message: 'Tersimpan ke Content sebagai draft riset.',
        href: `/dashboard/content/detail?id=${saved.id}`,
        hrefLabel: 'Buka di Content',
      });
    } catch (e) {
      setStatus({
        kind: 'error',
        message: e instanceof Error ? e.message : 'Gagal menyimpan bookmark riset.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={cn('space-y-2', className)}>
      <p className="text-[11px] leading-snug text-muted-foreground">
        {item.scopeLabel} · data diambil {formatResearchFetchedAt(item.fetchedAt)}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {ACTION_BUTTONS.map(({ action, icon: Icon }) => (
          <Button
            key={action}
            variant="outline"
            size="sm"
            className="h-10 sm:h-8 gap-1 px-2 text-xs"
            disabled={busy !== null}
            onClick={() => void runAction(action)}
          >
            {busy === action ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Icon className="h-3 w-3" />
            )}
            {RESEARCH_ACTION_LABEL[action]}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Catatan riset (opsional)…"
          className="h-10 sm:h-8 min-w-[140px] flex-1 text-xs"
          disabled={busy !== null || savedContentId !== null}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void runBookmark();
          }}
        />
        <Button
          variant="outline"
          size="sm"
          className="h-10 sm:h-8 gap-1 px-2 text-xs"
          disabled={busy !== null || savedContentId !== null}
          onClick={() => void runBookmark()}
        >
          {busy === 'bookmark' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : savedContentId ? (
            <CheckCircle2 className="h-3 w-3 text-success" />
          ) : (
            <Bookmark className="h-3 w-3" />
          )}
          {savedContentId ? 'Tersimpan di riset' : 'Simpan ke riset'}
        </Button>
      </div>
      <RecommendationToVideo
        input={{
          sourceKey: `riset:${item.source}:${item.url ?? item.title}`,
          title: item.title,
          body: [
            item.description ?? '',
            item.channelTitle ? `Channel sumber pola: ${item.channelTitle}` : '',
            item.url ? `URL sumber pola (hanya analisis pola, jangan tiru persis): ${item.url}` : '',
            `Cakupan riset: ${item.scopeLabel}`,
          ].filter(Boolean).join('\n'),
          originLabel: 'Riset Tren',
        }}
      />
      {status && (
        <p
          className={cn(
            'flex items-start gap-1.5 text-xs leading-snug',
            status.kind === 'success' ? 'text-success' : 'text-destructive',
          )}
          role="status"
        >
          {status.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>
            {status.message}{' '}
            {status.href && (
              <Link href={status.href} className="font-medium underline">
                {status.hrefLabel ?? 'Buka'}
              </Link>
            )}
          </span>
        </p>
      )}
    </div>
  );
}
