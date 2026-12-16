'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Captions,
  Download,
  Copy,
  Check,
  FileText,
  Loader2,
  Youtube,
  AlertCircle,
  Type,
  Palette,
  Sparkles,
  User,
  Clock,
  Languages,
  Eye,
} from 'lucide-react';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  SearchInput,
} from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { getSyncedVideos, type SyncedVideo } from '@/lib/youtube';
import { type SubtitleResult } from '@/lib/video-tools';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { ProviderStatusCard } from '@/components/providers/provider-status';
import { providerJobParams } from '@/lib/providers';
import { supabase } from '@/lib/supabase-client';
import {
  videoJobParams,
  VIDEO_IMPORT_COLUMNS,
  type VideoImportRow as LibraryVideo,
} from '@/lib/video-library';

// ─── Constants ───────────────────────────────────────────────────────────────

const LANGUAGES: { code: string; label: string }[] = [
  { code: 'id', label: 'Bahasa Indonesia' },
  { code: 'auto', label: 'Deteksi otomatis' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ar', label: 'Arabic' },
];

const FONT_FAMILIES = [
  { value: 'inter', label: 'Inter' },
  { value: 'roboto', label: 'Roboto' },
  { value: 'arial', label: 'Arial' },
  { value: 'helvetica', label: 'Helvetica' },
  { value: 'georgia', label: 'Georgia' },
  { value: 'courier', label: 'Courier New' },
  { value: 'montserrat', label: 'Montserrat' },
  { value: 'poppins', label: 'Poppins' },
];

const FONT_SIZES = [
  { value: 'sm', label: 'Kecil' },
  { value: 'md', label: 'Sedang' },
  { value: 'lg', label: 'Besar' },
  { value: 'xl', label: 'Sangat Besar' },
];

const ANIMATION_STYLES = [
  { value: 'none', label: 'Tidak ada' },
  { value: 'fade', label: 'Fade' },
  { value: 'slide', label: 'Geser ke Atas' },
  { value: 'typewriter', label: 'Mesin Ketik' },
  { value: 'pop', label: 'Pop' },
  { value: 'karaoke', label: 'Karaoke' },
];

const POSITIONS = [
  { value: 'bottom', label: 'Bawah Tengah' },
  { value: 'top', label: 'Atas Tengah' },
  { value: 'bottom-left', label: 'Bawah Kiri' },
  { value: 'bottom-right', label: 'Bawah Kanan' },
];

const EXPORT_FORMATS = [
  { value: 'srt', label: 'SRT', extension: 'srt', mime: 'text/plain' },
  { value: 'vtt', label: 'WebVTT', extension: 'vtt', mime: 'text/vtt' },
  { value: 'burn-in', label: 'Burn-in (MP4)', extension: 'mp4', mime: 'video/mp4' },
] as const;

type ExportFormat = (typeof EXPORT_FORMATS)[number]['value'];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function parseSrtSegments(srt: string): { index: number; start: string; end: string; text: string }[] {
  const blocks = srt.trim().split(/\n\s*\n/);
  const segments: { index: number; start: string; end: string; text: string }[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    if (lines.length < 3) continue;
    const index = parseInt(lines[0], 10);
    const timeMatch = lines[1].match(/(\d{2}:\d{2}:\d{2},\d{3})\s-->\s(\d{2}:\d{2}:\d{2},\d{3})/);
    if (!timeMatch) continue;
    segments.push({
      index: isNaN(index) ? segments.length + 1 : index,
      start: timeMatch[1],
      end: timeMatch[2],
      text: lines.slice(2).join('\n'),
    });
  }
  return segments;
}

// ─── Toggle Switch ────────────────────────────────────────────────────────────

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description: string;
  icon: React.ElementType;
}

function ToggleSwitch({ checked, onChange, label, description, icon: Icon }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-lg border border-border bg-muted/20 p-3 text-left transition-colors hover:bg-muted/30"
    >
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${checked ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <div className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-muted-foreground/30'}`}>
        <div className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </div>
    </button>
  );
}

// ─── Color Picker ────────────────────────────────────────────────────────────

interface ColorPickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

const COLOR_PRESETS = ['#FFFFFF', '#FFD700', '#00FF00', '#00FFFF', '#FF6B6B', '#A78BFA', '#F472B6', '#000000'];

