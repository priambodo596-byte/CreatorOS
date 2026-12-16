'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, Clock, Copy, Check, Loader2, RefreshCw } from 'lucide-react';

import {
  AI_STUDIO_JOB_STATUS_LABEL,
  listAIStudioJobs,
  type AIStudioJob,
  type AIStudioJobKind,
} from '@/lib/ai-studio-jobs';
import { copyToClipboard } from '@/lib/ai-studio';
import { openJobProcess } from '@/components/ai-studio/job-process';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/**
 * Honest queue view for AI Studio: requests are pending jobs worked by Muse
 * personally, not instant AI-provider generations. Polls while any job is
 * still pending/in_progress so results appear without a manual refresh.
 */
export function JobQueue({
  kind,
  feature,
  title = 'Antrean AI Studio',
  refreshSignal = 0,
  onUseResult,
}: {
  kind?: AIStudioJobKind;
  /** params.feature tag(s) of the requesting page, e.g. "video-clipper". */
  feature?: string | string[];
  title?: string;
  refreshSignal?: number;
  onUseResult?: (job: AIStudioJob) => void;
}) {
  const [jobs, setJobs] = React.useState<AIStudioJob[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  const featureKey = Array.isArray(feature) ? feature.join(',') : feature;
  const load = React.useCallback(async () => {
    try {
      const rows = await listAIStudioJobs(kind, 20, featureKey ? featureKey.split(',') : undefined);
      setJobs(rows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membaca antrean.');
    } finally {
      setLoading(false);
    }
  }, [kind, featureKey]);

  React.useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  // Poll continuously: a job enqueued from this same page (or another
  // feature page) must appear here without a manual refresh, and its
  // result must replace the pending state when Muse finishes it.
  React.useEffect(() => {
    const t = setInterval(() => void load(), 10000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <Card className="glass space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">
            Permintaan dikerjakan Muse secara pribadi, bukan AI provider instan.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()} title="Muat ulang antrean">
          <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {loading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Memuat antrean…
        </p>
      )}
      {error && (
        <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}
      {!loading && !error && jobs.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Belum ada permintaan. Kirim permintaan di atas, lalu Muse akan mengerjakannya dari antrean ini.
        </p>
      )}

      <div className="space-y-3">
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} onUseResult={onUseResult} />
        ))}
      </div>
    </Card>
  );
}

