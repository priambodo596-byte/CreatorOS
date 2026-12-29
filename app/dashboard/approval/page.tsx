'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Check, ChevronDown, ChevronUp, ClipboardCheck, Download, ExternalLink, Film,
  Loader2, PencilLine, RefreshCw, X,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageHeader, EmptyState, ErrorState, LoadingState } from '@/components/dashboard/shared';
import { cn } from '@/lib/utils';
import {
  fetchApprovalInbox, fetchRecentDecisions, APPROVAL_KIND_LABEL,
  type ApprovalInboxItem, type ApprovalItemKind, type ApprovalDecision,
} from '@/lib/approval-inbox';
import {
  approveApproval, rejectApproval, requestRevision, type ApproveMode,
} from '@/lib/agent-approvals';
import {
  approveStage, approveFinal, reviseStage, rejectPipeline,
} from '@/lib/video-pipeline';
import { TEXT_TIER_LABEL, type TextTier } from '@/lib/text-provider';
import { RecommendationToVideo } from '@/components/dashboard/recommendation-to-video';
import { analyticsOriginLabel } from '@/lib/analytics-routing.mjs';

/**
 * Menu Approval tersendiri: satu kotak masuk untuk semua keputusan Rio —
 * draft agen, gerbang pipeline (script/final), dan item siap publish.
 * Aksi memakai logika yang sama persis dengan menu asal, jadi status di
 * Agen AI / Pipeline Video ikut berubah. Tidak ada yang terbit otomatis.
 */

