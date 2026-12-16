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
import type { UploadedVideo } from '@/hooks/use-video-upload';
import { cn } from '@/lib/utils';

const STEPS = [
  { label: 'Upload', icon: Upload },
  { label: 'Processing', icon: Video },
  { label: 'Thumbnail', icon: ImageIcon },
  { label: 'Details', icon: FileText },
  { label: 'SEO', icon: TrendingUp },
  { label: 'Playlist', icon: Tag },
  { label: 'Visibility', icon: Globe },
  { label: 'Publish', icon: Check },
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
  const [selectedPlaylistIds, setSelectedPlaylistIds] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<{ id: string; title: string; item_count: number }[]>([]);
  const [libraryVideos, setLibraryVideos] = useState<{ id: string; name: string; storage_path: string; size_bytes: number | null; duration_seconds: number | null }[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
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
      .select('id, name, storage_path, size_bytes, duration_seconds')
      .not('storage_path', 'is', null)
      .order('created_at', { ascending: false })
      .limit(20)
      .then(({ data }) => setLibraryVideos((data || []) as typeof libraryVideos));
  }, [loadDrafts, loadPlaylists]);

  const isPublishedDraft = !!currentDraft && (currentDraft.status === 'published' || !!currentDraft.youtube_video_id);

  const checklist: ChecklistItem[] = currentDraft ? [
    { item: 'Video uploaded', done: !!currentDraft.video_storage_path },
    { item: 'Thumbnail selected', done: !!currentDraft.thumbnail_url },
    { item: 'Title optimized', done: currentDraft.title.length >= 20 && currentDraft.title.length <= 70 },
    { item: 'Description added', done: currentDraft.description.length >= 100 },
    { item: 'Tags added', done: currentDraft.tags.length >= 3 },
    { item: 'Hashtags added', done: currentDraft.hashtags.length >= 2 },
    { item: 'Subtitles (belum tersedia)', done: false },
    { item: 'End screen (belum tersedia)', done: false },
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

  const viralChance = currentDraft ? (seoScore > 70 ? 'High' : seoScore > 40 ? 'Medium' : 'Low') : 'Low';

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
      })
      .select('*')
      .single();
    if (insErr || !draftData) {
      toast({ title: 'Failed to create draft', description: insErr?.message, variant: 'destructive' });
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
    if (!currentDraft || isPublishedDraft) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const filePath = `${userData.user.id}/${currentDraft.id}_thumbnail_${file.name}`;
    const { error } = await supabase.storage.from('clips').upload(filePath, file, { upsert: true });
    if (error) {
      toast({ title: 'Thumbnail upload failed', description: error.message, variant: 'destructive' });
      return;
    }
    const { data: urlData } = supabase.storage.from('clips').getPublicUrl(filePath);
    updateDraft({ thumbnail_url: urlData.publicUrl });
    toast({ title: 'Thumbnail uploaded' });
  };

  const updateDraft = (updates: Partial<UploadDraft>) => {
    if (!currentDraft || isPublishedDraft) return;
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
      toast({ title: 'Draft sudah published', description: 'Draft yang sudah tayang di YouTube tidak bisa disimpan/dipublish ulang dari sini.', variant: 'destructive' });
      return false;
    }
    const scheduledAt = currentDraft.scheduled && currentDraft.scheduled_date
      ? new Date(`${currentDraft.scheduled_date}T${currentDraft.scheduled_time}:00`).toISOString()
      : null;
    if (currentDraft.scheduled && !scheduledAt) {
      toast({ title: 'Schedule incomplete', description: 'Pick a date and time, or turn scheduling off.', variant: 'destructive' });
      return false;
    }
    if (scheduledAt && new Date(scheduledAt).getTime() <= Date.now()) {
      toast({ title: 'Schedule must be in the future', description: 'YouTube publishAt must be a future time.', variant: 'destructive' });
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
        status: 'ready',
      })
      .eq('id', currentDraft.id);
    if (error) {
      toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
      return false;
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!currentDraft) return;
    setSaving(true);
    const ok = await persistDraft();
    setSaving(false);
    if (ok) toast({ title: 'Draft saved' });
  };

  const handleDownloadFromYoutube = async () => {
    if (!currentDraft) return;
    setDownloading(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error('Not authenticated');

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
        title: result.cached ? 'Video already stored' : 'Download complete',
        description: result.cached
          ? 'Video file was already in Supabase Storage.'
          : `Downloaded and uploaded to Storage (${(result.file_size / (1024 * 1024)).toFixed(1)} MB)`,
      });

      await loadDrafts();
    } catch (err) {
      toast({
        title: 'Download failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setDownloading(false);
    }
  };

  const handlePublish = async () => {
    if (!currentDraft) return;
    if (isPublishedDraft) {
      toast({ title: 'Sudah published', description: 'Draft ini sudah tayang di YouTube dan tidak bisa dipublish ulang.', variant: 'destructive' });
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
        title: 'Cannot publish',
        description: 'video_url contains a YouTube watch URL, not a video file. Click "Download from YouTube" first to download the video to Storage.',
        variant: 'destructive',
      });
      return;
    }

    if (!currentDraft.video_storage_path) {
      toast({
        title: 'Cannot publish',
        description: currentDraft.original_youtube_url
          ? 'Video file belum diupload ke Supabase Storage. Click "Download from YouTube" first to download the video.'
          : 'Video file belum diupload ke Supabase Storage. Upload a video file first.',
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
      if (!accessToken) throw new Error('Not authenticated');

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
        title: currentDraft.scheduled ? 'Uploaded to YouTube (scheduled)' : 'Published to YouTube',
        description: currentDraft.scheduled
          ? `Private until ${currentDraft.scheduled_date} ${currentDraft.scheduled_time}, then public automatically.${result.videoId ? ` Video ID: ${result.videoId}` : ''}`
          : result.videoId
            ? `Video ID: ${result.videoId}`
            : 'Your video has been published.',
      });

      await loadDrafts();
    } catch (err) {
      toast({
        title: 'Publish failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setPublishing(false);
    }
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
        <PageHeader title="Upload Center" description="Upload, optimize, and publish your video to YouTube." />
        <LoadingState message="Loading your drafts…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <PageHeader title="Upload Center" description="Upload, optimize, and publish your video to YouTube." />
        <ErrorState message={error} onRetry={loadDrafts} />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Upload Center"
        description="Upload, optimize, and publish your video to YouTube."
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleSaveDraft} disabled={!currentDraft || saving || isPublishedDraft}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save Draft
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
                <p className="max-w-32 truncate text-xs font-medium">{draft.title || 'Untitled'}</p>
                <p className="text-[10px] text-muted-foreground">{draft.status}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Step indicator */}
      <Card className="glass p-5">
        <div className="flex items-center justify-between overflow-x-auto scrollbar-thin">
          {STEPS.map((s, i) => (
            <div key={s.label} className="flex items-center">
              <div
                className={cn(
                  'flex flex-col items-center gap-2',
                  i === step ? 'text-primary' : i < step ? 'text-success' : 'text-muted-foreground'
                )}
              >
                <div
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-xl transition-colors',
                    i === step ? 'bg-primary/20 neon-glow' : i < step ? 'bg-success/15' : 'glass'
                  )}
                >
                  {i < step ? <Check className="h-5 w-5" /> : <s.icon className="h-5 w-5" />}
                </div>
                <span className="text-xs font-medium whitespace-nowrap">{s.label}</span>
              </div>
              {i < STEPS.length - 1 && (
                <div className={cn('mx-2 h-px w-8 md:w-16', i < step ? 'bg-success' : 'bg-border')} />
              )}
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
                    <Card className="glass p-6">
                      <h2 className="mb-1 font-display text-lg font-semibold">Atau pakai video dari Library</h2>
                      <p className="mb-4 text-sm text-muted-foreground">
                        Video yang sudah kamu upload/unduh di fitur lain, tanpa upload ulang.
                      </p>
                      <div className="space-y-2">
                        {libraryVideos.map((v) => (
                          <div key={v.id} className="flex items-center gap-3 rounded-lg glass p-3">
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
                                publicUrl: '',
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
                <Card className="glass p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold">Video Stored</h2>
                    <Badge variant="secondary" className="bg-success/15 text-success">
                      {currentDraft?.video_storage_path ? 'In Storage' : 'No file yet'}
                    </Badge>
                  </div>
                  <div className="relative aspect-video overflow-hidden rounded-xl glass">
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
                      {currentDraft?.video_storage_path ? '✓ Video file uploaded to Supabase Storage' : '○ No video file in Storage yet'}
                    </p>
                    <p>○ Frame extraction — belum tersedia</p>
                    <p>○ AI captions — belum tersedia (minta Muse via antrean AI Studio bila perlu)</p>
                    <p>○ Thumbnail suggestions — belum tersedia, upload thumbnail manual di langkah berikutnya</p>
                  </div>
                </Card>
              )}

              {step === 2 && (
                <Card className="glass p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">Select Thumbnail</h2>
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
                    <Button variant="outline" size="sm" disabled>
                      <Sparkles className="mr-2 h-4 w-4 text-primary" />
                      Generate AI Thumbnail (belum tersedia)
                    </Button>
                    <span className="text-xs text-muted-foreground">Upload thumbnail manual di atas.</span>
                  </div>
                </Card>
              )}

              {step === 3 && currentDraft && (
                <Card className="glass p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">Video Details</h2>
                  <div className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Title</label>
                      <Input
                        value={currentDraft.title}
                        onChange={(e) => updateDraft({ title: e.target.value })}
                        placeholder="Enter your video title"
                      />
                      <p className="mt-1 text-xs text-muted-foreground">{currentDraft.title.length}/100 characters</p>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Description</label>
                      <Textarea
                        rows={6}
                        value={currentDraft.description}
                        onChange={(e) => updateDraft({ description: e.target.value })}
                        placeholder="Add your video description..."
                      />
                      <p className="mt-1 text-xs text-muted-foreground">{currentDraft.description.length} characters</p>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="mb-1.5 block text-sm text-muted-foreground">Category</label>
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
                        <label className="mb-1.5 block text-sm text-muted-foreground">Language</label>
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
                  </div>
                </Card>
              )}

              {step === 4 && currentDraft && (
                <Card className="glass p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">SEO Optimization</h2>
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
                        placeholder="Add tag and press Enter…"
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
                        placeholder="Add hashtag and press Enter…"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddHashtag((e.target as HTMLInputElement).value);
                            (e.target as HTMLInputElement).value = '';
                          }
                        }}
                      />
                    </div>
                    <div className="rounded-xl glass p-4">
                      <div className="mb-2 flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-primary" />
                        <span className="text-sm font-medium">AI SEO Score</span>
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
                <Card className="glass p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">Playlist &amp; End Screen</h2>
                  <div className="space-y-4">
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">Add to Playlist</label>
                      <p className="mb-2 rounded-lg border border-border bg-muted/20 p-2 text-xs text-muted-foreground">
                        Belum tersedia: pilihan playlist belum dikirim ke YouTube saat publish, jadi dinonaktifkan agar tidak menyesatkan.
                      </p>
                      {playlists.length === 0 ? (
                        <p className="rounded-lg glass p-3 text-xs text-muted-foreground">
                          No playlists found. Sync your YouTube channel to load playlists.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {playlists.map((p) => (
                            <label key={p.id} className="flex items-center gap-3 rounded-lg glass p-3 cursor-pointer hover:border-primary/30">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-border"
                                checked={selectedPlaylistIds.includes(p.id)}
                                disabled
                                onChange={(e) => {
                                  if (e.target.checked) setSelectedPlaylistIds((prev) => [...prev, p.id]);
                                  else setSelectedPlaylistIds((prev) => prev.filter((id) => id !== p.id));
                                }}
                              />
                              <span className="text-sm">{p.title}</span>
                              <Badge variant="outline" className="ml-auto text-xs">{p.item_count} videos</Badge>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm text-muted-foreground">End Screen</label>
                      <p className="mb-2 rounded-lg border border-border bg-muted/20 p-2 text-xs text-muted-foreground">
                        Belum tersedia: end screen belum bisa dipasang dari CreatorOS (atur di YouTube Studio setelah upload).
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        {['Subscribe Button', 'Best For Viewer', 'Last Video', 'Playlist'].map((es) => (
                          <button key={es} disabled className="rounded-lg glass p-3 text-sm opacity-50">{es}</button>
                        ))}
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              {step === 6 && currentDraft && (
                <Card className="glass p-6">
                  <h2 className="mb-4 font-display text-lg font-semibold">Visibility &amp; Schedule</h2>
                  <div className="space-y-4">
                    {[
                      { label: 'Public', desc: 'Everyone can see your video', value: 'public' as const },
                      { label: 'Unlisted', desc: 'Only people with the link can see', value: 'unlisted' as const },
                      { label: 'Private', desc: 'Only you can see this video', value: 'private' as const },
                    ].map((opt) => (
                      <label
                        key={opt.label}
                        className={cn(
                          'flex items-center justify-between rounded-lg glass p-4 cursor-pointer',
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
                    <div className="flex items-center justify-between rounded-lg glass p-4">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-primary" />
                        <div>
                          <p className="text-sm font-medium">Schedule for later</p>
                          <p className="text-xs text-muted-foreground">Video diupload ke YouTube sebagai private dan tayang otomatis pada waktu ini (syarat YouTube). Draft disimpan dulu sebelum publish.</p>
                        </div>
                      </div>
                      <Switch
                        checked={currentDraft.scheduled}
                        onCheckedChange={(checked) => updateDraft({ scheduled: checked })}
                      />
                    </div>
                    {currentDraft.scheduled && (
                      <div className="grid grid-cols-2 gap-3">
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
                <Card className="glass p-6">
                  <div className="mb-6 text-center">
                    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-success/15">
                      <Check className="h-8 w-8 text-success" />
                    </div>
                    <h2 className="font-display text-xl font-semibold">Ready to Publish!</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Review the checklist, then publish. Scores below are a local heuristic, not AI predictions.</p>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { label: 'Completeness (local)', value: String(aiScore), icon: Sparkles, color: 'text-primary' },
                      { label: 'SEO Checklist (local)', value: String(seoScore), icon: TrendingUp, color: 'text-success' },
                      { label: 'Checklist Level', value: viralChance, icon: Flame, color: 'text-warning' },
                    ].map((score) => (
                      <div key={score.label} className="rounded-xl glass p-4 text-center">
                        <score.icon className={`mx-auto mb-1 h-5 w-5 ${score.color}`} />
                        <p className="font-display text-xl font-bold">{score.value}</p>
                        <p className="text-xs text-muted-foreground">{score.label}</p>
                      </div>
                    ))}
                  </div>
                  {currentDraft?.original_youtube_url && !currentDraft?.video_storage_path && (
                    <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
                      <div className="flex items-start gap-3">
                        <Youtube className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-400" />
                        <div className="flex-1">
                          <p className="text-sm font-medium text-amber-200">Video file not in Storage yet</p>
                          <p className="mt-1 text-xs text-amber-200/70">
                            This draft came from a YouTube URL. Download the video file to Supabase Storage before publishing.
                          </p>
                          {currentDraft.download_status === 'failed' && currentDraft.download_error && (
                            <p className="mt-2 text-xs text-red-400">Last error: {currentDraft.download_error}</p>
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
                    className="mt-6 w-full bg-gradient-to-r from-primary to-accent text-white"
                    onClick={handlePublish}
                    disabled={publishing || !currentDraft?.video_storage_path || isPublishedDraft}
                  >
                    {publishing ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Publishing...
                      </>
                    ) : (
                      <>
                        <Upload className="mr-2 h-4 w-4" />
                        {isPublishedDraft ? 'Sudah Published' : 'Publish to YouTube'}
                      </>
                    )}
                  </Button>
                </Card>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Navigation */}
          <div className="flex items-center justify-between">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStep(Math.max(0, step - 1))}
              disabled={step === 0}
            >
              <ChevronLeft className="mr-1 h-4 w-4" /> Back
            </Button>
            <span className="text-sm text-muted-foreground">Step {step + 1} of {STEPS.length}</span>
            <Button
              size="sm"
              className="bg-gradient-to-r from-primary to-accent text-white"
              onClick={() => setStep(Math.min(STEPS.length - 1, step + 1))}
              disabled={step === STEPS.length - 1}
            >
              Next <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Sidebar - Checklist + Preview */}
        <div className="space-y-4">
          {/* Checklist */}
          <Card className="glass p-5">
            <h2 className="mb-4 font-display text-lg font-semibold">Pre-Upload Checklist</h2>
            {currentDraft ? (
              <>
                <div className="space-y-2">
                  {checklist.map((item, i) => (
                    <div key={i} className="flex items-center gap-3 rounded-lg p-2 hover:bg-muted/30">
                      <div className={cn('flex h-5 w-5 items-center justify-center rounded-full', item.done ? 'bg-success' : 'glass')}>
                        {item.done && <Check className="h-3 w-3 text-white" />}
                      </div>
                      <span className={cn('text-sm', item.done ? 'text-muted-foreground line-through' : 'text-foreground')}>
                        {item.item}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 rounded-xl glass p-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Progress</span>
                    <span className="font-medium">{completedCount}/{checklist.length} items</span>
                  </div>
                  <Progress value={checklistProgress} className="mt-2 h-2" />
                </div>
              </>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">Upload a video to start the checklist.</p>
            )}
          </Card>

          {/* Local checklist scores (heuristic, not AI predictions) */}
          <Card className="glass p-5">
            <div className="mb-4 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h2 className="font-display text-lg font-semibold">Checklist Scores (local heuristic)</h2>
            </div>
            {currentDraft ? (
              <div className="space-y-3">
                {[
                  { label: 'Completeness (local)', value: `${aiScore}/100`, icon: Sparkles, color: 'text-primary' },
                  { label: 'SEO Checklist (local)', value: `${seoScore}/100`, icon: TrendingUp, color: 'text-success' },
                  { label: 'Checklist Level', value: viralChance, icon: Flame, color: 'text-warning' },
                  { label: 'Checklist', value: `${completedCount}/${checklist.length}`, icon: Check, color: 'text-info' },
                ].map((pred) => (
                  <div key={pred.label} className="flex items-center justify-between rounded-lg glass p-3">
                    <div className="flex items-center gap-2">
                      <pred.icon className={`h-4 w-4 ${pred.color}`} />
                      <span className="text-sm text-muted-foreground">{pred.label}</span>
                    </div>
                    <span className="text-sm font-medium">{pred.value}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">Upload a video to see checklist scores.</p>
            )}
          </Card>

          {/* Video preview */}
          {currentDraft && (
            <Card className="glass overflow-hidden">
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
                  {currentDraft.video_name || 'No file'}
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
