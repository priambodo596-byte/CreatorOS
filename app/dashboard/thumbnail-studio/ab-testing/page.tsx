'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Image as ImageIcon,
  Upload,
  Loader2,
  Trophy,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Lightbulb,
  X,
  Eye,
  Send,
  Trash2,
  Flame,
} from 'lucide-react';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import {
  uploadThumbnailFile,
  fetchABTests,
  deleteABTest,
  type ABTestRow,
} from '@/lib/thumbnail-studio';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { supabase } from '@/lib/supabase-client';

const MAX_VARIANTS = 4;

interface VariantSlot {
  file: File | null;
  url: string;
}

export default function ABTestingPage() {
  const { toast } = useToast();
  const [variants, setVariants] = useState<VariantSlot[]>([
    { file: null, url: '' },
    { file: null, url: '' },
  ]);
  const [videoTitle, setVideoTitle] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [queuedJobId, setQueuedJobId] = useState<string | null>(null);
  const [history, setHistory] = useState<ABTestRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const fileRefs = useRef<(HTMLInputElement | null)[]>([]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const rows = await fetchABTests();
      setHistory(rows);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleFileSelect = (index: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast({ title: 'Please select an image file', variant: 'destructive' });
      return;
    }
    const url = URL.createObjectURL(file);
    setVariants((prev) => {
      const next = [...prev];
      next[index] = { file, url };
      return next;
    });
    setQueuedJobId(null);
  };

  const clearVariant = (index: number) => {
    setVariants((prev) => {
      const next = [...prev];
      if (next[index].url) URL.revokeObjectURL(next[index].url);
      next[index] = { file: null, url: '' };
      return next;
    });
    setQueuedJobId(null);
  };

  const addVariant = () => {
    if (variants.length >= MAX_VARIANTS) return;
    setVariants((prev) => [...prev, { file: null, url: '' }]);
  };

  const removeVariant = (index: number) => {
    if (variants.length <= 2) return;
    setVariants((prev) => {
      const next = [...prev];
      if (next[index].url) URL.revokeObjectURL(next[index].url);
      next.splice(index, 1);
      return next;
    });
    setQueuedJobId(null);
  };

  // P1 honesty fix: no image analysis exists. The old backend scored
  // thumbnails from a URL hash (CTR/face/eye detection without looking at
  // the image), declared a winner, and saved it. Now variants are uploaded
  // for real and the comparison request goes to the ai_studio_jobs queue;
  // no winner/CTR is produced or saved here.
  const handleAnalyze = async () => {
    const filled = variants.filter((v) => v.file);
    if (filled.length < 2 || !videoTitle.trim()) {
      toast({ title: 'Add at least 2 thumbnails and a video title', variant: 'destructive' });
      return;
    }
    setAnalyzing(true);
    setQueuedJobId(null);
    try {
      const { data: session } = await supabase.auth.getSession();
      const userId = session?.session?.user?.id;
      if (!userId) throw new Error('User not authenticated');
      const uploadedUrls: string[] = [];
      for (const v of filled) {
        if (!v.file) continue;
        const { url } = await uploadThumbnailFile(v.file, userId, 'draft');
        uploadedUrls.push(url);
      }
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan perbandingan thumbnail A/B untuk video "${videoTitle}"` +
          (targetAudience ? `, audiens: ${targetAudience}` : '') +
          `. Varian:\n${uploadedUrls.map((u, i) => `${String.fromCharCode(65 + i)}: ${u}`).join('\n')}` +
          '\nNilai mana yang lebih kuat dan kenapa, berdasarkan gambarnya. Jangan mengarang angka CTR/kepercayaan; kalau gambar tidak bisa dibuka, katakan terus terang.',
        params: { feature: 'thumbnail-ab-test', video_title: videoTitle, target_audience: targetAudience, variant_urls: uploadedUrls },
      });
      setQueuedJobId(job.id);
      toast({ title: 'Masuk antrean Muse', description: 'Belum ada pemenang/CTR yang dihitung; perbandingan menunggu dikerjakan Muse.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePublishWinner = async () => {
    toast({
      title: 'Publish pemenang belum tersedia',
      description: 'Belum ada hasil A/B nyata dan CreatorOS tidak menerbitkan thumbnail ke YouTube dari halaman ini.',
      variant: 'destructive',
    });
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await deleteABTest(id);
      toast({ title: 'Test deleted' });
      await loadHistory();
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Uji A/B Thumbnail"
        description="Analisis A/B & prediksi CTR belum tersedia di CreatorOS (versi lama memakai hash URL, bukan melihat gambar). Upload varian lalu kirim perbandingan ke antrean AI Studio untuk dinilai Muse."
      />

      {/* Upload + Form */}
      <Card className="bg-card border border-border shadow-xs p-5">
        <div className="space-y-5">
          {/* Thumbnail uploads */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {variants.map((variant, index) => (
              <div key={index}>
                <div className="mb-1.5 flex items-center justify-between">
                  <Label>Thumbnail {String.fromCharCode(65 + index)}</Label>
                  {variants.length > 2 && (
                    <Button size="sm" variant="ghost" onClick={() => removeVariant(index)} className="h-10 min-w-10 px-2 sm:h-6 sm:min-w-6">
                      <X className="h-3 w-3" />
                    </Button>
                  )}
                </div>
                <input
                  ref={(el) => { fileRefs.current[index] = el; }}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFileSelect(index)}
                />
                {variant.url ? (
                  <div className="relative overflow-hidden rounded-lg border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <RemoteImage src={variant.url} alt={`Thumbnail ${String.fromCharCode(65 + index)}`} className="aspect-video w-full object-cover" />
                    <Button
                      size="icon" aria-label="Tutup"
                      variant="destructive"
                      className="absolute right-2 top-2 h-10 w-10 sm:h-7 sm:w-7"
                      onClick={() => clearVariant(index)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                    <div className="absolute left-2 top-2">
                      <Badge variant="secondary">{String.fromCharCode(65 + index)}</Badge>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => fileRefs.current[index]?.click()}
                    className="flex aspect-video w-full items-center justify-center rounded-lg border-2 border-dashed border-border bg-muted/20 transition-colors hover:border-primary hover:bg-muted/30"
                  >
                    <div className="text-center">
                      <Upload className="mx-auto h-6 w-6 text-muted-foreground" />
                      <p className="mt-1 text-xs text-muted-foreground">Upload</p>
                    </div>
                  </button>
                )}
              </div>
            ))}
            {variants.length < MAX_VARIANTS && (
              <div className="flex items-center">
                <Button variant="outline" onClick={addVariant} className="aspect-video w-full">
                  + Add Variant
                </Button>
              </div>
            )}
          </div>

          {/* Form fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="video-title" className="mb-2 block">Judul Video</Label>
              <Input
                id="video-title"
                value={videoTitle}
                onChange={(e) => setVideoTitle(e.target.value)}
                placeholder="Masukkan judul videomu..."
              />
            </div>
            <div>
              <Label htmlFor="target-audience" className="mb-2 block">Target Audience (optional)</Label>
              <Input
                id="target-audience"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="e.g. tech enthusiasts, gamers, students..."
              />
            </div>
          </div>

          <Button
            onClick={handleAnalyze}
            disabled={analyzing || variants.filter((v) => v.file).length < 2 || !videoTitle.trim()}
            className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground"
          >
            {analyzing ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengupload & mengirim ke antrean...</>
            ) : (
              <><Sparkles className="mr-2 h-4 w-4" /> Minta Perbandingan via Antrean AI Studio</>
            )}
          </Button>
        </div>
      </Card>

      {queuedJobId && (
        <Card className="bg-card border shadow-xs border-warning/30 p-4 text-sm text-muted-foreground">
          Status: menunggu dikerjakan Muse (job {queuedJobId.slice(0, 8)}…). Belum ada pemenang,
          prediksi CTR, atau deteksi wajah yang dihitung di sini. Hasil perbandingan muncul di
          antrean AI Studio saat selesai.
          <div className="mt-3">
            <Button variant="outline" size="sm" onClick={handlePublishWinner}>
              <Send className="mr-2 h-4 w-4" /> Publish Pemenang (belum tersedia)
            </Button>
          </div>
        </Card>
      )}

      {/* History */}
      <div className="space-y-4">
        <h2 className="font-display text-lg font-semibold">Test History</h2>
        {loadingHistory ? (
          <LoadingState message="Loading test history..." />
        ) : historyError ? (
          <ErrorState message={historyError} onRetry={loadHistory} />
        ) : history.length === 0 ? (
          <EmptyState
            icon={TrendingUp}
            title="Belum ada pengujian"
            description="Riwayat lama di bawah adalah hasil simulasi hash dan tidak ditampilkan skornya. Perbandingan baru masuk antrean AI Studio."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((test) => (
              <Card key={test.id} className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="min-w-0 flex-1 truncate text-sm font-medium">{test.video_title}</p>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDeleteHistory(test.id)}
                    className="h-10 min-w-10 shrink-0 px-2 sm:h-6 sm:min-w-6"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  <Badge variant="outline" className="text-xs">Riwayat lama (simulasi) — skor/pemenang tidak ditampilkan</Badge>
                </div>
                <div className="flex gap-1.5">
                  {Array.isArray(test.variants) && test.variants.slice(0, 4).map((v, i) => (
                    <div key={i} className="relative h-12 flex-1 overflow-hidden rounded">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <RemoteImage src={v.image_url} alt="" className="h-full w-full object-cover" />
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {new Date(test.created_at).toLocaleDateString()}
                </p>
              </Card>
            ))}
          </div>
        )}
      </div>
      <JobQueue feature="thumbnail-ab-test" title="Hasil A/B Testing dari Muse" />
    </div>
  );
}

