'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Clock, Copy, Check, Loader2, RefreshCw, BookmarkPlus, Send } from 'lucide-react';

import {
  AI_STUDIO_JOB_STATUS_LABEL,
  listAIStudioJobs,
  type AIStudioJob,
  type AIStudioJobKind,
} from '@/lib/ai-studio-jobs';
import { copyToClipboard } from '@/lib/ai-studio';
import { providerMetaOf, providerBadgeText } from '@/lib/text-provider';
import { createContent, sendContentToPublishing } from '@/lib/content';
import { RecommendationToVideo } from '@/components/dashboard/recommendation-to-video';
import { openJobProcess } from '@/components/ai-studio/job-process';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/**
 * Honest queue view for AI Studio: text jobs run through the VPS Murah
 * text provider on Muse's queue check (±2 minutes, model + token usage
 * shown per job, fallback to Muse personally when the provider fails);
 * heavy/video jobs keep their dedicated Muse workers. Polls while any
 * job is still pending/in_progress so results appear without a refresh.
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
    <Card className="bg-card border border-border shadow-xs space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">
            Job teks dijalankan worker server: DeepSeek utama, Gemini cadangan, lewat VPS Murah; AIport khusus video.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()} title="Muat ulang antrean">
          <RefreshCw className="mr-1 h-3.5 w-3.5" /> Muat ulang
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
          Belum ada permintaan. Kirim permintaan di atas, lalu agen server mengerjakannya (teks via VPS Murah dengan kunci pemilik job, video/render via worker server).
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

const RESEARCH_FEATURE_LABEL: Record<string, string> = {
  'research-pattern': 'Analisis pola riset',
  'research-ideas': 'Ide konten dari riset',
  'research-hook': 'Hook orisinal dari riset',
  'research-script': 'Naskah dari tren (agen)',
  'research-thumbnail': 'Ide thumbnail dari tren (agen)',
  'research-shorts': 'Rencana Shorts dari tren (agen)',
  'thumbnail-generate': 'Render thumbnail (worker server)',
};

interface ResearchIdea {
  title: string;
  description: string;
  tags: string[];
}

/** Ambil daftar {title, description, tags} dari result.ideas / result.hooks. */
function parseResearchEntries(value: unknown): ResearchIdea[] {
  if (!Array.isArray(value)) return [];
  const out: ResearchIdea[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;
    out.push({
      title,
      description: typeof rec.description === 'string' ? rec.description : '',
      tags: Array.isArray(rec.tags)
        ? rec.tags.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
        : [],
    });
  }
  return out;
}

function parseSavedContentIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
}

/**
 * Hasil olah riset terstruktur: result.ideas (ide konten, bisa disimpan ke
 * Content) dan result.hooks (hook orisinal, bisa dikirim ke draft
 * Publishing). Penyimpanan dijaga tidak dobel dalam sesi ini; bila worker
 * sudah menyimpan ide (result.saved_content_ids), tombol simpan per ide
 * dimatikan supaya tidak membuat duplikat.
 */
