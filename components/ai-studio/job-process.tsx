'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, Clock, Download, Loader2, Sparkles, X } from 'lucide-react';

import {
  AI_STUDIO_JOB_STATUS_LABEL,
  getAIStudioJob,
  listAIStudioJobs,
  type AIStudioJob,
} from '@/lib/ai-studio-jobs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export const JOB_PROCESS_EVENT = 'creatoros:job-process';

export function openJobProcess(job: AIStudioJob) {
  window.dispatchEvent(new CustomEvent<AIStudioJob>(JOB_PROCESS_EVENT, { detail: job }));
}

const FEATURE_LABEL: Record<string, string> = {
  'video-clipper': 'AI Clipper',
  'video-analyzer': 'Video Analyzer',
  'hook-analyzer': 'Hook Analyzer',
  subtitles: 'Subtitles',
  voiceover: 'Voice Over',
  'video-shorts': 'Shorts',
  'video-studio-shorts': 'Usulan Shorts',
  'video-editor-export': 'Ekspor Video Editor',
  'scene-detect': 'Deteksi Adegan',
  'scene-export': 'Ekspor Adegan',
  'frame-extract': 'Ekstraksi Frame',
  'youtube-download-own': 'Unduh Video Sendiri',
  thumbnail: 'Thumbnail Generator',
  'thumbnail-generator': 'Thumbnail Generator',
  'ab-testing': 'A/B Testing',
  'ai-prompts': 'AI Prompts',
};

function featureLabel(job: AIStudioJob): string {
  const feature = typeof job.params?.feature === 'string' ? job.params.feature : '';
  return FEATURE_LABEL[feature] ?? feature ?? job.kind;
}

function elapsedLabel(job: AIStudioJob, now: number): string {
  const start = new Date(job.started_at ?? job.created_at).getTime();
  const end = job.completed_at ? new Date(job.completed_at).getTime() : now;
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  if (seconds < 60) return `${seconds} detik`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} menit ${seconds % 60} detik`;
  return `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
}

const STEPS = [
  { key: 'pending', label: 'Menunggu antrean' },
  { key: 'claimed', label: 'Muse mengambil pekerjaan' },
  { key: 'working', label: 'Sedang dikerjakan Muse' },
  { key: 'finished', label: 'Selesai' },
] as const;

function activeStep(job: AIStudioJob): number {
  if (job.status === 'pending') return 0;
  if (job.status === 'in_progress') return 2;
  return 3;
}

