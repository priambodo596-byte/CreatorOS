'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from 'react';
import {
  Download,
  Youtube,
  Loader2,
  ShieldCheck,
  CheckCircle2,
  HardDriveDownload,
  Link2,
} from 'lucide-react';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  parseDuration,
  formatBytes,
} from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import {
  getConnection,
  getSyncedVideos,
  type SyncedVideo,
  type YouTubeConnection,
} from '@/lib/youtube';
import { enqueueAIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { supabase } from '@/lib/supabase-client';

const RIGHTS_STATEMENT =
  'Video ini milik saya / saya punya hak mengunduh dan menyimpannya.';

const YOUTUBE_URL_RE =
  /(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;

interface SavedImport {
  video_id: string | null;
  storage_path: string | null;
  size_bytes: number | null;
}

export default function DownloadSaveVideoPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<YouTubeConnection | null>(null);
  const [videos, setVideos] = useState<SyncedVideo[]>([]);
  const [saved, setSaved] = useState<Map<string, SavedImport>>(new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [rightsChecked, setRightsChecked] = useState(false);
  const [submittingUrl, setSubmittingUrl] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [conn, synced] = await Promise.all([
        getConnection().catch(() => null),
        getSyncedVideos(50).catch(() => [] as SyncedVideo[]),
      ]);
      setConnection(conn);
      setVideos(synced);
      const { data: imports } = await supabase
        .from('video_imports')
        .select('video_id, storage_path, size_bytes')
        .eq('source', 'youtube')
        .not('storage_path', 'is', null);
      const map = new Map<string, SavedImport>();
      for (const row of (imports ?? []) as SavedImport[]) {
        if (row.video_id) map.set(row.video_id, row);
      }
      setSaved(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data YouTube.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const enqueueDownload = async (input: {
    videoId: string;
    title?: string;
    rightsConfirmed: boolean;
    fromOwnChannel: boolean;
  }) => {
    const youtubeUrl = `https://www.youtube.com/watch?v=${input.videoId}`;
    await enqueueAIStudioJob({
      kind: 'chat',
      prompt:
        `Unduh & simpan video YouTube ${youtubeUrl}` +
        (input.title ? ` ("${input.title}")` : '') +
        ' ke library CreatorOS (MP4 maks 1080p, bucket videos, daftar ke ' +
        'video_imports + assets). ' +
        (input.fromOwnChannel
          ? 'Video ini dari channel terhubung saya sendiri; verifikasi channel-nya cocok sebelum mengunduh.'
          : `Pernyataan hak saya: "${RIGHTS_STATEMENT}"`) +
        ' Bila bukan video milik channel terhubung dan tidak ada pernyataan ' +
        'hak, tolak jujur. Jangan unduh video berhak cipta pihak ketiga.',
      params: {
        feature: 'youtube-download-own',
        video_id: input.videoId,
        youtube_url: youtubeUrl,
        title: input.title ?? null,
        rights_confirmed: input.rightsConfirmed,
        rights_statement: input.rightsConfirmed ? RIGHTS_STATEMENT : null,
        from_own_channel: input.fromOwnChannel,
      },
    });
  };

  const handleDownloadOwn = async (video: SyncedVideo) => {
    setBusyId(video.video_id);
    try {
      await enqueueDownload({
        videoId: video.video_id,
        title: video.title,
        rightsConfirmed: false,
        fromOwnChannel: true,
      });
      toast({
        title: 'Permintaan unduh terkirim',
        description:
          'Muse mengunduh dan menyimpannya ke library; statusnya tampil di panel hasil di bawah.',
      });
    } catch (err) {
      toast({
        title: 'Gagal mengirim permintaan',
        description: err instanceof Error ? err.message : 'Coba lagi.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitUrl = async () => {
    const match = url.trim().match(YOUTUBE_URL_RE);
    if (!match) {
      toast({
        title: 'URL tidak dikenali',
        description:
          'Tempel URL YouTube seperti https://www.youtube.com/watch?v=... atau https://youtu.be/...',
        variant: 'destructive',
      });
      return;
    }
    if (!rightsChecked) {
      toast({
        title: 'Pernyataan hak wajib dicentang',
        description:
          'Hanya video milikmu sendiri atau yang kamu punya haknya yang bisa diunduh dan disimpan.',
        variant: 'destructive',
      });
      return;
    }
    setSubmittingUrl(true);
    try {
      await enqueueDownload({
        videoId: match[1],
        rightsConfirmed: true,
        fromOwnChannel: false,
      });
      setUrl('');
      setRightsChecked(false);
      toast({
        title: 'Permintaan unduh terkirim',
        description:
          'Pernyataan hakmu tercatat di permintaan; hasilnya tampil di panel di bawah.',
      });
    } catch (err) {
      toast({
        title: 'Gagal mengirim permintaan',
        description: err instanceof Error ? err.message : 'Coba lagi.',
        variant: 'destructive',
      });
    } finally {
      setSubmittingUrl(false);
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Unduh & Simpan Video"
        description="Unduh video YouTube milikmu sendiri dan simpan ke library CreatorOS, siap dipakai AI Clipper, Analyzer, Hook, Scene Editor, dan Subtitles."
      />

      <Card className="bg-card border border-border shadow-xs flex items-start gap-3 p-4">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 text-sm leading-relaxed">
          <p className="font-medium">Batas hak cipta yang diterapkan</p>
          <p className="text-muted-foreground">
            Hanya dua jalur yang diunduh: video dari channel YouTube
            terhubungmu
            {connection?.channel_title ? ` (${connection.channel_title})` : ''},
            atau video yang kamu nyatakan milikmu/berlisensi lewat checkbox
            pernyataan hak (tercatat di permintaan). Video berhak cipta pihak
            ketiga tidak diunduh untuk disimpan, di-upload ulang, atau diklip.
            Video private/terbatas gagal jujur, tanpa jalan pintas melewati
            proteksi YouTube. Hasil disimpan sebagai MP4 maks 1080p di library
            pribadimu.
          </p>
        </div>
      </Card>

      <Card className="bg-card border border-border shadow-xs space-y-4 p-5">
        <div className="flex items-center gap-2">
          <Link2 className="h-5 w-5 text-primary" />
          <h2 className="font-display text-lg font-semibold">
            Tempel URL video milikmu
          </h2>
        </div>
        <Input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=..."
          aria-label="URL video YouTube milikmu"
        />
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <Checkbox
            checked={rightsChecked}
            onCheckedChange={(v) => setRightsChecked(v === true)}
            aria-label="Pernyataan hak video"
          />
          <span>{RIGHTS_STATEMENT}</span>
        </label>
        <Button
          className="h-auto min-h-10 w-full whitespace-normal sm:w-auto"
          onClick={() => void handleSubmitUrl()}
          disabled={submittingUrl || !url.trim() || !rightsChecked}
        >
          {submittingUrl ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <HardDriveDownload className="mr-2 h-4 w-4" />
          )}
          Unduh &amp; Simpan ke Library
        </Button>
      </Card>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Youtube className="h-5 w-5 text-primary" />
          <h2 className="min-w-0 break-words font-display text-lg font-semibold">
            Video dari channel terhubungmu
            {connection?.channel_title ? ` — ${connection.channel_title}` : ''}
          </h2>
        </div>

        {loading ? (
          <LoadingState message="Memuat video channel terhubung..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : videos.length === 0 ? (
          <EmptyState
            icon={Youtube}
            title="Belum ada video tersinkron"
            description="Hubungkan YouTube di Integrations lalu Sync, atau pakai form URL di atas dengan pernyataan hak."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((video) => {
              const already = saved.get(video.video_id);
              const isPrivate = video.privacy_status === 'private';
              return (
                <Card key={video.video_id} className="bg-card border border-border shadow-xs overflow-hidden">
                  {video.thumbnail_url && (
                    <RemoteImage
                      src={video.thumbnail_url}
                      alt={video.title}
                      className="aspect-video w-full object-cover"
                    />
                  )}
                  <div className="space-y-2 p-4">
                    <p className="line-clamp-2 text-sm font-medium">
                      {video.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{parseDuration(video.duration)}</span>
                      <Badge variant="secondary">{video.privacy_status}</Badge>
                      {already && (
                        <Badge variant="default" className="gap-1">
                          <CheckCircle2 className="h-3 w-3" />
                          Sudah di library
                          {already.size_bytes
                            ? ` · ${formatBytes(already.size_bytes)}`
                            : ''}
                        </Badge>
                      )}
                    </div>
                    <Button
                      size="sm"
                      className="h-auto min-h-10 w-full whitespace-normal"
                      disabled={busyId === video.video_id || isPrivate}
                      onClick={() => void handleDownloadOwn(video)}
                    >
                      {busyId === video.video_id ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Download className="mr-2 h-4 w-4" />
                      )}
                      {isPrivate
                        ? 'Private — tidak bisa diunduh'
                        : already
                          ? 'Unduh & Simpan Ulang'
                          : 'Unduh & Simpan'}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <JobQueue
        feature="youtube-download-own"
        title="Hasil Unduh & Simpan dari Muse"
      />
    </div>
  );
}
