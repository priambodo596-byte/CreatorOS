'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Video,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Scissors,
  ZoomIn,
  ZoomOut,
  Undo,
  Redo,
  Music,
  Film,
  Mic,
  Sparkles,
  Download,
  Settings,
  Layers,
  Plus,
  Trash2,
  Volume2,
  Maximize2,
  VolumeX,
  Upload,
  Youtube,
  HardDrive,
  Cloud,
  FolderOpen,
  Star,
  Clock,
  Eye,
  ThumbsUp,
  MessageCircle,
  TrendingUp,
  Flame,
  Wand2,
  Crop,
  Bookmark,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Monitor,
  MonitorPlay,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  ListPlus,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { useYouTubeSync } from '@/hooks/use-youtube-sync';
import { enqueueAIStudioJob, getAIStudioJob, type AIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import {
  uploadVideoToLibrary,
  videoJobParams,
  hasStoredFile,
  MAX_UPLOAD_BYTES,
  CHUNK_THRESHOLD_BYTES,
  type VideoImportRow as LibraryVideo,
} from '@/lib/video-library';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  formatNumber,
} from '@/components/dashboard/shared';

// ─── Types ──────────────────────────────────────────────────────────────────

interface VideoImportRow {
  id: string;
  name: string;
  url?: string;
  thumbnail_url?: string;
  duration_seconds?: number;
  size_bytes?: number;
  source?: string;
  video_id?: string;
  favorite?: boolean;
  created_at?: string;
  storage_path?: string | null;
  metadata?: Record<string, unknown> | null;
}

interface VideoProjectRow {
  id: string;
  title: string;
  thumbnail_url?: string;
  duration_seconds?: number;
  status?: string;
  created_at?: string;
}

interface AssetRow {
  id: string;
  name: string;
  type: string;
  url?: string;
  category?: string;
  storage_path?: string | null;
  thumbnail_url?: string;
  duration?: number;
  size?: number;
  created_at?: string;
  metadata?: Record<string, unknown> | null;
}

interface TimelineEntry {
  key: string;
  row: LibraryVideo;
  label: string;
  start: number; // trim awal (detik di video sumber)
  end: number; // trim akhir (detik di video sumber)
}

interface AiEditSuggestion {
  ringkasan?: string;
  urutan?: number[];
  trim_saran?: Array<{ klip?: number; awal?: number; akhir?: number; alasan?: string }>;
  judul?: string[];
  hook?: string;
  caption?: string;
  teks_thumbnail?: string;
}

function parseAiEditSuggestion(job: AIStudioJob | null): AiEditSuggestion | null {
  if (!job || job.status !== 'done') return null;
  const fromResult = job.result?.ai_edit_suggestion;
  if (fromResult && typeof fromResult === 'object') return fromResult as AiEditSuggestion;
  const text = job.result_text ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[0]) as AiEditSuggestion;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// P1: tipe analisis/shorts karangan lama dihapus; klip pendek kini dikerjakan Agen Clipper server.