function ResearchResultEntries({ job }: { job: AIStudioJob }) {
  const ideas = parseResearchEntries(job.result?.ideas);
  const hooks = parseResearchEntries(job.result?.hooks);
  const savedContentIds = parseSavedContentIds(job.result?.saved_content_ids);
  // Kunci `${jenis}:${index}` yang sudah berhasil disimpan sesi ini.
  const [savedKeys, setSavedKeys] = React.useState<Set<string>>(new Set());
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  // Content hook yang sudah terbuat tapi pengiriman ke Publishing-nya gagal:
  // retry memakai item yang sama, tidak membuat draft Content baru.
  const createdHookItems = React.useRef<Record<string, Awaited<ReturnType<typeof createContent>>>>({});

  if (ideas.length === 0 && hooks.length === 0) return null;

  const markSaved = (key: string) =>
    setSavedKeys((prev) => new Set(prev).add(key));

  const saveIdea = async (idea: ResearchIdea, index: number) => {
    const key = `idea:${index}`;
    if (busyKey || savedKeys.has(key) || savedContentIds.length > 0) return;
    setBusyKey(key);
    setErrors((prev) => ({ ...prev, [key]: '' }));
    try {
      await createContent({
        title: idea.title,
        description: idea.description || null,
        content_type: 'video',
        status: 'draft',
        visibility: 'private',
        tags: Array.from(new Set([...idea.tags, 'ide-riset'])),
      });
      markSaved(key);
    } catch (e) {
      setErrors((prev) => ({
        ...prev,
        [key]: e instanceof Error ? e.message : 'Gagal menyimpan ide ke Content.',
      }));
    } finally {
      setBusyKey(null);
    }
  };

  const sendHook = async (hook: ResearchIdea, index: number) => {
    const key = `hook:${index}`;
    if (busyKey || savedKeys.has(key)) return;
    setBusyKey(key);
    setErrors((prev) => ({ ...prev, [key]: '' }));
    try {
      const item =
        createdHookItems.current[key] ??
        (await createContent({
          title: hook.title,
          description: hook.description || null,
          content_type: 'video',
          status: 'draft',
          visibility: 'private',
          tags: Array.from(new Set([...hook.tags, 'hook-riset'])),
        }));
      createdHookItems.current[key] = item;
      await sendContentToPublishing(item);
      markSaved(key);
    } catch (e) {
      setErrors((prev) => ({
        ...prev,
        [key]: e instanceof Error ? e.message : 'Gagal mengirim hook ke draft Publishing.',
      }));
    } finally {
      setBusyKey(null);
    }
  };

  const renderEntry = (
    entry: ResearchIdea,
    index: number,
    kind: 'idea' | 'hook',
  ) => {
    const key = `${kind}:${index}`;
    const saved = savedKeys.has(key);
    const alreadySavedByWorker = kind === 'idea' && savedContentIds.length > 0;
    return (
      <li
        key={key}
        className="space-y-1.5 rounded-md border border-border/50 bg-background/50 p-3"
      >
        <p className="text-sm font-medium">{entry.title}</p>
        {entry.description && (
          <p className="whitespace-pre-wrap text-sm text-muted-foreground">
            {entry.description}
          </p>
        )}
        {entry.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {entry.tags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-[11px]">
                {tag}
              </Badge>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {kind === 'idea' ? (
            saved ? (
              <span className="flex items-center gap-1 text-xs font-medium text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> Tersimpan ke Content.{' '}
                <Link href="/dashboard/content" className="underline">
                  Buka Content
                </Link>
              </span>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="min-h-10 gap-1 px-2 text-xs sm:h-7 sm:min-h-0"
                disabled={busyKey !== null || alreadySavedByWorker}
                onClick={() => void saveIdea(entry, index)}
                title={
                  alreadySavedByWorker
                    ? 'Ide-ide ini sudah disimpan agen server ke Content'
                    : undefined
                }
              >
                {busyKey === key ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <BookmarkPlus className="h-3 w-3" />
                )}
                Simpan ide ke Content
              </Button>
            )
          ) : saved ? (
            <span className="flex items-center gap-1 text-xs font-medium text-success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Terkirim ke draft Publishing.{' '}
              <Link href="/dashboard/publishing" className="underline">
                Buka Publishing
              </Link>
            </span>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="min-h-10 gap-1 px-2 text-xs sm:h-7 sm:min-h-0"
              disabled={busyKey !== null}
              onClick={() => void sendHook(entry, index)}
            >
              {busyKey === key ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Send className="h-3 w-3" />
              )}
              Kirim ke draft Publishing
            </Button>
          )}
        </div>
        <RecommendationToVideo
          className="pt-1"
          input={{
            sourceKey: `riset-job:${job.id}:${kind}:${index}`,
            title: entry.title,
            body: [entry.description, entry.tags.length ? `Tag: ${entry.tags.join(', ')}` : ''].filter(Boolean).join('\n'),
            originLabel: kind === 'idea' ? 'Ide konten hasil riset' : 'Hook hasil riset',
          }}
        />
        {errors[key] && (
          <p className="flex items-start gap-1.5 text-xs text-destructive" role="status">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {errors[key]}
          </p>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-3">
      {ideas.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Ide konten orisinal ({ideas.length})
          </p>
          {savedContentIds.length > 0 && (
            <p className="flex items-start gap-1.5 rounded-md border border-success/30 bg-success/5 p-2 text-xs text-success" role="status">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Sudah tersimpan ke Content oleh agen server ({savedContentIds.length} item),
                jadi tombol simpan per ide dimatikan agar tidak dobel.{' '}
                <Link href="/dashboard/content" className="font-medium underline">
                  Buka Content
                </Link>
              </span>
            </p>
          )}
          <ul className="space-y-2">
            {ideas.map((idea, i) => renderEntry(idea, i, 'idea'))}
          </ul>
        </div>
      )}
      {hooks.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Hook/judul orisinal ({hooks.length})
          </p>
          <ul className="space-y-2">
            {hooks.map((hook, i) => renderEntry(hook, i, 'hook'))}
          </ul>
        </div>
      )}
    </div>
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
        {providerMetaOf(job) && (
          <Badge variant="outline" className="text-[11px]">
            {providerBadgeText(providerMetaOf(job)!, job.status === 'done')}
          </Badge>
        )}
        {job.params?.provider_fallback === 'muse' && job.status !== 'done' && (
          <Badge variant="outline" className="text-[11px] text-warning">
            Provider gagal, diteruskan ke Muse
          </Badge>
        )}
        {typeof job.params?.feature === 'string' && RESEARCH_FEATURE_LABEL[job.params.feature] && (
          <Badge variant="outline" className="text-[11px]">
            {RESEARCH_FEATURE_LABEL[job.params.feature]}
          </Badge>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto min-h-10 px-2 text-xs sm:h-7 sm:min-h-0"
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Hasil pekerjaan
            </span>
            <div className="flex flex-wrap gap-1">
              {job.result_text && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-10 px-2 text-xs sm:h-7 sm:min-h-0"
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
                <Button variant="ghost" size="sm" className="min-h-10 px-2 text-xs sm:h-7 sm:min-h-0" onClick={() => onUseResult(job)}>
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
          {typeof job.result?.approval_id === 'string' && (
            <p className="flex items-start gap-1.5 rounded-md border border-success/30 bg-success/5 p-2 text-xs text-success" role="status">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Draft agen sudah masuk menu Approval.{' '}
                <Link href="/dashboard/approval" className="font-medium underline">
                  Buka Approval
                </Link>
              </span>
            </p>
          )}
          {typeof job.result?.thumbnail_job_id === 'string' && (
            <p className="flex items-start gap-1.5 rounded-md border border-success/30 bg-success/5 p-2 text-xs text-success" role="status">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Konsep terbaik sedang dirender worker server jadi thumbnail 1280x720;
                hasilnya muncul di panel ini dan tersimpan di Saved Thumbnails + Asset Library.
              </span>
            </p>
          )}
          <ResearchResultEntries job={job} />
          {Array.isArray(job.result?.clips) && ((job.result?.clips as Array<Record<string, unknown>> | undefined)?.length ?? 0) > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {((job.result?.clips as Array<Record<string, unknown>>) ?? []).map((clip, i) => (
                <div key={i} className="overflow-hidden rounded-md border border-border/50 bg-background/50">
                  {typeof clip.public_url === 'string' && (
                     
                    <video
                      src={clip.public_url}
                      controls
                      preload="metadata"
                      className="w-full bg-black object-contain"
                      style={{
                        aspectRatio: `${
                          Number(
                            clip.width ??
                              (job.result?.export as { width?: unknown } | undefined)?.width,
                          ) || 9
                        } / ${
                          Number(
                            clip.height ??
                              (job.result?.export as { height?: unknown } | undefined)?.height,
                          ) || 16
                        }`,
                        maxHeight: '70dvh',
                      }}
                    />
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
          {job.result && !Array.isArray(job.result?.clips) && !Array.isArray(job.result?.scenes) && !Array.isArray(job.result?.frames) && !Array.isArray(job.result?.ideas) && !Array.isArray(job.result?.hooks) && job.result?.thumbnail == null && job.result?.transcript == null && job.result?.download == null && !(Object.keys(job.result).length === 1 && job.result.provider) ? (
            <pre className="overflow-x-auto rounded-md border border-border/50 bg-background/50 p-3 text-xs">
              {JSON.stringify(job.result, null, 2)}
            </pre>
          ) : null}
        </div>
      )}
    </div>
  );
}