function formatWib(dateStr: string | null): string {
  if (!dateStr) return '—';
  return (
    new Date(dateStr).toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

function providerBadge(provider: Record<string, unknown> | null): string | null {
  if (!provider || typeof provider !== 'object') return null;
  const parts: string[] = [];
  if (provider.provider === 'muse') parts.push('Dikerjakan Muse');
  else if (provider.model) parts.push(`VPS Murah · ${String(provider.model)}`);
  const tier = provider.tier;
  if (typeof tier === 'string' && TEXT_TIER_LABEL[tier as TextTier]) {
    parts.push(TEXT_TIER_LABEL[tier as TextTier]);
  }
  const usage = provider.usage as Record<string, unknown> | undefined;
  if (typeof usage?.total_tokens === 'number') {
    parts.push(`${usage.total_tokens.toLocaleString('id-ID')} token`);
  }
  return parts.length ? parts.join(' · ') : null;
}

type Filter = 'all' | ApprovalItemKind;
type SortOrder = 'newest' | 'oldest';

export default function ApprovalPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<ApprovalInboxItem[]>([]);
  const [decisions, setDecisions] = useState<ApprovalDecision[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<SortOrder>('newest');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [approveModes, setApproveModes] = useState<Record<string, ApproveMode>>({});
  const [revisionTarget, setRevisionTarget] = useState<ApprovalInboxItem | null>(null);
  const [revisionNote, setRevisionNote] = useState('');

  const load = useCallback(async () => {
    try {
      const [inbox, recent] = await Promise.all([fetchApprovalInbox(), fetchRecentDecisions()]);
      setItems(inbox);
      setDecisions(recent);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membaca kotak approval.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => clearInterval(timer);
  }, [load]);

  const visible = useMemo(() => {
    const filtered = filter === 'all' ? items : items.filter((i) => i.kind === filter);
    return [...filtered].sort((a, b) =>
      sort === 'newest'
        ? b.createdAt.localeCompare(a.createdAt)
        : a.createdAt.localeCompare(b.createdAt),
    );
  }, [items, filter, sort]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: items.length, agent: 0, 'pipeline-gate': 0, publish: 0 };
    for (const i of items) c[i.kind] += 1;
    return c;
  }, [items]);

  async function act(item: ApprovalInboxItem, fn: () => Promise<string>) {
    setBusyKey(item.key);
    try {
      const message = await fn();
      toast({ title: 'Keputusan tercatat', description: message });
      await load();
    } catch (e) {
      toast({
        title: 'Gagal',
        description: e instanceof Error ? e.message : 'Terjadi kesalahan.',
        variant: 'destructive',
      });
    } finally {
      setBusyKey(null);
    }
  }

  function approve(item: ApprovalInboxItem) {
    void act(item, async () => {
      if (item.kind === 'agent' && item.approval) {
        const mode = approveModes[item.key] ?? 'draft';
        const result = await approveApproval(item.approval, mode);
        return result.scheduledAt
          ? `"${item.title}" masuk Content + Publishing sebagai draft dengan usulan jam ${formatWib(result.scheduledAt)}. Belum terbit.`
          : `"${item.title}" masuk Content + Publishing sebagai draft. Belum terbit.`;
      }
      if (item.kind === 'pipeline-gate' && item.pipeline && item.stage) {
        if (item.stage.stage_no === 7) {
          await approveFinal(item.pipeline, item.pipeline.publish_at);
          return 'Approval final tercatat. Draft Content + Publishing dibuat; publish tetap menunggu keputusanmu.';
        }
        await approveStage(item.pipeline, item.stage.stage_no);
        return `Tahap ${item.stage.stage_no} disetujui, pipeline lanjut ke tahap berikutnya.`;
      }
      throw new Error('Item ini tidak bisa disetujui dari sini.');
    });
  }

  function reject(item: ApprovalInboxItem) {
    void act(item, async () => {
      if (item.kind === 'agent' && item.approval) {
        await rejectApproval(item.approval);
        return `"${item.title}" ditolak dan tidak masuk Content.`;
      }
      if (item.pipeline) {
        await rejectPipeline(item.pipeline);
        return 'Pipeline dihentikan.';
      }
      throw new Error('Item ini tidak bisa ditolak dari sini.');
    });
  }

  async function submitRevision() {
    const item = revisionTarget;
    if (!item) return;
    if (!revisionNote.trim()) {
      toast({ title: 'Catatan revisi wajib diisi', variant: 'destructive' });
      return;
    }
    setRevisionTarget(null);
    const note = revisionNote;
    setRevisionNote('');
    await act(item, async () => {
      if (item.kind === 'agent' && item.approval) {
        await requestRevision(item.approval, note);
        return 'Revisi diminta. Agen menjalankan ulang dan hasilnya masuk kotak approval lagi.';
      }
      if (item.kind === 'pipeline-gate' && item.pipeline && item.stage) {
        await reviseStage(item.pipeline, item.stage.stage_no, note);
        return `Revisi tahap ${item.stage.stage_no} diminta. Agen tahap itu menjalankan ulang dengan catatanmu.`;
      }
      throw new Error('Item ini tidak bisa direvisi dari sini.');
    });
  }

  if (loading) return <LoadingState message="Memuat kotak approval…" />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Approval"
        description="Satu kotak masuk untuk semua keputusanmu: draft agen, gerbang pipeline, dan item siap publish. Tidak ada yang terbit sebelum kamu setujui."
        actions={
          <Button variant="outline" size="sm" className="h-11 lg:h-9" onClick={() => void load()}>
            <RefreshCw className="mr-1.5 h-4 w-4" /> Muat ulang
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <ClipboardCheck className="h-5 w-5 text-primary" aria-hidden />
        <span className="text-sm font-medium">
          {items.length} menunggu keputusan
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
            <SelectTrigger className="h-11 w-44 lg:h-9" aria-label="Filter jenis approval">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua ({counts.all})</SelectItem>
              <SelectItem value="agent">Draft agen ({counts.agent})</SelectItem>
              <SelectItem value="pipeline-gate">Gerbang pipeline ({counts['pipeline-gate']})</SelectItem>
              <SelectItem value="publish">Siap publish ({counts.publish})</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={(v) => setSort(v as SortOrder)}>
            <SelectTrigger className="h-11 w-36 lg:h-9" aria-label="Urutan approval">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Terbaru dulu</SelectItem>
              <SelectItem value="oldest">Terlama dulu</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="Tidak ada yang menunggu approval"
          description="Draft dari agen terjadwal, gerbang pipeline, dan item siap publish akan muncul di sini untuk kamu putuskan."
        />
      ) : (
        <div className="space-y-3">
          {visible.map((item) => {
            const isExpanded = expanded.has(item.key);
            const badge = providerBadge(item.provider);
            const busy = busyKey === item.key;
            const mode = approveModes[item.key] ?? 'draft';
            return (
              <Card key={item.key} className="space-y-3 border border-border bg-card p-4 shadow-xs md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="text-[11px]">
                        {APPROVAL_KIND_LABEL[item.kind]}
                      </Badge>
                      {badge && (
                        <Badge variant="outline" className="text-[11px]">{badge}</Badge>
                      )}
                      {analyticsOriginLabel(
                        (item.provider?.analytics_origin as Record<string, unknown>) ?? null,
                      ) && (
                        <Badge variant="outline" className="border-teal-700/40 text-[11px] text-teal-700">
                          {analyticsOriginLabel(
                            item.provider?.analytics_origin as Record<string, unknown>,
                          )}
                        </Badge>
                      )}
                    </div>
                    <h2 className="mt-1.5 font-display text-base font-semibold leading-snug [overflow-wrap:anywhere]">
                      {item.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {item.source} · masuk {formatWib(item.createdAt)}
                      {item.suggestedAt ? ` · usulan jam ${formatWib(item.suggestedAt)}` : ''}
                      {' · '}
                      <Link href={item.originHref} className="font-medium text-primary hover:underline">
                        {item.originLabel}
                      </Link>
                    </p>
                  </div>
                </div>

                {item.pipeline && (item.kind === 'publish' || item.stage?.stage_no === 7) && (
                  item.video?.public_url ? (
                    <div className="rounded-lg border border-teal-700/30 bg-teal-700/5 p-3">
                      <p className="flex items-center gap-2 text-sm font-medium">
                        <Film className="h-4 w-4 text-teal-700" /> Hasil video untuk direview
                        {item.video.duration_seconds
                          ? ` · ${Math.round(item.video.duration_seconds)} detik`
                          : ''}
                        {item.video.width && item.video.height
                          ? ` · ${item.video.width}x${item.video.height}`
                          : ''}
                      </p>
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src={item.video.public_url}
                        style={{
                          aspectRatio:
                            item.video.width && item.video.height
                              ? `${item.video.width} / ${item.video.height}`
                              : '9 / 16',
                        }}
                        className={`mx-auto mt-2 w-full rounded-lg bg-black ${
                          item.video.width && item.video.height && item.video.width > item.video.height
                            ? 'max-w-[560px]'
                            : 'max-w-[320px]'
                        }`}
                      />
                      <div className="mt-2 flex justify-center">
                        <Button asChild variant="outline" className="h-11 lg:h-10">
                          <a href={item.video.public_url} download target="_blank" rel="noreferrer">
                            <Download className="mr-1.5 h-4 w-4" /> Unduh MP4
                          </a>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                      <p className="font-medium">File video belum jadi</p>
                      <p className="text-muted-foreground">
                        Render MP4 dari storyboard masih dikerjakan worker. Approval
                        final dibuka setelah videonya bisa kamu putar di sini.
                      </p>
                    </div>
                  )
                )}

                <div
                  className={cn(
                    'whitespace-pre-wrap break-words rounded-lg bg-muted/30 p-3 text-sm text-foreground [overflow-wrap:anywhere]',
                    !isExpanded && 'line-clamp-6',
                  )}
                >
                  {item.body}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-10 px-2 text-xs lg:h-8"
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(item.key)) next.delete(item.key);
                      else next.add(item.key);
                      return next;
                    })
                  }
                >
                  {isExpanded ? (
                    <><ChevronUp className="mr-1 h-3.5 w-3.5" /> Tutup pratinjau</>
                  ) : (
                    <><ChevronDown className="mr-1 h-3.5 w-3.5" /> Lihat isi penuh</>
                  )}
                </Button>

                {item.kind === 'agent' && item.approval && (
                  <RecommendationToVideo
                    input={{
                      sourceKey: `agent-approval:${item.approval.id}`,
                      title: item.title,
                      body: item.body,
                      originLabel: item.source,
                    }}
                  />
                )}

                <div className="flex flex-col gap-3 border-t border-border/30 pt-3 sm:flex-row sm:flex-wrap sm:items-end">
                  {item.kind === 'agent' && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Saat disetujui</Label>
                      <Select
                        value={mode}
                        onValueChange={(v) =>
                          setApproveModes((prev) => ({ ...prev, [item.key]: v as ApproveMode }))
                        }
                      >
                        <SelectTrigger className="h-11 w-full sm:w-56 lg:h-10">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="draft">Draft saja</SelectItem>
                          <SelectItem value="suggested" disabled={!item.suggestedAt}>
                            Pakai usulan jam
                            {item.suggestedAt ? ` (${formatWib(item.suggestedAt)})` : ' (tidak ada usulan)'}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {item.kind !== 'publish' && (
                      <Button
                        className="h-11 lg:h-10"
                        disabled={
                          busy ||
                          (item.kind === 'pipeline-gate' &&
                            item.stage?.stage_no === 7 &&
                            !item.video?.public_url)
                        }
                        title={
                          item.kind === 'pipeline-gate' &&
                          item.stage?.stage_no === 7 &&
                          !item.video?.public_url
                            ? 'Menunggu file video MP4 selesai dirender'
                            : undefined
                        }
                        onClick={() => approve(item)}
                      >
                        {busy ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <Check className="mr-1.5 h-4 w-4" />
                        )}
                        {item.kind === 'pipeline-gate' && item.stage?.stage_no === 7
                          ? 'Setujui final'
                          : 'Setujui'}
                      </Button>
                    )}
                    {item.kind === 'publish' && (
                      <Button asChild className="h-11 lg:h-10">
                        <Link href="/dashboard/publishing">
                          <ExternalLink className="mr-1.5 h-4 w-4" /> Buka Upload Center
                        </Link>
                      </Button>
                    )}
                    {item.kind !== 'publish' && (
                      <Button
                        variant="outline"
                        className="h-11 lg:h-10"
                        disabled={busy}
                        onClick={() => {
                          setRevisionTarget(item);
                          setRevisionNote('');
                        }}
                      >
                        <PencilLine className="mr-1.5 h-4 w-4" /> Minta revisi
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      className="h-11 text-destructive hover:text-destructive lg:h-10"
                      disabled={busy}
                      onClick={() => reject(item)}
                    >
                      <X className="mr-1.5 h-4 w-4" />
                      {item.kind === 'agent' ? 'Tolak' : 'Hentikan'}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {decisions.length > 0 && (
        <section aria-label="Riwayat keputusan terakhir" className="space-y-2">
          <h2 className="font-display text-base font-semibold">Keputusan terakhir</h2>
          <Card className="divide-y divide-border/60 border border-border bg-card shadow-xs">
            {decisions.map((d) => (
              <div key={d.key} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 py-2.5 text-sm">
                <Badge variant="outline" className="text-[11px]">{d.decision}</Badge>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{d.title}</span>
                <span className="text-xs text-muted-foreground">
                  {d.source} · {formatWib(d.decidedAt)}
                </span>
              </div>
            ))}
          </Card>
        </section>
      )}

      {revisionTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Minta revisi"
        >
          <Card className="w-full max-w-lg space-y-3 border border-border bg-card p-4 shadow-xl md:p-5">
            <h2 className="font-display text-base font-semibold">
              Minta revisi: {revisionTarget.title}
            </h2>
            <div className="space-y-1.5">
              <Label htmlFor="revision-note" className="text-xs">
                Catatan revisi (wajib)
              </Label>
              <Textarea
                id="revision-note"
                value={revisionNote}
                onChange={(e) => setRevisionNote(e.target.value)}
                placeholder="Contoh: hook kurang tajam, buat lebih relatable untuk pekerja pulang malam."
                rows={4}
              />
              <p className="text-[11px] leading-snug text-muted-foreground">
                Agen menjalankan ulang dengan catatan ini; hasilnya masuk kotak approval lagi.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                className="h-11 lg:h-10"
                onClick={() => setRevisionTarget(null)}
              >
                Batal
              </Button>
              <Button className="h-11 lg:h-10" onClick={() => void submitRevision()}>
                Kirim permintaan revisi
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
