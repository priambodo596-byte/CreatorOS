'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  Wand2,
  RefreshCw,
  Eye,
  Copy,
  Heart,
  Download,
  Send,
  Loader2,
  Image as ImageIcon,
  TrendingUp,
  Smartphone,
  Monitor,
  CheckCircle2,
  Lightbulb,
} from 'lucide-react';
import { PageHeader, EmptyState, ErrorState, LoadingState } from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';

const CATEGORIES = [
  'General', 'Gaming', 'Education', 'Tech', 'Vlog', 'Finance', 'Podcast', 'Review', 'Music', 'Sports',
];
const EMOTIONS = ['exciting', 'shocking', 'curious', 'happy', 'serious', 'dramatic', 'inspiring'];
const BRAND_STYLES = ['Bold', 'Minimal', 'Cinematic', 'Neon', 'Clean', 'Vibrant', 'Dark'];

// Thumbnail tersimpan hidup di tabel assets (type image, category
// thumbnails/exports) — jalur yang sama dengan export dari editor canvas
// dan hasil job generator yang disimpan worker ke sana.
interface SavedThumbnailAsset {
  id: string;
  name: string;
  url: string | null;
  category: string;
  storage_path: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export default function ThumbnailStudioPage() {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [script, setScript] = useState('');
  const [description, setDescription] = useState('');
  const [keywords, setKeywords] = useState('');
  const [audience, setAudience] = useState('');
  const [category, setCategory] = useState('General');
  const [emotion, setEmotion] = useState('exciting');
  const [brandStyle, setBrandStyle] = useState('Bold');

  const [generating, setGenerating] = useState(false);
  const [queuedJobId, setQueuedJobId] = useState<string | null>(null);
  const [savedThumbnails, setSavedThumbnails] = useState<SavedThumbnailAsset[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [savedError, setSavedError] = useState<string | null>(null);

  const loadSaved = useCallback(async () => {
    setLoadingSaved(true);
    setSavedError(null);
    try {
      const { data, error } = await supabase
        .from('assets')
        .select('id, name, url, category, storage_path, metadata, created_at')
        .eq('type', 'image')
        .in('category', ['thumbnails', 'exports'])
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) throw error;
      setSavedThumbnails((data ?? []) as SavedThumbnailAsset[]);
    } catch (err) {
      setSavedError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoadingSaved(false);
    }
  }, []);

  useEffect(() => {
    loadSaved();
  }, [loadSaved]);

  // P1 honesty fix: no image-generation provider is connected. The old
  // backend returned Pexels stock photos with hash-derived CTR/visual/SEO
  // scores. Requests now go to the ai_studio_jobs queue for Muse; the
  // canvas editor remains the real manual path. Nothing is generated or
  // scored here.
  const handleGenerate = async () => {
    if (!title.trim()) {
      toast({ title: 'Video title is required', variant: 'destructive' });
      return;
    }
    setGenerating(true);
    setQueuedJobId(null);
    try {
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan thumbnail YouTube untuk video berjudul "${title}". ` +
          `Kategori=${category}, emosi=${emotion}, gaya=${brandStyle}` +
          (audience ? `, audiens=${audience}` : '') +
          (keywords ? `, kata kunci=${keywords}` : '') +
          (description ? `\nDeskripsi: ${description}` : '') +
          (script ? `\nKonteks naskah: ${script.slice(0, 1000)}` : '') +
          '\nBuatkan thumbnailnya bila alat gambar tersedia, atau beri konsep + teks thumbnail yang siap dibuat di editor. Jangan mengarang skor CTR/visual/SEO.' +
          '\nKalau gambar benar-benar dibuat, simpan hasilnya ke library: upload ke bucket assets lalu insert baris assets (type=image, category=thumbnails, storage_path terisi, metadata.source=thumbnail-generate, metadata.job_title=judul video) supaya muncul di panel Saved Thumbnails halaman ini.',
        params: {
          feature: 'thumbnail-generate', title, category, emotion, brandStyle, audience, keywords,
          save_to: {
            table: 'assets', type: 'image', category: 'thumbnails',
            storage_bucket: 'assets', metadata_source: 'thumbnail-generate',
          },
        },
      });
      setQueuedJobId(job.id);
      toast({ title: 'Masuk antrean Muse', description: 'Thumbnail belum dibuat; permintaan menunggu dikerjakan Muse di antrean AI Studio.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Thumbnail Generator"
        description="Generate thumbnail AI belum tersedia di CreatorOS (belum ada provider gambar). Kirim permintaan ke antrean AI Studio untuk dikerjakan Muse, atau buat manual di editor canvas. Tidak ada skor CTR/visual yang dikarang di sini."
      />

      {/* Generation Form */}
      <Card className="glass p-5 md:p-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <div>
              <Label className="mb-1.5 block">Video Title *</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. I Built an AI App in 24 Hours"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Script (optional)</Label>
              <Textarea
                value={script}
                onChange={(e) => setScript(e.target.value)}
                placeholder="Paste your video script for context..."
                rows={3}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Description (optional)</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Video description..."
                rows={2}
              />
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <Label className="mb-1.5 block">Keywords</Label>
              <Input
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="AI, coding, build, tech..."
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Target Audience</Label>
              <Input
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="Tech enthusiasts, developers..."
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label className="mb-1.5 block">Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5 block">Emotion</Label>
                <Select value={emotion} onValueChange={setEmotion}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EMOTIONS.map((e) => <SelectItem key={e} value={e} className="capitalize">{e}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5 block">Brand Style</Label>
                <Select value={brandStyle} onValueChange={setBrandStyle}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BRAND_STYLES.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <Button
            onClick={handleGenerate}
            disabled={generating || !title.trim()}
            className="bg-gradient-to-r from-primary to-accent text-white"
          >
            {generating ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ke antrean...</>
            ) : (
              <><Wand2 className="mr-2 h-4 w-4" /> Minta Thumbnail via Antrean AI Studio</>
            )}
          </Button>
        </div>
      </Card>

      {queuedJobId && (
        <Card className="glass border-warning/30 p-4 text-sm text-muted-foreground">
          Status: menunggu dikerjakan Muse (job {queuedJobId.slice(0, 8)}…). Belum ada gambar
          thumbnail yang dihasilkan dan tidak ada skor yang dihitung. Hasilnya muncul di antrean
          AI Studio saat selesai.
        </Card>
      )}

      {/* Saved Thumbnails */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Saved Thumbnails</h2>
          <Button variant="outline" size="sm" onClick={loadSaved} disabled={loadingSaved}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingSaved ? 'animate-spin' : ''}`} />
            Muat Ulang
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Dari library assets (category thumbnails/exports): hasil export editor canvas dan hasil
          job generator yang disimpan worker muncul di sini.
        </p>
        {loadingSaved ? (
          <LoadingState message="Loading saved thumbnails..." />
        ) : savedError ? (
          <ErrorState message={savedError} onRetry={loadSaved} />
        ) : savedThumbnails.length === 0 ? (
          <EmptyState
            icon={ImageIcon}
            title="No saved thumbnails yet"
            description="Belum ada thumbnail di library assets. Export dari editor canvas akan tersimpan otomatis ke sini; hasil job generator muncul setelah worker menyimpannya ke assets category thumbnails."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {savedThumbnails.map((thumb) => (
              <Card key={thumb.id} className="glass glass-hover overflow-hidden">
                <div className="relative aspect-video bg-muted/30">
                  {thumb.url && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <RemoteImage src={thumb.url} alt={thumb.name} className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="p-3">
                  <p className="truncate text-sm font-medium">{thumb.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="text-xs">{thumb.category}</Badge>
                    {typeof thumb.metadata?.source === 'string' && (
                      <Badge variant="outline" className="text-xs">{thumb.metadata.source}</Badge>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {new Date(thumb.created_at).toLocaleDateString()}
                    </span>
                    {thumb.url && (
                      <a
                        href={thumb.url}
                        download={thumb.name}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" /> Unduh
                      </a>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
      <JobQueue feature={["thumbnail-generate", "thumbnail"]} title="Hasil Thumbnail Generator dari Muse" />
    </div>
  );
}