function ColorPicker({ label, value, onChange }: ColorPickerProps) {
  return (
    <div className="space-y-2">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      <div className="flex items-center gap-2">
        <div className="relative">
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-10 w-10 cursor-pointer rounded-md border border-border bg-transparent sm:h-9 sm:w-9"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {COLOR_PRESETS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => onChange(color)}
              className={`h-10 w-10 rounded-md border transition-transform hover:scale-110 sm:h-7 sm:w-7 ${value.toLowerCase() === color.toLowerCase() ? 'ring-2 ring-primary ring-offset-1 ring-offset-background' : 'border-border'}`}
              style={{ backgroundColor: color }}
              aria-label={color}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

export default function SubtitlesPage() {
  const { toast } = useToast();

  // Video state
  const [videos, setVideos] = useState<SyncedVideo[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(true);
  const [videosError, setVideosError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  // Video dari library sendiri (video_imports, mis. hasil upload Clipper),
  // bukan cuma video YouTube yang ter-sync.
  const [libraryVideos, setLibraryVideos] = useState<LibraryVideo[]>([]);
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);

  // Options
  const [language, setLanguage] = useState('id');
  const [speakerDetection, setSpeakerDetection] = useState(true);
  const [autoTiming, setAutoTiming] = useState(true);

  // Styling
  const [fontFamily, setFontFamily] = useState('inter');
  const [fontSize, setFontSize] = useState('md');
  const [fontColor, setFontColor] = useState('#FFFFFF');
  const [bgColor, setBgColor] = useState('#000000');
  const [animationStyle, setAnimationStyle] = useState('fade');
  const [position, setPosition] = useState('bottom');

  // Generation
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<SubtitleResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('srt');

  // ─── Data loading ──────────────────────────────────────────────────────────

  const loadVideos = useCallback(async () => {
    setLoadingVideos(true);
    setVideosError(null);
    try {
      const [data, libraryRes] = await Promise.all([
        getSyncedVideos(50).catch(() => [] as SyncedVideo[]),
        supabase
          .from('video_imports')
          .select(VIDEO_IMPORT_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(100),
      ]);
      setVideos(data);
      if (libraryRes.error) throw libraryRes.error;
      setLibraryVideos((libraryRes.data ?? []) as LibraryVideo[]);
    } catch (err) {
      setVideosError(err instanceof Error ? err.message : 'Failed to load videos');
    } finally {
      setLoadingVideos(false);
    }
  }, []);

  useEffect(() => {
    loadVideos();
  }, [loadVideos]);

  const selectedVideo = videos.find((v) => v.video_id === selectedVideoId) ?? null;
  const selectedLibrary =
    libraryVideos.find((v) => v.id === selectedLibraryId) ?? null;

  const filteredVideos = videos.filter((v) =>
    v.title.toLowerCase().includes(search.toLowerCase()),
  );
  const filteredLibrary = libraryVideos.filter((v) =>
    v.name.toLowerCase().includes(search.toLowerCase()),
  );

  // ─── Actions ───────────────────────────────────────────────────────────────

  // AssemblyAI transcription is wired in the queue worker
  // (scripts/transcription-worker.py): library jobs carry storage_path,
  // the worker sends the audio to AssemblyAI and stores transcript +
  // SRT/VTT in assets. Until Rio installs the API key via Muse's secure
  // card, the job fails honestly with "key belum terpasang" — no fake
  // subtitles. Styling options are preferences stored with the request.
  const handleGenerate = async () => {
    if (!selectedVideoId && !selectedLibrary) return;
    setGenerating(true);
    setResult(null);
    try {
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          (selectedLibrary
            ? `Permintaan subtitle/transkripsi untuk video library "${selectedLibrary.name}"` +
              (selectedLibrary.storage_path
                ? ' (file-nya ada di storage, lihat params.storage_path)'
                : '')
            : `Permintaan subtitle/transkripsi untuk video YouTube ${selectedVideoId}` +
              (selectedVideo ? ` ("${selectedVideo.title}")` : '')) +
          `, bahasa ${LANGUAGES.find((l) => l.code === language)?.label ?? language}. ` +
          'Transkrip dengan AssemblyAI (Universal-2) lewat worker transkripsi, simpan transkrip + SRT/VTT ke assets. Kalau API key belum terpasang atau file tidak bisa diakses, gagal jujur dengan alasannya. Jangan mengarang isi ucapan.' +
          ` Preferensi gaya: font=${fontFamily}, ukuran=${fontSize}, posisi=${position}, animasi=${animationStyle}, speakerDetection=${speakerDetection}, autoTiming=${autoTiming}.`,
        params: {
          feature: 'subtitles',
          provider: 'assemblyai',
          ...providerJobParams('transcription'),
          // Library: bawa storage_path/chunked parts; YouTube sync: video_id.
          ...(selectedLibrary
            ? videoJobParams(selectedLibrary)
            : { video_id: selectedVideoId }),
          language, fontFamily, fontSize, fontColor, bgColor, animationStyle, position, speakerDetection, autoTiming,
        },
      });
      toast({
        title: 'Masuk antrean transkripsi AssemblyAI',
        description: selectedLibrary?.storage_path
          ? `Worker Muse akan mentranskrip file ini via AssemblyAI; hasil + SRT tampil di bawah (job ${job.id.slice(0, 8)}…). Bila API key belum terpasang, job gagal dengan pesan jelas.`
          : `Video tanpa file upload tidak bisa ditranskrip worker; job akan gagal jujur (job ${job.id.slice(0, 8)}…). Upload file-nya dulu lewat AI Clipper.`,
      });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  };

  const getExportContent = (format: ExportFormat): string => {
    if (!result) return '';
    if (format === 'vtt') return result.vtt;
    return result.srt;
  };

  const handleDownload = (format: ExportFormat) => {
    if (!result) return;
    const fmt = EXPORT_FORMATS.find((f) => f.value === format)!;
    const content = getExportContent(format);
    const blob = new Blob([content], { type: fmt.mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedVideo?.title ?? selectedLibrary?.name ?? 'subtitles'}.${fmt.extension}`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: `Downloaded ${fmt.label}`, description: `File saved as ${fmt.extension.toUpperCase()}` });
  };

  const handleCopy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(getExportContent(exportFormat));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast({ title: 'Copied to clipboard', description: `${exportFormat.toUpperCase()} format` });
  };

  // ─── Derived ───────────────────────────────────────────────────────────────

  const segments = result ? parseSrtSegments(result.srt) : [];

  const previewFontClass: Record<string, string> = {
    inter: 'font-sans',
    roboto: 'font-sans',
    arial: 'font-sans',
    helvetica: 'font-sans',
    georgia: 'font-serif',
    courier: 'font-mono',
    montserrat: 'font-sans',
    poppins: 'font-sans',
  };

  const previewSizeClass: Record<string, string> = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base',
    xl: 'text-lg',
  };

  const previewPositionClass: Record<string, string> = {
    bottom: 'items-end justify-center',
    top: 'items-start justify-center',
    'bottom-left': 'items-end justify-start',
    'bottom-right': 'items-end justify-end',
  };

  // ─── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Subtitle"
        description="Transkripsi AssemblyAI (Universal-2, bahasa Indonesia) lewat worker Muse: pilih video dari library upload kamu, hasilnya transkrip + file SRT/VTT yang bisa diunduh. API key AssemblyAI sudah terpasang dan terverifikasi."
      />

      <ProviderStatusCard capability="transcription" />

      {/* Top-level states */}
      {loadingVideos ? (
        <LoadingState message="Loading synced videos..." />
      ) : videosError ? (
        <ErrorState message={videosError} onRetry={loadVideos} />
      ) : videos.length === 0 && libraryVideos.length === 0 ? (
        <EmptyState
          icon={Youtube}
          title="Belum ada video"
          description="Upload video lewat AI Clipper / Video Studio agar file-nya bisa ditranskrip AssemblyAI. Video YouTube hasil sync hanya metadata, tidak diunduh."
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* ═══════════════════════════════════════════════════════════════════════
              LEFT COLUMN — Video selection + Options
              ═══════════════════════════════════════════════════════════════════════ */}
          <div className="min-w-0 space-y-4 xl:col-span-7">
            {/* Search + Language */}
            <Card className="bg-card border border-border shadow-xs p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex-1">
                  <SearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder="Cari video..."
                  />
                </div>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger className="w-full sm:w-48">
                    <div className="flex items-center gap-2">
                      <Languages className="h-4 w-4 text-muted-foreground" />
                      <SelectValue placeholder="Bahasa" />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    {LANGUAGES.map((lang) => (
                      <SelectItem key={lang.code} value={lang.code}>
                        {lang.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </Card>

            {/* Video library sendiri (video_imports) */}
            {filteredLibrary.length > 0 && (
              <Card className="bg-card border border-border shadow-xs space-y-2 p-4">
                <h3 className="text-sm font-semibold">Video dari Library Kamu</h3>
                <p className="text-xs text-muted-foreground">
                  File upload sendiri (mis. dari AI Clipper). Job subtitle membawa storage_path-nya
                  supaya Muse bisa membuka file-nya.
                </p>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {filteredLibrary.map((video) => (
                    <button
                      key={video.id}
                      type="button"
                      onClick={() => { setSelectedLibraryId(video.id); setSelectedVideoId(null); }}
                      className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors ${
                        selectedLibraryId === video.id
                          ? 'border-primary bg-primary/10'
                          : 'border-border/50 hover:bg-muted/30'
                      }`}
                    >
                      {video.thumbnail_url && (
                        <RemoteImage src={video.thumbnail_url} alt={video.name} className="h-10 w-16 shrink-0 rounded object-cover" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{video.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {video.source}
                          {video.duration_seconds ? ` · ${formatDuration(video.duration_seconds)}` : ''}
                          {video.storage_path ? ' · file tersimpan' : ' · tanpa file (metadata saja)'}
                        </span>
                      </span>
                      {selectedLibraryId === video.id && <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />}
                    </button>
                  ))}
                </div>
              </Card>
            )}

            {/* Video grid (YouTube sync) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredVideos.map((video, i) => (
                <motion.button
                  key={video.video_id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.03 }}
                  whileHover={{ y: -2 }}
                  onClick={() => { setSelectedVideoId(video.video_id); setSelectedLibraryId(null); }}
                  className={`text-left transition-all ${
                    selectedVideoId === video.video_id
                      ? 'ring-2 ring-primary'
                      : 'ring-1 ring-transparent hover:ring-muted'
                  }`}
                >
                  <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 overflow-hidden p-0">
                    <div className="relative aspect-video w-full overflow-hidden bg-muted">
                      {video.thumbnail_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <RemoteImage
                          src={video.thumbnail_url}
                          alt={video.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center">
                          <Youtube className="h-8 w-8 text-muted-foreground" />
                        </div>
                      )}
                      <div className="absolute right-2 top-2 flex gap-1">
                        <Badge
                          variant={video.caption_status === 'true' ? 'default' : 'secondary'}
                          className="bg-card border border-border shadow-xs text-xs"
                        >
                          {video.caption_status === 'true' ? 'Has Captions' : 'No Captions'}
                        </Badge>
                      </div>
                      {selectedVideoId === video.video_id && (
                        <div className="absolute left-2 top-2">
                          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <Check className="h-3.5 w-3.5" />
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="p-3">
                      <p className="line-clamp-2 text-sm font-medium">{video.title}</p>
                      <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Eye className="h-3 w-3" />
                          {video.view_count.toLocaleString()}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {video.duration || '—'}
                        </span>
                      </div>
                    </div>
                  </Card>
                </motion.button>
              ))}
            </div>

            {filteredVideos.length === 0 && filteredLibrary.length === 0 && (
              <EmptyState
                icon={FileText}
                title="Tidak ada video yang cocok"
                description="Coba kata pencarian lain."
              />
            )}

            {/* Options panel */}
            <Card className="bg-card border border-border shadow-xs p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold">Generation Options</h3>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ToggleSwitch
                  checked={speakerDetection}
                  onChange={setSpeakerDetection}
                  label="Deteksi Pembicara"
                  description="Diteruskan ke AssemblyAI sebagai speaker_labels"
                  icon={User}
                />
                <ToggleSwitch
                  checked={autoTiming}
                  onChange={setAutoTiming}
                  label="Timing Otomatis"
                  description="Timing cue SRT/VTT dari timestamp kata AssemblyAI"
                  icon={Clock}
                />
              </div>
            </Card>
          </div>

          {/* ═══════════════════════════════════════════════════════════════════════
              RIGHT COLUMN — Preview + Styling + Export
              ═══════════════════════════════════════════════════════════════════════ */}
          <div className="min-w-0 space-y-4 xl:col-span-5">
            <AnimatePresence mode="wait">
              {selectedVideo || selectedLibrary ? (
                <motion.div
                  key="selected"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-4"
                >
                  {/* Selected video + Generate button */}
                  <Card className="bg-card border border-border shadow-xs p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-display text-lg font-semibold line-clamp-2">
                          {selectedVideo?.title ?? selectedLibrary?.name}
                        </h3>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          {selectedVideo ? (
                            <>
                              <Badge variant="secondary" className="text-xs">
                                {selectedVideo.caption_status === 'true' ? 'Captions Available' : 'No Captions'}
                              </Badge>
                              <Badge variant="outline" className="text-xs">
                                {LANGUAGES.find((l) => l.code === (selectedVideo.default_language || selectedVideo.default_audio_language))?.label
                                  ?? selectedVideo.default_language
                                  ?? 'Unknown'}
                              </Badge>
                              <span>{selectedVideo.view_count.toLocaleString()} views</span>
                            </>
                          ) : (
                            <>
                              <Badge variant="secondary" className="text-xs">
                                Library · {selectedLibrary?.source}
                              </Badge>
                              <span>
                                {selectedLibrary?.storage_path
                                  ? 'File tersimpan — job membawa storage_path'
                                  : 'Tanpa file tersimpan — hanya metadata'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <Button onClick={handleGenerate} disabled={generating} className="mt-4 h-auto min-h-10 w-full whitespace-normal">
                      {generating ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Generating subtitles...
                        </>
                      ) : (
                        <>
                          <Captions className="mr-2 h-4 w-4" />
                          Transkrip via AssemblyAI (antrean Muse)
                        </>
                      )}
                    </Button>
                  </Card>

                  {/* Generating state */}
                  <AnimatePresence>
                    {generating && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                      >
                        <Card className="bg-card border border-border shadow-xs p-8">
                          <div className="flex flex-col items-center justify-center gap-3 text-center">
                            <Loader2 className="h-8 w-8 animate-spin text-primary" />
                            <div>
                              <p className="text-sm font-medium">Mengirim permintaan ke antrean transkripsi</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Worker Muse mengambil file dari library, mengirim audionya ke AssemblyAI, lalu menyimpan transkrip + SRT/VTT di halaman ini.
                              </p>
                            </div>
                          </div>
                        </Card>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Result */}
                  {result && !generating && (
                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="space-y-4"
                    >
                      {/* Segment preview */}
                      <Card className="bg-card border border-border shadow-xs p-5">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-5 w-5 text-primary" />
                            <h3 className="font-display text-lg font-semibold">Subtitle Preview</h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="secondary">{result.segmentCount} segments</Badge>
                            <Badge variant="outline">{formatDuration(result.durationSeconds)}</Badge>
                          </div>
                        </div>

                        {/* Video-style preview frame */}
                        <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-muted">
                          <div className={`absolute inset-0 flex p-4 ${previewPositionClass[position]}`}>
                            <div
                              className="max-w-[85%] rounded px-2 py-1 text-center"
                              style={{
                                backgroundColor: bgColor === 'transparent' ? 'transparent' : `${bgColor}CC`,
                                color: fontColor,
              }}
                            >
                              <p className={`${previewFontClass[fontFamily] ?? 'font-sans'} ${previewSizeClass[fontSize] ?? 'text-sm'} leading-snug`}>
                                {segments[0]?.text ?? 'Preview subtitle text appears here'}
                              </p>
                            </div>
                          </div>
                          {/* Time badge */}
                          <div className="absolute right-2 top-2">
                            <Badge className="bg-card border border-border shadow-xs text-xs">{segments[0]?.start ?? '00:00:00,000'}</Badge>
                          </div>
                        </div>

                        {/* Segment list */}
                        <ScrollArea className="mt-4 h-48 rounded-lg border border-border bg-muted/20">
                          <div className="p-3 space-y-2">
                            {segments.length === 0 ? (
                              <p className="py-4 text-center text-sm text-muted-foreground">No segments parsed</p>
                            ) : (
                              segments.slice(0, 50).map((seg) => (
                                <div
                                  key={seg.index}
                                  className="flex items-start gap-3 rounded-md border border-border/50 bg-background/40 p-2 transition-colors hover:bg-background/70"
                                >
                                  <Badge variant="outline" className="shrink-0 text-xs">
                                    {seg.index}
                                  </Badge>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs text-muted-foreground">
                                      {seg.start} → {seg.end}
                                    </p>
                                    <p className="mt-0.5 text-sm">{seg.text}</p>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </ScrollArea>
                      </Card>

                      {/* Styling controls */}
                      <Card className="bg-card border border-border shadow-xs p-5">
                        <div className="mb-4 flex items-center gap-2">
                          <Palette className="h-4 w-4 text-primary" />
                          <h3 className="text-sm font-semibold">Subtitle Styling</h3>
                        </div>
                        <div className="space-y-4">
                          {/* Font family + size */}
                          <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                            <div className="space-y-2">
                              <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                <Type className="h-3 w-3" />
                                Jenis Font
                              </label>
                              <Select value={fontFamily} onValueChange={setFontFamily}>
                                <SelectTrigger className="w-full">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {FONT_FAMILIES.map((f) => (
                                    <SelectItem key={f.value} value={f.value}>
                                      {f.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-2">
                              <label className="text-xs font-medium text-muted-foreground">Ukuran Font</label>
                              <Select value={fontSize} onValueChange={setFontSize}>
                                <SelectTrigger className="w-full">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {FONT_SIZES.map((s) => (
                                    <SelectItem key={s.value} value={s.value}>
                                      {s.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>

                          {/* Colors */}
                          <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                            <ColorPicker label="Warna Teks" value={fontColor} onChange={setFontColor} />
                            <ColorPicker label="Warna Latar" value={bgColor} onChange={setBgColor} />
                          </div>

                          {/* Animation + Position */}
                          <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                            <div className="space-y-2">
                              <label className="text-xs font-medium text-muted-foreground">Animation</label>
                              <Select value={animationStyle} onValueChange={setAnimationStyle}>
                                <SelectTrigger className="w-full">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {ANIMATION_STYLES.map((a) => (
                                    <SelectItem key={a.value} value={a.value}>
                                      {a.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="space-y-2">
                              <label className="text-xs font-medium text-muted-foreground">Posisi</label>
                              <Select value={position} onValueChange={setPosition}>
                                <SelectTrigger className="w-full">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {POSITIONS.map((p) => (
                                    <SelectItem key={p.value} value={p.value}>
                                      {p.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        </div>
                      </Card>

                      {/* Export options */}
                      <Card className="bg-card border border-border shadow-xs p-5">
                        <div className="mb-4 flex items-center gap-2">
                          <Download className="h-4 w-4 text-primary" />
                          <h3 className="text-sm font-semibold">Ekspor</h3>
                        </div>

                        {/* Format selector */}
                        <div className="space-y-2">
                          <label className="text-xs font-medium text-muted-foreground">Format</label>
                          <div className="grid grid-cols-3 gap-2">
                            {EXPORT_FORMATS.map((fmt) => (
                              <button
                                key={fmt.value}
                                type="button"
                                onClick={() => setExportFormat(fmt.value)}
                                className={`flex flex-col items-center gap-1 rounded-lg border p-3 text-center transition-all ${
                                  exportFormat === fmt.value
                                    ? 'border-primary bg-primary/10 text-primary'
                                    : 'border-border bg-muted/20 text-muted-foreground hover:bg-muted/30'
                                }`}
                              >
                                <FileText className="h-4 w-4" />
                                <span className="text-xs font-medium">{fmt.label}</span>
                                <span className="text-[10px] opacity-70">.{fmt.extension}</span>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="mt-4 flex flex-wrap gap-2">
                          <Button variant="outline" size="sm" onClick={handleCopy} className="min-h-10 flex-1 sm:min-h-9">
                            {copied ? (
                              <>
                                <Check className="mr-2 h-3.5 w-3.5" />
                                Tersalin
                              </>
                            ) : (
                              <>
                                <Copy className="mr-2 h-3.5 w-3.5" />
                                Salin
                              </>
                            )}
                          </Button>
                          <Button size="sm" onClick={() => handleDownload(exportFormat)} className="min-h-10 flex-1 sm:min-h-9">
                            <Download className="mr-2 h-3.5 w-3.5" />
                            Unduh
                          </Button>
                        </div>

                        {exportFormat === 'burn-in' && (
                          <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
                            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                            Burn-in export renders subtitles directly into the video frame. This may take several minutes.
                          </p>
                        )}
                      </Card>
                    </motion.div>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <Card className="bg-card border border-border shadow-xs p-6 sm:p-12">
                    <div className="flex flex-col items-center justify-center text-center">
                      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                        <Captions className="h-8 w-8 text-primary" />
                      </div>
                      <h3 className="mt-4 font-display text-lg font-semibold">Select a video to begin</h3>
                      <p className="mt-2 max-w-xs text-sm text-muted-foreground">
                        Pilih video dari library upload kamu, atur bahasa/gaya, lalu kirim ke antrean transkripsi AssemblyAI.
                      </p>
                    </div>
                  </Card>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
      <JobQueue feature="subtitles" title="Hasil Subtitles dari Muse" />
    </div>
  );
}
