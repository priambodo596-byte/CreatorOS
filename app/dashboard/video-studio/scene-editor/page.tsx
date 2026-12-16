'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown, ArrowUp, Clapperboard, Download, Film, Loader2, Scissors, Trash2, Upload,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { enqueueAIStudioJob, listAIStudioJobs } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { EmptyState, ErrorState, PageHeader } from '@/components/dashboard/shared';
import {
  VIDEO_IMPORT_COLUMNS, hasStoredFile, uploadVideoToLibrary, videoJobParams,
  type VideoImportRow,
} from '@/lib/video-library';

/**
 * Scene Editor nyata: pilih video dari library bersama (video yang sama
 * dengan yang diupload di AI Clipper) atau upload baru, minta deteksi
 * adegan ke worker ffmpeg Muse lewat antrean, pilih/urutkan/hapus
 * adegan hasil deteksi, lalu ekspor gabungannya jadi MP4 lewat antrean.
 * Versi lama hanya membagi durasi jadi segmen merata dan ekspor video
 * tidak menghasilkan file; itu sudah diganti.
 */

interface Scene {
  index: number;
  label: string;
  start: number;
  end: number;
  thumbnail_url?: string;
  included: boolean;
}

function fmt(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export default function SceneEditorPage() {
  const { toast } = useToast();
  const [imports, setImports] = useState<VideoImportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<VideoImportRow | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [scenesForVideoId, setScenesForVideoId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user) { setError('Kamu harus login dulu untuk memakai Scene Editor.'); return; }
      const { data, error: queryError } = await supabase
        .from('video_imports')
        .select(VIDEO_IMPORT_COLUMNS)
        .eq('user_id', authData.user.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (queryError) throw queryError;
      setImports((data || []) as VideoImportRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat library video');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  // Load the newest finished scene-detect result for the selected video so
  // scenes survive reloads and appear without re-running detection.
  const loadScenesFor = useCallback(async (video: VideoImportRow) => {
    try {
      const jobs = await listAIStudioJobs(undefined, 20, 'scene-detect');
      const done = jobs.find(
        (j) => j.status === 'done'
          && (j.params?.video_import_id === video.id)
          && Array.isArray(j.result?.scenes),
      );
      if (done) {
        const rows = (done.result?.scenes as Array<Record<string, unknown>>).map((sc, i) => ({
          index: Number(sc.index ?? i + 1),
          label: String(sc.label ?? `Adegan ${i + 1}`),
          start: Number(sc.start ?? 0),
          end: Number(sc.end ?? 0),
          thumbnail_url: typeof sc.thumbnail_url === 'string' ? sc.thumbnail_url : undefined,
          included: true,
        }));
        setScenes(rows);
        setScenesForVideoId(video.id);
      } else {
        setScenes([]);
        setScenesForVideoId(null);
      }
    } catch {
      setScenes([]);
      setScenesForVideoId(null);
    }
  }, []);

  const selectVideo = useCallback((video: VideoImportRow) => {
    setSelected(video);
    void loadScenesFor(video);
  }, [loadScenesFor]);

  // Poll while a detect/export job for this video is in flight, then pick
  // up its scenes automatically.
  useEffect(() => {
    if (!selected) return;
    const t = setInterval(async () => {
      try {
        const jobs = await listAIStudioJobs(undefined, 10, ['scene-detect', 'scene-export']);
        const mine = jobs.filter((j) => j.params?.video_import_id === selected.id);
        const newestDoneDetect = mine.find(
          (j) => j.params?.feature === 'scene-detect' && j.status === 'done' && Array.isArray(j.result?.scenes),
        );
        if (newestDoneDetect && scenesForVideoId !== selected.id) {
          void loadScenesFor(selected);
        }
      } catch { /* polling best-effort */ }
    }, 8000);
    return () => clearInterval(t);
  }, [selected, scenesForVideoId, loadScenesFor]);

  const handleDetect = useCallback(async () => {
    if (!selected) return;
    if (!hasStoredFile(selected)) {
      toast({
        title: 'Video ini tidak punya file upload',
        description: 'Deteksi adegan butuh file video di library. Upload dulu di sini atau di AI Clipper; link YouTube tidak diunduh.',
        variant: 'destructive',
      });
      return;
    }
    setBusy('detect');
    try {
      await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan Scene Editor: deteksi adegan video upload "${selected.name}" ` +
          `(${selected.duration_seconds ?? '?'} detik) dengan ffmpeg scene cut, ` +
          'beri daftar adegan bertimestamp + thumbnail. Worker: scripts/video-worker.py scene-detect.',
        params: { feature: 'scene-detect', ...videoJobParams(selected) },
      });
      setScenesForVideoId(null);
      toast({ title: 'Masuk antrean Muse', description: 'Deteksi adegan dikerjakan worker ffmpeg; daftar adegan muncul di halaman ini.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setBusy(null); }
  }, [selected, toast]);

  const handleExport = useCallback(async () => {
    if (!selected) return;
    const chosen = scenes.filter((s) => s.included);
    if (chosen.length === 0) {
      toast({ title: 'Pilih adegan dulu', description: 'Centang minimal satu adegan untuk diekspor.', variant: 'destructive' });
      return;
    }
    setBusy('export');
    try {
      await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan Scene Editor: ekspor ${chosen.length} adegan terpilih dari video upload ` +
          `"${selected.name}" sesuai urutan pilihan menjadi satu MP4. ` +
          'Worker: scripts/video-worker.py scene-export.',
        params: {
          feature: 'scene-export',
          ...videoJobParams(selected),
          scenes: chosen.map((s) => ({ start: s.start, end: s.end, label: s.label })),
        },
      });
      toast({ title: 'Ekspor masuk antrean Muse', description: 'MP4 hasil gabungan adegan tampil di panel hasil di bawah.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setBusy(null); }
  }, [selected, scenes, toast]);

  const handleUpload = useCallback(async () => {
    if (!uploadFile) return;
    if (!rightsConfirmed) {
      toast({ title: 'Konfirmasi hak dulu', description: 'Centang pernyataan bahwa video ini milikmu / kamu punya hak mengolahnya.', variant: 'destructive' });
      return;
    }
    setBusy('upload'); setUploadProgress(0);
    try {
      const row = await uploadVideoToLibrary(uploadFile, setUploadProgress);
      setUploadFile(null); setRightsConfirmed(false);
      await loadData();
      selectVideo(row);
      toast({ title: 'Upload selesai', description: `"${row.name}" masuk library bersama. Klik Deteksi Adegan untuk memulai.` });
    } catch (err) {
      toast({ title: 'Upload gagal', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setBusy(null); setUploadProgress(null); }
  }, [uploadFile, rightsConfirmed, toast, loadData, selectVideo]);

  const move = (idx: number, dir: -1 | 1) => {
    setScenes((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const includedCount = scenes.filter((s) => s.included).length;
  const includedDuration = scenes.filter((s) => s.included).reduce((a, s) => a + (s.end - s.start), 0);

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Editor Adegan"
        description="Deteksi adegan nyata dengan ffmpeg dari video library bersama (video yang diupload di AI Clipper muncul di sini), pilih dan urutkan adegannya, lalu ekspor gabungannya jadi MP4 lewat antrean Muse."
      />

      {error ? <ErrorState message={error} onRetry={loadData} /> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <Card className="bg-card border border-border shadow-xs space-y-3 p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Film className="h-4 w-4 text-primary" /> Library video
              </h3>
              {loading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Memuat library…
                </p>
              ) : imports.length === 0 ? (
                <EmptyState icon={Clapperboard} title="Library kosong" description="Upload video di bawah ini atau di AI Clipper, lalu video yang sama bisa dipakai di sini dan Hook Analyzer." />
              ) : (
                <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
                  {imports.map((v) => (
                    <button
                      key={v.id}
                      onClick={() => selectVideo(v)}
                      className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors ${selected?.id === v.id ? 'border-primary bg-primary/10' : 'border-border/50 hover:bg-muted/30'}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{v.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {v.storage_path ? 'File di library' : 'Tanpa file upload'}
                          {v.duration_seconds ? ` · ${v.duration_seconds} detik` : ''}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <Button
                onClick={handleDetect}
                disabled={!selected || busy !== null}
                className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground"
              >
                {busy === 'detect'
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ke antrean…</>
                  : <><Scissors className="mr-2 h-4 w-4" /> Deteksi Adegan (ffmpeg)</>}
              </Button>
              {selected && !hasStoredFile(selected) && (
                <p className="text-xs text-muted-foreground">
                  Video terpilih tidak punya file upload, jadi adegannya tidak bisa dideteksi.
                  Upload file-nya di bawah ini; link YouTube tidak diunduh.
                </p>
              )}
            </Card>

            <Card className="bg-card border border-border shadow-xs space-y-3 p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Upload className="h-4 w-4 text-primary" /> Upload video baru
              </h3>
              <Input type="file" accept="video/mp4,video/*" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
              {uploadFile && (
                <p className="text-xs text-muted-foreground">
                  {uploadFile.name} · {(uploadFile.size / 1024 / 1024).toFixed(1)} MB
                  {uploadFile.size > 40 * 1024 * 1024 ? ' · naik terpotong per 40 MB' : ''}
                </p>
              )}
              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <Checkbox checked={rightsConfirmed} onCheckedChange={(v) => setRightsConfirmed(Boolean(v))} />
                Video ini milik saya / saya punya hak mengolahnya.
              </label>
              {uploadProgress !== null && <Progress value={uploadProgress} className="h-2" />}
              <Button variant="outline" onClick={handleUpload} disabled={!uploadFile || busy !== null} className="w-full">
                {busy === 'upload'
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengupload… {uploadProgress ?? 0}%</>
                  : 'Upload ke Library'}
              </Button>
            </Card>
          </div>

          <Card className="min-w-0 bg-card border border-border shadow-xs space-y-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="min-w-0 break-words text-sm font-semibold">
                Adegan{selected ? ` — ${selected.name}` : ''}
              </h3>
              {scenes.length > 0 && (
                <Badge variant="secondary">
                  {includedCount}/{scenes.length} adegan dipilih · {includedDuration.toFixed(1)} detik
                </Badge>
              )}
            </div>
            {scenes.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {selected
                  ? 'Belum ada hasil deteksi adegan untuk video ini. Klik Deteksi Adegan; worker ffmpeg Muse akan memindai scene cut-nya dan daftar adegan bertimestamp + thumbnail muncul di sini.'
                  : 'Pilih video dari library untuk mulai.'}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {scenes.map((scene, idx) => (
                    <div
                      key={`${scene.start}-${scene.end}-${idx}`}
                      className={`overflow-hidden rounded-lg border ${scene.included ? 'border-primary/60' : 'border-border/50 opacity-60'}`}
                    >
                      {scene.thumbnail_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={scene.thumbnail_url} alt={scene.label} className="aspect-video w-full object-cover" />
                      )}
                      <div className="space-y-2 p-2">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={scene.included}
                            onCheckedChange={(v) => setScenes((prev) => prev.map((s, i) => (i === idx ? { ...s, included: Boolean(v) } : s)))}
                          />
                          <Input
                            value={scene.label}
                            onChange={(e) => setScenes((prev) => prev.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s)))}
                            className="h-10 min-w-0 flex-1 text-xs sm:h-7"
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {fmt(scene.start)} – {fmt(scene.end)} · {(scene.end - scene.start).toFixed(1)} detik
                        </p>
                        <div className="flex flex-wrap gap-1">
                          <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-7 sm:min-w-7" onClick={() => move(idx, -1)} disabled={idx === 0} title="Naikkan urutan">
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-7 sm:min-w-7" onClick={() => move(idx, 1)} disabled={idx === scenes.length - 1} title="Turunkan urutan">
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost" size="sm" className="h-10 min-w-10 px-2 text-destructive sm:h-7 sm:min-w-7"
                            onClick={() => setScenes((prev) => prev.filter((_, i) => i !== idx))}
                            title="Hapus adegan dari daftar"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <Button
                  onClick={handleExport}
                  disabled={busy !== null || includedCount === 0}
                  className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground sm:w-auto"
                >
                  {busy === 'export'
                    ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ekspor…</>
                    : <><Download className="mr-2 h-4 w-4" /> Ekspor {includedCount} Adegan Jadi MP4</>}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Ekspor digabung sesuai urutan daftar ini oleh worker ffmpeg Muse; MP4 hasilnya
                  tampil di panel hasil di bawah dan masuk Asset Library.
                </p>
              </>
            )}
          </Card>
        </div>
      )}

      <JobQueue feature={['scene-detect', 'scene-export']} title="Hasil Scene Editor dari Muse" />
    </div>
  );
}
