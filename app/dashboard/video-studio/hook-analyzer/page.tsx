'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { Gauge, Loader2, AlertCircle, Check, X, Lightbulb, Send } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { VIDEO_IMPORT_COLUMNS, videoJobParams, hasStoredFile, type VideoImportRow as LibraryVideo } from '@/lib/video-library';
import { EmptyState, ErrorState, PageHeader } from '@/components/dashboard/shared';

// P1 honesty fix: the hook score below is a LOCAL HEURISTIC computed only
// from the title text (length, numbers, power/curiosity words). It does not
// watch the video. The previous version also fabricated an emotion
// timeline, per-second breakdown and retention prediction, added
// Math.random() to alternative-hook scores, ran fake analysis stages, and
// saved everything to hook_analyses. All of that is removed: nothing is
// saved, and a deeper hook review goes to the ai_studio_jobs queue
// (kind "hook") for Muse.

type VideoImportRow = LibraryVideo;

const POWER_WORDS = ['secret', 'never', 'best', 'worst', 'ultimate', 'proven', 'shocking', 'insane', 'free', 'easy', 'fast', 'rahasia', 'jangan', 'terbaik', 'gratis', 'cepat', 'gila'];
const CURIOSITY_WORDS = ['why', 'how', 'what', 'nobody', 'truth', 'kenapa', 'bagaimana', 'apa', 'ternyata'];

interface HookHeuristic {
  score: number;
  checks: { label: string; ok: boolean }[];
  suggestions: string[];
  alternatives: string[];
}

function analyzeTitleHeuristic(title: string): HookHeuristic {
  const lower = title.toLowerCase();
  const hasNumber = /\d/.test(title);
  const hasQuestion = title.includes('?');
  const hasPower = POWER_WORDS.some((w) => lower.includes(w));
  const hasCuriosity = CURIOSITY_WORDS.some((w) => lower.includes(w));
  const goodLength = title.length >= 25 && title.length <= 70;
  const allCaps = title.length > 10 && title === title.toUpperCase();

  let score = 40;
  if (goodLength) score += 15; else if (title.length > 90) score -= 10;
  if (hasNumber) score += 12;
  if (hasPower) score += 13;
  if (hasCuriosity) score += 12;
  if (hasQuestion) score += 8;
  if (allCaps) score -= 8;
  score = Math.max(0, Math.min(100, score));

  const checks = [
    { label: `Panjang judul ${title.length} karakter (ideal ±25–70)`, ok: goodLength },
    { label: 'Ada angka (mis. "5 cara...")', ok: hasNumber },
    { label: 'Ada kata pemicu (rahasia/jangan/terbaik/...)', ok: hasPower },
    { label: 'Ada celah rasa penasaran (kenapa/bagaimana/ternyata/...)', ok: hasCuriosity },
    { label: 'Berbentuk pertanyaan', ok: hasQuestion },
    { label: 'Tidak ALL CAPS', ok: !allCaps },
  ];

  const suggestions: string[] = [];
  if (!hasNumber) suggestions.push('Tambahkan angka spesifik kalau memang relevan (mis. "3 kesalahan...").');
  if (!hasCuriosity) suggestions.push('Buka celah penasaran: sebut hasil/akibatnya, tahan caranya untuk isi video.');
  if (!goodLength) suggestions.push('Sesuaikan panjang judul ke ±25–70 karakter agar tidak terpotong di mobile.');
  if (allCaps) suggestions.push('Hindari ALL CAPS penuh; kapitalkan 1–2 kata kunci saja.');
  if (suggestions.length === 0) suggestions.push('Judul sudah memenuhi cek heuristik lokal. Uji tetap perlu data tayang nyata (CTR dari YouTube Analytics).');

  const base = title.replace(/\s*[-|]\s*.*$/, '').trim() || 'video ini';
  const alternatives = [
    `Kenapa ${base}? Ini yang Jarang Dibahas`,
    `Jangan Lakukan Ini Sebelum Nonton: ${base}`,
    `${base} — Ternyata Begini Caranya`,
    `3 Hal Tentang ${base} yang Wajib Kamu Tahu`,
  ];

  return { score, checks, suggestions, alternatives };
}

