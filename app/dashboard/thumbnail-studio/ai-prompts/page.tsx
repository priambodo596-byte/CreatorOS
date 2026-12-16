'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  Wand2,
  Heart,
  Trash2,
  Loader2,
  MessageSquare,
  Copy,
  RefreshCw,
  Download,
} from 'lucide-react';
import { PageHeader, EmptyState, ErrorState, LoadingState, SearchInput } from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  fetchAIPrompts,
  insertAIPrompt,
  updateAIPrompt,
  deleteAIPrompt,
  type AIPromptRow,
} from '@/lib/thumbnail-studio';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';

const MODELS = [
  { id: 'gpt-image', name: 'GPT Image' },
  { id: 'gemini-image', name: 'Gemini Image' },
  { id: 'stable-diffusion', name: 'Stable Diffusion' },
  { id: 'flux', name: 'Flux' },
  { id: 'midjourney', name: 'Midjourney' },
];

const STYLES = ['Photorealistic', 'Anime', '3D Render', 'Digital Art', 'Oil Painting', 'Comic', 'Cinematic', 'Minimalist'];
// P1: placeholder foto stok yang sama untuk semua prompt sudah dihapus.

export default function AIPromptStudioPage() {
  const { toast } = useToast();
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('gpt-image');
  const [style, setStyle] = useState('Photorealistic');
  const [generating, setGenerating] = useState(false);
  const [prompts, setPrompts] = useState<AIPromptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchAIPrompts();
      setPrompts(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // P1 honesty fix: no image provider is connected. Previously every
  // prompt "generated" the same Pexels stock photo. Now the prompt is
  // saved for real (result_url stays null) and the generation request
  // goes to the ai_studio_jobs queue for Muse. Model/style are
  // preferences only.
  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast({ title: 'Prompt is required', variant: 'destructive' });
      return;
    }
    setGenerating(true);
    try {
      await insertAIPrompt({
        prompt,
        model,
        style,
        result_url: null,
        storage_path: null,
        is_favorite: false,
        metadata: { status: 'queued_for_claude', queuedAt: new Date().toISOString() },
      });
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan generate gambar thumbnail. Prompt: ${prompt}\n` +
          `Preferensi (bukan provider terhubung): model=${model}, gaya=${style}. ` +
          'Buatkan gambarnya bila alat gambar tersedia; kalau tidak bisa, katakan terus terang. Jangan memakai foto stok sebagai hasil generate.',
        params: { feature: 'thumbnail-ai-prompt', model_preference: model, style },
      });
      toast({ title: 'Prompt tersimpan & masuk antrean Muse', description: `Gambar belum dibuat (job ${job.id.slice(0, 8)}…).` });
      setPrompt('');
      await load();
    } catch (err) {
      toast({ title: 'Gagal menyimpan/mengantre', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleFavorite = async (row: AIPromptRow) => {
    try {
      await updateAIPrompt(row.id, { is_favorite: !row.is_favorite });
      await load();
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const handleDelete = async (row: AIPromptRow) => {
    try {
      await deleteAIPrompt(row.id, row.storage_path ?? undefined);
      toast({ title: 'Prompt deleted' });
      await load();
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const filtered = prompts.filter(
    (p) =>
      p.prompt.toLowerCase().includes(search.toLowerCase()) ||
      p.model.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Studio Prompt Thumbnail"
        description="Generate gambar belum tersedia di CreatorOS. Prompt disimpan nyata dan permintaannya masuk antrean AI Studio untuk dikerjakan Muse; model/gaya hanya preferensi."
      />

      {/* Prompt Composer */}
      <Card className="bg-card border border-border shadow-xs p-5 md:p-6">
        <div className="space-y-4">
          <div>
            <Label className="mb-1.5 block">Prompt</Label>
            <Textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="A bold YouTube thumbnail with a shocked face, neon background, large yellow text saying 'INSANE', high contrast..."
              rows={4}
            />
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <Label className="mb-1.5 block">Model (preferensi, belum terhubung)</Label>
              <Select value={model} onValueChange={setModel}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MODELS.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block">Gaya</Label>
              <Select value={style} onValueChange={setStyle}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STYLES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2 flex items-end sm:col-span-1">
              <Button
                onClick={handleGenerate}
                disabled={generating || !prompt.trim()}
                className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground"
              >
                {generating ? (
                  <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ke antrean...</>
                ) : (
                  <><Wand2 className="mr-2 h-4 w-4" /> Simpan & Antrekan ke Muse</>
                )}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* History */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="min-w-0 font-display text-lg font-semibold">Prompt History</h2>
          <div className="w-full shrink-0 sm:w-64">
            <SearchInput value={search} onChange={setSearch} placeholder="Cari prompt..." />
          </div>
        </div>

        {loading ? (
          <LoadingState message="Loading prompts..." />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title="Belum ada prompt"
            description="Tulis prompt di atas; prompt tersimpan dan masuk antrean Muse. Belum ada gambar yang dihasilkan di sini."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((row, i) => (
              <motion.div
                key={row.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
              >
                <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 overflow-hidden">
                  {row.result_url && (
                    <div className="relative aspect-video">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <RemoteImage src={row.result_url} alt={row.prompt} className="h-full w-full object-cover" />
                      <span className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">Gambar tersimpan lama — bisa jadi foto stok contoh, bukan hasil generate AI</span>
                      {row.is_favorite && (
                        <div className="absolute right-2 top-2">
                          <Heart className="h-4 w-4 fill-destructive text-destructive" />
                        </div>
                      )}
                    </div>
                  )}
                  <div className="p-4">
                    <p className="mb-2 line-clamp-3 text-sm text-muted-foreground">{row.prompt}</p>
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      <Badge variant="secondary" className="text-xs">{row.model}</Badge>
                      {row.style && <Badge variant="outline" className="text-xs">{row.style}</Badge>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleToggleFavorite(row)}
                        className="min-h-10 min-w-10 flex-1 sm:min-h-9"
                      >
                        <Heart className={`h-3.5 w-3.5 ${row.is_favorite ? 'fill-destructive text-destructive' : ''}`} />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-10 min-w-10 sm:min-h-9 sm:min-w-9"
                        onClick={() => {
                          navigator.clipboard.writeText(row.prompt);
                          toast({ title: 'Prompt copied' });
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-10 min-w-10 sm:min-h-9 sm:min-w-9"
                        onClick={() => {
                          setPrompt(row.prompt);
                          setModel(row.model);
                          if (row.style) setStyle(row.style);
                          toast({ title: 'Prompt dimuat', description: 'Edit lalu antrekan lagi bila perlu.' });
                        }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                      {row.result_url && (
                        <Button size="sm" variant="outline" className="min-h-10 min-w-10 sm:min-h-9 sm:min-w-9" asChild>
                          <a href={row.result_url} download={`prompt-${row.id}.png`}>
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-10 min-w-10 sm:min-h-9 sm:min-w-9"
                        onClick={() => handleDelete(row)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </Card>
              </motion.div>
            ))}
          </div>
        )}
      </div>
      <JobQueue feature="thumbnail-ai-prompt" title="Hasil AI Prompts dari Muse" />
    </div>
  );
}
