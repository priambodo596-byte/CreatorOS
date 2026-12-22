'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { Scissors, Loader2, Clock, Heart, Youtube, AlertCircle, Send, Upload } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase, supabaseUrl, supabaseAnonKey } from '@/lib/supabase-client';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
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
  metadata: Record<string, unknown> | null; favorite: boolean; created_at: string; storage_path: string | null;
}
interface LibraryAssetRow {
  id: string; name: string; type: string; url: string | null;
  category: string | null; storage_path: string | null;
  metadata: Record<string, unknown> | null;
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

// Supabase paket gratis membatasi satu file maksimal 50 MB. File di atas
// ambang ini diupload terpotong 40 MB per bagian + manifest JSON; worker
// ffmpeg menggabungkan potongannya kembali sebelum memotong klip.
const CHUNK_THRESHOLD_BYTES = 40 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 40 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

interface UploadPart { path: string; size_bytes: number; index: number }

function uploadBlobWithProgress(
  url: string, token: string, blob: Blob, contentType: string,
  onProgress: (loaded: number) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', supabaseAnonKey);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { resolve(); return; }
      let detail = xhr.responseText.slice(0, 200);
      try {
        const parsed = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        detail = parsed.message || parsed.error || detail;
      } catch { /* keep raw detail */ }
      reject(new Error(`Upload gagal (${xhr.status}): ${detail}`));
    };
    xhr.onerror = () => reject(new Error('Upload gagal: koneksi terputus di tengah. Coba lagi dengan koneksi yang stabil.'));
    xhr.send(blob);
  });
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
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const selectedVideo = imports.find((v) => v.id === selectedVideoId) || null;
  // Asset B-Roll yang dikirim dari halaman B-Roll (?asset=<id>).
  const [linkedAsset, setLinkedAsset] = useState<LibraryAssetRow | null>(null);
  useEffect(() => {
    const assetId = searchParams.get('asset');
    if (!assetId) return;
    supabase
      .from('assets')
      .select('id, name, type, url, category, storage_path, metadata')
      .eq('id', assetId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error && data) setLinkedAsset(data as LibraryAssetRow);
      });
  }, [searchParams]);
  const linkedAssetParams = useMemo(
    () =>
      linkedAsset
        ? {
            asset_id: linkedAsset.id,
            asset_name: linkedAsset.name,
            asset_type: linkedAsset.type,
            asset_category: linkedAsset.category,
            asset_url: linkedAsset.url,
            asset_storage_bucket: 'assets',
            asset_storage_path:
              linkedAsset.storage_path ??
              (linkedAsset.metadata?.storage_path as string | undefined) ??
              null,
          }
        : {},
    [linkedAsset],
  );

  const loadData = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData.user?.id;
      if (!userId) { setError('Kamu harus login dulu untuk memakai Clipper.'); return; }
      const [importsRes, clipsRes] = await Promise.all([
        supabase.from('video_imports')
          .select('id, source, name, url, thumbnail_url, duration_seconds, size_bytes, video_id, metadata, favorite, created_at, storage_path')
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
    if (!selectedVideo && !youtubeUrl.trim() && !linkedAsset) {
      toast({ title: 'Pilih video dulu', description: 'Pilih video dari library atau tempel URL YouTube.', variant: 'destructive' });
      return;
    }
    if ((selectedVideo || linkedAsset) && !rightsConfirmed) {
      toast({ title: 'Konfirmasi hak dulu', description: 'Centang pernyataan bahwa video ini milikmu / kamu punya hak mengolahnya.', variant: 'destructive' });
      return;
    }
    setQueueing(true); setQueuedJobId(null);
    try {
      const sourceLabel = selectedVideo
        ? `"${selectedVideo.name}" (durasi ${formatDuration(selectedVideo.duration_seconds)}, sumber ${selectedVideo.source}${selectedVideo.url ? `, URL ${selectedVideo.url}` : ''})`
        : youtubeUrl.trim()
          ? `URL YouTube ${youtubeUrl.trim()}`
          : `asset B-Roll "${linkedAsset?.name}" (file di params.asset_storage_path, bucket assets)`;
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan AI Clipper: carikan momen terbaik untuk klip pendek dari video ${sourceLabel}. ` +
          'Balas dengan daftar usulan segmen (waktu mulai–selesai, alasan, usulan judul/caption). ' +
          'Jangan mengarang skor viral/CTR/retention; kalau isi video tidak bisa dilihat, katakan terus terang dan minta file/transkripnya.' +
          (requestNote.trim() ? `\nCatatan Rio: ${requestNote.trim()}` : ''),
        params: {
          feature: 'video-clipper',
          rights_confirmed: Boolean(selectedVideo || linkedAsset),
          video_import_id: selectedVideo?.id ?? null,
          video_id: selectedVideo?.video_id ?? null,
          youtube_url: youtubeUrl.trim() || null,
          duration_seconds: selectedVideo?.duration_seconds ?? null,
          storage_bucket: selectedVideo?.storage_path ? ((selectedVideo.metadata?.storage_bucket as string | undefined) ?? 'videos') : null,
          storage_path: selectedVideo?.storage_path ?? null,
          file_name: selectedVideo?.name ?? null,
          size_bytes: selectedVideo?.size_bytes ?? null,
          ...(selectedVideo?.metadata?.chunked
            ? {
                chunked: true,
                manifest_path: (selectedVideo.metadata.manifest_path as string | undefined) ?? selectedVideo.storage_path,
                parts: (selectedVideo.metadata.parts as UploadPart[] | undefined) ?? [],
              }
            : {}),
          ...linkedAssetParams,
        },
      });
      setQueuedJobId(job.id);
      toast({ title: 'Agen Clipper mulai bekerja', description: 'Worker server CreatorOS mendeteksi momen dan memotong klipnya; hasil tampil di panel bawah.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setQueueing(false); }
  }, [selectedVideo, youtubeUrl, requestNote, toast, linkedAsset, linkedAssetParams, rightsConfirmed]);

  // Upload jalur nyata: file milik user -> bucket privat "videos/<user-id>/"
  // dengan progress, baris video_imports, lalu job antrean video-clipper
  // berisi storage path. Worker Muse (ffmpeg) yang memotongnya; hasil klip
  // tampil di panel JobQueue di bawah. Link YouTube tidak pernah diunduh.
  const handleUploadAndQueue = useCallback(async () => {
    if (!uploadFile) return;
    if (!rightsConfirmed) {
      toast({ title: 'Konfirmasi hak dulu', description: 'Centang pernyataan bahwa video ini milikmu / kamu punya hak mengolahnya.', variant: 'destructive' });
      return;
    }
    if (uploadFile.size > MAX_UPLOAD_BYTES) {
      toast({ title: 'File terlalu besar', description: `Batas upload saat ini ${formatBytes(MAX_UPLOAD_BYTES)}. File kamu ${formatBytes(uploadFile.size)}.`, variant: 'destructive' });
      return;
    }
    setUploading(true); setUploadProgress(0); setQueuedJobId(null);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData.user?.id;
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!userId || !token) throw new Error('Kamu harus login dulu untuk upload.');
      const durationSeconds = await new Promise<number>((resolve) => {
        const probe = document.createElement('video');
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => { URL.revokeObjectURL(probe.src); resolve(Math.round(probe.duration) || 0); };
        probe.onerror = () => resolve(0);
        probe.src = URL.createObjectURL(uploadFile);
      });
      const safeName = uploadFile.name.replace(/[^a-zA-Z0-9._-]+/g, '-');
      const basePath = `${userId}/${Date.now()}-${safeName}`;
      const chunked = uploadFile.size > CHUNK_THRESHOLD_BYTES;
      const parts: UploadPart[] = [];
      let storagePath = basePath;
      let manifestPath: string | null = null;
      try {
        if (!chunked) {
          await uploadBlobWithProgress(
            `${supabaseUrl}/storage/v1/object/videos/${storagePath}`, token,
            uploadFile, uploadFile.type || 'video/mp4',
            (loaded) => setUploadProgress(Math.round((loaded / uploadFile.size) * 100)),
          );
        } else {
          const totalParts = Math.ceil(uploadFile.size / CHUNK_SIZE_BYTES);
          let uploadedBytes = 0;
          for (let i = 0; i < totalParts; i++) {
            const slice = uploadFile.slice(i * CHUNK_SIZE_BYTES, Math.min(uploadFile.size, (i + 1) * CHUNK_SIZE_BYTES));
            const partPath = `${basePath}.parts/part-${String(i).padStart(4, '0')}`;
            await uploadBlobWithProgress(
              `${supabaseUrl}/storage/v1/object/videos/${partPath}`, token,
              slice, 'video/mp4', // bucket videos hanya menerima video/mp4
              (loaded) => setUploadProgress(Math.round(((uploadedBytes + loaded) / uploadFile.size) * 100)),
            );
            uploadedBytes += slice.size;
            parts.push({ path: partPath, size_bytes: slice.size, index: i });
          }
          // Manifest tidak diupload sebagai file: bucket videos hanya
          // menerima video/mp4, jadi daftar potongan disimpan di metadata
          // video_imports + params job, worker membaca dari sana.
          manifestPath = null;
          storagePath = `${basePath}.parts`;
        }
      } catch (uploadErr) {
        // Bersihkan potongan yang sudah terlanjur naik supaya tidak jadi sampah.
        const orphanPaths = [...parts.map((p) => p.path), ...(manifestPath ? [manifestPath] : [])];
        if (orphanPaths.length > 0) {
          await supabase.storage.from('videos').remove(orphanPaths).catch(() => undefined);
        }
        throw uploadErr;
      }
      const { data: importRow, error: insertError } = await supabase.from('video_imports').insert({
        user_id: userId, source: 'local', name: uploadFile.name, url: null,
        duration_seconds: durationSeconds, size_bytes: uploadFile.size,
        storage_path: storagePath,
        metadata: {
          mime_type: uploadFile.type, rights_confirmed: true,
          ...(chunked ? { chunked: true, manifest_path: manifestPath, parts } : {}),
        },
      }).select('id').single();
      if (insertError) throw new Error(insertError.message);
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan AI Clipper (ffmpeg): potong momen terbaik dari video upload "${uploadFile.name}" ` +
          `(durasi ${formatDuration(durationSeconds)}, ${formatBytes(uploadFile.size)}) menjadi klip vertikal 9:16. ` +
          'Skor dari sinyal terukur (scene cut + loudness), bukan prediksi viral.' +
          (requestNote.trim() ? `\nCatatan Rio: ${requestNote.trim()}` : ''),
        params: {
          feature: 'video-clipper', storage_bucket: 'videos', storage_path: storagePath,
          file_name: uploadFile.name, size_bytes: uploadFile.size,
          duration_seconds: durationSeconds, video_import_id: importRow?.id ?? null,
          rights_confirmed: true,
          ...(chunked ? { chunked: true, manifest_path: manifestPath, parts } : {}),
        },
      });
      setQueuedJobId(job.id);
      toast({ title: 'Upload selesai, agen mulai bekerja', description: 'Worker server CreatorOS memotong klip vertikalnya; hasil tampil di panel bawah.' });
      setUploadFile(null); setRightsConfirmed(false);
      await loadData();
    } catch (err) {
      toast({ title: 'Upload/antrean gagal', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setUploading(false); setUploadProgress(null); }
  }, [uploadFile, rightsConfirmed, requestNote, toast, loadData]);

  if (loading) {
    return <div className="flex items-center justify-center p-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="AI Clipper"
        description="Upload video milikmu, agen server CreatorOS memotong momen terbaiknya jadi klip vertikal 9:16. Link YouTube hanya metadata, tidak diunduh."
      />
      <Card className="bg-card border shadow-xs border-warning/30 p-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div className="text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Cara kerja Clipper ini</p>
            <p className="mt-1">
              Upload file video milikmu di bawah; agen server CreatorOS menjalankan ffmpeg: deteksi
              scene cut, loudness audio, lalu memotong 3 klip vertikal terbaik dengan skor sinyal
              terukur, bukan prediksi viral/CTR. Video dari link YouTube tidak diunduh, hanya
              dianalisis metadatanya.
            </p>
          </div>
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={loadData} /> : (
        <>
          {linkedAsset && (
            <Card className="bg-card border shadow-xs border-primary/30 p-4 text-sm">
              <p className="break-words font-medium">Asset B-Roll terhubung: {linkedAsset.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Kategori {linkedAsset.category ?? '-'} · permintaan klip di bawah akan membawa
                asset ini (params.asset_id + asset_storage_path). Kamu bisa langsung minta klip
                dari asset ini, atau pilih video library lain sebagai sumber utama.
              </p>
            </Card>
          )}
          <Card className="bg-card border border-border shadow-xs space-y-4 p-5">
            <div className="space-y-3 rounded-lg border border-border/50 p-4">
              <Label className="block">Upload video milikmu (MP4, maks {formatBytes(MAX_UPLOAD_BYTES)})</Label>
              <Input type="file" accept="video/mp4" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
              <p className="text-xs text-muted-foreground">
                File di atas {formatBytes(CHUNK_THRESHOLD_BYTES)} otomatis diupload terpotong per {formatBytes(CHUNK_SIZE_BYTES)}
                karena batas satu file Supabase 50 MB, lalu digabungkan lagi oleh worker sebelum dipotong.
              </p>
              {uploadFile && (
                <p className="text-xs text-muted-foreground">
                  {uploadFile.name} · {formatBytes(uploadFile.size)}
                  {uploadFile.size > CHUNK_THRESHOLD_BYTES
                    ? ` · akan diupload dalam ${Math.ceil(uploadFile.size / CHUNK_SIZE_BYTES)} potongan`
                    : ''}
                  {uploadFile.size > MAX_UPLOAD_BYTES ? ` · melebihi batas ${formatBytes(MAX_UPLOAD_BYTES)}` : ''}
                </p>
              )}
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={rightsConfirmed} onCheckedChange={(v) => setRightsConfirmed(v === true)} className="mt-0.5" />
                <span>Saya menyatakan video ini milik saya / saya punya hak untuk mengolah dan memotongnya.</span>
              </label>
              {uploadProgress !== null && <Progress value={uploadProgress} />}
              <Button onClick={handleUploadAndQueue} disabled={uploading || !uploadFile || !rightsConfirmed} className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground sm:w-auto">
                {uploading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengupload {uploadProgress ?? 0}%...</> : <><Upload className="mr-2 h-4 w-4" /> Upload &amp; Minta Klip ffmpeg</>}
              </Button>
            </div>
            <div>
              <Label className="mb-1.5 block">atau video dari library</Label>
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
              <div className="flex flex-col gap-4 rounded-lg bg-muted/30 p-3 sm:flex-row">
                {selectedVideo.thumbnail_url && (
                   
                  <RemoteImage src={selectedVideo.thumbnail_url} alt={selectedVideo.name} className="aspect-video h-auto w-full shrink-0 rounded-md object-cover sm:aspect-auto sm:h-20 sm:w-36" />
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium">{selectedVideo.name}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> {formatDuration(selectedVideo.duration_seconds)}</span>
                    <span>{formatBytes(selectedVideo.size_bytes)}</span>
                    <span>Sumber: {selectedVideo.source}</span>
                    {selectedVideo.favorite && <span className="flex items-center gap-1"><Heart className="h-3 w-3 fill-warning text-warning" /> Favorit</span>}
                  </p>
                </div>
              </div>
            )}
            <div>
              <Label className="mb-1.5 block">atau URL YouTube (analisis metadata saja, tidak diunduh)</Label>
              <div className="relative">
                <Youtube className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)} placeholder="https://youtube.com/watch?v=..." className="pl-9" />
              </div>
            </div>
            <div>
              <Label className="mb-1.5 block">Catatan untuk agen (opsional)</Label>
              <Textarea value={requestNote} onChange={(e) => setRequestNote(e.target.value)} placeholder="Mis. fokus momen lucu, target TikTok 30-45 detik..." rows={2} />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={rightsConfirmed} onCheckedChange={(v) => setRightsConfirmed(v === true)} className="mt-0.5" />
              <span>Saya menyatakan video library/asset ini milik saya / saya punya hak untuk mengolah dan memotongnya.</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleQueueRequest} disabled={queueing || (!selectedVideo && !youtubeUrl.trim() && !linkedAsset)} className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground sm:w-auto">
                {queueing ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ke antrean...</> : <><Send className="mr-2 h-4 w-4" /> Buat Klip Pendek</>}
              </Button>
            </div>
            {queuedJobId && (
              <p className="text-xs text-muted-foreground">
                Status: agen server sedang mengerjakan (job {queuedJobId.slice(0, 8)}…). Hasil klip muncul di panel bawah saat selesai.
              </p>
            )}
          </Card>

          <div className="space-y-4">
            <h2 className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold">Klip Tersimpan<Badge variant="secondary" className="ml-2">{existingClips.length}</Badge></h2>
            {existingClips.length === 0 ? (
              <EmptyState icon={Scissors} title="Belum ada klip tersimpan" description="Klip yang benar-benar dibuat akan muncul di sini. Skor viral/CTR lama tidak ditampilkan karena dulu hasil simulasi." />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {existingClips.map((clip) => (
                  <Card key={clip.id} className="bg-card border border-border shadow-xs overflow-hidden p-0">
                    <div className="relative aspect-video w-full overflow-hidden bg-muted">
                      {clip.thumbnail_url ? (
                         
                        <RemoteImage src={clip.thumbnail_url} alt={clip.title} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center"><Scissors className="h-6 w-6 text-muted-foreground" /></div>
                      )}
                      <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">{formatDuration(Number(clip.duration_seconds) || 0)}</span>
                      {clip.favorite && <Heart className="absolute bottom-2 right-2 h-4 w-4 fill-warning text-warning" />}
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
      <JobQueue feature="video-clipper" title="Hasil Agen Clipper" />
    </div>
  );
}
