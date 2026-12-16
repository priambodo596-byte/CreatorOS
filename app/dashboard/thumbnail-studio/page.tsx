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
import { ProviderStatusCard } from '@/components/providers/provider-status';
import { providerJobParams } from '@/lib/providers';
import {
  videoJobParams,
  VIDEO_IMPORT_COLUMNS,
  type VideoImportRow as LibraryVideo,
} from '@/lib/video-library';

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
  const [hookText, setHookText] = useState('');
  // Video library opsional: bila dipilih dan file-nya tersimpan, worker
  // memakai frame video itu sebagai latar thumbnail.
  const [libraryVideos, setLibraryVideos] = useState<LibraryVideo[]>([]);
  const [selectedLibraryId, setSelectedLibraryId] = useState<string>('none');

  const [generating, setGenerating] = useState(false);
  const [queuedJobId, setQueuedJobId] = useState<string | null>(null);
  const [savedThumbnails, setSavedThumbnails] = useState<SavedThumbnailAsset[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [savedError, setSavedError] = useState<string | null>(null);

  const loadSaved = useCallback(async (initial = false) => {
    if (initial) setLoadingSaved(true);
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
    // Hasil worker muncul tanpa refresh manual saat job selesai.
    const t = setInterval(() => void loadSaved(), 15000);
    return () => clearInterval(t);
  }, [loadSaved]);

  useEffect(() => {
    void supabase
      .from('video_imports')
      .select(VIDEO_IMPORT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data }) => setLibraryVideos((data ?? []) as LibraryVideo[]));
  }, []);

  const selectedLibrary =
    libraryVideos.find((v) => v.id === selectedLibraryId) ?? null;

  // P1 honesty fix: no image-generation provider is connected. The old
  // backend returned Pexels stock photos with hash-derived CTR/visual/SEO
  // scores. Requests go to the ai_studio_jobs queue; Muse's thumbnail
  // worker (scripts/thumbnail-worker.py) renders a real 1280x720 image
  // locally (video frame or gradient + hook text, labelled as local
  // render, not AI) and saves it to assets automatically.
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
          (hookText ? `, teks hook="${hookText}"` : '') +
          (selectedLibrary
            ? `, video library="${selectedLibrary.name}"${selectedLibrary.storage_path ? ' (frame video jadi latar, lihat params.storage_path)' : ' (tanpa file tersimpan, latar gradien)'}`
            : ', tanpa video terlampir (latar gradien)') +
          (description ? `\nDeskripsi: ${description}` : '') +
          (script ? `\nKonteks naskah: ${script.slice(0, 1000)}` : '') +
          '\nKerjakan dengan worker render lokal: python3 scripts/thumbnail-worker.py <job-id>. Worker merender gambar 1280x720 nyata (frame video bila storage_path ada, selain itu gradien + teks hook besar), upload ke bucket assets, insert assets (type=image, category=thumbnails), dan job result berisi URL gambar. Labeli jujur "render lokal Muse", bukan AI image generator. Jangan mengarang skor CTR/visual/SEO.',
        params: {
          feature: 'thumbnail-generate', title, hook_text: hookText || null,
          category, emotion, brandStyle, audience, keywords,
          ...providerJobParams('image'),
          ...(selectedLibrary ? videoJobParams(selectedLibrary) : {}),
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
        title="Generator Thumbnail"
        description="Belum ada provider gambar AI terhubung. Permintaan masuk antrean Muse: worker render lokal membuat gambar 1280x720 nyata (frame video upload atau latar gradien + teks hook) dan menyimpannya otomatis ke Saved Thumbnails + Asset Library. Itu render lokal, bukan AI image generator; tidak ada skor CTR/visual yang dikarang."
      />

      <ProviderStatusCard capability="image" />

      {/* Generation Form */}
      <Card className="bg-card border border-border shadow-xs p-5 md:p-6">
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
              <Label className="mb-1.5 block">Teks Hook di Thumbnail (opsional)</Label>
              <Input
                value={hookText}
                onChange={(e) => setHookText(e.target.value)}
                placeholder="mis. GAJI UMR BISA NABUNG! (kosong = diambil dari judul)"
                maxLength={80}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Video dari Library untuk Latar Frame (opsional)</Label>
              <Select value={selectedLibraryId} onValueChange={setSelectedLibraryId}>
                <SelectTrigger><SelectValue placeholder="Tanpa video — latar gradien" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Tanpa video — latar gradien</SelectItem>
                  {libraryVideos.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.name}{v.storage_path ? ' · file tersimpan' : ' · tanpa file'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">
                Video dengan file tersimpan: frame-nya jadi latar. Tanpa video: latar gradien + teks besar.
              </p>
            </div>
            <div>
              <Label className="mb-1.5 block">Script (optional)</Label>
              <Textarea
                value={script}
                onChange={(e) => setScript(e.target.value)}
                placeholder="Tempel naskah videomu sebagai konteks..."
                rows={3}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Description (optional)</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Deskripsi video..."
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
                placeholder="Pecinta teknologi, developer..."
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <Label className="mb-1.5 block">Kategori</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5 block">Emosi</Label>
                <Select value={emotion} onValueChange={setEmotion}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EMOTIONS.map((e) => <SelectItem key={e} value={e} className="capitalize">{e}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5 block">Gaya Brand</Label>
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

        <div className="mt-5 flex flex-wrap justify-end">
          <Button
            onClick={handleGenerate}
            disabled={generating || !title.trim()}
            className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground sm:w-auto"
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
        <Card className="bg-card border shadow-xs border-warning/30 p-4 text-sm text-muted-foreground">
          Status: menunggu dikerjakan Muse (job {queuedJobId.slice(0, 8)}…). Worker render lokal
          akan membuat gambarnya dan menyimpannya otomatis ke Saved Thumbnails di bawah; tidak ada
          skor yang dihitung.
        </Card>
      )}

      {/* Saved Thumbnails */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 font-display text-lg font-semibold">Saved Thumbnails</h2>
          <Button variant="outline" size="sm" className="min-h-10 sm:min-h-9" onClick={() => void loadSaved(true)} disabled={loadingSaved}>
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
          <ErrorState message={savedError} onRetry={() => void loadSaved(true)} />
        ) : savedThumbnails.length === 0 ? (
          <EmptyState
            icon={ImageIcon}
            title="Belum ada thumbnail tersimpan"
            description="Belum ada thumbnail di library assets. Export dari editor canvas akan tersimpan otomatis ke sini; hasil job generator muncul setelah worker menyimpannya ke assets category thumbnails."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {savedThumbnails.map((thumb) => (
              <Card key={thumb.id} className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 overflow-hidden">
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
                        className="ml-auto inline-flex min-h-10 items-center gap-1 px-1 text-xs text-primary hover:underline sm:min-h-0"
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