function JobProcessModal({
  job,
  onClose,
}: {
  job: AIStudioJob | null;
  onClose: () => void;
}) {
  const [current, setCurrent] = React.useState<AIStudioJob | null>(job);
  const [now, setNow] = React.useState(Date.now());

  React.useEffect(() => setCurrent(job), [job]);

  React.useEffect(() => {
    if (!job) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [job]);

  React.useEffect(() => {
    if (!job || job.status === 'done' || job.status === 'failed') return;
    let cancelled = false;
    const poll = async () => {
      try {
        const fresh = await getAIStudioJob(job.id);
        if (!cancelled && fresh) setCurrent(fresh);
      } catch {
        // Keep showing the last honest status; next poll may succeed.
      }
    };
    const t = setInterval(() => void poll(), 5000);
    void poll();
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [job]);

  if (!current) return null;
  const step = activeStep(current);
  const exportDims = (current.result?.export ?? null) as
    | { width?: unknown; height?: unknown }
    | null;
  const clips = Array.isArray(current.result?.clips)
    ? (current.result?.clips as Array<Record<string, unknown>>)
    : [];
  const progressNote =
    typeof current.params?.progress === 'string'
      ? current.params.progress
      : typeof current.result?.progress === 'string'
        ? current.result.progress
        : null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {current.status === 'in_progress' || current.status === 'pending' ? (
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            ) : current.status === 'done' ? (
              <CheckCircle2 className="h-5 w-5 text-success" />
            ) : (
              <AlertCircle className="h-5 w-5 text-destructive" />
            )}
            {featureLabel(current)} — {AI_STUDIO_JOB_STATUS_LABEL[current.status]}
          </DialogTitle>
          <DialogDescription>
            Status ini dibaca langsung dari antrean CreatorOS. Menutup jendela ini tidak
            membatalkan pekerjaan; Muse tetap mengerjakannya.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border border-border/50 bg-muted/20 p-3">
            <p className="line-clamp-3 text-sm">{current.prompt}</p>
            <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              {current.status === 'done' || current.status === 'failed'
                ? `Selesai dalam ${elapsedLabel(current, now)}`
                : `Berjalan ${elapsedLabel(current, now)} sejak ${
                    current.started_at ? 'mulai dikerjakan' : 'permintaan dikirim'
                  }`}
            </p>
          </div>

          <ol className="space-y-2">
            {STEPS.map((s, i) => {
              const state =
                current.status === 'failed' && i === 3
                  ? 'failed'
                  : i < step || current.status === 'done'
                    ? 'done'
                    : i === step
                      ? 'active'
                      : 'waiting';
              return (
                <li key={s.key} className="flex items-center gap-2 text-sm">
                  {state === 'done' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                  ) : state === 'failed' ? (
                    <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                  ) : state === 'active' ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                  ) : (
                    <span className="h-4 w-4 shrink-0 rounded-full border border-border" />
                  )}
                  <span className={cn(state === 'waiting' && 'text-muted-foreground')}>
                    {current.status === 'failed' && i === 3 ? 'Gagal' : s.label}
                  </span>
                </li>
              );
            })}
          </ol>

          {progressNote && (
            <p className="rounded-md border border-border/50 bg-background/50 p-3 text-sm">
              {progressNote}
            </p>
          )}

          {current.status === 'failed' && current.error_message && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              {current.error_message}
            </p>
          )}

          {current.status === 'done' && (
            <div className="space-y-3">
              {clips.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {clips.map((clip, i) => (
                    <div
                      key={i}
                      className="overflow-hidden rounded-md border border-border/50 bg-background/50"
                    >
                      {typeof clip.public_url === 'string' && (
                        // eslint-disable-next-line jsx-a11y/media-has-caption
                        <video
                          src={clip.public_url}
                          controls
                          preload="metadata"
                          className="w-full bg-black object-contain"
                          style={{
                            aspectRatio: `${
                              Number(clip.width ?? exportDims?.width) || 9
                            } / ${Number(clip.height ?? exportDims?.height) || 16}`,
                            maxHeight: '70vh',
                          }}
                        />
                      )}
                      <div className="flex items-center justify-between gap-2 p-2 text-xs">
                        <span className="font-medium">
                          {String(clip.title ?? `Klip ${i + 1}`)}
                        </span>
                        {typeof clip.public_url === 'string' && (
                          <a
                            href={clip.public_url}
                            download
                            className="inline-flex items-center gap-1 font-medium text-primary underline"
                          >
                            <Download className="h-3.5 w-3.5" /> Unduh MP4
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {current.result_text && (
                <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-border/50 bg-background/50 p-3 text-sm leading-relaxed">
                  {current.result_text}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              <X className="mr-1 h-4 w-4" /> Tutup, lanjutkan di latar
            </Button>
            <Button onClick={onClose}>Lihat hasil di halaman</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Global process indicator + modal. Mounted once in the dashboard layout:
 * opens automatically when a request is enqueued, and shows a floating
 * badge while Muse is working on any of the user's jobs.
 */
export function JobProcessCenter() {
  const [openJob, setOpenJob] = React.useState<AIStudioJob | null>(null);
  const [activeJobs, setActiveJobs] = React.useState<AIStudioJob[]>([]);

  React.useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<AIStudioJob>).detail;
      if (detail) setOpenJob(detail);
    };
    window.addEventListener(JOB_PROCESS_EVENT, handler);
    return () => window.removeEventListener(JOB_PROCESS_EVENT, handler);
  }, []);

  const loadActive = React.useCallback(async () => {
    try {
      const rows = await listAIStudioJobs(undefined, 20);
      setActiveJobs(rows.filter((j) => j.status === 'pending' || j.status === 'in_progress'));
    } catch {
      // Indicator is best-effort; panels surface real errors.
    }
  }, []);

  React.useEffect(() => {
    void loadActive();
    const t = setInterval(() => void loadActive(), 15000);
    return () => clearInterval(t);
  }, [loadActive, openJob?.status]);

  const working = activeJobs.filter((j) => j.status === 'in_progress');
  const badgeJob = working[0] ?? activeJobs[0];

  return (
    <>
      <JobProcessModal job={openJob} onClose={() => setOpenJob(null)} />
      {badgeJob && !openJob && (
        <button
          type="button"
          onClick={() => setOpenJob(badgeJob)}
          className="fixed bottom-24 left-4 right-4 z-50 flex min-h-11 items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-left text-sm font-medium shadow-lg transition hover:bg-muted sm:left-auto sm:max-w-sm"
          aria-label="Lihat proses pekerjaan Muse"
        >
          {working.length > 0 ? (
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
          ) : (
            <Sparkles className="h-4 w-4 text-primary" />
          )}
          {working.length > 0
            ? `Muse sedang mengerjakan ${working.length} permintaan`
            : `${activeJobs.length} permintaan menunggu Muse`}
          <Badge variant="secondary" className="hidden shrink-0 sm:inline-flex">{featureLabel(badgeJob)}</Badge>
        </button>
      )}
    </>
  );
}
