'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Upload,
  Video,
  Image as ImageIcon,
  FileText,
  Hash,
  Tag,
  Eye,
  Calendar,
  Globe,
  Check,
  Clock,
  Sparkles,
  Flame,
  TrendingUp,
  MousePointerClick,
  ChevronRight,
  ChevronLeft,
  Play,
  Loader2,
  AlertCircle,
  RefreshCw,
  Inbox,
  Youtube,
  Download,
  Trash2,
  ExternalLink,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/lib/supabase-client';
import { PageHeader, EmptyState, ErrorState, LoadingState, formatNumber, parseDuration } from '@/components/dashboard/shared';
import { VideoUpload } from '@/components/youtube/video-upload';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { FacebookPublishPanel } from '@/components/dashboard/facebook-publish-panel';
import { TikTokPublishPanel } from '@/components/dashboard/tiktok-publish-panel';
import type { UploadedVideo } from '@/hooks/use-video-upload';
import { cn } from '@/lib/utils';

type AgentStatus = 'ai' | 'decision' | 'unavailable';
const AGENT_STATUS: { status: AgentStatus; label: string; note: string }[] = [
  { status: 'decision', label: 'Keputusanmu', note: 'Kamu pilih file, atau agen pipeline menyiapkan file-nya dan draft masuk ke sini.' },
  { status: 'ai', label: 'Dioperasikan AI', note: 'Agen mengekstrak frame, membuat subtitle AssemblyAI, dan merender thumbnail lewat antrean.' },
  { status: 'decision', label: 'Keputusanmu', note: 'Agen menyiapkan kandidat frame dan thumbnail render; pilihan akhir tetap kamu.' },
  { status: 'ai', label: 'Dioperasikan AI', note: 'Draft pipeline datang dengan judul dan deskripsi dari Agen Optimasi; tombol usulan agen bisa mengisi ulang, kamu tetap bisa mengubahnya.' },
  { status: 'ai', label: 'Dioperasikan AI', note: 'Agen mengusulkan tag dan hashtag; skor SEO di halaman ini cek lokal, bukan prediksi AI.' },
  { status: 'decision', label: 'Keputusanmu', note: 'Kamu pilih playlist dan subtitle; sistem memasangnya setelah video terbit. Layar akhir/kartu belum tersedia lewat API YouTube.' },
  { status: 'decision', label: 'Keputusanmu', note: 'Visibilitas dan jadwal tayang keputusanmu; agen hanya mengusulkan jam di approval.' },
  { status: 'decision', label: 'Keputusanmu', note: 'Tombol publish tetap kamu yang menekan. Facebook Page bisa jadi tujuan tambahan setelah terhubung di Pusat Integrasi; profil pribadi lewat Muse. TikTok bisa jadi tujuan tambahan setelah terhubung di Pusat Integrasi; Instagram belum tersedia dari Upload Center ini.' },
];
const AGENT_BADGE: Record<AgentStatus, string> = {
  ai: 'bg-primary/15 text-primary',
  decision: 'bg-warning/15 text-warning',
  unavailable: 'bg-muted text-muted-foreground',
};

const STEPS = [
  { label: 'Upload', icon: Upload },
  { label: 'Proses', icon: Video },
  { label: 'Thumbnail', icon: ImageIcon },
  { label: 'Detail', icon: FileText },
  { label: 'SEO', icon: TrendingUp },
  { label: 'Playlist', icon: Tag },
  { label: 'Visibilitas', icon: Globe },
  { label: 'Publikasikan', icon: Check },
];

interface UploadDraft {
  id: string;
  title: string;
  description: string;
  category: string;
  language: string;
  tags: string[];
  hashtags: string[];
  thumbnail_url: string | null;
  video_url: string | null;
  video_storage_path: string | null;
  video_name: string | null;
  video_size: number | null;
  original_youtube_url: string | null;
  download_status: string | null;
  download_error: string | null;
  storage_size: number | null;
  storage_mime: string | null;
  visibility: 'public' | 'unlisted' | 'private';
  scheduled: boolean;
  scheduled_date: string;
  scheduled_time: string;
  status: 'draft' | 'ready' | 'publishing' | 'published' | 'failed';
  youtube_video_id: string | null;
  publish_error: string | null;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
}

interface ChecklistItem {
  item: string;
  done: boolean;
}

