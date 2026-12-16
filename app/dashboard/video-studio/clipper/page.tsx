'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { Scissors, Loader2, Clock, Heart, Youtube, AlertCircle, Send, Download } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { EmptyState, ErrorState, PageHeader } from '@/components/dashboard/shared';

// P1 honesty fix: the previous "AI Clipper" invented viral score / CTR /
// retention / SEO / face-tracking with Math.random(), saved those numbers
// to video_clips, and "exported" by re-uploading the whole source file as
// if it were a cut clip. None of that was real. This page now only shows
// real metadata (duration, file size, source), sends clip requests to the
// personal ai_studio_jobs queue for Muse to work, and labels cutting /
// export as not available yet. Saved clips are listed without the old
// fabricated scores.

interface VideoImportRow {
  id: string; source: string; name: string; url: string | null;
  thumbnail_url: string | null; duration_seconds: number | null;
  size_bytes: number | null; video_id: string | null;
  metadata: Record<string, unknown> | null; favorite: boolean; created_at: string;
}
interface VideoClipRow {
  id: string; title: string; platform: string | null;
  duration_seconds: number; status: string | null; output_url: string | null;
  thumbnail_url: string | null; favorite: boolean; created_at: string;
}

function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return 'durasi tidak diketahui';
  const m = Math.floor(seconds / 60); const s = Math.floor(seconds % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return 'ukuran tidak diketahui';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

export default function ClipperPage() {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const [imports, setImports] = useState<VideoImportRow[]>([]);
  const [existingClips, setExistingClips] = useState<VideoClipRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [queueing, setQueueing] = useState(false);
  const [queuedJobId, setQueuedJobId] = useState<string | null>(null);
  const selectedVideo = imports.find((v) => v.id === selectedVideoId) || null;

  const loadData = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData.user?.id;
      if (!userId) { setError('Kamu harus login dulu untuk memakai Clipper.'); return; }
      const [importsRes, clipsRes] = await Promise.all([
        supabase.from('video_imports')
          .select('id, source, name, url, thumbnail_url, duration_seconds, size_bytes, video_id, metadata, favorite, created_at')
          .eq('user_id', userId).order('created_at', { ascending: false }),
        supabase.from('video_clips')
          .select('id, title, platform, duration_seconds, status, output_url, thumbnail_url, favorite, created_at')
          .eq('user_id', userId).order('created_at', { ascending: false }),
      ]);
      if (importsRes.error) throw new Error(importsRes.error.message);
      if (clipsRes.error) throw new Error(clipsRes.error.message);
      setImports((importsRes.data as VideoImportRow[]) || []);
      setExistingClips((clipsRes.data as VideoClipRow[]) || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => {
    const videoId = searchParams.get('video');
    if (videoId && imports.length > 0 && !selectedVideoId) {
      const found = imports.find((v) => v.id === videoId || v.video_id === videoId);
      if (found) setSelectedVideoId(found.id);
    }
  }, [searchParams, imports, selectedVideoId]);

  const handleQueueRequest = useCallback(async () => {
    if (!selectedVideo && !youtubeUrl.trim()) {
      toast({ title: 'Pilih video dulu', description: 'Pilih video dari library atau tempel URL YouTube.', variant: 'destructive' });
      return;
    }
    setQueueing(true); setQueuedJobId(null);
    try {
      const sourceLabel = selectedVideo
        ? `"${selectedVideo.name}" (durasi ${formatDuration(selectedVideo.duration_seconds)}, sumber ${selectedVideo.source}${selectedVideo.url ? `, URL ${selectedVideo.url}` : ''})`
        : `URL YouTube ${youtubeUrl.trim()}`;
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan AI Clipper: carikan momen terbaik untuk klip pendek dari video ${sourceLabel}. ` +
          'Balas dengan daftar usulan segmen (waktu mulai–selesai, alasan, usulan judul/caption). ' +
          'Jangan mengarang skor viral/CTR/retention; kalau isi video tidak bisa dilihat, katakan terus terang dan minta file/transkripnya.' +
          (requestNote.trim() ? `\nCatatan Rio: ${requestNote.trim()}` : ''),
        params: {
          feature: 'video-clipper',
          video_import_id: selectedVideo?.id ?? null,
          video_id: selectedVideo?.video_id ?? null,
          youtube_url: youtubeUrl.trim() || null,
          duration_seconds: selectedVideo?.duration_seconds ?? null,
        },
      });
      setQueuedJobId(job.id);
      toast({ title: 'Masuk antrean Muse', description: 'Permintaan klip menunggu dikerjakan Muse di antrean AI Studio. Belum ada klip yang dihasilkan.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setQueueing(false); }
  }, [selectedVideo, youtubeUrl, requestNote, toast]);

  if (loading) {
    return <div className="flex items-center justify-center p-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Clipper"
        description="Analisis momen & pemotongan otomatis belum tersedia di CreatorOS. Kirim permintaan klip ke antrean AI Studio untuk dikerjakan Muse; halaman ini hanya menampilkan metadata video yang nyata."
      />
      <Card className="glass border-warning/30 p-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div className="text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Belum ada analisis AI di halaman ini</p>
            <p className="mt-1">
              Skor viral, prediksi CTR/retention, face tracking, dan export klip versi lama adalah
              simulasi dan sudah dihapus. Yang nyata di sini: daftar video &amp; metadata file kamu,
              plus antrean permintaan ke Muse.
            </p>
          </div>
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={loadData} /> : (
        <>
          <Card className="glass space-y-4 p-5">
            <div>
              <Label className="mb-1.5 block">Video dari library</Label>
              {imports.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada video di library (video_imports kosong). Kamu tetap bisa menempel URL YouTube di bawah.</p>
              ) : (
                <Select value={selectedVideoId} onValueChange={setSelectedVideoId}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Pilih video..." /></SelectTrigger>
                  <SelectContent>
                    {imports.map((v) => (
                      <SelectItem key={v.id} value={v.id}>{v.name} · {formatDuration(v.duration_seconds)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            {selectedVideo && (
              <div className="flex gap-4 rounded-lg bg-muted/30 p-3">
                {selectedVideo.thumbnail_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <RemoteImage src={selectedVideo.thumbnail_url} alt={selectedVideo.name} className="h-20 w-36 shrink-0 rounded-md object-cover" />
                )}
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{selectedVideo.name}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> {formatDuration(selectedVideo.duration_seconds)}</span>
                    <span>{formatBytes(selectedVideo.size_bytes)}</span>
                    <span>Sumber: {selectedVideo.source}</span>
                    {selectedVideo.favorite && <span className="flex items-center gap-1"><Heart className="h-3 w-3 fill-amber-400 text-amber-400" /> Favorit</span>}
                  </p>
                </div>
              </div>
            )}
            <div>
              <Label className="mb-1.5 block">atau URL YouTube</Label>
              <div className="relative">
                <Youtube className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)} placeholder="https://youtube.com/watch?v=..." className="pl-9" />
              </div>
            </div>
            <div>
              <Label className="mb-1.5 block">Catatan untuk Muse (opsional)</Label>
              <Textarea value={requestNote} onChange={(e) => setRequestNote(e.target.value)} placeholder="Mis. fokus momen lucu, target TikTok 30-45 detik..." rows={2} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleQueueRequest} disabled={queueing || (!selectedVideo && !youtubeUrl.trim())} className="bg-gradient-to-r from-primary to-accent text-white">
                {queueing ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ke antrean...</> : <><Send className="mr-2 h-4 w-4" /> Minta Klip via Antrean AI Studio</>}
              </Button>
              <Button variant="outline" disabled title="CreatorOS belum bisa memotong video">
                <Download className="mr-2 h-4 w-4" /> Export Klip (belum bisa memotong)
              </Button>
            </div>
            {queuedJobId && (
              <p className="text-xs text-muted-foreground">
                Status: menunggu dikerjakan Muse (job {queuedJobId.slice(0, 8)}…). Hasilnya muncul di bawah ini saat selesai; belum ada klip yang dibuat sekarang.
              </p>
            )}
          </Card>

          <div className="space-y-4">
            <h2 className="font-display text-lg font-semibold">Klip Tersimpan<Badge variant="secondary" className="ml-2">{existingClips.length}</Badge></h2>
            {existingClips.length === 0 ? (
              <EmptyState icon={Scissors} title="Belum ada klip tersimpan" description="Klip yang benar-benar dibuat akan muncul di sini. Skor viral/CTR lama tidak ditampilkan karena dulu hasil simulasi." />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {existingClips.map((clip) => (
                  <Card key={clip.id} className="glass overflow-hidden p-0">
                    <div className="relative aspect-video w-full overflow-hidden bg-muted">
                      {clip.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <RemoteImage src={clip.thumbnail_url} alt={clip.title} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center"><Scissors className="h-6 w-6 text-muted-foreground" /></div>
                      )}
                      <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">{formatDuration(Number(clip.duration_seconds) || 0)}</span>
                      {clip.favorite && <Heart className="absolute bottom-2 right-2 h-4 w-4 fill-amber-400 text-amber-400" />}
                    </div>
                    <div className="p-3">
                      <p className="truncate text-sm font-medium">{clip.title}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{new Date(clip.created_at).toLocaleDateString()}</span>
                        <Badge variant="outline" className="text-[10px]">{clip.status || 'saved'}</Badge>
                        {clip.platform && <Badge variant="secondary" className="text-[10px]">{clip.platform}</Badge>}
                        <span className={!clip.output_url ? 'text-warning' : undefined}>{clip.output_url ? 'Ada file output' : 'Belum ada file klip'}</span>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </>
      )}
      <JobQueue feature="video-clipper" title="Hasil AI Clipper dari Muse" />
    </div>
  );
}