interface EditorVideo {
  id: string;
  title: string;
  url?: string;
  thumbnailUrl?: string;
  duration: number; // seconds
  source: string;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  tags?: string[];
  description?: string;
  metadata?: Record<string, unknown> | null;
  // Konteks file nyata untuk job antrean (Shorts dll).
  importRow?: LibraryVideo;
  youtubeVideoId?: string;
  asset?: AssetRow;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parseDurationToSeconds(duration: string): number {
  if (!duration) return 0;
  const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const h = parseInt(match[1] || '0', 10);
  const m = parseInt(match[2] || '0', 10);
  const s = parseInt(match[3] || '0', 10);
  return h * 3600 + m * 60 + s;
}

function formatTimecode(seconds: number): string {
  if (!seconds || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function getAssetIcon(type: string): typeof Film {
  const lower = (type || '').toLowerCase();
  if (lower.includes('music') || lower.includes('audio')) return Music;
  if (lower.includes('voice') || lower.includes('narration')) return Mic;
  if (lower.includes('video') || lower.includes('b-roll') || lower.includes('broll')) return Film;
  if (lower.includes('image') || lower.includes('photo')) return Layers;
  return Film;
}

function getSourceBadge(source: string): { label: string; color: string } {
  const s = (source || '').toLowerCase();
  if (s.includes('youtube')) return { label: 'YouTube', color: 'bg-muted text-muted-foreground' };
  if (s.includes('upload') || s.includes('local')) return { label: 'Upload', color: 'bg-muted text-muted-foreground' };
  if (s.includes('drive')) return { label: 'Drive', color: 'bg-muted text-muted-foreground' };
  if (s.includes('dropbox')) return { label: 'Dropbox', color: 'bg-muted text-muted-foreground' };
  if (s.includes('project')) return { label: 'Proyek', color: 'bg-muted text-muted-foreground' };
  return { label: source || 'Video', color: 'bg-muted/30 text-muted-foreground' };
}

// P1 honesty fix: the previous "AI analysis engine" fabricated scene /
// speaking / silence counts, hook & pacing scores, retention, viral
// moments and emotion intensities (partly Math.random) from duration and
// title alone, and "generated shorts" from those invented moments. All
// removed. This page shows real metadata only; short clips are cut by the
// server agent worker (video-clipper job), edit suggestions by the text agent.

// ─── Main Component ──────────────────────────────────────────────────────────

export default function VideoStudioPage() {
  const { toast } = useToast();
  const ytSync = useYouTubeSync();

  // Panel state
  // Panel default tertutup di <xl (mobile/tablet/1024) supaya preview lega;
  // di >=xl dibuka sekali saat mount. Toggle di header selalu tampil.
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  useEffect(() => {
    if (window.matchMedia('(min-width: 1280px)').matches) {
      setLeftPanelOpen(true);
      setRightPanelOpen(true);
    }
  }, []);
  const [leftTab, setLeftTab] = useState<'media' | 'import' | 'cloud'>('media');
  const [rightTab, setRightTab] = useState<'analysis' | 'properties' | 'shorts'>('analysis');

  // Data state
  const [videoImports, setVideoImports] = useState<VideoImportRow[]>([]);
  const [videoProjects, setVideoProjects] = useState<VideoProjectRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);

  // Editor state
  const [selectedVideo, setSelectedVideo] = useState<EditorVideo | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [queueingShorts, setQueueingShorts] = useState(false);
  const [shortsRights, setShortsRights] = useState(false);
  const [shortsJob, setShortsJob] = useState<AIStudioJob | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [fetchingYoutube, setFetchingYoutube] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const linkedAssetHandledRef = useRef(false);

  // Timeline editor state: klip nyata dari library bersama.
  const [clips, setClips] = useState<TimelineEntry[]>([]);
  const [selectedClip, setSelectedClip] = useState(0);
  const [outputAspect, setOutputAspect] = useState<'source' | '9:16' | '16:9'>('source');
  const [queueingExport, setQueueingExport] = useState(false);
  const [exportRights, setExportRights] = useState(false);
  const [uploadRights, setUploadRights] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewNote, setPreviewNote] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [aiSuggestJob, setAiSuggestJob] = useState<AIStudioJob | null>(null);
  const [aiSuggestBusy, setAiSuggestBusy] = useState(false);
  const [aiSuggestApplied, setAiSuggestApplied] = useState(false);
  // Undo/redo sederhana untuk operasi klip (tambah/hapus/urutan/trim playhead).
  const [past, setPast] = useState<TimelineEntry[][]>([]);
  const [future, setFuture] = useState<TimelineEntry[][]>([]);

  // Refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const animationFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  const duration = selectedVideo?.duration || 0;
  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

  // ─── Data Loading ───────────────────────────────────────────────────────────

  const loadData = useCallback(async () => {
    setDataLoading(true);
    setDataError(null);
    try {
      const [importsRes, projectsRes, assetsRes] = await Promise.allSettled([
        supabase.from('video_imports').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('video_projects').select('*').order('created_at', { ascending: false }).limit(50),
        supabase.from('assets').select('*').order('created_at', { ascending: false }).limit(50),
      ]);

      if (importsRes.status === 'fulfilled' && importsRes.value.data) {
        setVideoImports(importsRes.value.data as VideoImportRow[]);
      }
      if (projectsRes.status === 'fulfilled' && projectsRes.value.data) {
        setVideoProjects(projectsRes.value.data as VideoProjectRow[]);
      }
      if (assetsRes.status === 'fulfilled' && assetsRes.value.data) {
        setAssets(assetsRes.value.data as AssetRow[]);
      }
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Gagal memuat data');
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ─── Video Selection & Analysis ────────────────────────────────────────────

  const selectVideo = useCallback((video: EditorVideo) => {
    setSelectedVideo(video);
    setCurrentTime(0);
    setPlaying(false);
    setShortsRights(false);
    setShortsJob(null);
  }, []);

  // Convert various video sources to EditorVideo format
  const selectFromImports = useCallback(
    (row: VideoImportRow) => {
      const video: EditorVideo = {
        id: row.id,
        title: row.name,
        url: row.url,
        thumbnailUrl: row.thumbnail_url,
        duration: row.duration_seconds || 0,
        source: row.source || 'upload',
        metadata: row.metadata,
        importRow: row as LibraryVideo,
      };
      selectVideo(video);
    },
    [selectVideo],
  );

  const selectFromProjects = useCallback(
    (row: VideoProjectRow) => {
      const video: EditorVideo = {
        id: row.id,
        title: row.title,
        thumbnailUrl: row.thumbnail_url,
        duration: row.duration_seconds || 0,
        source: 'project',
      };
      selectVideo(video);
    },
    [selectVideo],
  );

  const selectFromYouTube = useCallback(
    (ytVideo: { video_id: string; title: string; duration: string; thumbnail_url?: string; view_count?: number; like_count?: number; comment_count?: number; tags?: string[]; description?: string }) => {
      const video: EditorVideo = {
        id: ytVideo.video_id,
        title: ytVideo.title,
        thumbnailUrl: ytVideo.thumbnail_url,
        duration: parseDurationToSeconds(ytVideo.duration),
        source: 'youtube',
        viewCount: ytVideo.view_count,
        likeCount: ytVideo.like_count,
        commentCount: ytVideo.comment_count,
        tags: ytVideo.tags,
        description: ytVideo.description,
        youtubeVideoId: ytVideo.video_id,
      };
      selectVideo(video);
    },
    [selectVideo],
  );

  const selectFromAsset = useCallback(
    (asset: AssetRow) => {
      selectVideo({
        id: asset.id,
        title: asset.name,
        url: asset.type === 'video' ? asset.url : undefined,
        thumbnailUrl: asset.thumbnail_url,
        duration: asset.duration || 0,
        source: `asset-${asset.type}`,
        metadata: asset.metadata,
        asset,
        // Asset video dengan file tersimpan bisa masuk timeline: konteks
        // storage-nya dibawa seperti baris library (bucket dari metadata,
        // bawaan bucket assets untuk upload Asset Library).
        importRow:
          asset.type === 'video' && asset.storage_path
            ? {
                id: asset.id,
                source: 'asset',
                name: asset.name,
                url: asset.url ?? null,
                duration_seconds: asset.duration ?? null,
                size_bytes: asset.size ?? null,
                storage_path: asset.storage_path,
                metadata: {
                  ...(asset.metadata ?? {}),
                  storage_bucket:
                    (asset.metadata?.storage_bucket as string | undefined) ?? 'assets',
                },
              }
            : undefined,
      });
      toast({
        title: 'Asset terhubung ke Editor',
        description:
          asset.type === 'audio'
            ? `Musik "${asset.name}" dipilih; permintaan Shorts akan membawa asset ini.`
            : `B-Roll "${asset.name}" dipilih sebagai video Editor.`,
      });
    },
    [selectVideo, toast],
  );

  useEffect(() => {
    // Baca query langsung dari URL (tanpa useSearchParams agar tidak butuh
    // Suspense boundary tambahan di route ini).
    const assetId = new URLSearchParams(window.location.search).get('asset');
    if (!assetId || linkedAssetHandledRef.current || dataLoading) return;
    const found = assets.find((a) => a.id === assetId);
    if (found) {
      linkedAssetHandledRef.current = true;
      selectFromAsset(found);
      return;
    }
    // Asset mungkin di luar 50 teratas yang dimuat: ambil langsung by id.
    linkedAssetHandledRef.current = true;
    supabase
      .from('assets')
      .select('*')
      .eq('id', assetId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error && data) selectFromAsset(data as AssetRow);
      });
  }, [assets, dataLoading, selectFromAsset]);

  // Preview nyata: file library di bucket privat butuh signed URL.
  // File chunked (>40 MB) tidak punya satu objek utuh, jadi worker server
  // membuat proxy MP4 ringan sekali (metadata.preview_path) dan halaman
  // ini memutar proxy itu lewat signed URL. File asli tetap untuk export.
  useEffect(() => {
    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    setPreviewUrl(null);
    setPreviewNote(null);
    setPreviewFailed(false);
    const row = selectedVideo?.importRow;
    if (!selectedVideo) return;
    if (selectedVideo.url) {
      setPreviewUrl(selectedVideo.url);
      return;
    }
    if (!row?.storage_path) {
      if (selectedVideo.source === 'youtube') {
        setPreviewNote('Preview video YouTube tidak tersedia di editor; file-nya belum ada di library.');
      }
      return;
    }

    const signAndShow = async (bucket: string, path: string, note?: string) => {
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(path, 3600);
      if (cancelled) return false;
      if (error || !data?.signedUrl) {
        setPreviewNote('Preview gagal dimuat (signed URL ditolak); klip tetap bisa diekspor dari timeline.');
        setPreviewFailed(true);
        return false;
      }
      setPreviewUrl(data.signedUrl);
      setPreviewNote(note ?? null);
      return true;
    };

    if (!row.metadata?.chunked) {
      const bucket = (row.metadata?.storage_bucket as string | undefined) ?? 'videos';
      void signAndShow(bucket, row.storage_path);
      return () => { cancelled = true; };
    }

    const previewUrlVps = row.metadata?.preview_url as string | undefined;
    if (previewUrlVps) {
      // Hybrid storage: preview di VPS Rio, tanpa egress Supabase.
      setPreviewUrl(previewUrlVps);
      setPreviewNote('Preview kualitas ringan untuk file besar; export tetap memakai file asli.');
      return () => { cancelled = true; };
    }
    const previewPath = row.metadata?.preview_path as string | undefined;
    if (previewPath) {
      const bucket = (row.metadata?.preview_bucket as string | undefined) ?? 'videos';
      void signAndShow(bucket, previewPath,
        'Preview kualitas ringan untuk file besar; export tetap memakai file asli.');
      return () => { cancelled = true; };
    }

    // Belum ada proxy: antrekan pembuatan sekali (cek job aktif dulu agar
    // tidak dobel), lalu poll baris video_imports sampai preview siap.
    setPreviewNote('Menyiapkan preview ringan untuk file besar ini… halaman akan memutarnya otomatis begitu siap, tanpa refresh.');
    const ensureAndPoll = async (attempt: number) => {
      if (cancelled) return;
      const { data: fresh } = await supabase
        .from('video_imports')
        .select('metadata')
        .eq('id', row.id)
        .maybeSingle();
      if (cancelled) return;
      const freshUrl = (fresh?.metadata as Record<string, unknown> | null)?.preview_url as string | undefined;
      if (freshUrl) {
        setPreviewUrl(freshUrl);
        setPreviewNote('Preview kualitas ringan untuk file besar; export tetap memakai file asli.');
        return;
      }
      const freshPath = (fresh?.metadata as Record<string, unknown> | null)?.preview_path as string | undefined;
      if (freshPath) {
        const bucket = ((fresh?.metadata as Record<string, unknown>)?.preview_bucket as string | undefined) ?? 'videos';
        await signAndShow(bucket, freshPath,
          'Preview kualitas ringan untuk file besar; export tetap memakai file asli.');
        return;
      }
      if (attempt === 0) {
        const { data: activeJobs } = await supabase
          .from('ai_studio_jobs')
          .select('id,status')
          .eq('params->>feature', 'video-preview-proxy')
          .eq('params->>video_import_id', row.id)
          .in('status', ['pending', 'in_progress'])
          .limit(1);
        if (!cancelled && (!activeJobs || activeJobs.length === 0)) {
          try {
            await enqueueAIStudioJob({
              kind: 'chat',
              prompt: `Buat preview ringan untuk video chunked "${row.name}" agar bisa diputar di Video Editor. Worker: scripts/preview-proxy-worker.py`,
              params: { feature: 'video-preview-proxy', ...videoJobParams(row) },
              silent: true,
            });
          } catch {
            if (!cancelled) {
              setPreviewNote('Gagal mengantrekan pembuatan preview. Klip tetap bisa ditambah ke timeline dan diekspor.');
              setPreviewFailed(true);
            }
            return;
          }
        }
      }
      if (attempt >= 72) { // ±6 menit
        if (!cancelled) {
          setPreviewNote('Preview belum siap setelah 6 menit. Klip tetap bisa ditambah ke timeline dan diekspor; coba lagi untuk memeriksa.');
          setPreviewFailed(true);
        }
        return;
      }
      pollTimer = setTimeout(() => { void ensureAndPoll(attempt + 1); }, 5000);
    };
    void ensureAndPoll(0);
    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [selectedVideo, previewRetry]);

  // ─── Playback ────────────────────────────────────────────────────────────────

  const togglePlay = useCallback(() => {
    if (!selectedVideo) return;
    setPlaying((p) => !p);
  }, [selectedVideo]);

  const seekTo = useCallback((t: number) => {
    setCurrentTime(t);
    if (videoRef.current) videoRef.current.currentTime = t;
  }, []);

  const skipBack = useCallback(() => {
    seekTo(Math.max(0, currentTime - 10));
  }, [currentTime, seekTo]);

  const skipForward = useCallback(() => {
    seekTo(Math.min(duration, currentTime + 10));
  }, [currentTime, duration, seekTo]);

  const toggleMute = useCallback(() => {
    setMuted((m) => !m);
  }, []);

  // Playback animation loop
  useEffect(() => {
    if (playing && selectedVideo) {
      lastTimeRef.current = performance.now();
      const tick = (now: number) => {
        const delta = (now - lastTimeRef.current) / 1000;
        lastTimeRef.current = now;
        setCurrentTime((t) => {
          const newTime = t + delta * playbackSpeed;
          if (newTime >= duration) {
            setPlaying(false);
            return duration;
          }
          return newTime;
        });
        animationFrameRef.current = requestAnimationFrame(tick);
      };
      animationFrameRef.current = requestAnimationFrame(tick);
      return () => {
        if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
      };
    }
  }, [playing, selectedVideo, duration, playbackSpeed]);

  // Sync video element
  useEffect(() => {
    if (videoRef.current) {
      if (playing) {
        videoRef.current.play().catch(() => {});
      } else {
        videoRef.current.pause();
      }
    }
  }, [playing]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackSpeed;
  }, [playbackSpeed, previewUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  // ─── Timeline ─────────────────────────────────────────────────────────────────

  const totalTimelineDuration = useMemo(
    () => clips.reduce((a, c) => a + Math.max(0, c.end - c.start), 0),
    [clips],
  );

  const mutateClips = useCallback(
    (next: TimelineEntry[]) => {
      setPast((p) => [...p.slice(-30), clips]);
      setFuture([]);
      setClips(next);
    },
    [clips],
  );

  const addToTimeline = useCallback(
    (row: LibraryVideo | null | undefined, label?: string) => {
      if (!row || !hasStoredFile(row)) {
        toast({
          title: 'Tidak bisa masuk timeline',
          description:
            'Klip timeline butuh file tersimpan di library. Video YouTube tanpa file tidak diunduh; upload file-nya atau unduh video milikmu lewat menu Unduh & Simpan dulu.',
          variant: 'destructive',
        });
        return;
      }
      const dur = row.duration_seconds && row.duration_seconds > 0 ? row.duration_seconds : 10;
      const entry: TimelineEntry = {
        key: `${row.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        row,
        label: label || row.name,
        start: 0,
        end: dur,
      };
      mutateClips([...clips, entry]);
      setSelectedClip(clips.length);
      toast({
        title: 'Klip masuk timeline',
        description: `"${entry.label}" 0–${formatTimecode(dur)}. Atur trim/urutan di panel Timeline, lalu Export.`,
      });
    },
    [clips, mutateClips, toast],
  );

  const updateClip = useCallback((idx: number, patch: Partial<TimelineEntry>) => {
    setClips((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }, []);

  const moveClip = useCallback(
    (idx: number, dir: -1 | 1) => {
      const target = idx + dir;
      if (target < 0 || target >= clips.length) return;
      const next = [...clips];
      [next[idx], next[target]] = [next[target], next[idx]];
      mutateClips(next);
      setSelectedClip(target);
    },
    [clips, mutateClips],
  );

  const removeClip = useCallback(
    (idx: number) => {
      mutateClips(clips.filter((_, i) => i !== idx));
      setSelectedClip((cur) => Math.max(0, Math.min(cur, clips.length - 2)));
    },
    [clips, mutateClips],
  );

  const trimFromPlayhead = useCallback(
    (which: 'start' | 'end') => {
      const clip = clips[selectedClip];
      if (!clip) {
        toast({ title: 'Belum ada klip terpilih', description: 'Tambah klip ke timeline dulu.', variant: 'destructive' });
        return;
      }
      if (!selectedVideo || clip.row.id !== selectedVideo.importRow?.id) {
        toast({
          title: 'Playhead dari video lain',
          description: 'Trim dari playhead hanya untuk klip dari video yang sedang dipreview. Pilih video sumber klip ini dulu, atau isi detik trim manual.',
          variant: 'destructive',
        });
        return;
      }
      const t = Math.round(currentTime * 10) / 10;
      const next = clips.map((c, i) =>
        i === selectedClip ? { ...c, [which]: t } : c,
      );
      mutateClips(next);
    },
    [clips, selectedClip, selectedVideo, currentTime, mutateClips, toast],
  );

  const rulerSegments = useMemo(() => {
    return Math.max(5, Math.min(20, Math.round(10 * timelineZoom)));
  }, [timelineZoom]);

  // ─── Saran AI edit (nyata, lewat antrean teks per pengguna) ────────────────
  // Agen teks membaca metadata klip timeline (label, sumber, durasi, trim) —
  // bukan menonton videonya — lalu menyarankan urutan, trim, judul/hook/caption.
  // Hasil hanya diterapkan bila Rio mengetuk tombol Terapkan (bisa di-undo).

  const aiSuggestion = useMemo(() => parseAiEditSuggestion(aiSuggestJob), [aiSuggestJob]);

  useEffect(() => {
    if (!aiSuggestJob || (aiSuggestJob.status !== 'pending' && aiSuggestJob.status !== 'in_progress')) return;
    const timer = setInterval(() => {
      void getAIStudioJob(aiSuggestJob.id)
        .then((fresh) => { if (fresh) setAiSuggestJob(fresh); })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [aiSuggestJob]);

  const requestAiSuggestion = useCallback(async () => {
    if (clips.length === 0) {
      toast({
        title: 'Timeline masih kosong',
        description: 'Tambah minimal satu klip ke timeline dulu, lalu minta saran AI.',
        variant: 'destructive',
      });
      return;
    }
    setAiSuggestBusy(true);
    setAiSuggestApplied(false);
    try {
      const clipLines = clips.map((c, i) =>
        `${i + 1}. Label: "${c.label}" | sumber: "${c.row.name}" | durasi sumber: ${c.row.duration_seconds ?? '?'} detik | trim sekarang: ${c.start.toFixed(1)}-${c.end.toFixed(1)} detik (${(c.end - c.start).toFixed(1)} detik)`,
      ).join('\n');
      const prompt = [
        'Kamu Agen Editor/QC CreatorOS. Beri saran edit untuk timeline Video Editor berikut.',
        'PENTING: kamu hanya membaca metadata di bawah, kamu TIDAK menonton videonya. Jangan mengklaim melihat isi adegan; dasarkan saran pada label, durasi, dan trim, dan katakan bila saran perlu dicek Rio saat menonton preview.',
        `Aspek output terpilih: ${outputAspect}. Total durasi timeline sekarang: ${totalTimelineDuration.toFixed(1)} detik.`,
        selectedVideo ? `Video yang sedang dipreview: "${selectedVideo.title}"${selectedVideo.description ? ` — ${selectedVideo.description.slice(0, 300)}` : ''}` : '',
        'Klip timeline saat ini:',
        clipLines,
        'Tugasmu: sarankan urutan klip terbaik (hook kuat di awal), trim awal/akhir per klip agar padat (dalam batas durasi sumber), 3 pilihan judul, 1 hook pembuka 2 detik, 1 caption siap posting Bahasa Indonesia, dan teks thumbnail singkat.',
        'Jawab ringkas Bahasa Indonesia, lalu akhiri dengan SATU blok JSON persis bentuk:',
        '{"ringkasan":"...","urutan":[1,2],"trim_saran":[{"klip":1,"awal":0,"akhir":10,"alasan":"..."}],"judul":["...","...","..."],"hook":"...","caption":"...","teks_thumbnail":"..."}',
        'Nomor klip di "urutan" dan "klip" memakai nomor daftar di atas. Sertakan semua klip tepat sekali di "urutan".',
      ].filter(Boolean).join('\n');
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt,
        params: {
          feature: 'video-editor-ai-suggest',
          clip_count: clips.length,
          output_aspect: outputAspect,
        },
        silent: true,
      });
      setAiSuggestJob(job);
      toast({
        title: 'Saran AI diminta',
        description: 'Agen teks mengerjakan dari metadata klip timeline. Hasilnya tampil di panel Saran AI Edit di bawah timeline.',
      });
    } catch (err) {
      toast({
        title: 'Gagal meminta saran AI',
        description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal',
        variant: 'destructive',
      });
    } finally {
      setAiSuggestBusy(false);
    }
  }, [clips, outputAspect, selectedVideo, totalTimelineDuration, toast]);

  const applyAiSuggestion = useCallback(() => {
    if (!aiSuggestion || clips.length === 0) return;
    const order = Array.isArray(aiSuggestion.urutan) ? aiSuggestion.urutan : [];
    const seen = new Set<number>();
    const ordered: TimelineEntry[] = [];
    for (const n of order) {
      const idx = Math.trunc(Number(n)) - 1;
      if (idx >= 0 && idx < clips.length && !seen.has(idx)) {
        seen.add(idx);
        ordered.push(clips[idx]);
      }
    }
    clips.forEach((c, i) => { if (!seen.has(i)) ordered.push(c); });
    const trimByOriginalIndex = new Map<number, { awal: number; akhir: number }>();
    for (const t of aiSuggestion.trim_saran ?? []) {
      const idx = Math.trunc(Number(t.klip)) - 1;
      if (idx >= 0 && idx < clips.length && Number.isFinite(Number(t.awal)) && Number.isFinite(Number(t.akhir))) {
        trimByOriginalIndex.set(idx, { awal: Number(t.awal), akhir: Number(t.akhir) });
      }
    }
    const next = ordered.map((c) => {
      const originalIdx = clips.indexOf(c);
      const trim = trimByOriginalIndex.get(originalIdx);
      if (!trim) return c;
      const known = c.row.duration_seconds ?? 0;
      const start = Math.max(0, Math.round(trim.awal * 10) / 10);
      let end = Math.round(trim.akhir * 10) / 10;
      if (known > 0) end = Math.min(end, known);
      if (!(end > start)) return c;
      return { ...c, start, end };
    });
    mutateClips(next);
    setSelectedClip(0);
    setAiSuggestApplied(true);
    toast({
      title: 'Saran AI diterapkan',
      description: 'Urutan dan trim timeline diubah sesuai saran. Tombol Undo di toolbar bawah bisa membatalkannya.',
    });
  }, [aiSuggestion, clips, mutateClips, toast]);

  const copyAiText = useCallback(async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `${label} disalin`, description: text.slice(0, 120) });
    } catch {
      toast({ title: 'Gagal menyalin', description: 'Salin manual dari panel Saran AI Edit.', variant: 'destructive' });
    }
  }, [toast]);

  // ─── Asset Groups ────────────────────────────────────────────────────────────

  const assetGroups = useMemo(() => {
    const groups: Record<string, AssetRow[]> = {};
    for (const asset of assets) {
      const type = asset.type || 'other';
      if (!groups[type]) groups[type] = [];
      groups[type].push(asset);
    }
    return groups;
  }, [assets]);

  // ─── Import Handlers ─────────────────────────────────────────────────────────

  const uploadFile = useCallback(
    async (file: File) => {
      if (!uploadRights) {
        toast({
          title: 'Konfirmasi hak dulu',
          description: 'Centang pernyataan bahwa video ini milikmu / kamu punya hak mengolahnya, lalu upload lagi.',
          variant: 'destructive',
        });
        return;
      }
      // Upload ke library bersama (bucket videos + video_imports) dengan
      // chunking otomatis di atas ambang 40 MB — pola yang sama dengan AI
      // Clipper, jadi file >50 MB tidak lagi gagal di batas satu file
      // Supabase. Batas total 500 MB.
      setUploadProgress(0);
      toast({
        title: 'Mengupload…',
        description:
          file.size > CHUNK_THRESHOLD_BYTES
            ? `${file.name} diupload terpotong (chunking) karena di atas 40 MB.`
            : `${file.name} is being uploaded.`,
      });
      try {
        const row = await uploadVideoToLibrary(file, setUploadProgress);
        toast({ title: 'Upload selesai', description: `${file.name} sudah masuk library.` });
        await loadData();
        selectFromImports(row as VideoImportRow);
        addToTimeline(row, file.name);
      } catch (err) {
        toast({ title: 'Upload gagal', description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal', variant: 'destructive' });
      } finally {
        setUploadProgress(null);
      }
    },
    [toast, loadData, selectFromImports, uploadRights, addToTimeline],
  );

  const handleFileUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) void uploadFile(file);
    },
    [uploadFile],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files?.[0];
      if (file) void uploadFile(file);
    },
    [uploadFile],
  );

  const handleFetchYoutube = useCallback(async () => {
    if (!youtubeUrl.trim()) {
      toast({ title: 'Isi URL dulu', description: 'Tempel URL video YouTube.', variant: 'destructive' });
      return;
    }
    const match = youtubeUrl.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/);
    if (!match) {
      toast({ title: 'URL tidak valid', description: 'Tidak ditemukan ID video YouTube di URL itu.', variant: 'destructive' });
      return;
    }
    setFetchingYoutube(true);
    try {
      // Real lookup only: the video must already be synced to this channel.
      const found = ytSync.videos.find((v) => v.video_id === match[1]);
      if (!found) {
        toast({
          title: 'Video belum ter-sync',
          description: 'CreatorOS tidak mengambil metadata langsung dari URL ini. Sync channel dulu; video dari channel lain belum bisa diimpor di sini.',
          variant: 'destructive',
        });
        return;
      }
      selectFromYouTube(found);
      setYoutubeUrl('');
      toast({ title: 'Video dipilih', description: found.title });
    } finally {
      setFetchingYoutube(false);
    }
  }, [youtubeUrl, toast, ytSync.videos, selectFromYouTube]);

  const handleChannelSync = useCallback(() => {
    ytSync.triggerSync();
    toast({ title: 'Sinkronisasi channel', description: 'Channel YouTube kamu sedang disinkronkan.' });
  }, [ytSync, toast]);

  const handleGenerateShorts = useCallback(async () => {
    if (!selectedVideo) return;
    const importRow = selectedVideo.importRow ?? null;
    const assetPath =
      selectedVideo.asset?.storage_path ??
      (selectedVideo.asset?.metadata?.storage_path as string | undefined) ??
      null;
    if (!importRow?.storage_path && !assetPath) {
      toast({
        title: 'Video ini belum punya file di library',
        description:
          'Agen hanya memotong video milikmu yang file-nya tersimpan di library. Upload/simpan dulu file-nya (mis. lewat AI Clipper), lalu pilih dari library. Metadata YouTube saja tidak diunduh.',
        variant: 'destructive',
      });
      return;
    }
    if (!shortsRights) {
      toast({
        title: 'Konfirmasi hak dulu',
        description: 'Centang pernyataan bahwa video ini milikmu / kamu punya hak mengolahnya.',
        variant: 'destructive',
      });
      return;
    }
    setQueueingShorts(true);
    try {
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Agen Clipper: deteksi momen terbaik dari video milik pengguna "${selectedVideo.title}" ` +
          `(durasi ${formatTimecode(duration)}, sumber ${selectedVideo.source}) dan potong menjadi ` +
          'klip vertikal 9:16. Skor dari sinyal terukur (scene cut + energi audio), bukan prediksi viral. ' +
          'Hasil tidak dipublish otomatis.',
        params: {
          feature: 'video-clipper',
          requested_from: 'video-editor-shorts',
          rights_confirmed: true,
          duration_seconds: duration,
          ...videoJobParams(importRow),
          ...(selectedVideo.asset
            ? {
                asset_id: selectedVideo.asset.id,
                asset_name: selectedVideo.asset.name,
                asset_type: selectedVideo.asset.type,
                asset_category: selectedVideo.asset.category ?? null,
                asset_url: selectedVideo.asset.url ?? null,
                asset_storage_bucket:
                  (selectedVideo.asset.metadata?.storage_bucket as string | undefined) ?? 'assets',
                asset_storage_path: assetPath,
                // Bila sumbernya asset (bukan baris library), file-nya di bucket asset.
                ...(importRow?.storage_path
                  ? {}
                  : {
                      storage_bucket:
                        (selectedVideo.asset.metadata?.storage_bucket as string | undefined) ?? 'assets',
                      storage_path: assetPath,
                      file_name: selectedVideo.asset.name,
                    }),
              }
            : {}),
        },
      });
      setShortsJob(job);
      toast({
        title: 'Agen Clipper mulai bekerja',
        description: 'Worker server CreatorOS mendeteksi momen dan memotong klip vertikalnya. Hasil tampil di tab Shorts ini.',
      });
    } catch (err) {
      toast({ title: 'Gagal mengirim ke agen', description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal', variant: 'destructive' });
    } finally {
      setQueueingShorts(false);
    }
  }, [selectedVideo, duration, shortsRights, toast]);

  // Poll status job klip pendek sampai selesai/gagal, hasil tampil di tab Shorts.
  useEffect(() => {
    if (!shortsJob || (shortsJob.status !== 'pending' && shortsJob.status !== 'in_progress')) return;
    const t = setInterval(() => {
      void getAIStudioJob(shortsJob.id).then((job) => {
        if (job) setShortsJob(job);
      }).catch(() => undefined);
    }, 5000);
    return () => clearInterval(t);
  }, [shortsJob]);

  const handleExport = useCallback(async () => {
    if (clips.length === 0) {
      toast({
        title: 'Timeline masih kosong',
        description: 'Tambah minimal satu klip dari library (tombol + di daftar video, atau "Tambah ke Timeline"), atur trim-nya, lalu Export.',
        variant: 'destructive',
      });
      return;
    }
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const known = c.row.duration_seconds ?? 0;
      if (!hasStoredFile(c.row)) {
        toast({ title: `Klip ${i + 1} tanpa file`, description: `"${c.label}" tidak punya file tersimpan, jadi tidak bisa diekspor.`, variant: 'destructive' });
        return;
      }
      if (!(c.start >= 0 && c.end > c.start && (known <= 0 || c.end <= known + 0.5))) {
        toast({
          title: `Trim klip ${i + 1} tidak valid`,
          description: `Harus 0 ≤ awal < akhir${known > 0 ? ` ≤ ${known} detik` : ''}; sekarang ${c.start}–${c.end} detik.`,
          variant: 'destructive',
        });
        return;
      }
    }
    if (!exportRights) {
      toast({
        title: 'Konfirmasi hak dulu',
        description: 'Centang pernyataan hak di panel Timeline sebelum export.',
        variant: 'destructive',
      });
      return;
    }
    setQueueingExport(true);
    try {
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt:
          `Permintaan Video Editor: ekspor timeline ${clips.length} klip ` +
          `(${totalTimelineDuration.toFixed(1)} detik, aspek output ${outputAspect}) ` +
          'sesuai urutan dan trim pilihan menjadi satu MP4. ' +
          'Dikerjakan agen server CreatorOS (worker ekspor timeline), bukan antrean Muse.',
        params: {
          feature: 'video-editor-export',
          rights_confirmed: true,
          title: `Ekspor Video Editor ${new Date().toLocaleDateString('id-ID')}`,
          output: { aspect: outputAspect },
          clips: clips.map((c) => ({
            ...videoJobParams(c.row),
            start: Math.round(c.start * 100) / 100,
            end: Math.round(c.end * 100) / 100,
            label: c.label,
          })),
        },
      });
      toast({
        title: 'Ekspor dikerjakan agen server',
        description: `Agen server menggabung ${clips.length} klip timeline (job ${job.id.slice(0, 8)}…); MP4 hasilnya tampil di panel hasil dan masuk Asset Library > Exports.`,
      });
    } catch (err) {
      toast({ title: 'Gagal masuk antrean', description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal', variant: 'destructive' });
    } finally {
      setQueueingExport(false);
    }
  }, [clips, totalTimelineDuration, outputAspect, exportRights, toast]);

  // ─── History ──────────────────────────────────────────────────────────────────

  const undo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture((f) => [clips, ...f]);
    setClips(prev);
    setSelectedClip((cur) => Math.max(0, Math.min(cur, prev.length - 1)));
  }, [past, clips]);

  const redo = useCallback(() => {
    if (future.length === 0) return;
    const [next, ...rest] = future;
    setFuture(rest);
    setPast((p) => [...p, clips]);
    setClips(next);
    setSelectedClip((cur) => Math.max(0, Math.min(cur, next.length - 1)));
  }, [future, clips]);

  // ─── Keyboard Shortcuts ───────────────────────────────────────────────────────

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code === 'Space' && !isMod) {
        e.preventDefault();
        togglePlay();
      } else if (isMod && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (isMod && e.shiftKey && e.key === 'z') {
        e.preventDefault();
        redo();
      } else if (isMod && e.key === 'e') {
        e.preventDefault();
        handleExport();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [togglePlay, undo, redo, handleExport]);

  // ─── Timeline Click ───────────────────────────────────────────────────────────

  const handleTimelineClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!timelineRef.current || duration === 0) return;
      const rect = timelineRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const pct = x / rect.width;
      seekTo(pct * duration);
    },
    [duration, seekTo],
  );

  // ─── Favorite Videos ──────────────────────────────────────────────────────────

  const favoriteVideos = useMemo(() => videoImports.filter((v) => v.favorite), [videoImports]);

  // ─── Loading State ────────────────────────────────────────────────────────────

  if (dataLoading) {
    return (
      <div className="flex h-[calc(100dvh-4rem)] flex-col overflow-hidden">
        <StudioHeader
          channelTitle={ytSync.channel?.title}
          videoCount={0}
          onSync={() => ytSync.triggerSync()}
          syncing={ytSync.syncing}
        />
        <div className="flex flex-1 items-center justify-center p-8">
          <LoadingState message="Memuat video, proyek, dan aset…" />
        </div>
      </div>
    );
  }

  // ─── Error State ──────────────────────────────────────────────────────────────

  if (dataError) {
    return (
      <div className="flex h-[calc(100dvh-4rem)] flex-col overflow-hidden">
        <StudioHeader
          channelTitle={ytSync.channel?.title}
          videoCount={0}
          onSync={() => ytSync.triggerSync()}
          syncing={ytSync.syncing}
        />
        <div className="flex flex-1 items-center justify-center p-8">
          <ErrorState message={dataError} onRetry={loadData} />
        </div>
      </div>
    );
  }

  // ─── Empty State ──────────────────────────────────────────────────────────────

  const totalVideos = videoImports.length + videoProjects.length + ytSync.videos.length;
  if (totalVideos === 0 && assets.length === 0) {
    return (
      <div className="flex h-[calc(100dvh-4rem)] flex-col overflow-hidden">
        <StudioHeader
          channelTitle={ytSync.channel?.title}
          videoCount={0}
          onSync={() => ytSync.triggerSync()}
          syncing={ytSync.syncing}
        />
        <div className="flex flex-1 items-center justify-center p-8">
          <EmptyState
            icon={Video}
            title="Belum ada video"
            description="Impor video, sinkronkan channel YouTube, atau upload dari komputer. Setelah ada video di library, susun klipnya di timeline (trim/urutan) lalu ekspor jadi MP4 dikerjakan agen server."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button className="min-h-10 whitespace-normal" onClick={() => ytSync.triggerSync()} disabled={ytSync.syncing}>
                  {ytSync.syncing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Youtube className="mr-2 h-4 w-4" />}
                  Sinkronkan YouTube
                </Button>
                <Button variant="outline" onClick={loadData}>
                  <RefreshCw className="mr-2 h-4 w-4" /> Muat ulang
                </Button>
              </div>
            }
          />
        </div>
      </div>
    );
  }

  // ─── Main Render ──────────────────────────────────────────────────────────────

  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col overflow-hidden bg-background">
      {/* Header */}
      <StudioHeader
        channelTitle={ytSync.channel?.title}
        videoCount={totalVideos}
        onSync={() => ytSync.triggerSync()}
        syncing={ytSync.syncing}
        onExport={handleExport}
        rendering={queueingExport}
        leftPanelOpen={leftPanelOpen}
        rightPanelOpen={rightPanelOpen}
        onToggleLeft={() => setLeftPanelOpen((v) => !v)}
        onToggleRight={() => setRightPanelOpen((v) => !v)}
        onAiSuggest={() => void requestAiSuggestion()}
        aiSuggestDisabled={clips.length === 0 || aiSuggestBusy || aiSuggestJob?.status === 'pending' || aiSuggestJob?.status === 'in_progress'}
      />

      {/* Main editor area */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden xl:flex-row">
        {/* ─── LEFT PANEL ───────────────────────────────────────────────────── */}
        <AnimatePresence>
          {leftPanelOpen && (
            <motion.aside
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex max-h-[40dvh] w-full shrink-0 flex-col overflow-hidden border-b border-border/50 bg-card xl:max-h-none xl:w-[280px] xl:border-b-0 xl:border-r"
            >
              {/* Tabs */}
              <div className="flex border-b border-border/50">
                {(['media', 'import', 'cloud'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setLeftTab(tab)}
                    className={cn(
                      'min-h-10 flex-1 px-3 py-2.5 text-xs font-medium capitalize transition-colors',
                      leftTab === tab
                        ? 'border-b-2 border-primary text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {{ media: 'Media', import: 'Impor', cloud: 'Cloud' }[tab]}
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
                {/* ─── MEDIA TAB ─────────────────────────────────────────────── */}
                {leftTab === 'media' && (
                  <div className="space-y-4 p-3">
                    {/* Recent Videos */}
                    <MediaSection title="Video Terakhir" icon={Clock}>
                      {videoImports.length === 0 ? (
                        <p className="px-2 py-3 text-xs text-muted-foreground">Belum ada video hasil impor.</p>
                      ) : (
                        videoImports.slice(0, 8).map((v) => (
                          <VideoListItem
                            key={v.id}
                            title={v.name}
                            thumbnail={v.thumbnail_url}
                            duration={v.duration_seconds}
                            source={v.source}
                            selected={selectedVideo?.id === v.id}
                            onClick={() => selectFromImports(v)}
                            onAdd={() => addToTimeline(v as LibraryVideo)}
                          />
                        ))
                      )}
                    </MediaSection>

                    {/* Project Videos */}
                    <MediaSection title="Video Proyek" icon={Layers}>
                      {videoProjects.length === 0 ? (
                        <p className="px-2 py-3 text-xs text-muted-foreground">Belum ada proyek.</p>
                      ) : (
                        videoProjects.slice(0, 8).map((v) => (
                          <VideoListItem
                            key={v.id}
                            title={v.title}
                            thumbnail={v.thumbnail_url}
                            duration={v.duration_seconds}
                            source="project"
                            selected={selectedVideo?.id === v.id}
                            onClick={() => selectFromProjects(v)}
                          />
                        ))
                      )}
                    </MediaSection>

                    {/* YouTube Videos */}
                    <MediaSection title="Video YouTube" icon={Youtube}>
                      {ytSync.loading ? (
                        <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
                          <Loader2 className="h-3 w-3 animate-spin" /> Loading...
                        </div>
                      ) : ytSync.videos.length === 0 ? (
                        <p className="px-2 py-3 text-xs text-muted-foreground">Belum ada video tersinkron. Sinkronkan channel dulu.</p>
                      ) : (
                        ytSync.videos.slice(0, 8).map((v) => (
                          <VideoListItem
                            key={v.video_id}
                            title={v.title}
                            thumbnail={v.thumbnail_url}
                            duration={parseDurationToSeconds(v.duration)}
                            source="youtube"
                            selected={selectedVideo?.id === v.video_id}
                            onClick={() => selectFromYouTube(v)}
                          />
                        ))
                      )}
                    </MediaSection>

                    {/* Favorite Videos */}
                    <MediaSection title="Video Favorit" icon={Star}>
                      {favoriteVideos.length === 0 ? (
                        <p className="px-2 py-3 text-xs text-muted-foreground">Belum ada favorit.</p>
                      ) : (
                        favoriteVideos.map((v) => (
                          <VideoListItem
                            key={v.id}
                            title={v.name}
                            thumbnail={v.thumbnail_url}
                            duration={v.duration_seconds}
                            source={v.source}
                            selected={selectedVideo?.id === v.id}
                            onClick={() => selectFromImports(v)}
                            onAdd={() => addToTimeline(v as LibraryVideo)}
                          />
                        ))
                      )}
                    </MediaSection>
                  </div>
                )}

                {/* ─── IMPORT TAB ───────────────────────────────────────────── */}
                {leftTab === 'import' && (
                  <div className="space-y-3 p-3">
                    <label className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                      <Checkbox checked={uploadRights} onCheckedChange={(v) => setUploadRights(Boolean(v))} />
                      Video yang saya upload milik saya / saya punya hak mengolahnya.
                    </label>
                    {/* Local Computer */}
                    <label className="block">
                      <input type="file" accept="video/*" className="hidden" onChange={handleFileUpload} />
                      <div className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-muted/40 hover:border-primary/40 p-3 transition-colors">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/20">
                          <HardDrive className="h-4 w-4 text-blue-400" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium">Komputer Ini</p>
                          <p className="text-xs text-muted-foreground">
                            Upload dari device (maks {Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB;
                            di atas {Math.round(CHUNK_THRESHOLD_BYTES / 1024 / 1024)} MB otomatis
                            terpotong/chunking)
                          </p>
                        </div>
                      </div>
                    </label>

                    {/* Drag & Drop Zone */}
                    <label className="block">
                      <input type="file" accept="video/*" className="hidden" onChange={handleFileUpload} />
                      <div
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={handleDrop}
                        className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border/60 border border-border bg-muted/40 p-6 transition-colors hover:border-primary/50"
                      >
                        <Upload className="h-6 w-6 text-muted-foreground" />
                        <p className="text-xs font-medium">Drag &amp; drop video di sini, atau klik untuk upload</p>
                        <p className="text-[10px] text-muted-foreground">
                          MP4, MOV, AVI, MKV · maks {Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB (chunking otomatis)
                        </p>
                      </div>
                    </label>

                    {uploadProgress !== null && (
                      <div className="rounded-lg border border-border bg-muted/40 p-3">
                        <p className="mb-1.5 text-xs text-muted-foreground">
                          Mengupload… {uploadProgress}%
                        </p>
                        <Progress value={uploadProgress} />
                      </div>
                    )}

                    {/* YouTube URL */}
                    <div className="rounded-lg border border-border bg-muted/40 p-3">
                      <div className="mb-2 flex items-center gap-2">
                        <Youtube className="h-4 w-4 text-red-500" />
                        <p className="text-sm font-medium">YouTube URL</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Input
                          value={youtubeUrl}
                          onChange={(e) => setYoutubeUrl(e.target.value)}
                          placeholder="https://youtube.com/watch?v=..."
                          className="h-10 min-w-0 flex-1 text-xs sm:h-8"
                        />
                        <Button size="sm" className="min-h-10 sm:min-h-9" onClick={handleFetchYoutube} disabled={fetchingYoutube}>
                          {fetchingYoutube ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Fetch'}
                        </Button>
                      </div>
                    </div>

                    {/* YouTube Channel */}
                    <button
                      onClick={handleChannelSync}
                      disabled={ytSync.syncing}
                      className="flex w-full items-center gap-3 rounded-lg border border-border bg-muted/40 hover:border-primary/40 p-3 text-left transition-colors disabled:opacity-50"
                    >
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/20">
                        {ytSync.syncing ? <Loader2 className="h-4 w-4 animate-spin text-red-400" /> : <Youtube className="h-4 w-4 text-red-400" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium">YouTube Channel</p>
                        <p className="text-xs text-muted-foreground">Sinkronkan seluruh channel</p>
                      </div>
                    </button>

                    {/* CreatorOS Asset Library */}
                    <div className="rounded-lg border border-border bg-muted/40 p-3">
                      <div className="mb-2 flex items-center gap-2">
                        <FolderOpen className="h-4 w-4 text-primary" />
                        <p className="text-sm font-medium">Library Aset CreatorOS</p>
                      </div>
                      {assets.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Belum ada aset.</p>
                      ) : (
                        <div className="space-y-1">
                          {assets.slice(0, 5).map((a) => (
                            <button key={a.id} onClick={() => selectFromAsset(a)} className="flex min-h-10 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted/40">
                              {getAssetIcon(a.type) === Music ? <Music className="h-3 w-3 shrink-0" /> : getAssetIcon(a.type) === Mic ? <Mic className="h-3 w-3 shrink-0" /> : getAssetIcon(a.type) === Layers ? <Layers className="h-3 w-3 shrink-0" /> : <Film className="h-3 w-3 shrink-0" />}
                              <span className="min-w-0 truncate">{a.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Cloud Storage Buttons */}
                    <ImportCloudButton icon={Cloud} label="Google Drive (belum tersedia)" onClick={() => toast({ title: 'Belum tersedia', description: 'Integrasi Google Drive belum dibangun.' })} />
                    <ImportCloudButton icon={Cloud} label="Dropbox (belum tersedia)" onClick={() => toast({ title: 'Belum tersedia', description: 'Integrasi Dropbox belum dibangun.' })} />

                    {/* Supabase Storage */}
                    <div className="rounded-lg border border-border bg-muted/40 p-3">
                      <div className="mb-2 flex items-center gap-2">
                        <HardDrive className="h-4 w-4 text-primary" />
                        <p className="text-sm font-medium">Supabase Storage</p>
                      </div>
                      {assets.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Belum ada aset tersimpan.</p>
                      ) : (
                        <div className="space-y-1">
                          {assets.slice(0, 5).map((a) => (
                            <button key={a.id} onClick={() => selectFromAsset(a)} className="flex min-h-10 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted/40">
                              <Plus className="h-3 w-3 shrink-0" />
                              <span className="min-w-0 truncate">{a.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Screen Recording */}
                    <ImportCloudButton icon={Monitor} label="Screen Recording (belum tersedia)" onClick={() => toast({ title: 'Belum tersedia', description: 'Rekam layar belum dibangun.' })} />
                  </div>
                )}

                {/* ─── CLOUD TAB ────────────────────────────────────────────── */}
                {leftTab === 'cloud' && (
                  <div className="space-y-4 p-3">
                    {assets.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 py-8 text-center">
                        <Cloud className="h-8 w-8 text-muted-foreground" />
                        <p className="text-xs text-muted-foreground">Belum ada aset cloud.</p>
                      </div>
                    ) : (
                      Object.entries(assetGroups).map(([type, items]) => {
                        const Icon = getAssetIcon(type);
                        return (
                          <div key={type}>
                            <div className="mb-2 flex items-center gap-2">
                              <Icon className="h-4 w-4 text-muted-foreground" />
                              <span className="text-sm font-medium capitalize">{type}</span>
                              <Badge variant="secondary" className="ml-auto text-[10px]">{items.length}</Badge>
                            </div>
                            <div className="space-y-1">
                              {items.map((asset) => (
                                <button
                                  key={asset.id}
                                  onClick={() => selectFromAsset(asset)}
                                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                                >
                                  {asset.thumbnail_url ? (
                                    <RemoteImage src={asset.thumbnail_url} alt={asset.name} className="h-9 w-12 shrink-0 rounded object-cover" />
                                  ) : (
                                    <div className="flex h-9 w-12 shrink-0 items-center justify-center rounded bg-muted/40">
                                      <Icon className="h-4 w-4" />
                                    </div>
                                  )}
                                  <span className="min-w-0 truncate">{asset.name}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* ─── CENTER PANEL ────────────────────────────────────────────────── */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Video Preview */}
          <div className="relative flex shrink-0 items-center justify-center bg-black/40 p-3 md:p-6">
            {selectedVideo ? (
              <div className="relative aspect-video max-h-[36dvh] w-full max-w-4xl overflow-hidden rounded-xl sm:max-h-[42dvh] xl:max-h-none bg-muted">
                {previewUrl ? (
                  <video
                    ref={videoRef}
                    src={previewUrl}
                    poster={selectedVideo.thumbnailUrl}
                    className="h-full w-full object-contain"
                    onTimeUpdate={(e) => {
                      if (playing) setCurrentTime(e.currentTarget.currentTime);
                    }}
                    onLoadedMetadata={(e) => {
                      e.currentTarget.playbackRate = playbackSpeed;
                    }}
                  />
                ) : selectedVideo.thumbnailUrl ? (
                  <RemoteImage src={selectedVideo.thumbnailUrl} alt={selectedVideo.title} className="h-full w-full object-cover opacity-80" />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
                    <Video className="h-16 w-16 text-muted-foreground" />
                    {previewNote && <p className="max-w-md text-xs text-muted-foreground">{previewNote}</p>}
                  </div>
                )}

                {/* Center play button */}
                <div className="absolute inset-0 flex items-center justify-center">
                  <button
                    onClick={togglePlay}
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-card transition-transform hover:scale-110"
                  >
                    {playing ? <Pause className="h-6 w-6" /> : <Play className="ml-1 h-6 w-6" />}
                  </button>
                </div>

                {/* Time display */}
                <div className="absolute bottom-3 left-3 rounded-lg bg-card px-3 py-1 text-xs font-medium">
                  {formatTimecode(currentTime)} / {formatTimecode(duration)}
                </div>

                {/* Metadata overlay */}
                {selectedVideo.viewCount !== undefined && (
                  <div className="absolute bottom-3 right-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-lg bg-card px-3 py-1 text-xs">
                    <span className="flex items-center gap-1"><Eye className="h-3 w-3" /> {formatNumber(selectedVideo.viewCount)}</span>
                    {selectedVideo.likeCount !== undefined && (
                      <span className="hidden items-center gap-1 sm:flex"><ThumbsUp className="h-3 w-3" /> {formatNumber(selectedVideo.likeCount)}</span>
                    )}
                    {selectedVideo.commentCount !== undefined && (
                      <span className="hidden items-center gap-1 sm:flex"><MessageCircle className="h-3 w-3" /> {formatNumber(selectedVideo.commentCount)}</span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex aspect-video max-h-[36dvh] w-full max-w-4xl items-center justify-center rounded-xl bg-muted/20 sm:max-h-[42dvh] xl:max-h-none">
                <div className="text-center">
                  <MonitorPlay className="mx-auto h-12 w-12 text-muted-foreground" />
                  <p className="mt-2 text-sm text-muted-foreground">Pilih video untuk pratinjau</p>
                </div>
              </div>
            )}
          </div>

          {selectedVideo && previewNote && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border/50 px-3 py-2 text-xs text-muted-foreground">
              <span className="min-w-0 flex-1">{previewNote}</span>
              {previewFailed && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0 px-3"
                  onClick={() => setPreviewRetry((n) => n + 1)}
                >
                  Coba lagi
                </Button>
              )}
            </div>
          )}

          {/* Playback Controls */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-y border-border/50 px-3 py-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9" onClick={skipBack} disabled={!selectedVideo}>
                <SkipBack className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9" onClick={togglePlay} disabled={!selectedVideo}>
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9" onClick={skipForward} disabled={!selectedVideo}>
                <SkipForward className="h-4 w-4" />
              </Button>
              <span className="ml-2 text-xs font-medium tabular-nums">
                {formatTimecode(currentTime)} / {formatTimecode(duration)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Volume */}
              <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9" onClick={toggleMute} disabled={!selectedVideo}>
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </Button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => { setVolume(parseFloat(e.target.value)); setMuted(false); }}
                className="hidden h-1 w-16 cursor-pointer appearance-none rounded-full bg-muted sm:block"
              />

              {/* Playback speed */}
              <Select value={String(playbackSpeed)} onValueChange={(v) => setPlaybackSpeed(parseFloat(v))}>
                <SelectTrigger className="h-10 w-[70px] text-xs sm:h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0.5">0.5x</SelectItem>
                  <SelectItem value="1">1x</SelectItem>
                  <SelectItem value="1.5">1.5x</SelectItem>
                  <SelectItem value="2">2x</SelectItem>
                </SelectContent>
              </Select>

              {/* Fullscreen */}
              <Button
                variant="ghost"
                size="sm"
                className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9"
                disabled={!selectedVideo}
                title="Layar penuh"
                onClick={() => { videoRef.current?.requestFullscreen?.().catch(() => {}); }}
              >
                <Maximize2 className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Honest status bar: no local AI analysis */}
          {selectedVideo && (
            <div className="border-b border-border/50 bg-warning/5 px-3 py-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Sparkles className="h-4 w-4 shrink-0 text-warning" />
                <span>Timeline di bawah nyata: tambah klip dari library, trim, urutkan, lalu ekspor jadi MP4 (ffmpeg). Tombol Minta saran AI di panel Timeline memberi saran urutan, trim, judul/hook/caption dari metadata klip — diterapkan hanya bila kamu ketuk Terapkan.</span>
              </div>
            </div>
          )}

          {/* ─── TIMELINE EDITOR (nyata) ─────────────────────────────────── */}
          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin p-3">
            {/* Preview ruler/playhead untuk video terpilih */}
            {selectedVideo && duration > 0 && (
              <div className="mb-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="min-w-0 flex-1 truncate">Preview: {selectedVideo.title}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Button variant="ghost" size="sm" className="h-9 min-w-9 px-2" onClick={() => setTimelineZoom((z) => Math.max(0.5, z - 0.25))}>
                      <ZoomOut className="h-3.5 w-3.5" />
                    </Button>
                    {timelineZoom.toFixed(2)}x
                    <Button variant="ghost" size="sm" className="h-9 min-w-9 px-2" onClick={() => setTimelineZoom((z) => Math.min(3, z + 0.25))}>
                      <ZoomIn className="h-3.5 w-3.5" />
                    </Button>
                    <Clock className="ml-2 h-3.5 w-3.5" /> {formatTimecode(duration)}
                  </span>
                </div>
                <div className="relative h-11 cursor-pointer overflow-hidden rounded-lg border border-border bg-muted/40" ref={timelineRef} onClick={handleTimelineClick}>
                  <div className="flex h-full">
                    {Array.from({ length: rulerSegments }).map((_, i) => (
                      <div key={i} className="min-w-0 flex-1 truncate border-l border-border/30 pl-1 pt-1 text-[10px] text-muted-foreground/60">
                        {formatTimecode((duration / rulerSegments) * i)}
                      </div>
                    ))}
                  </div>
                  <div ref={playheadRef} className="absolute top-0 bottom-0 w-0.5 bg-primary" style={{ left: `${progress}%` }}>
                    <div className="absolute -top-0 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-primary" />
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Playhead {currentTime.toFixed(1)} detik — tombol Trim di toolbar bawah memakai posisi ini untuk klip terpilih dari video ini.
                </p>
              </div>
            )}

            {/* Panel klip timeline */}
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Film className="h-4 w-4 text-primary" /> Timeline
                  <Badge variant="secondary" className="text-[10px]">
                    {clips.length} klip · total {totalTimelineDuration.toFixed(1)} detik
                  </Badge>
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={outputAspect} onValueChange={(v) => setOutputAspect(v as 'source' | '9:16' | '16:9')}>
                    <SelectTrigger className="h-9 w-full text-xs min-[480px]:w-[170px] sm:h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="source">Aspek: ikuti klip pertama</SelectItem>
                      <SelectItem value="9:16">Aspek: 9:16 vertikal</SelectItem>
                      <SelectItem value="16:9">Aspek: 16:9 horizontal</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-auto min-h-10 whitespace-normal sm:min-h-9"
                    disabled={!selectedVideo}
                    onClick={() => addToTimeline(selectedVideo?.importRow ?? null, selectedVideo?.title)}
                  >
                    <ListPlus className="mr-1.5 h-3.5 w-3.5" /> Tambah video ini ke Timeline
                  </Button>
                </div>
              </div>

              {clips.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Timeline kosong. Tambah klip dari daftar Recent/Favorite Videos (tombol +), dari video
                  yang sedang dipreview, atau upload file baru di tab Import. Klip bisa berasal dari
                  video library yang berbeda-beda; video YouTube tanpa file tidak bisa masuk timeline.
                </p>
              ) : (
                <>
                  {/* Batang timeline proporsional */}
                  <div className="mb-3 overflow-x-auto pb-1">
                    <div className="flex h-11 w-max min-w-full overflow-hidden rounded-lg border border-border/50">
                    {clips.map((c, i) => (
                      <button
                        key={c.key}
                        onClick={() => setSelectedClip(i)}
                        className={cn(
                          'min-h-11 min-w-[3rem] shrink-0 overflow-hidden border-r border-border/50 px-1.5 py-1 text-left text-[10px] font-medium last:border-r-0',
                          i === selectedClip ? 'bg-primary/30' : 'bg-primary/10 hover:bg-primary/20',
                        )}
                        style={{ flexGrow: Math.max(0.2, c.end - c.start), flexBasis: 0 }}
                        title={`${c.label} · ${(c.end - c.start).toFixed(1)} detik`}
                      >
                        <span className="block truncate">{i + 1}. {c.label}</span>
                        <span className="text-muted-foreground">{(c.end - c.start).toFixed(1)} dtk</span>
                      </button>
                    ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {clips.map((c, i) => {
                      const known = c.row.duration_seconds ?? 0;
                      const invalid = !(c.start >= 0 && c.end > c.start && (known <= 0 || c.end <= known + 0.5));
                      return (
                        <div
                          key={c.key}
                          onClick={() => setSelectedClip(i)}
                          className={cn(
                            'rounded-lg border p-2',
                            i === selectedClip ? 'border-primary/60 bg-primary/5' : 'border-border/50',
                          )}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold">{i + 1}.</span>
                            <Input
                              value={c.label}
                              onChange={(e) => updateClip(i, { label: e.target.value })}
                              className="h-9 min-w-0 flex-1 basis-36 text-xs sm:h-7"
                              aria-label={`Label klip ${i + 1}`}
                            />
                            <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              Awal
                              <Input
                                type="number" min={0} step={0.1} value={c.start}
                                onChange={(e) => updateClip(i, { start: parseFloat(e.target.value) || 0 })}
                                className="h-9 w-20 text-xs sm:h-7" aria-label={`Trim awal klip ${i + 1} (detik)`}
                              />
                            </label>
                            <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              Akhir
                              <Input
                                type="number" min={0} step={0.1} value={c.end}
                                onChange={(e) => updateClip(i, { end: parseFloat(e.target.value) || 0 })}
                                className="h-9 w-20 text-xs sm:h-7" aria-label={`Trim akhir klip ${i + 1} (detik)`}
                              />
                            </label>
                            <span className="text-[11px] text-muted-foreground">
                              {(c.end - c.start).toFixed(1)} dtk{known > 0 ? ` dari ${known} dtk` : ''}
                            </span>
                            <span className="ml-auto flex gap-1">
                              <Button variant="ghost" size="sm" className="h-9 min-w-9 px-2 sm:h-7 sm:min-w-7" onClick={() => moveClip(i, -1)} disabled={i === 0} title="Naikkan urutan">
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="sm" className="h-9 min-w-9 px-2 sm:h-7 sm:min-w-7" onClick={() => moveClip(i, 1)} disabled={i === clips.length - 1} title="Turunkan urutan">
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="sm" className="h-9 min-w-9 px-2 text-destructive sm:h-7 sm:min-w-7" onClick={() => removeClip(i)} title="Hapus klip dari timeline">
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </span>
                          </div>
                          <p className="mt-1 truncate text-[11px] text-muted-foreground">
                            Sumber: {c.row.name}
                            {c.row.metadata?.chunked ? ' · file besar (preview ringan, export file asli)' : ''}
                          </p>
                          {invalid && (
                            <p className="mt-1 text-[11px] text-destructive">
                              Trim tidak valid: harus 0 ≤ awal &lt; akhir{known > 0 ? ` ≤ ${known} detik` : ''}.
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <label className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                    <Checkbox checked={exportRights} onCheckedChange={(v) => setExportRights(Boolean(v))} />
                    Semua klip timeline ini milik saya / saya punya hak mengolah dan mengekspornya.
                  </label>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Export menggabung klip sesuai urutan di atas dengan trim masing-masing, dinormalisasi
                    ke satu kanvas (sisi panjang maks 1080, 30 fps, audio stereo; klip bisu diberi audio
                    senyap) oleh worker ffmpeg Muse. Hasil MP4 tampil di panel hasil di bawah, masuk
                    Asset Library &gt; Exports dan library video bersama. Hasil di atas 50 MB ditolak
                    dengan pesan jelas — persingkat timeline bila itu terjadi.
                  </p>
                </>
              )}

              {/* ─── Panel Saran AI Edit ─── */}
              <div className="mt-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-2 text-sm font-semibold">
                    <Sparkles className="h-4 w-4 text-primary" /> Saran AI Edit
                  </h4>
                  <Button
                    size="sm"
                    className="min-h-11 sm:min-h-9"
                    disabled={clips.length === 0 || aiSuggestBusy || aiSuggestJob?.status === 'pending' || aiSuggestJob?.status === 'in_progress'}
                    onClick={() => void requestAiSuggestion()}
                  >
                    {(aiSuggestBusy || aiSuggestJob?.status === 'pending' || aiSuggestJob?.status === 'in_progress')
                      ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      : <Wand2 className="mr-1.5 h-3.5 w-3.5" />}
                    {aiSuggestJob?.status === 'pending' || aiSuggestJob?.status === 'in_progress' ? 'Agen sedang menyusun saran…' : 'Minta saran AI'}
                  </Button>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Agen teks membaca label, durasi, dan trim klip timeline (bukan menonton videonya), memakai
                  API key teks akunmu sendiri, lalu menyarankan urutan klip, trim, judul, hook, dan caption.
                  Timeline tidak berubah sebelum kamu mengetuk Terapkan.
                </p>
                {clips.length === 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">Tambah minimal satu klip ke timeline untuk mengaktifkan saran AI.</p>
                )}
                {aiSuggestJob?.status === 'failed' && (
                  <p className="mt-2 break-words text-xs text-destructive">
                    Saran AI gagal: {aiSuggestJob.error_message || 'provider teks tidak menjawab.'} Coba lagi, atau periksa saldo/API key teksmu di Pengaturan &gt; Model AI.
                  </p>
                )}
                {aiSuggestJob?.status === 'done' && aiSuggestion && (
                  <div className="mt-3 space-y-3 text-xs">
                    {aiSuggestion.ringkasan && <p className="break-words">{aiSuggestion.ringkasan}</p>}
                    {Array.isArray(aiSuggestion.urutan) && aiSuggestion.urutan.length > 0 && (
                      <p><span className="font-semibold">Urutan saran:</span> {aiSuggestion.urutan.join(' → ')}</p>
                    )}
                    {Array.isArray(aiSuggestion.trim_saran) && aiSuggestion.trim_saran.length > 0 && (
                      <ul className="list-disc space-y-1 pl-4">
                        {aiSuggestion.trim_saran.map((t, i) => (
                          <li key={i} className="break-words">
                            Klip {t.klip}: trim {Number(t.awal ?? 0).toFixed(1)}–{Number(t.akhir ?? 0).toFixed(1)} detik
                            {t.alasan ? ` — ${t.alasan}` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" className="min-h-11 sm:min-h-9" onClick={applyAiSuggestion} disabled={aiSuggestApplied}>
                        {aiSuggestApplied ? 'Sudah diterapkan' : 'Terapkan urutan & trim saran'}
                      </Button>
                    </div>
                    {Array.isArray(aiSuggestion.judul) && aiSuggestion.judul.length > 0 && (
                      <div>
                        <p className="font-semibold">Pilihan judul</p>
                        <ul className="mt-1 space-y-1">
                          {aiSuggestion.judul.map((j, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="min-w-0 flex-1 break-words">{j}</span>
                              <Button variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => void copyAiText('Judul', j)}>Salin</Button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {aiSuggestion.hook && (
                      <div className="flex items-start gap-2">
                        <p className="min-w-0 flex-1 break-words"><span className="font-semibold">Hook:</span> {aiSuggestion.hook}</p>
                        <Button variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => void copyAiText('Hook', aiSuggestion.hook ?? '')}>Salin</Button>
                      </div>
                    )}
                    {aiSuggestion.teks_thumbnail && (
                      <div className="flex items-start gap-2">
                        <p className="min-w-0 flex-1 break-words"><span className="font-semibold">Teks thumbnail:</span> {aiSuggestion.teks_thumbnail}</p>
                        <Button variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => void copyAiText('Teks thumbnail', aiSuggestion.teks_thumbnail ?? '')}>Salin</Button>
                      </div>
                    )}
                    {aiSuggestion.caption && (
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold">Caption</p>
                          <Button variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => void copyAiText('Caption', aiSuggestion.caption ?? '')}>Salin caption</Button>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{aiSuggestion.caption}</p>
                      </div>
                    )}
                  </div>
                )}
                {aiSuggestJob?.status === 'done' && !aiSuggestion && aiSuggestJob.result_text && (
                  <p className="mt-3 whitespace-pre-wrap break-words text-xs">{aiSuggestJob.result_text}</p>
                )}
              </div>
            </div>
          </div>

          {/* ─── BOTTOM TOOLBAR ────────────────────────────────────────────── */}
          <BottomToolbar
            rendering={queueingExport}
            onExport={handleExport}
            onUndo={undo}
            onRedo={redo}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            canExport={clips.length > 0}
            hasClip={clips.length > 0}
            onAddClip={() => addToTimeline(selectedVideo?.importRow ?? null, selectedVideo?.title)}
            canAddClip={Boolean(selectedVideo)}
            onTrimStart={() => trimFromPlayhead('start')}
            onTrimEnd={() => trimFromPlayhead('end')}
            onMoveUp={() => moveClip(selectedClip, -1)}
            onMoveDown={() => moveClip(selectedClip, 1)}
            onRemoveClip={() => removeClip(selectedClip)}
          />
        </div>

        {/* ─── RIGHT PANEL ──────────────────────────────────────────────────── */}
        <AnimatePresence>
          {rightPanelOpen && (
            <motion.aside
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex max-h-[40dvh] w-full shrink-0 flex-col overflow-hidden border-t border-border/50 bg-card xl:max-h-none xl:w-[280px] xl:border-t-0 xl:border-l"
            >
              {/* Tabs */}
              <div className="flex border-b border-border/50">
                {(['analysis', 'properties', 'shorts'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setRightTab(tab)}
                    className={cn(
                      'min-h-10 flex-1 px-3 py-2.5 text-xs font-medium capitalize transition-colors',
                      rightTab === tab
                        ? 'border-b-2 border-primary text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {{ analysis: 'Analisis', properties: 'Properti', shorts: 'Shorts' }[tab]}
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin p-3">
                {/* ─── ANALYSIS TAB ─────────────────────────────────────────── */}
                {rightTab === 'analysis' && (
                  !selectedVideo ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                      <Sparkles className="h-8 w-8 text-muted-foreground/50" />
                      <p className="text-xs text-muted-foreground">Pilih video untuk melihat metadata nyata</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-muted-foreground">
                        <p className="font-medium text-foreground">Analisis belum tersedia</p>
                        <p className="mt-1">Scene/hook/retention/emosi tidak dianalisis di tab ini. Untuk saran edit pakai panel Saran AI Edit di Timeline; untuk klip pendek pakai tab Shorts (Agen Clipper). Di bawah ini hanya metadata nyata.</p>
                      </div>
                      <AnalysisSection title="Metadata Video" icon={Video}>
                        <AnalysisRow label="Durasi" value={duration > 0 ? formatTimecode(duration) : 'tidak diketahui'} />
                        <AnalysisRow label="Sumber" value={selectedVideo.source} />
                        {selectedVideo.viewCount !== undefined && <AnalysisRow label="Views" value={formatNumber(selectedVideo.viewCount)} />}
                        {selectedVideo.likeCount !== undefined && <AnalysisRow label="Likes" value={formatNumber(selectedVideo.likeCount)} />}
                        {selectedVideo.commentCount !== undefined && <AnalysisRow label="Komentar" value={formatNumber(selectedVideo.commentCount)} />}
                      </AnalysisSection>
                      {selectedVideo.tags && selectedVideo.tags.length > 0 && (
                        <AnalysisSection title="Tags" icon={Bookmark}>
                          <div className="flex flex-wrap gap-1">
                            {selectedVideo.tags.slice(0, 12).map((t) => (
                              <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>
                            ))}
                          </div>
                        </AnalysisSection>
                      )}
                    </div>
                  )
                )}

                {/* ─── PROPERTIES TAB ──────────────────────────────────────── */}
                {rightTab === 'properties' && (
                  !selectedVideo ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                      <Settings className="h-8 w-8 text-muted-foreground/50" />
                      <p className="text-xs text-muted-foreground">Pilih video untuk melihat propertinya</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Properti nyata yang diketahui saja */}
                      <AnalysisSection title="Properti Diketahui" icon={Video}>
                        <AnalysisRow label="Durasi" value={duration > 0 ? formatTimecode(duration) : 'tidak diketahui'} />
                        <AnalysisRow label="Sumber" value={selectedVideo.source} />
                        {selectedVideo.importRow?.size_bytes != null && (
                          <AnalysisRow label="Ukuran file" value={`${(selectedVideo.importRow.size_bytes / 1024 / 1024).toFixed(1)} MB`} />
                        )}
                        <AnalysisRow
                          label="File di library"
                          value={selectedVideo.importRow?.storage_path ? 'ada (bisa masuk timeline)' : 'tidak ada'}
                        />
                        {selectedVideo.importRow?.storage_path && (
                          <AnalysisRow
                            label="Bucket"
                            value={String(selectedVideo.importRow.metadata?.storage_bucket ?? 'videos')}
                          />
                        )}
                        {selectedVideo.importRow?.metadata?.chunked != null && (
                          <AnalysisRow label="Chunked" value={selectedVideo.importRow.metadata.chunked ? 'ya (>40 MB)' : 'tidak'} />
                        )}
                        <AnalysisRow label="Klip di timeline" value={`${clips.length} klip · ${totalTimelineDuration.toFixed(1)} detik`} />
                        <AnalysisRow label="Aspek output" value={outputAspect === 'source' ? 'ikuti klip pertama' : outputAspect} />
                      </AnalysisSection>

                      {/* SEO Information */}
                      <AnalysisSection title="Info SEO" icon={TrendingUp}>
                        <div className="space-y-2">
                          <div>
                            <label className="mb-1 block text-xs text-muted-foreground">Judul</label>
                            <div className="break-words rounded-lg border border-border bg-muted/40 px-2 py-1.5 text-xs">{selectedVideo.title}</div>
                          </div>
                          {selectedVideo.description && (
                            <div>
                              <label className="mb-1 block text-xs text-muted-foreground">Deskripsi</label>
                              <div className="max-h-24 overflow-y-auto scrollbar-thin rounded-lg border border-border bg-muted/40 px-2 py-1.5 text-xs">{selectedVideo.description.slice(0, 300)}</div>
                            </div>
                          )}
                          <div>
                            <label className="mb-1 block text-xs text-muted-foreground">Tags</label>
                            <div className="flex flex-wrap gap-1">
                              {selectedVideo.tags && selectedVideo.tags.length > 0 ? (
                                selectedVideo.tags.slice(0, 10).map((t) => (
                                  <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>
                                ))
                              ) : (
                                <span className="text-xs text-muted-foreground">Tidak ada tag</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </AnalysisSection>

                    </div>
                  )
                )}

                {/* ─── SHORTS TAB ──────────────────────────────────────────── */}
                {rightTab === 'shorts' && (
                  !selectedVideo ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                      <Flame className="h-8 w-8 text-muted-foreground/50" />
                      <p className="text-xs text-muted-foreground">Pilih video untuk membuat klip pendek</p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-lg border border-border bg-muted/40 p-3">
                        <div className="mb-2 flex items-center gap-2">
                          <Wand2 className="h-4 w-4 text-primary" />
                          <p className="text-sm font-medium">Buat Klip Pendek (Agen Clipper)</p>
                        </div>
                        <p className="mb-3 text-xs text-muted-foreground">
                          Agen server CreatorOS mendeteksi momen dari scene cut + energi audio,
                          lalu memotong sampai 3 klip vertikal 9:16 MP4 dari video milikmu.
                          Skornya sinyal terukur, bukan prediksi viral. Hasil tidak dipublish otomatis.
                        </p>
                        {selectedVideo.importRow?.storage_path ||
                        selectedVideo.asset?.storage_path ||
                        selectedVideo.asset?.metadata?.storage_path ? (
                          <>
                            <label className="mb-3 flex items-start gap-2 text-xs">
                              <Checkbox
                                checked={shortsRights}
                                onCheckedChange={(v) => setShortsRights(v === true)}
                                className="mt-0.5"
                              />
                              <span>Video ini milik saya / saya punya hak untuk mengolah dan memotongnya.</span>
                            </label>
                            <Button
                              size="sm"
                              className="min-h-11 w-full bg-primary text-primary-foreground hover:bg-primary/90"
                              onClick={handleGenerateShorts}
                              disabled={
                                queueingShorts ||
                                shortsJob?.status === 'pending' ||
                                shortsJob?.status === 'in_progress'
                              }
                            >
                              {queueingShorts || shortsJob?.status === 'pending' || shortsJob?.status === 'in_progress' ? (
                                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Agen sedang memotong…</>
                              ) : (
                                <><Sparkles className="mr-2 h-4 w-4" />Buat Klip Pendek</>
                              )}
                            </Button>
                          </>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Video terpilih belum punya file tersimpan di library, jadi agen belum bisa
                            memotongnya. Upload/simpan dulu file video milikmu lewat{' '}
                            <a href="/dashboard/video-studio/clipper" className="font-medium text-primary underline">
                              AI Clipper
                            </a>
                            , lalu pilih dari library. Metadata YouTube saja tidak diunduh.
                          </p>
                        )}
                        {shortsJob && (
                          <div className="mt-3 space-y-3">
                            <p className="flex items-center gap-2 text-xs text-muted-foreground">
                              {shortsJob.status === 'pending' && (
                                <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Menunggu worker agen mengambil pekerjaan…</>
                              )}
                              {shortsJob.status === 'in_progress' && (
                                <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Agen mendeteksi momen &amp; memotong klip…</>
                              )}
                              {shortsJob.status === 'done' && 'Selesai. Klip tersimpan di Asset Library (kategori clips), belum dipublish.'}
                              {shortsJob.status === 'failed' && (
                                <span className="text-destructive">
                                  Gagal: {shortsJob.error_message ?? 'kesalahan tidak dikenal'}
                                </span>
                              )}
                            </p>
                            {shortsJob.status === 'done' &&
                              Array.isArray(shortsJob.result?.clips) &&
                              (shortsJob.result.clips as Array<Record<string, unknown>>).map((clip, i) => (
                                <div key={i} className="overflow-hidden rounded-md border border-border/50 bg-background/50">
                                  {typeof clip.public_url === 'string' && (
                                    <video
                                      src={clip.public_url}
                                      controls
                                      preload="none"
                                      className="mx-auto w-full max-w-[240px] bg-black object-contain"
                                      style={{ aspectRatio: '9 / 16', maxHeight: '60dvh' }}
                                    />
                                  )}
                                  <div className="space-y-1 p-2 text-xs">
                                    <p className="break-words font-medium">{String(clip.title ?? `Klip ${i + 1}`)}</p>
                                    <p className="text-muted-foreground">
                                      {Number(clip.start ?? 0).toFixed(1)}–{Number(clip.end ?? 0).toFixed(1)} detik
                                      {clip.score != null && <> · skor sinyal {String(clip.score)}</>}
                                      {clip.width != null && clip.height != null && (
                                        <> · {String(clip.width)}×{String(clip.height)}</>
                                      )}
                                    </p>
                                    {typeof clip.public_url === 'string' && (
                                      <a href={clip.public_url} download className="font-medium text-primary underline">
                                        Unduh klip
                                      </a>
                                    )}
                                  </div>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

// ─── Sub-Components ──────────────────────────────────────────────────────────

function StudioHeader({
  channelTitle,
  videoCount,
  onSync,
  syncing,
  onExport,
  rendering,
  leftPanelOpen,
  rightPanelOpen,
  onToggleLeft,
  onToggleRight,
  onAiSuggest,
  aiSuggestDisabled,
}: {
  channelTitle?: string;
  videoCount: number;
  onSync: () => void;
  syncing: boolean;
  onExport?: () => void;
  rendering?: boolean;
  leftPanelOpen?: boolean;
  rightPanelOpen?: boolean;
  onToggleLeft?: () => void;
  onToggleRight?: () => void;
  onAiSuggest?: () => void;
  aiSuggestDisabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5 md:px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        {onToggleLeft && (
          <Button variant="ghost" size="sm" onClick={onToggleLeft} className="h-10 min-w-10 shrink-0 px-2 sm:h-9 sm:min-w-9" aria-label="Toggle panel kiri">
            {leftPanelOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </Button>
        )}
        <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground sm:flex">
          <Video className="h-5 w-5 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate font-display text-base font-semibold">Studio Video</h1>
          <p className="hidden truncate text-xs text-muted-foreground sm:block">
            {channelTitle ? `${channelTitle} — ` : ''}
            {videoCount} video tersedia
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <Button variant="outline" size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9 sm:px-3" onClick={onSync} disabled={syncing} aria-label="Sinkronkan">
          {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin sm:mr-1.5" /> : <Youtube className="h-3.5 w-3.5 sm:mr-1.5" />}
          <span className="hidden sm:inline">Sinkronkan</span>
        </Button>
        {onAiSuggest && (
          <Button variant="outline" size="sm" className="hidden min-h-9 xl:flex" disabled={aiSuggestDisabled}
            title={aiSuggestDisabled ? 'Tambah klip ke timeline dulu untuk meminta saran AI' : 'Minta saran urutan, trim, judul/hook/caption dari agen teks'}
            onClick={onAiSuggest}>
            <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
            Saran AI
          </Button>
        )}
        {onExport && (
          <Button size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9 sm:px-3" onClick={onExport} disabled={rendering} aria-label="Ekspor">
            {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin min-[480px]:mr-1.5" /> : <Download className="h-3.5 w-3.5 min-[480px]:mr-1.5" />}
            <span className="hidden min-[480px]:inline">{rendering ? 'Mengirim ekspor…' : 'Ekspor'}</span>
          </Button>
        )}
        {onToggleRight && (
          <Button variant="ghost" size="sm" onClick={onToggleRight} className="h-10 min-w-10 shrink-0 px-2 sm:h-9 sm:min-w-9" aria-label="Toggle panel kanan">
            {rightPanelOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </Button>
        )}
      </div>
    </div>
  );
}

function MediaSection({ title, icon: Icon, children }: { title: string; icon: typeof Film; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2 px-1">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function VideoListItem({
  title,
  thumbnail,
  duration,
  source,
  selected,
  onClick,
  onAdd,
}: {
  title: string;
  thumbnail?: string;
  duration?: number;
  source?: string;
  selected: boolean;
  onClick: () => void;
  onAdd?: () => void;
}) {
  const badge = getSourceBadge(source || '');
  return (
    <div
      className={cn(
        'flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors',
        selected ? 'bg-primary/15 text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
      )}
    >
      <button onClick={onClick} className="flex min-w-0 flex-1 items-start gap-2 text-left">
        {thumbnail ? (
          <RemoteImage src={thumbnail} alt={title} className="h-9 w-16 shrink-0 rounded object-cover" />
        ) : (
          <div className="flex h-9 w-16 shrink-0 items-center justify-center rounded bg-muted/40">
            <Video className="h-4 w-4 text-muted-foreground" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium">{title}</p>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground">{duration ? formatTimecode(duration) : '--:--'}</span>
            <span className={cn('rounded px-1 py-0.5 text-[9px] font-medium', badge.color)}>{badge.label}</span>
          </div>
        </div>
      </button>
      {onAdd && (
        <Button
          variant="ghost" size="sm" className="h-10 min-w-10 shrink-0 px-2 sm:h-7 sm:min-w-7"
          onClick={onAdd} title="Tambah ke timeline" aria-label={`Tambah ${title} ke timeline`}
        >
          <Plus className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

function ImportCloudButton({ icon: Icon, label, onClick }: { icon: typeof Cloud; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg border border-border bg-muted/40 hover:border-primary/40 p-3 text-left transition-colors"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted/40">
        <Icon className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="min-w-0">
        <p className="break-words text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">Belum tersedia</p>
      </div>
    </button>
  );
}

function AnalysisSection({ title, icon: Icon, children }: { title: string; icon: typeof Film; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-muted/40 p-3">
      <div className="mb-2 flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function AnalysisRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-start justify-between gap-3 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-right font-medium">{value}</span>
    </div>
  );
}

function BottomToolbar({
  rendering,
  onExport,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  canExport,
  hasClip,
  onAddClip,
  canAddClip,
  onTrimStart,
  onTrimEnd,
  onMoveUp,
  onMoveDown,
  onRemoveClip,
}: {
  rendering: boolean;
  onExport: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  canExport: boolean;
  hasClip: boolean;
  onAddClip: () => void;
  canAddClip: boolean;
  onTrimStart: () => void;
  onTrimEnd: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemoveClip: () => void;
}) {
  // Hanya tool yang benar-benar berfungsi untuk timeline ini. Tool lama
  // (Crop/Transition/Effects/Subtitle/dll) dihapus, bukan ditampilkan mati.
  const tools = [
    { label: 'Tambah Klip', icon: ListPlus, onClick: onAddClip, disabled: !canAddClip, title: 'Tambah video terpilih ke timeline' },
    { label: 'Trim Awal', icon: Scissors, onClick: onTrimStart, disabled: !hasClip, title: 'Set trim awal klip terpilih dari posisi playhead' },
    { label: 'Trim Akhir', icon: Scissors, onClick: onTrimEnd, disabled: !hasClip, title: 'Set trim akhir klip terpilih dari posisi playhead' },
    { label: 'Naik', icon: ArrowUp, onClick: onMoveUp, disabled: !hasClip, title: 'Naikkan urutan klip terpilih' },
    { label: 'Turun', icon: ArrowDown, onClick: onMoveDown, disabled: !hasClip, title: 'Turunkan urutan klip terpilih' },
    { label: 'Hapus Klip', icon: Trash2, onClick: onRemoveClip, disabled: !hasClip, title: 'Hapus klip terpilih dari timeline' },
  ];

  return (
    <div className="border-t border-border/50 bg-card">
      <div className="flex flex-wrap items-center gap-1 px-2 py-2">
        <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9" onClick={onUndo} disabled={!canUndo} title="Undo operasi klip">
          <Undo className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="sm" className="h-10 min-w-10 px-2 sm:h-9 sm:min-w-9" onClick={onRedo} disabled={!canRedo} title="Redo operasi klip">
          <Redo className="h-4 w-4" />
        </Button>

        <div className="mx-1 hidden h-5 w-px bg-border sm:block" />

        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto scrollbar-thin">
          {tools.map((tool) => {
            const ToolIcon = tool.icon;
            return (
              <Button
                key={tool.label}
                variant="ghost"
                size="sm"
                disabled={tool.disabled}
                title={tool.title}
                onClick={tool.onClick}
                className="flex min-h-10 min-w-10 shrink-0 flex-col items-center gap-0.5 px-2.5 py-1"
              >
                <ToolIcon className="h-4 w-4" />
                <span className="text-[10px]">{tool.label}</span>
              </Button>
            );
          })}
        </div>

        <div className="mx-1 hidden h-5 w-px bg-border sm:block" />

        <Button
          size="sm"
          className="h-10 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 sm:h-9"
          onClick={onExport}
          disabled={!canExport || rendering}
          title={canExport ? 'Ekspor timeline jadi MP4 (dikerjakan agen server)' : 'Tambah klip ke timeline dulu'}
        >
          {rendering ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1.5 h-3.5 w-3.5" />}
          {rendering ? 'Mengirim…' : 'Ekspor'}
        </Button>
      </div>
      <JobQueue
        feature={['video-studio-shorts', 'video-editor-export']}
        title="Hasil Video Editor dari agen server (klip pendek + ekspor timeline)"
      />
    </div>
  );
}