export default function PublishingPage() {
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [drafts, setDrafts] = useState<UploadDraft[]>([]);
  const [currentDraft, setCurrentDraft] = useState<UploadDraft | null>(null);
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<{ id: string; title: string; item_count: number }[]>([]);
  const [libraryVideos, setLibraryVideos] = useState<{ id: string; name: string; storage_path: string; size_bytes: number | null; duration_seconds: number | null; url: string | null; metadata: Record<string, any> | null }[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [savedThumbs, setSavedThumbs] = useState<{ id: string; name: string; url: string }[]>([]);
  const [subtitleAssets, setSubtitleAssets] = useState<{ id: string; name: string; url: string }[]>([]);
  const [frameCandidates, setFrameCandidates] = useState<{ url: string; at_seconds?: number }[]>([]);
  const [queueRefresh, setQueueRefresh] = useState(0);
  const [applying, setApplying] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [publishDetails, setPublishDetails] = useState<any>(null);
  const router = useRouter();
  const currentDraftRef = useRef<UploadDraft | null>(null);
  currentDraftRef.current = currentDraft;

  const loadDrafts = useCallback(async () => {
    setLoadingDrafts(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('publishing_drafts')
      .select('*')
      .order('created_at', { ascending: false });
    if (err) {
      setError(err.message);
    } else {
      const mapped: UploadDraft[] = (data || []).map((row: any) => ({
        id: row.id,
        title: row.title || '',
        description: row.description || '',
        category: row.category || 'People & Blogs',
        language: row.language || 'Indonesian',
        tags: row.tags || [],
        hashtags: row.hashtags || [],
        thumbnail_url: row.thumbnail_url,
        video_url: row.video_url,
        video_storage_path: row.video_storage_path ?? null,
        video_name: row.title,
        video_size: row.storage_size ?? null,
        original_youtube_url: row.original_youtube_url ?? null,
        download_status: row.download_status ?? null,
        download_error: row.download_error ?? null,
        storage_size: row.storage_size ?? null,
        storage_mime: row.storage_mime ?? null,
        visibility: row.visibility || 'public',
        scheduled: row.scheduled || false,
        scheduled_date: row.scheduled_at ? row.scheduled_at.split('T')[0] : '',
        scheduled_time: row.scheduled_at ? row.scheduled_at.split('T')[1]?.substring(0, 5) || '15:00' : '15:00',
        status: row.status || 'draft',
        youtube_video_id: row.youtube_video_id ?? null,
        publish_error: row.publish_error ?? null,
        metadata: row.metadata || {},
        created_at: row.created_at,
        updated_at: row.updated_at,
      }));
      setDrafts(mapped);
      const currentId = currentDraftRef.current?.id;
      const freshCurrent = currentId ? mapped.find((d) => d.id === currentId) : undefined;
      if (freshCurrent) {
        // Ambil versi segar dari DB (mis. status published + youtube_video_id
        // setelah publish) supaya draft yang sama tidak bisa dipublish ulang.
        setCurrentDraft(freshCurrent);
      } else if (mapped.length > 0 && !currentDraftRef.current) {
        setCurrentDraft(mapped[0]);
      }
    }
    setLoadingDrafts(false);
  }, []);

  const loadPlaylists = useCallback(async () => {
    const { data } = await supabase
      .from('youtube_playlists')
      .select('playlist_id, title, item_count')
      .order('title', { ascending: true });
    if (data) {
      setPlaylists(data.map((p: any) => ({ id: p.playlist_id, title: p.title, item_count: p.item_count })));
    }
  }, []);

  useEffect(() => {
    loadDrafts().then(() => {
      const params = new URLSearchParams(window.location.search);
      const draftId = params.get('draft');
      if (draftId) {
        setDrafts((prev) => {
          const found = prev.find((d) => d.id === draftId);
          if (found) {
            setCurrentDraft(found);
            setStep(found.video_storage_path ? 1 : 0);
          }
          return prev;
        });
      }
    });
    loadPlaylists();
    // Video library bersama (upload Clipper/Scene/download sendiri) bisa
    // langsung dijadikan draft publish tanpa upload ulang.
    supabase
      .from('video_imports')
      .select('id, name, storage_path, size_bytes, duration_seconds, url, metadata')
      .not('storage_path', 'is', null)
      .order('created_at', { ascending: false })
      .limit(20)
      .then(({ data }) => setLibraryVideos((data || []) as typeof libraryVideos));
    supabase.from('assets').select('id, name, url, category')
      .in('category', ['thumbnails', 'subtitles']).not('url', 'is', null)
      .order('created_at', { ascending: false }).limit(40)
      .then(({ data }) => {
        const rows = (data || []) as any[];
        setSavedThumbs(rows.filter((r) => r.category === 'thumbnails'));
        setSubtitleAssets(rows.filter((r) => r.category === 'subtitles' && /\.(srt|vtt)(\?|$)/i.test(r.url)));
      });
  }, [loadDrafts, loadPlaylists]);

  const isPublishedDraft = !!currentDraft && (currentDraft.status === 'published' || !!currentDraft.youtube_video_id);

  const checklist: ChecklistItem[] = currentDraft ? [
    { item: 'Video terupload', done: !!currentDraft.video_storage_path },
    { item: 'Thumbnail dipilih', done: !!currentDraft.thumbnail_url },
    { item: 'Judul 20–70 karakter', done: currentDraft.title.length >= 20 && currentDraft.title.length <= 70 },
    { item: 'Deskripsi minimal 100 karakter', done: currentDraft.description.length >= 100 },
    { item: 'Tag minimal 3', done: currentDraft.tags.length >= 3 },
    { item: 'Hashtag minimal 2', done: currentDraft.hashtags.length >= 2 },
    { item: 'Subtitle SRT dipilih', done: !!currentDraft.metadata?.caption_url },
    { item: 'Playlist dipilih', done: (currentDraft.metadata?.playlist_ids || []).length > 0 },
  ] : [];

  const completedCount = checklist.filter((c) => c.done).length;
  const checklistProgress = checklist.length > 0 ? (completedCount / checklist.length) * 100 : 0;

  const seoScore = currentDraft ? Math.min(100, Math.round(
    (currentDraft.title.length >= 20 && currentDraft.title.length <= 70 ? 25 : 0) +
    (currentDraft.description.length >= 100 ? 25 : 0) +
    (currentDraft.tags.length >= 3 ? 25 : 0) +
    (currentDraft.hashtags.length >= 2 ? 15 : 0) +
    (currentDraft.thumbnail_url ? 10 : 0)
  )) : 0;

  const aiScore = currentDraft ? Math.min(100, Math.round(
    (currentDraft.title ? 30 : 0) +
    (currentDraft.description ? 30 : 0) +
    (currentDraft.tags.length >= 3 ? 20 : 0) +
    (currentDraft.thumbnail_url ? 20 : 0)
  )) : 0;

  const viralChance = currentDraft ? (seoScore > 70 ? 'Tinggi' : seoScore > 40 ? 'Sedang' : 'Rendah') : 'Rendah';

  const handleVideoUploaded = useCallback(async (video: UploadedVideo) => {
    // Draft aktif yang belum punya file (mis. dikirim dari Content) menerima
    // file ini, supaya title/description/tags yang sudah disiapkan tidak hilang.
    const active = currentDraftRef.current;
    if (active && !active.video_storage_path && active.status !== 'published' && !active.youtube_video_id) {
      const { error: updErr } = await supabase
        .from('publishing_drafts')
        .update({
          video_storage_path: video.storagePath,
          video_url: video.publicUrl,
          storage_size: video.filesize,
          storage_mime: video.mimeType,
          metadata: { ...(active.metadata || {}), storage_bucket: video.storageBucket || 'videos' },
        })
        .eq('id', active.id);
      if (updErr) {
        toast({ title: 'Gagal menempelkan video ke draft', description: updErr.message, variant: 'destructive' });
        return;
      }
      await supabase.from('uploaded_videos').update({ status: 'READY' }).eq('id', video.id);
      const updated: UploadDraft = {
        ...active,
        video_url: video.publicUrl,
        video_storage_path: video.storagePath,
        video_name: video.filename,
        video_size: video.filesize,
        storage_size: video.filesize,
        storage_mime: video.mimeType,
        metadata: { ...(active.metadata || {}), storage_bucket: video.storageBucket || 'videos' },
      };
      setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setCurrentDraft(updated);
      setStep(1);
      toast({ title: 'Video menempel ke draft', description: 'Metadata draft tetap utuh.' });
      return;
    }

    const title = video.filename.replace(/\.[^/.]+$/, '');
    const { data: draftData, error: insErr } = await supabase
      .from('publishing_drafts')
      .insert({
        title,
        video_storage_path: video.storagePath,
        video_url: video.publicUrl,
        storage_size: video.filesize,
        storage_mime: video.mimeType,
        status: 'draft',
        metadata: { storage_bucket: video.storageBucket || 'videos' },
      })
      .select('*')
      .single();
    if (insErr || !draftData) {
      toast({ title: 'Gagal membuat draft', description: insErr?.message, variant: 'destructive' });
      return;
    }

    await supabase
      .from('uploaded_videos')
      .update({ status: 'READY' })
      .eq('id', video.id);

    const newDraft: UploadDraft = {
      id: draftData.id,
      title: draftData.title,
      description: '',
      category: 'People & Blogs',
      language: 'Indonesian',
      tags: [],
      hashtags: [],
      thumbnail_url: null,
      video_url: video.publicUrl,
      video_storage_path: video.storagePath,
      video_name: video.filename,
      video_size: video.filesize,
      original_youtube_url: null,
      download_status: 'none',
      download_error: null,
      storage_size: video.filesize,
      storage_mime: video.mimeType,
      visibility: 'public',
      scheduled: false,
      scheduled_date: '',
      scheduled_time: '15:00',
      status: 'draft',
      youtube_video_id: null,
      publish_error: null,
      metadata: { storage_bucket: video.storageBucket || 'videos' },
      created_at: draftData.created_at,
      updated_at: draftData.created_at,
    };
    setDrafts((prev) => [newDraft, ...prev]);
    setCurrentDraft(newDraft);
    setStep(1);

    // No processing happens here: the file is stored as-is. Frame extraction,
    // AI captions, and thumbnail suggestions are not available yet.
  }, [toast]);

  const handleThumbnailUpload = async (file: File) => {
    if (!currentDraft) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const filePath = `${userData.user.id}/${currentDraft.id}_thumbnail_${file.name}`;
    const { error } = await supabase.storage.from('clips').upload(filePath, file, { upsert: true });
    if (error) {
      toast({ title: 'Upload thumbnail gagal', description: error.message, variant: 'destructive' });
      return;
    }
    const { data: urlData } = supabase.storage.from('clips').getPublicUrl(filePath);
    updateDraft({ thumbnail_url: urlData.publicUrl });
    toast({ title: 'Thumbnail terupload' });
  };

  const updateDraft = (updates: Partial<UploadDraft>) => {
    if (!currentDraft) return;
    // Draft published: hanya thumbnail/metadata extras yang boleh diubah
    // (untuk tombol Terapkan), judul/file tidak bisa diubah lagi di sini.
    if (isPublishedDraft && !('thumbnail_url' in updates) && !('metadata' in updates)) return;
    const updated = { ...currentDraft, ...updates, updated_at: new Date().toISOString() };
    setCurrentDraft(updated);
    setDrafts((prev) => prev.map((d) => d.id === updated.id ? updated : d));
  };

  // Persist the draft exactly as the youtube-publish Edge Function will read
  // it. Publish must call this first, otherwise edits/schedule made in the UI
  // would silently not reach YouTube.
  const persistDraft = async (): Promise<boolean> => {
    if (!currentDraft) return false;
    if (isPublishedDraft) {
      // Simpan hanya pilihan extras (thumbnail/playlist/subtitle) untuk
      // diterapkan ke video terbit; tidak pernah publish ulang.
      const { error } = await supabase.from('publishing_drafts')
        .update({ thumbnail_url: currentDraft.thumbnail_url, metadata: currentDraft.metadata })
        .eq('id', currentDraft.id);
      if (error) { toast({ title: 'Gagal menyimpan', description: error.message, variant: 'destructive' }); return false; }
      return true;
    }
    const scheduledAt = currentDraft.scheduled && currentDraft.scheduled_date
      ? new Date(`${currentDraft.scheduled_date}T${currentDraft.scheduled_time}:00`).toISOString()
      : null;
    if (currentDraft.scheduled && !scheduledAt) {
      toast({ title: 'Jadwal belum lengkap', description: 'Pilih tanggal dan jam, atau matikan penjadwalan.', variant: 'destructive' });
      return false;
    }
    if (scheduledAt && new Date(scheduledAt).getTime() <= Date.now()) {
      toast({ title: 'Jadwal harus di masa depan', description: 'Waktu tayang YouTube harus setelah sekarang.', variant: 'destructive' });
      return false;
    }
    const { error } = await supabase
      .from('publishing_drafts')
      .update({
        title: currentDraft.title,
        description: currentDraft.description,
        category: currentDraft.category,
        language: currentDraft.language,
        tags: currentDraft.tags,
        hashtags: currentDraft.hashtags,
        thumbnail_url: currentDraft.thumbnail_url,
        // YouTube requires privacyStatus=private when publishAt is set; the
        // video goes public automatically at the scheduled time.
        visibility: scheduledAt ? 'private' : currentDraft.visibility,
        scheduled: currentDraft.scheduled,
        scheduled_at: scheduledAt,
        metadata: currentDraft.metadata,
        status: 'ready',
      })
      .eq('id', currentDraft.id);
    if (error) {
      toast({ title: 'Gagal menyimpan', description: error.message, variant: 'destructive' });
      return false;
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!currentDraft) return;
    setSaving(true);
    const ok = await persistDraft();
    setSaving(false);
    if (ok) toast({ title: 'Draft tersimpan' });
  };

  const handleDownloadFromYoutube = async () => {
    if (!currentDraft) return;
    setDownloading(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Belum masuk (tidak terautentikasi)');

      const response = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/youtube-download`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ draftId: currentDraft.id }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || `Download failed (${response.status})`);
      }

      toast({
        title: result.cached ? 'Video sudah tersimpan' : 'Unduhan selesai',
        description: result.cached
          ? 'Video file was already in Supabase Storage.'
          : `Downloaded and uploaded to Storage (${(result.file_size / (1024 * 1024)).toFixed(1)} MB)`,
      });

      await loadDrafts();
    } catch (err) {
      toast({
        title: 'Unduhan gagal',
        description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal',
        variant: 'destructive',
      });
    } finally {
      setDownloading(false);
    }
  };

  const handlePublish = async () => {
    if (!currentDraft) return;
    if (isPublishedDraft) {
      toast({ title: 'Sudah terpublikasi', description: 'Draft ini sudah tayang di YouTube dan tidak bisa dipublikasikan ulang.', variant: 'destructive' });
      return;
    }

    const ytPatterns = ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com'];
    const isYouTubeUrl = (url: string) => {
      try {
        const host = new URL(url).hostname.toLowerCase();
        return ytPatterns.some((p) => host === p || host.endsWith(`.${p}`));
      } catch {
        return false;
      }
    };

    if (currentDraft.video_url && isYouTubeUrl(currentDraft.video_url)) {
      toast({
        title: 'Belum bisa dipublikasikan',
        description: 'video_url berisi URL tonton YouTube, bukan file video. Unduh dulu videonya ke Storage lewat tombol unduh dari YouTube.',
        variant: 'destructive',
      });
      return;
    }

    if (!currentDraft.video_storage_path) {
      toast({
        title: 'Belum bisa dipublikasikan',
        description: currentDraft.original_youtube_url
          ? 'File video belum diupload ke Supabase Storage. Unduh dulu videonya dari YouTube.'
          : 'File video belum diupload ke Supabase Storage. Upload file video dulu.',
        variant: 'destructive',
      });
      return;
    }

    setPublishing(true);
    try {
      // Save first so title/description/visibility/schedule in the UI are
      // what actually gets uploaded.
      if (!(await persistDraft())) return;
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Belum masuk (tidak terautentikasi)');

      const response = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/youtube-publish`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ draftId: currentDraft.id }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || `Publish failed (${response.status})`);
      }

      toast({
        title: currentDraft.scheduled ? 'Terupload ke YouTube (terjadwal)' : 'Terpublikasi ke YouTube',
        description: currentDraft.scheduled
          ? `Private until ${currentDraft.scheduled_date} ${currentDraft.scheduled_time}, then public automatically.${result.videoId ? ` Video ID: ${result.videoId}` : ''}`
          : result.videoId
            ? `Video ID: ${result.videoId}`
            : 'Your video has been published.',
      });

      if (result.details) setPublishDetails(result.details);
      await loadDrafts();
    } catch (err) {
      toast({
        title: 'Publish failed',
        description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal',
        variant: 'destructive',
      });
    } finally {
      setPublishing(false);
    }
  };


  const setMeta = (patch: Record<string, any>) => {
    if (!currentDraft) return;
    updateDraft({ metadata: { ...(currentDraft.metadata || {}), ...patch } });
  };

  const callPublishFunction = async (body: Record<string, unknown>) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) throw new Error('Belum masuk (tidak terautentikasi)');
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/youtube-publish`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }, body: JSON.stringify(body) },
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Gagal (${response.status})`);
    return result;
  };

  const handleApplyExtras = async () => {
    if (!currentDraft?.youtube_video_id) return;
    setApplying(true);
    try {
      if (!(await persistDraft())) return;
      const result = await callPublishFunction({ draftId: currentDraft.id, action: 'apply-extras' });
      setPublishDetails(result.details);
      toast({ title: 'Extras diterapkan', description: 'Lihat status thumbnail/playlist/subtitle di bawah tombol.' });
      await loadDrafts();
    } catch (err) {
      toast({ title: 'Gagal menerapkan extras', description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal', variant: 'destructive' });
    } finally { setApplying(false); }
  };

  const handleCreatePlaylist = async () => {
    if (!currentDraft || !newPlaylistTitle.trim()) return;
    setCreatingPlaylist(true);
    try {
      const result = await callPublishFunction({ draftId: currentDraft.id, action: 'create-playlist', playlistTitle: newPlaylistTitle.trim(), playlistPrivacy: 'public' });
      setPlaylists((prev) => [...prev, { id: result.playlistId, title: result.title, item_count: 0 }]);
      setMeta({ playlist_ids: [...(currentDraft.metadata?.playlist_ids || []), result.playlistId] });
      setNewPlaylistTitle('');
      toast({ title: 'Playlist dibuat', description: result.title });
    } catch (err) {
      toast({ title: 'Gagal membuat playlist', description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal', variant: 'destructive' });
    } finally { setCreatingPlaylist(false); }
  };

  const enqueueFeatureJob = async (feature: string, prompt: string, extra: Record<string, unknown> = {}) => {
    if (!currentDraft?.video_storage_path) {
      toast({ title: 'Belum ada file video', description: 'Upload atau pilih video dari Library dulu.', variant: 'destructive' });
      return;
    }
    try {
      await enqueueAIStudioJob({
        kind: 'chat', prompt,
        params: { feature, storage_bucket: currentDraft.metadata?.storage_bucket || 'videos', storage_path: currentDraft.video_storage_path,
          file_name: currentDraft.video_name || currentDraft.title, title: currentDraft.title,
          draft_id: currentDraft.id, ...extra },
      });
      setQueueRefresh((n) => n + 1);
      toast({ title: 'Masuk antrean Muse', description: 'Hasilnya tampil di panel antrean halaman ini.' });
    } catch (err) {
      toast({ title: 'Gagal mengirim ke antrean', description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal', variant: 'destructive' });
    }
  };

  const enqueueOptimizeJob = async () => {
    if (!currentDraft) return;
    try {
      await enqueueAIStudioJob({
        kind: 'chat',
        prompt: `Usulkan optimasi publishing YouTube untuk video berjudul "${currentDraft.title}". Deskripsi saat ini: ${currentDraft.description || '(kosong)'}. Beri judul 20-70 karakter yang jujur tanpa clickbait, deskripsi Bahasa Indonesia minimal 100 karakter, 5-10 tag, dan 3-5 hashtag. Ini usulan untuk diubah Rio, bukan untuk menimpa diam-diam.`,
        params: { feature: 'publishing-optimize', draft_id: currentDraft.id, title: currentDraft.title },
      });
      setQueueRefresh((n) => n + 1);
      toast({ title: 'Agen Optimasi bekerja', description: 'Usulannya tampil di panel antrean; klik Pakai hasil untuk menerapkannya sebagai usulan yang bisa kamu ubah.' });
    } catch (err) {
      toast({ title: 'Gagal mengirim ke agen', description: err instanceof Error ? err.message : 'Kesalahan tidak dikenal', variant: 'destructive' });
    }
  };

  const handleSubtitleUpload = async (file: File) => {
    if (!currentDraft) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const filePath = `${userData.user.id}/${currentDraft.id}_subtitle_${file.name}`;
    const { error } = await supabase.storage.from('clips').upload(filePath, file, { upsert: true });
    if (error) { toast({ title: 'Upload subtitle gagal', description: error.message, variant: 'destructive' }); return; }
    const { data: urlData } = supabase.storage.from('clips').getPublicUrl(filePath);
    setMeta({ caption_url: urlData.publicUrl, caption_name: file.name });
    toast({ title: 'Subtitle dipilih', description: file.name });
  };

  const handleDeleteDraft = async () => {
    if (!currentDraft || isPublishedDraft || currentDraft.status === 'publishing') return;
    setDeleting(true);
    const { error } = await supabase.from('publishing_drafts').delete().eq('id', currentDraft.id);
    setDeleting(false);
    if (error) {
      toast({ title: 'Gagal menghapus draft', description: error.message, variant: 'destructive' });
      return;
    }
    const remaining = drafts.filter((d) => d.id !== currentDraft.id);
    setDrafts(remaining);
    setCurrentDraft(remaining[0] ?? null);
    setStep(0);
    setDeleteOpen(false);
    toast({ title: 'Draft dihapus', description: 'Baris draft dihapus; file video di Storage tidak ikut dihapus.' });
  };

  const handleAddTag = (tag: string) => {
    if (!tag.trim() || !currentDraft) return;
    if (currentDraft.tags.includes(tag.trim())) return;
    updateDraft({ tags: [...currentDraft.tags, tag.trim()] });
  };

  const handleRemoveTag = (tag: string) => {
    if (!currentDraft) return;
    updateDraft({ tags: currentDraft.tags.filter((t) => t !== tag) });
  };

  const handleAddHashtag = (tag: string) => {
    if (!tag.trim() || !currentDraft) return;
    const cleaned = tag.trim().startsWith('#') ? tag.trim() : `#${tag.trim()}`;
    if (currentDraft.hashtags.includes(cleaned)) return;
    updateDraft({ hashtags: [...currentDraft.hashtags, cleaned] });
  };

  const handleRemoveHashtag = (tag: string) => {
    if (!currentDraft) return;
    updateDraft({ hashtags: currentDraft.hashtags.filter((t) => t !== tag) });
  };

  if (loadingDrafts) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <PageHeader title="Pusat Upload" description="Upload video, lengkapi detailnya, lalu publikasikan ke YouTube." />
        <LoadingState message="Memuat draft…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <PageHeader title="Pusat Upload" description="Upload video, lengkapi detailnya, lalu publikasikan ke YouTube." />
        <ErrorState message={error} onRetry={loadDrafts} />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 pb-28 md:p-6 md:pb-28 lg:p-8 lg:pb-28">
      <PageHeader
        title="Pusat Upload"
        description="Upload video, lengkapi detailnya, lalu publikasikan ke YouTube."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={handleSaveDraft} disabled={!currentDraft || saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Simpan Draft
            </Button>
            {currentDraft && !isPublishedDraft && currentDraft.status !== 'publishing' && (
              <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="mr-2 h-4 w-4" />
                Hapus Draft
              </Button>
            )}
          </div>
        }
      />

      {isPublishedDraft && currentDraft && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/30 bg-success/10 p-4 text-sm">
          <Check className="h-5 w-5 text-success" />
          <span className="flex-1">
            Draft ini <strong>sudah published</strong> ke YouTube dan tidak bisa dipublish ulang.
            Untuk video baru, upload file baru (draft baru akan dibuat).
          </span>
          {currentDraft.youtube_video_id && (
            <a
              href={`https://www.youtube.com/watch?v=${currentDraft.youtube_video_id}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 font-medium text-primary hover:underline"
            >
              Lihat di YouTube <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
      {currentDraft?.status === 'failed' && currentDraft.publish_error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
          Publish terakhir gagal: {currentDraft.publish_error}
        </div>
      )}

      {/* Draft selector */}
      {drafts.length > 0 && (
        <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-2">
          {drafts.map((draft) => (
            <button
              key={draft.id}
              onClick={() => { setCurrentDraft(draft); setStep(draft.video_storage_path ? 1 : 0); }}
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-lg border p-2 transition-colors',
                currentDraft?.id === draft.id ? 'border-primary/50 bg-primary/5' : 'border-border/30 hover:border-primary/30'
              )}
            >
              <div className="flex h-10 w-14 items-center justify-center rounded bg-muted/30 overflow-hidden">
                {draft.thumbnail_url ? (
                  <RemoteImage src={draft.thumbnail_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Video className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
              <div className="text-left">
                <p className="max-w-32 truncate text-xs font-medium">{draft.title || 'Tanpa judul'}</p>
                <p className="text-[10px] text-muted-foreground">{draft.status}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Step indicator */}
      <Card className="p-5">
        <div className="grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-8">
          {STEPS.map((s, i) => (
            <div key={s.label} className="flex min-w-0 items-start justify-center">
              <div
                className={cn(
                  'flex flex-col items-center gap-2',
                  i === step ? 'text-primary' : i < step ? 'text-success' : 'text-muted-foreground'
                )}
              >
                <div
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-xl transition-colors',
                    i === step ? 'bg-primary text-primary-foreground' : i < step ? 'bg-success/15' : 'border border-border bg-muted/40'
                  )}
                >
                  {i < step ? <Check className="h-5 w-5" /> : <s.icon className="h-5 w-5" />}
                </div>
                <span className="hidden text-center text-xs font-medium sm:block">{s.label}</span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 font-display text-base font-semibold">Siapa mengerjakan apa di Publishing</h2>
        <p className="mb-3 text-xs text-muted-foreground">Status jujur per langkah: yang dioperasikan agen AI, yang tetap keputusanmu, dan yang belum tersedia.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {STEPS.map((s, i) => (
            <div key={s.label} className={cn('rounded-lg border p-3', i === step ? 'border-primary/50 bg-primary/5' : 'border-border bg-muted/30')}>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{i + 1}. {s.label}</span>
                <Badge variant="secondary" className={cn('text-[10px]', AGENT_BADGE[AGENT_STATUS[i].status])}>{AGENT_STATUS[i].label}</Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{AGENT_STATUS[i].note}</p>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Main upload area */}
        <div className="lg:col-span-2 space-y-4">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
            >
              {step === 0 && (
                <div className="space-y-4">
                  <VideoUpload onUploaded={handleVideoUploaded} />
                  {libraryVideos.length > 0 && (
                    <Card className="p-6">
                      <h2 className="mb-1 font-display text-lg font-semibold">Atau pakai video dari Library</h2>
                      <p className="mb-4 text-sm text-muted-foreground">
                        Video yang sudah kamu upload/unduh di fitur lain, tanpa upload ulang.
                      </p>
                      <div className="space-y-2">
                        {libraryVideos.map((v) => (
                          <div key={v.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3">
                            <Video className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">{v.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {v.duration_seconds ? `${v.duration_seconds} dtk` : ''}
                                {v.size_bytes ? ` · ${(v.size_bytes / 1024 / 1024).toFixed(1)} MB` : ''}
                              </p>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleVideoUploaded({
                                id: v.id,
                                storagePath: v.storage_path,
                                storageBucket: v.metadata?.storage_bucket || 'videos',
                                publicUrl: v.url || '',
                                filename: v.name,
                                filesize: v.size_bytes || 0,
                                mimeType: 'video/mp4',
                                status: 'ready',
                              })}
                            >
                              Pakai video ini
                            </Button>
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}
                </div>
              )}

              {step === 1 && (
                <Card className="p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold">Video Tersimpan</h2>
                    <Badge variant="secondary" className="bg-success/15 text-success">
                      {currentDraft?.video_storage_path ? 'Ada di Storage' : 'Belum ada file'}
                    </Badge>
                  </div>
                  <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-muted/40">
                    {currentDraft?.thumbnail_url ? (
                      <RemoteImage src={currentDraft.thumbnail_url} alt="Video thumbnail" className="h-full w-full object-cover opacity-60" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Video className="h-12 w-12 text-muted-foreground/30" />
                      </div>
                    )}
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/15">
                        <Check className="h-6 w-6 text-success" />
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 space-y-1 text-sm text-muted-foreground">
                    <p className={currentDraft?.video_storage_path ? 'text-success' : ''}>
                      {currentDraft?.video_storage_path ? 'File video sudah ada di Supabase Storage' : 'File video belum ada di Storage'}
                    </p>
                    <p>Frame extraction, subtitle AssemblyAI, dan thumbnail render dikerjakan Muse lewat antrean (cek tiap 2 menit); hasilnya tampil di panel antrean di bawah.</p>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" disabled={!currentDraft?.video_storage_path}
                      onClick={() => enqueueFeatureJob('frame-extract', `Ekstrak kandidat frame thumbnail dari video draft Upload Center "${currentDraft?.title}". Worker: python3 ~/workspace/creatoros/scripts/video-worker.py <job-id>`)}>
                      Ekstrak Frame Thumbnail
                    </Button>
                    <Button variant="outline" size="sm" disabled={!currentDraft?.video_storage_path}
                      onClick={() => enqueueFeatureJob('subtitles', `Transkrip video draft Upload Center "${currentDraft?.title}" via AssemblyAI, hasilkan SRT untuk subtitle YouTube.`)}>
                      Buat Subtitle (AssemblyAI)
                    </Button>
                    <Button variant="outline" size="sm" disabled={!currentDraft?.video_storage_path}
                      onClick={() => enqueueFeatureJob('thumbnail-generate', `Render thumbnail 1280x720 untuk draft Upload Center "${currentDraft?.title}".`, { hook_text: currentDraft?.title })}>
                      Render Thumbnail
                    </Button>
                  </div>
                </Card>
              )}

              {step === 2 && (
                <Card className="p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">Pilih Thumbnail</h2>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                    {currentDraft?.thumbnail_url ? (
                      <div className="relative aspect-video overflow-hidden rounded-lg border-2 border-primary">
                        <RemoteImage src={currentDraft.thumbnail_url} alt="Selected thumbnail" className="h-full w-full object-cover" />
                        <div className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary">
                          <Check className="h-3 w-3 text-white" />
                        </div>
                      </div>
                    ) : (
                      <div className="flex aspect-video items-center justify-center rounded-lg border-2 border-dashed border-border text-muted-foreground">
                        <ImageIcon className="h-6 w-6" />
                      </div>
                    )}
                    <label className="flex aspect-video cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-border hover:border-primary/30 transition-colors">
                      <div className="text-center">
                        <Upload className="mx-auto h-5 w-5 text-muted-foreground" />
                        <p className="mt-1 text-xs text-muted-foreground">Upload</p>
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleThumbnailUpload(file);
                        }}
                      />
                    </label>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <Button variant="outline" size="sm" disabled={!currentDraft?.video_storage_path}
                      onClick={() => enqueueFeatureJob('thumbnail-generate', `Render thumbnail 1280x720 untuk draft Upload Center "${currentDraft?.title}".`, { hook_text: currentDraft?.title })}>
                      <Sparkles className="mr-2 h-4 w-4 text-primary" />
                      Render Thumbnail (antrean Muse)
                    </Button>
                    <span className="text-xs text-muted-foreground">Render lokal dari frame video + teks judul, tersimpan ke Saved Thumbnails. Atau upload manual / pilih di bawah.</span>
                  </div>
                  {frameCandidates.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-2 text-sm text-muted-foreground">Kandidat frame hasil ekstraksi</p>
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {frameCandidates.map((f) => (
                          <button key={f.url} onClick={() => updateDraft({ thumbnail_url: f.url })}
                            className="relative aspect-video overflow-hidden rounded-lg border border-border hover:border-primary">
                            <RemoteImage src={f.url} alt="Frame kandidat" className="h-full w-full object-cover" />
                            <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">{f.at_seconds ?? ''} dtk</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {savedThumbs.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-2 text-sm text-muted-foreground">Thumbnail Tersimpan (Library Aset)</p>
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {savedThumbs.map((t) => (
                          <button key={t.id} onClick={() => updateDraft({ thumbnail_url: t.url })} title={t.name}
                            className={cn('relative aspect-video overflow-hidden rounded-lg border hover:border-primary', currentDraft?.thumbnail_url === t.url ? 'border-2 border-primary' : 'border-border')}>
                            <RemoteImage src={t.url} alt={t.name} className="h-full w-full object-cover" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </Card>
              )}

              {step === 3 && currentDraft && (
                <Card className="p-6">
                  <div className="mb-4 flex flex-wrap items-center gap-3">
                    <h2 className="font-display text-lg font-semibold">Detail Video</h2>
                    <Badge variant="secondary" className="bg-primary/15 text-primary">Dioperasikan AI</Badge>
                    <Button variant="outline" size="sm" className="min-h-11" onClick={enqueueOptimizeJob}>
                      <Sparkles className="mr-2 h-4 w-4 text-primary" /> Minta usulan agen
                    </Button>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Judul</label>
                      <Input
                        value={currentDraft.title}
                        onChange={(e) => updateDraft({ title: e.target.value })}
                        placeholder="Judul video"
                      />
                      <p className="mt-1 text-xs text-muted-foreground">{currentDraft.title.length}/100 characters</p>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Deskripsi</label>
                      <Textarea
                        rows={6}
                        value={currentDraft.description}
                        onChange={(e) => updateDraft({ description: e.target.value })}
                        placeholder="Deskripsi video…"
                      />
                      <p className="mt-1 text-xs text-muted-foreground">{currentDraft.description.length} characters</p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-sm text-muted-foreground">Kategori</label>
                        <select
                          value={currentDraft.category}
                          onChange={(e) => updateDraft({ category: e.target.value })}
                          className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm"
                        >
                          <option>Science & Technology</option>
                          <option>Education</option>
                          <option>Entertainment</option>
                          <option>Music</option>
                          <option>Gaming</option>
                          <option>Howto & Style</option>
                          <option>People & Blogs</option>
                          <option>News & Politics</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-sm text-muted-foreground">Bahasa</label>
                        <select
                          value={currentDraft.language}
                          onChange={(e) => updateDraft({ language: e.target.value })}
                          className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm"
                        >
                          <option>Indonesian</option>
                          <option>English</option>
                          <option>Spanish</option>
                          <option>French</option>
                          <option>German</option>
                          <option>Japanese</option>
                          <option>Portuguese</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {[
                        { key: 'made_for_kids', label: 'Penonton anak-anak (made for kids)', desc: 'Wajib dinyatakan ke YouTube; aktif membatasi komentar/fitur.' },
                        { key: 'ai_disclosure', label: 'Pengungkapan konten AI', desc: 'Menandai containsSyntheticMedia resmi YouTube.' },
                        { key: 'notify_subscribers', label: 'Notifikasi subscriber', desc: 'Kirim notifikasi ke subscriber saat tayang.', def: true },
                        { key: 'embeddable', label: 'Bisa di-embed', desc: 'Izinkan video diputar di situs lain.', def: true },
                        { key: 'public_stats', label: 'Statistik publik', desc: 'Jumlah like terlihat publik.', def: true },
                      ].map((opt: any) => (
                        <div key={opt.key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{opt.label}</p>
                            <p className="text-xs text-muted-foreground">{opt.desc}</p>
                          </div>
                          <Switch
                            checked={opt.def ? currentDraft.metadata?.[opt.key] !== false : !!currentDraft.metadata?.[opt.key]}
                            onCheckedChange={(checked) => setMeta({ [opt.key]: checked })}
                          />
                        </div>
                      ))}
                      <div>
                        <label className="mb-1.5 block text-sm text-muted-foreground">Lisensi</label>
                        <select value={currentDraft.metadata?.license || 'youtube'}
                          onChange={(e) => setMeta({ license: e.target.value })}
                          className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm">
                          <option value="youtube">Lisensi YouTube standar</option>
                          <option value="creativeCommon">Creative Commons (CC BY)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              {step === 4 && currentDraft && (
                <Card className="p-6">
                  <div className="mb-4 flex flex-wrap items-center gap-3">
                    <h2 className="font-display text-lg font-semibold">Optimasi SEO</h2>
                    <Badge variant="secondary" className="bg-primary/15 text-primary">Dioperasikan AI</Badge>
                    <Button variant="outline" size="sm" className="min-h-11" onClick={enqueueOptimizeJob}>
                      <Sparkles className="mr-2 h-4 w-4 text-primary" /> Minta usulan tag &amp; hashtag
                    </Button>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Tags</label>
                      <div className="flex flex-wrap gap-2">
                        {currentDraft.tags.map((tag) => (
                          <Badge key={tag} variant="secondary" className="gap-1">
                            {tag}
                            <button onClick={() => handleRemoveTag(tag)} className="text-muted-foreground hover:text-foreground">×</button>
                          </Badge>
                        ))}
                      </div>
                      <Input
                        className="mt-2"
                        placeholder="Tambah tag lalu tekan Enter…"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddTag((e.target as HTMLInputElement).value);
                            (e.target as HTMLInputElement).value = '';
                          }
                        }}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">{currentDraft.tags.length} tags</p>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Hashtags</label>
                      <div className="flex flex-wrap gap-2">
                        {currentDraft.hashtags.map((tag) => (
                          <Badge key={tag} variant="secondary" className="gap-1 bg-primary/15 text-primary">
                            {tag}
                            <button onClick={() => handleRemoveHashtag(tag)} className="text-muted-foreground hover:text-foreground">×</button>
                          </Badge>
                        ))}
                      </div>
                      <Input
                        className="mt-2"
                        placeholder="Tambah hashtag lalu tekan Enter…"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddHashtag((e.target as HTMLInputElement).value);
                            (e.target as HTMLInputElement).value = '';
                          }
                        }}
                      />
                    </div>
                    <div className="rounded-xl border border-border bg-muted/40 p-4">
                      <div className="mb-2 flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-primary" />
                        <span className="text-sm font-medium">Skor SEO (cek lokal, bukan AI)</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <Progress value={seoScore} className="h-2 flex-1" />
                        <span className={cn('font-display text-xl font-bold', seoScore >= 70 ? 'text-success' : seoScore >= 40 ? 'text-warning' : 'text-destructive')}>
                          {seoScore}/100
                        </span>
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              {step === 5 && (
                <Card className="p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">Playlist &amp; Layar Akhir</h2>
                  <div className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Tambahkan ke Playlist</label>
                      <p className="mb-2 rounded-lg border border-border bg-muted/20 p-2 text-xs text-muted-foreground">
                        Playlist terpilih ditambahkan otomatis setelah video terbit. Butuh izin youtube.force-ssl: bila token lamamu belum punya, hasilnya gagal jujur dan perlu reconnect YouTube di Integrations, lalu tombol Terapkan di langkah Publish.
                      </p>
                      {playlists.length === 0 ? (
                        <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                          No playlists found. Sync your YouTube channel to load playlists.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {playlists.map((p) => (
                            <label key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3 cursor-pointer hover:border-primary/30">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-border"
                                checked={(currentDraft?.metadata?.playlist_ids || []).includes(p.id)}
                                onChange={(e) => {
                                  const cur: string[] = currentDraft?.metadata?.playlist_ids || [];
                                  setMeta({ playlist_ids: e.target.checked ? [...cur, p.id] : cur.filter((id) => id !== p.id) });
                                }}
                              />
                              <span className="min-w-0 flex-1 break-words text-sm">{p.title}</span>
                              <Badge variant="outline" className="ml-auto text-xs">{p.item_count} videos</Badge>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Input className="min-w-0 flex-1 basis-full min-[480px]:basis-auto" placeholder="Judul playlist baru…" value={newPlaylistTitle}
                        onChange={(e) => setNewPlaylistTitle(e.target.value)} />
                      <Button variant="outline" onClick={handleCreatePlaylist}
                        disabled={creatingPlaylist || !newPlaylistTitle.trim() || !currentDraft}>
                        {creatingPlaylist ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Buat Playlist
                      </Button>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Subtitle / Caption (SRT/VTT)</label>
                      <p className="mb-2 text-xs text-muted-foreground">
                        Dipilih dari Asset Library (hasil AssemblyAI) atau upload file SRT. Di-upload ke YouTube setelah video terbit; butuh izin youtube.force-ssl (reconnect bila gagal 403).
                        {currentDraft?.metadata?.caption_url ? ` Terpilih: ${currentDraft.metadata.caption_name || 'subtitle'}` : ' Belum ada subtitle terpilih.'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <select value={currentDraft?.metadata?.caption_url || ''}
                          onChange={(e) => {
                            const found = subtitleAssets.find((a) => a.url === e.target.value);
                            setMeta({ caption_url: e.target.value || null, caption_name: found?.name || null });
                          }}
                          className="min-w-0 max-w-full flex-1 basis-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm min-[480px]:basis-56">
                          <option value="">Tanpa subtitle</option>
                          {subtitleAssets.map((a) => <option key={a.id} value={a.url}>{a.name}</option>)}
                        </select>
                        <select value={currentDraft?.metadata?.caption_language || 'id'}
                          onChange={(e) => setMeta({ caption_language: e.target.value })}
                          className="max-w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm">
                          <option value="id">Bahasa Indonesia</option>
                          <option value="en">English</option>
                        </select>
                        <label className="flex cursor-pointer items-center rounded-lg border border-border px-3 py-2 text-sm hover:border-primary/30">
                          Upload SRT
                          <input type="file" accept=".srt,.vtt" className="hidden"
                            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleSubtitleUpload(f); }} />
                        </label>
                        <Button variant="outline" size="sm" disabled={!currentDraft?.video_storage_path}
                          onClick={() => enqueueFeatureJob('subtitles', `Transkrip video draft Upload Center "${currentDraft?.title}" via AssemblyAI, hasilkan SRT untuk subtitle YouTube.`)}>
                          Buat via AssemblyAI
                        </Button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Layar Akhir &amp; Kartu</label>
                      <p className="mb-2 rounded-lg border border-border bg-muted/20 p-2 text-xs text-muted-foreground">
                        YouTube Data API tidak menyediakan pemasangan end screen/cards dari aplikasi pihak ketiga, jadi ini satu-satunya yang memang tidak bisa diaktifkan di sini. Atur di YouTube Studio setelah video terbit.
                      </p>
                      {currentDraft?.youtube_video_id && (
                        <a className="text-sm font-medium text-primary hover:underline" target="_blank" rel="noreferrer"
                          href={`https://studio.youtube.com/video/${currentDraft.youtube_video_id}/editor`}>
                          Buka editor YouTube Studio untuk end screen
                        </a>
                      )}
                    </div>
                  </div>
                </Card>
              )}

              {step === 6 && currentDraft && (
                <Card className="p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">Visibilitas &amp; Jadwal</h2>
                  <div className="space-y-4">
                    {[
                      { label: 'Publik', desc: 'Semua orang bisa menonton', value: 'public' as const },
                      { label: 'Tidak terdaftar', desc: 'Hanya yang punya tautan yang bisa menonton', value: 'unlisted' as const },
                      { label: 'Privat', desc: 'Hanya kamu yang bisa menonton', value: 'private' as const },
                    ].map((opt) => (
                      <label
                        key={opt.label}
                        className={cn(
                          'flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-4 cursor-pointer',
                          currentDraft.visibility === opt.value && 'border-primary/30'
                        )}
                      >
                        <div>
                          <p className="text-sm font-medium">{opt.label}</p>
                          <p className="text-xs text-muted-foreground">{opt.desc}</p>
                        </div>
                        <input
                          type="radio"
                          name="visibility"
                          checked={currentDraft.visibility === opt.value}
                          onChange={() => updateDraft({ visibility: opt.value })}
                          className="h-4 w-4"
                        />
                      </label>
                    ))}
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-4">
                      <div className="flex min-w-0 items-center gap-2">
                        <Calendar className="h-4 w-4 text-primary" />
                        <div>
                          <p className="text-sm font-medium">Jadwalkan tayang</p>
                          <p className="text-xs text-muted-foreground">Video diupload ke YouTube sebagai private dan tayang otomatis pada waktu ini (syarat YouTube). Draft disimpan dulu sebelum publish.</p>
                        </div>
                      </div>
                      <Switch
                        checked={currentDraft.scheduled}
                        onCheckedChange={(checked) => updateDraft({ scheduled: checked })}
                      />
                    </div>
                    {currentDraft.scheduled && (
                      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
                        <Input
                          type="date"
                          value={currentDraft.scheduled_date}
                          onChange={(e) => updateDraft({ scheduled_date: e.target.value })}
                        />
                        <Input
                          type="time"
                          value={currentDraft.scheduled_time}
                          onChange={(e) => updateDraft({ scheduled_time: e.target.value })}
                        />
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {step === 7 && currentDraft && (
                <Card className="p-6">
                  <div className="mb-6 text-center">
                    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-success/15">
                      <Check className="h-8 w-8 text-success" />
                    </div>
                    <h2 className="font-display text-xl font-semibold">Siap Publikasikan</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Periksa checklist, lalu publikasikan. Skor di bawah hasil cek lokal, bukan prediksi AI.</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: 'Kelengkapan (lokal)', value: String(aiScore), icon: Sparkles, color: 'text-primary' },
                      { label: 'Checklist SEO (lokal)', value: String(seoScore), icon: TrendingUp, color: 'text-success' },
                      { label: 'Level checklist', value: viralChance, icon: Flame, color: 'text-warning' },
                    ].map((score) => (
                      <div key={score.label} className="min-w-0 rounded-xl border border-border bg-muted/40 p-3 text-center sm:p-4">
                        <score.icon className={`mx-auto mb-1 h-5 w-5 ${score.color}`} />
                        <p className="font-display text-xl font-bold">{score.value}</p>
                        <p className="break-words text-[11px] leading-tight text-muted-foreground sm:text-xs">{score.label}</p>
                      </div>
                    ))}
                  </div>
                  {currentDraft?.original_youtube_url && !currentDraft?.video_storage_path && (
                    <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
                      <div className="flex items-start gap-3">
                        <Youtube className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-400" />
                        <div className="flex-1">
                          <p className="text-sm font-medium text-warning">File video belum ada di Storage</p>
                          <p className="mt-1 text-xs text-amber-200/70">
                            This draft came from a YouTube URL. Download the video file to Supabase Storage before publishing.
                          </p>
                          {currentDraft.download_status === 'failed' && currentDraft.download_error && (
                            <p className="mt-2 text-xs text-destructive">Kesalahan terakhir: {currentDraft.download_error}</p>
                          )}
                          <Button
                            className="mt-3 w-full"
                            variant="outline"
                            onClick={handleDownloadFromYoutube}
                            disabled={downloading}
                          >
                            {downloading ? (
                              <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Downloading from YouTube...
                              </>
                            ) : (
                              <>
                                <Download className="mr-2 h-4 w-4" />
                                Download from YouTube
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                  <Button
                    className="mt-6 w-full bg-primary text-primary-foreground hover:bg-primary/90"
                    onClick={handlePublish}
                    disabled={publishing || !currentDraft?.video_storage_path || isPublishedDraft}
                  >
                    {publishing ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Mempublikasikan…
                      </>
                    ) : (
                      <>
                        <Upload className="mr-2 h-4 w-4" />
                        {isPublishedDraft ? 'Sudah Terpublikasi' : 'Publikasikan ke YouTube'}
                      </>
                    )}
                  </Button>
                  {currentDraft.youtube_video_id && (
                    <Button className="mt-3 h-auto min-h-11 w-full whitespace-normal" variant="outline" onClick={handleApplyExtras} disabled={applying}>
                      {applying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      Terapkan Thumbnail/Playlist/Subtitle ke Video Terbit
                    </Button>
                  )}
                  {(publishDetails || currentDraft.metadata?.publish_details) && (
                    <div className="mt-4 space-y-1 rounded-xl border border-border bg-muted/40 p-4 text-left text-xs">
                      <p className="text-sm font-medium">Status extras YouTube</p>
                      {(() => {
                        const d = publishDetails || currentDraft.metadata.publish_details;
                        const rows: any[] = [];
                        if (d.thumbnail) rows.push(['Thumbnail', d.thumbnail]);
                        (d.playlists || []).forEach((r: any, i: number) => rows.push([`Playlist ${i + 1}`, r]));
                        if (d.caption) rows.push(['Subtitle', d.caption]);
                        if (rows.length === 0) return <p className="text-muted-foreground">Tidak ada extras dipilih.</p>;
                        return rows.map(([label, r]: any) => (
                          <p key={label} className={`break-words ${r.ok ? 'text-success' : 'text-destructive'}`}>
                            {r.ok ? 'Berhasil' : 'Gagal'} — {label}: {r.detail}
                          </p>
                        ));
                      })()}
                    </div>
                  )}
                  <FacebookPublishPanel draft={currentDraft} />
                  <TikTokPublishPanel draft={currentDraft} />
                  <p className="mt-4 rounded-lg border border-border bg-muted/20 p-2 text-left text-xs text-muted-foreground">
                    Instagram: belum ada jalur publish dari Upload Center ini. Video yang sama bisa dipublish ke Instagram lewat alur konten terjadwal dengan persetujuanmu.
                  </p>
                </Card>
              )}
            </motion.div>
          </AnimatePresence>

          <JobQueue feature={['frame-extract', 'subtitles', 'thumbnail-generate', 'publishing-optimize']} refreshSignal={queueRefresh}
            title="Hasil Processing Upload Center dari Muse"
            onUseResult={(job) => {
              const frames = (job.result as any)?.frames;
              if (Array.isArray(frames)) {
                setFrameCandidates(frames);
                setStep(2);
                toast({ title: 'Kandidat frame siap', description: 'Pilih satu sebagai thumbnail.' });
              }
              const opt = (job.result as any)?.optimization;
              if (opt && (opt.title || opt.description || opt.tags?.length || opt.hashtags?.length)) {
                updateDraft({
                  ...(opt.title ? { title: opt.title } : {}),
                  ...(opt.description ? { description: opt.description } : {}),
                  ...(opt.tags?.length ? { tags: opt.tags } : {}),
                  ...(opt.hashtags?.length ? { hashtags: opt.hashtags } : {}),
                });
                toast({ title: 'Usulan agen diterapkan', description: 'Judul, deskripsi, tag, dan hashtag terisi sebagai usulan; ubah sesukamu sebelum publish.' });
              }
              const thumbUrl = (job.result as any)?.thumbnail?.public_url;
              if (thumbUrl) { updateDraft({ thumbnail_url: thumbUrl }); setStep(2); }
            }} />
          {/* Navigasi langkah sticky: selalu terlihat tanpa scroll ke bawah */}
          <div className="sticky bottom-24 z-40 sm:bottom-3 rounded-2xl border border-border bg-background/95 p-2 shadow-lg backdrop-blur">
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                className="h-11 min-h-11 shrink-0"
                onClick={() => setStep(Math.max(0, step - 1))}
                disabled={step === 0}
              >
                <ChevronLeft className="mr-1 h-4 w-4" /> Kembali
              </Button>
              <div className="min-w-0 text-center">
                <p className="truncate text-sm font-medium">{STEPS[step].label}</p>
                <p className="text-xs text-muted-foreground">
                  Langkah {step + 1} dari {STEPS.length}
                  {step === 0 && !currentDraft?.video_storage_path ? ' · pilih/upload video dulu untuk lanjut' : ''}
                  {step === STEPS.length - 1 ? ' · langkah terakhir, publish keputusanmu' : ''}
                </p>
              </div>
              <Button
                className="h-11 min-h-11 shrink-0 bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => setStep(Math.min(STEPS.length - 1, step + 1))}
                disabled={step === STEPS.length - 1 || (step === 0 && !currentDraft?.video_storage_path)}
              >
                Lanjut <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* Sidebar - Checklist + Preview */}
        <div className="space-y-4">
          {/* Checklist */}
          <Card className="p-5">
            <h2 className="mb-4 font-display text-lg font-semibold">Checklist Sebelum Upload</h2>
            {currentDraft ? (
              <>
                <div className="space-y-2">
                  {checklist.map((item, i) => (
                    <div key={i} className="flex items-center gap-3 rounded-lg p-2 hover:bg-muted/30">
                      <div className={cn('flex h-5 w-5 items-center justify-center rounded-full', item.done ? 'bg-success' : 'border border-border bg-muted/40')}>
                        {item.done && <Check className="h-3 w-3 text-white" />}
                      </div>
                      <span className={cn('text-sm', item.done ? 'text-muted-foreground line-through' : 'text-foreground')}>
                        {item.item}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 rounded-xl border border-border bg-muted/40 p-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Kemajuan</span>
                    <span className="font-medium">{completedCount}/{checklist.length} items</span>
                  </div>
                  <Progress value={checklistProgress} className="mt-2 h-2" />
                </div>
              </>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">Upload video untuk memulai checklist.</p>
            )}
          </Card>

          {/* Local checklist scores (heuristic, not AI predictions) */}
          <Card className="p-5">
            <div className="mb-4 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h2 className="font-display text-lg font-semibold">Skor Checklist (heuristik lokal)</h2>
            </div>
            {currentDraft ? (
              <div className="space-y-3">
                {[
                  { label: 'Kelengkapan (lokal)', value: `${aiScore}/100`, icon: Sparkles, color: 'text-primary' },
                  { label: 'Checklist SEO (lokal)', value: `${seoScore}/100`, icon: TrendingUp, color: 'text-success' },
                  { label: 'Level checklist', value: viralChance, icon: Flame, color: 'text-warning' },
                  { label: 'Checklist', value: `${completedCount}/${checklist.length}`, icon: Check, color: 'text-muted-foreground' },
                ].map((pred) => (
                  <div key={pred.label} className="flex items-center justify-between rounded-lg border border-border bg-muted/40 p-3">
                    <div className="flex items-center gap-2">
                      <pred.icon className={`h-4 w-4 ${pred.color}`} />
                      <span className="text-sm text-muted-foreground">{pred.label}</span>
                    </div>
                    <span className="text-sm font-medium">{pred.value}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">Upload video untuk melihat skor checklist.</p>
            )}
          </Card>

          {/* Video preview */}
          {currentDraft && (
            <Card className="overflow-hidden">
              <div className="relative aspect-video">
                {currentDraft.thumbnail_url ? (
                  <RemoteImage src={currentDraft.thumbnail_url} alt="Preview" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-muted/30">
                    <Video className="h-10 w-10 text-muted-foreground/40" />
                  </div>
                )}
                <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                  <Play className="h-10 w-10 text-white" />
                </div>
              </div>
              <div className="p-4">
                <p className="text-sm font-medium">{currentDraft.title || 'Untitled'}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {currentDraft.video_name || 'Belum ada file'}
                  {currentDraft.video_size ? ` · ${formatBytes(currentDraft.video_size)}` : ''}
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus draft publishing?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{currentDraft?.title}&quot; akan dihapus dari daftar draft. File video di
              Storage tidak ikut dihapus. Draft yang sudah published tidak bisa dihapus dari sini.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteDraft}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Menghapus…' : 'Hapus Draft'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}