export default function HookAnalyzerPage() {
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const [videoImports, setVideoImports] = useState<VideoImportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<VideoImportRow | null>(null);
  const [titleInput, setTitleInput] = useState('');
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
      if (match) { setSelected(match); setTitleInput(match.name); }
    }
  }, [videoImports, searchParams, selected]);

  const title = titleInput.trim();
  const heuristic = useMemo(() => (title ? analyzeTitleHeuristic(title) : null), [title]);

  const handleQueueRequest = useCallback(async () => {
    if (!title) {
      toast({ title: 'Isi judul dulu', description: 'Pilih video atau ketik judul/hook yang mau dinilai Muse.', variant: 'destructive' });
      return;
    }
    setQueueing(true); setQueuedJobId(null);
    try {
      const stored = hasStoredFile(selected);
      const job = await enqueueAIStudioJob({
        kind: 'hook',
        prompt:
          `Nilai dan perbaiki hook/judul ini: "${title}"` +
          (selected
            ? ` (video: ${selected.name}${selected.duration_seconds ? `, durasi ${selected.duration_seconds} detik` : ''})`
            : '') +
          (stored
            ? '. Video ini sudah diupload ke library CreatorOS dan file-nya terlampir di params job (storage_path): WAJIB buka isi videonya dengan worker ffmpeg (scripts/video-worker.py prepare-hook), nilai hook dari frame detik-detik pertama dan adegan nyata, lalu beri 3–5 alternatif hook spesifik sesuai isi video, bukan templat. Jangan mengarang skor retention/CTR terukur atau transkrip yang tidak ada.'
            : '. Beri 3–5 alternatif hook + alasan singkat. Jangan mengarang skor retention/CTR terukur.'),
        // Full library context: without storage_path the worker only sees a
        // file name and can only answer with a generic template.
        params: { feature: 'hook-analyzer', title, ...videoJobParams(selected) },
      });
      setQueuedJobId(job.id);
      toast({ title: 'Masuk antrean Muse', description: 'Permintaan hook menunggu dikerjakan Muse di antrean AI Studio.' });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally { setQueueing(false); }
  }, [title, selected, toast]);

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Analisis Hook"
        description="Skor di halaman ini estimasi heuristik lokal dari teks judul. Penilaian Muse lewat antrean membuka isi video yang kamu pilih dari library (frame detik pertama + adegan), jadi alternatif hook-nya spesifik sesuai isi."
      />
      <Card className="bg-card border shadow-xs border-warning/30 p-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div className="text-sm text-muted-foreground">
            <p className="font-medium text-foreground">Estimasi heuristik lokal, bukan pengukuran</p>
            <p className="mt-1">
              Timeline emosi, breakdown per detik, dan prediksi retention versi lama adalah karangan
              dan sudah dihapus; tidak ada hasil yang disimpan ke hook_analyses. Angka nyata untuk
              hook adalah CTR &amp; retention dari YouTube Analytics setelah video tayang.
            </p>
          </div>
        </div>
      </Card>

      {error ? <ErrorState message={error} onRetry={loadImports} /> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="bg-card border border-border shadow-xs space-y-4 p-5">
            <div>
              <label className="mb-1.5 block text-sm font-medium">Judul / hook yang dinilai</label>
              <Input value={titleInput} onChange={(e) => setTitleInput(e.target.value)} placeholder="Ketik judul video..." />
              <p className="mt-1 text-xs text-muted-foreground">Skor heuristik dihitung langsung dari teks ini, tanpa menonton video.</p>
            </div>
            {loading ? (
              <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Memuat video...</div>
            ) : videoImports.length === 0 ? (
              <EmptyState icon={Gauge} title="Library kosong" description="Belum ada video di video_imports. Kamu tetap bisa mengetik judul di atas." />
            ) : (
              <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                {videoImports.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => { setSelected(v); setTitleInput(v.name); }}
                    className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors ${selected?.id === v.id ? 'border-primary bg-primary/10' : 'border-border/50 hover:bg-muted/30'}`}
                  >
                    {v.thumbnail_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <RemoteImage src={v.thumbnail_url} alt={v.name} className="h-12 w-20 shrink-0 rounded object-cover" />
                    )}
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{v.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {v.storage_path ? 'File ada di library — Muse bisa menonton isinya' : 'Tanpa file upload — Muse hanya menilai judul/metadata'}
                          {v.duration_seconds ? ` · ${v.duration_seconds} detik` : ''}
                        </span>
                      </span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="bg-card border border-border shadow-xs space-y-4 p-5">
            {!heuristic ? (
              <p className="text-sm text-muted-foreground">Isi judul untuk melihat cek heuristik lokal.</p>
            ) : (
              <>
                <div>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="font-medium">Skor heuristik judul (estimasi lokal)</span>
                    <Badge variant="secondary">{heuristic.score}/100</Badge>
                  </div>
                  <Progress value={heuristic.score} className="h-2" />
                  <p className="mt-1 text-xs text-muted-foreground">Rumus lokal: panjang judul, angka, kata pemicu, celah penasaran, pertanyaan. Bukan CTR/retention.</p>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {heuristic.checks.map((c) => (
                    <li key={c.label} className="flex items-center gap-2">
                      {c.ok ? <Check className="h-4 w-4 shrink-0 text-success" /> : <X className="h-4 w-4 shrink-0 text-destructive" />}
                      <span className={c.ok ? undefined : 'text-muted-foreground'}>{c.label}</span>
                    </li>
                  ))}
                </ul>
                <div>
                  <p className="mb-1 flex items-center gap-1.5 text-sm font-medium"><Lightbulb className="h-4 w-4 text-warning" /> Saran perbaikan</p>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {heuristic.suggestions.map((s) => <li key={s}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <p className="mb-1 text-sm font-medium">Alternatif hook (template lokal, tanpa skor)</p>
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {heuristic.alternatives.map((a) => <li key={a} className="rounded-md bg-muted/30 px-2 py-1.5">{a}</li>)}
                  </ul>
                </div>
              </>
            )}
            <Button onClick={handleQueueRequest} disabled={queueing || !title} className="h-auto min-h-10 w-full whitespace-normal bg-primary text-primary-foreground sm:w-auto">
              {queueing ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Mengirim ke antrean...</> : <><Send className="mr-2 h-4 w-4" /> Minta Penilaian Muse via Antrean</>}
            </Button>
            {queuedJobId && (
              <p className="text-xs text-muted-foreground">Status: menunggu dikerjakan Muse (job {queuedJobId.slice(0, 8)}…). Hasilnya muncul di bawah ini saat selesai.</p>
            )}
          </Card>
        </div>
      )}
      <JobQueue feature="hook-analyzer" title="Hasil Hook Analyzer dari Muse" />
    </div>
  );
}