function JobCard({
  job,
  onUseResult,
}: {
  job: AIStudioJob;
  onUseResult?: (job: AIStudioJob) => void;
}) {
  const [copied, setCopied] = React.useState(false);
  const statusIcon =
    job.status === 'done' ? (
      <CheckCircle2 className="h-3.5 w-3.5 text-success" />
    ) : job.status === 'failed' ? (
      <AlertCircle className="h-3.5 w-3.5 text-destructive" />
    ) : job.status === 'in_progress' ? (
      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
    ) : (
      <Clock className="h-3.5 w-3.5 text-muted-foreground" />
    );

  return (
    <div className="rounded-lg border border-border/50 bg-muted/20 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant={job.status === 'failed' ? 'destructive' : job.status === 'done' ? 'default' : 'secondary'}
          className="gap-1"
        >
          {statusIcon}
          {AI_STUDIO_JOB_STATUS_LABEL[job.status]}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {new Date(job.created_at).toLocaleString('id-ID')}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-7 px-2 text-xs"
          onClick={() => openJobProcess(job)}
        >
          Lihat proses
        </Button>
      </div>

      <p className={cn('mt-2 whitespace-pre-wrap text-sm', job.status !== 'done' && 'line-clamp-3')}>
        {job.prompt}
      </p>

      {job.status === 'failed' && job.error_message && (
        <p className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-sm text-destructive">
          {job.error_message}
        </p>
      )}

      {job.status === 'done' && (job.result_text || job.result) && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Hasil dari Muse
            </span>
            <div className="flex gap-1">
              {job.result_text && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={async () => {
                    if (await copyToClipboard(job.result_text ?? '')) {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }
                  }}
                >
                  {copied ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />}
                  {copied ? 'Tersalin' : 'Copy'}
                </Button>
              )}
              {onUseResult && job.result_text && (
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onUseResult(job)}>
                  Pakai hasil ini
                </Button>
              )}
            </div>
          </div>
          {job.result_text && (
            <div className="whitespace-pre-wrap rounded-md border border-border/50 bg-background/50 p-3 text-sm leading-relaxed">
              {job.result_text}
            </div>
          )}
          {Array.isArray(job.result?.clips) && ((job.result?.clips as Array<Record<string, unknown>> | undefined)?.length ?? 0) > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {((job.result?.clips as Array<Record<string, unknown>>) ?? []).map((clip, i) => (
                <div key={i} className="overflow-hidden rounded-md border border-border/50 bg-background/50">
                  {typeof clip.public_url === 'string' && (
                    // eslint-disable-next-line jsx-a11y/media-has-caption
                    <video src={clip.public_url} controls preload="metadata" className="aspect-[9/16] w-full bg-black object-contain" />
                  )}
                  <div className="space-y-1 p-2 text-xs">
                    <p className="font-medium">{String(clip.title ?? `Klip ${i + 1}`)}</p>
                    <p className="text-muted-foreground">
                      {Number(clip.start ?? 0).toFixed(1)}–{Number(clip.end ?? 0).toFixed(1)} detik
                      {clip.score != null && <> · skor sinyal {String(clip.score)}</>}
                    </p>
                    {typeof clip.public_url === 'string' && (
                      <a href={clip.public_url} download className="font-medium text-primary underline">
                        Unduh klip
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {job.result?.thumbnail != null && typeof job.result.thumbnail === 'object' && (
            <div className="overflow-hidden rounded-md border border-border/50 bg-background/50">
              {typeof (job.result.thumbnail as Record<string, unknown>).public_url === 'string' && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={(job.result.thumbnail as Record<string, unknown>).public_url as string}
                  alt={String((job.result.thumbnail as Record<string, unknown>).title ?? 'Thumbnail')}
                  className="aspect-video w-full object-cover"
                />
              )}
              <div className="flex flex-wrap items-center gap-2 p-2 text-xs">
                <span className="font-medium">
                  {String((job.result.thumbnail as Record<string, unknown>).hook_text ?? '')}
                </span>
                <span className="text-muted-foreground">
                  {String((job.result.thumbnail as Record<string, unknown>).source_label ?? 'render lokal Muse')}
                  {' · tersimpan di Saved Thumbnails + Asset Library'}
                </span>
                {typeof (job.result.thumbnail as Record<string, unknown>).public_url === 'string' && (
                  <a
                    href={(job.result.thumbnail as Record<string, unknown>).public_url as string}
                    download
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-auto font-medium text-primary underline"
                  >
                    Unduh thumbnail
                  </a>
                )}
              </div>
            </div>
          )}
          {Array.isArray(job.result?.scenes) && ((job.result?.scenes as Array<Record<string, unknown>>).length > 0) && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {(job.result?.scenes as Array<Record<string, unknown>>).map((sc, i) => (
                <div key={i} className="overflow-hidden rounded-md border border-border/50 bg-background/50">
                  {typeof sc.thumbnail_url === 'string' && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={sc.thumbnail_url} alt={String(sc.label ?? `Adegan ${i + 1}`)} className="aspect-video w-full object-cover" />
                  )}
                  <p className="p-1.5 text-xs">
                    {String(sc.label ?? `Adegan ${i + 1}`)} · {Number(sc.start ?? 0).toFixed(1)}–{Number(sc.end ?? 0).toFixed(1)} dtk
                  </p>
                </div>
              ))}
            </div>
          )}
          {Array.isArray(job.result?.frames) && ((job.result?.frames as Array<Record<string, unknown>>).length > 0) && (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {(job.result?.frames as Array<Record<string, unknown>>).map((fr, i) => (
                <figure key={i} className="overflow-hidden rounded-md border border-border/50 bg-background/50">
                  {typeof fr.public_url === 'string' && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={fr.public_url} alt={`Frame ${String(fr.at_seconds)} detik`} className="aspect-video w-full object-cover" />
                  )}
                  <figcaption className="p-1 text-[11px] text-muted-foreground">t={Number(fr.at_seconds ?? 0).toFixed(1)} dtk</figcaption>
                </figure>
              ))}
            </div>
          )}
          {job.result?.transcript != null && typeof job.result.transcript === 'object' && (
            <div className="space-y-2 rounded-md border border-border/50 bg-background/50 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium">
                  Transkrip AssemblyAI
                  {(job.result.transcript as Record<string, unknown>).language_code
                    ? ` · bahasa ${String((job.result.transcript as Record<string, unknown>).language_code)}`
                    : ''}
                  {(job.result.transcript as Record<string, unknown>).word_count != null
                    ? ` · ${String((job.result.transcript as Record<string, unknown>).word_count)} kata`
                    : ''}
                </span>
                <span className="ml-auto flex gap-3">
                  {(['srt_url', 'vtt_url', 'txt_url'] as const).map((k) =>
                    typeof (job.result?.transcript as Record<string, unknown>)[k] === 'string' ? (
                      <a
                        key={k}
                        href={(job.result?.transcript as Record<string, unknown>)[k] as string}
                        download
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-primary underline"
                      >
                        Unduh {k.replace('_url', '').toUpperCase()}
                      </a>
                    ) : null,
                  )}
                </span>
              </div>
              {typeof (job.result.transcript as Record<string, unknown>).text === 'string' && (
                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">
                  {(job.result.transcript as Record<string, unknown>).text as string}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                File subtitle juga tersimpan di Asset Library (kategori subtitles).
              </p>
            </div>
          )}
          {job.result?.download != null && typeof job.result.download === 'object' && (
            <div className="flex gap-3 overflow-hidden rounded-md border border-border/50 bg-background/50 p-3">
              {typeof (job.result.download as Record<string, unknown>).thumbnail_url === 'string' && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={(job.result.download as Record<string, unknown>).thumbnail_url as string}
                  alt={String((job.result.download as Record<string, unknown>).title ?? 'Video')}
                  className="aspect-video w-32 shrink-0 rounded object-cover"
                />
              )}
              <div className="min-w-0 space-y-1 text-xs">
                <p className="text-sm font-medium">
                  {String((job.result.download as Record<string, unknown>).title ?? 'Video tersimpan')}
                </p>
                <p className="text-muted-foreground">
                  {String((job.result.download as Record<string, unknown>).channel_title ?? '')}
                  {' · '}
                  {Number((job.result.download as Record<string, unknown>).duration_seconds ?? 0).toFixed(1)} detik
                  {' · '}
                  {(Number((job.result.download as Record<string, unknown>).size_bytes ?? 0) / 1024 / 1024).toFixed(2)} MB
                  {' · MP4 '}
                  {String((job.result.download as Record<string, unknown>).width ?? '')}x
                  {String((job.result.download as Record<string, unknown>).height ?? '')}
                </p>
                <p className="text-muted-foreground">
                  Tersimpan di library bersama + Asset Library. Siap dipakai di
                  AI Clipper, Analyzer, Hook, Scene Editor, dan Subtitles.
                </p>
                {typeof (job.result.download as Record<string, unknown>).source_url === 'string' && (
                  <a
                    href={(job.result.download as Record<string, unknown>).source_url as string}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-primary underline"
                  >
                    Buka sumber di YouTube
                  </a>
                )}
              </div>
            </div>
          )}
          {job.result && !Array.isArray(job.result?.clips) && !Array.isArray(job.result?.scenes) && !Array.isArray(job.result?.frames) && job.result?.thumbnail == null && job.result?.transcript == null && job.result?.download == null ? (
            <pre className="overflow-x-auto rounded-md border border-border/50 bg-background/50 p-3 text-xs">
              {JSON.stringify(job.result, null, 2)}
            </pre>
          ) : null}
        </div>
      )}
    </div>
  );
}
