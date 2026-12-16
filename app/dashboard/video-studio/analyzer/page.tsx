'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { Activity, Loader2, AlertCircle, Clock, Eye, ThumbsUp, MessageCircle, Send, Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { videoJobParams, VIDEO_IMPORT_COLUMNS, type VideoImportRow as LibraryVideo } from '@/lib/video-library';
import { EmptyState, ErrorState, PageHeader, formatNumber } from '@/components/dashboard/shared';

// P1 honesty fix: the previous analyzer fabricated scene/speaker/face/
// emotion/object/silence/music detection, speaking speed (Math.random),
// retention curve, CTR and thumbnail scores from duration + title alone,
// then saved them to video_analyses as if measured. CreatorOS cannot see
// inside a video yet, so this page shows only real metadata and sends
// analysis requests to the personal ai_studio_jobs queue for Muse.
// Old video_analyses rows are intentionally not displayed: they are
// simulation output, not measurements.

type VideoImportRow = LibraryVideo;

function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return 'durasi tidak diketahui';
  const m = Math.floor(seconds / 60); const s = Math.floor(seconds % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
function metaNumber(meta: Record<string, unknown> | null | undefined, ...keys: string[]): number | undefined {
  for (const k of keys) { const v = meta?.[k]; if (typeof v === 'number') return v; }
  return undefined;
}
function metaTags(meta: Record<string, unknown> | null | undefined): string[] {
  const t = meta?.tags;
  return Array.isArray(t) ? t.filter((x): x is string => typeof x === 'string') : [];
}

export default function VideoAnalyzerPage() {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const [videoImports, setVideoImports] = useState<VideoImportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<VideoImportRow | null>(null);
  const [search, setSearch] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [queueing, setQueueing] = useState(false);
  const [queuedJobId, setQueuedJobId] = useState<string | null>(null);

  const loadImports = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data, error: queryError } = await supabase
        .from('video_imports')
        .select(VIDEO_IMPORT_COLUMNS)
        .order('created_at', { ascending: false }).limit(100);
      if (queryError) throw queryError;
      setVideoImports((data || []) as VideoImportRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat video');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadImports(); }, [loadImports]);
  useEffect(() => {
    const videoId = searchParams.get('video');
    if (videoId && videoImports.length > 0 && !selected) {
      const match = videoImports.find((v) => v.id === videoId || v.video_id === videoId);
      if (match) setSelected(match);
    }
  }, [videoImports, searchParams, selected]);

  const filtered = useMemo(
    () => videoImports.filter((v) => v.name.toLowerCase().includes(search.toLowerCase())),
    [videoImports, search],
  );

  const handleQueueRequest = useCallback(async () => {
    if (!selected && !urlInput.trim()) {
      toast({ title: 'Pilih video dulu', description: 'Pilih video dari library atau tempel URL YouTube.', variant: 'destructive' });
      return;
    }
    setQueueing(true); setQueuedJobId(null);
    try {
      const label = selected
        ? `"${selected.name}" (durasi ${formatDuration(selected.duration_seconds ?? undefined)}, sumber ${selected.source}${selected.url ? `, URL ${selected.url}` : ''})`
        : `URL YouTube ${urlInput.trim()}`;
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan analisis video: analisis video ${label} (hook, pacing, CTA, momen kuat, saran perbaikan). ` +
          'Jangan mengarang angka terukur (retention/CTR/emosi/objek/kecepatan bicara); kalau isi video tidak bisa dilihat, katakan terus terang dan minta file/transkripnya.' +
          (requestNote.trim() ? `\nCatatan Rio: ${requestNote.trim()}` : ''),
        params: {
          feature: 'video-analyzer',
          // Konteks file nyata (storage_bucket/storage_path/chunked parts)
          // supaya worker bisa membuka videonya, bukan cuma nama file.
          ...videoJobParams(selected),
          youtube_url: urlInput.trim() || selected?.url || null,
        },
      });
      setQueuedJobId(job.id);
      toast({ title: 'Masuk antrean Muse', description: 'Permintaan analisis menunggu dikerjakan Muse di antrean AI Studio. Belum ada hasil analisis.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setQueueing(false); }
  }, [selected, urlInput, requestNote, toast]);

  const views = metaNumber(selected?.metadata, 'view_count', 'viewCount');
  const likes = metaNumber(selected?.metadata, 'like_count', 'likeCount');
  const comments = metaNumber(selected?.metadata, 'comment_count', 'commentCount');
  const tags = metaTags(selected?.metadata);

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Analisis Video"
        description="Analisis isi video (scene, emosi, retention, kecepatan bicara) belum tersedia di CreatorOS. Halaman ini menampilkan metadata nyata dan mengirim permintaan analisis ke antrean AI Studio untuk dikerjakan Muse."
      />
      <Card className="bg-card border shadow-xs border-warning/30 p-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div className="text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Analisis belum tersedia — minta via antrean AI Studio</p>
            <p className="mt-1">
              Versi lama mengarang deteksi scene/wajah/emosi/objek, speaking speed acak, dan kurva
              retention lalu menyimpannya ke database. Itu sudah dihapus; hasil lama di
              video_analyses tidak ditampilkan karena bukan pengukuran nyata.
            </p>
          </div>
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={loadImports} /> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="bg-card border border-border shadow-xs space-y-3 p-5">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari video di library..." className="pl-9" />
            </div>
            {loading ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Memuat video...</div>
            ) : filtered.length === 0 ? (
              <EmptyState icon={Activity} title="Tidak ada video" description="Library video_imports kosong atau tidak cocok dengan pencarian. Kamu tetap bisa menempel URL YouTube di panel sebelah." />
            ) : (
              <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
                {filtered.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => setSelected(v)}
                    className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors ${selected?.id === v.id ? 'border-primary bg-primary/10' : 'border-border/50 hover:bg-muted/30'}`}
                  >
                    {v.thumbnail_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <RemoteImage src={v.thumbnail_url} alt={v.name} className="h-12 w-20 shrink-0 rounded object-cover" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{v.name}</span>
                      <span className="block text-xs text-muted-foreground">{formatDuration(v.duration_seconds ?? undefined)} · {v.source}{v.storage_path ? ' · file tersimpan' : ''}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="bg-card border border-border shadow-xs space-y-4 p-5">
            {selected ? (
              <div className="space-y-2 text-sm">
                <p className="font-medium">{selected.name}</p>
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> {formatDuration(selected.duration_seconds ?? undefined)}</span>
                  <span>Sumber: {selected.source}</span>
                  {views !== undefined && <span className="flex items-center gap-1"><Eye className="h-3 w-3" /> {formatNumber(views)} views</span>}
                  {likes !== undefined && <span className="flex items-center gap-1"><ThumbsUp className="h-3 w-3" /> {formatNumber(likes)} likes</span>}
                  {comments !== undefined && <span className="flex items-center gap-1"><MessageCircle className="h-3 w-3" /> {formatNumber(comments)} komentar</span>}
                </p>
                {tags.length > 0 && (
                  <p className="flex flex-wrap gap-1">{tags.slice(0, 12).map((t) => <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>)}</p>
                )}
                <p className="text-xs text-muted-foreground">Metadata di atas dari data tersimpan; bukan hasil analisis isi video.</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Pilih video di kiri, atau tempel URL YouTube di bawah.</p>
            )}
            <div>
              <Label className="mb-1.5 block">atau URL YouTube</Label>
              <Input value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="https://youtube.com/watch?v=..." />
            </div>
            <div>
              <Label className="mb-1.5 block">Catatan untuk Muse (opsional)</Label>
              <Textarea value={requestNote} onChange={(e) => setRequestNote(e.target.value)} placeholder="Mis. fokus hook 30 detik pertama..." rows={2} />
            </div>
            <Button onClick={handleQueueRequest} disabled={queueing || (!selected && !urlInput.trim())} className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground sm:w-auto">
              {queueing ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ke antrean...</> : <><Send className="mr-2 h-4 w-4" /> Minta Analisis via Antrean AI Studio</>}
            </Button>
            {queuedJobId && (
              <p className="text-xs text-muted-foreground">Status: menunggu dikerjakan Muse (job {queuedJobId.slice(0, 8)}…). Hasilnya muncul di bawah ini saat selesai.</p>
            )}
          </Card>
        </div>
      )}
      <JobQueue feature="video-analyzer" title="Hasil Video Analyzer dari Muse" />
    </div>
  );
}
