'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  Eye,
  Video,
  Type,
  FileText,
  Tags,
  Hash,
  Clock,
  RefreshCw,
  Loader2,
  Trophy,
} from 'lucide-react';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  StatCard,
  formatNumber,
} from '@/components/dashboard/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getSyncedVideos, type SyncedVideo } from '@/lib/youtube';

// SEO Analytics dari data sync yang benar-benar ada (youtube_videos):
// agregat judul/deskripsi/tag/video. Ini checklist kelengkapan metadata,
// BUKAN ranking keyword/posisi pencarian — data search terms & posisi
// belum disync ke CreatorOS, jadi bagian itu dilabeli menunggu, tidak
// dikarang. (Sebelumnya halaman ini membaca seo_analytics_cache yang
// tidak pernah ditulis proses apa pun, jadi selalu kosong.)

const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'dengan', 'tidak',
  'ada', 'akan', 'juga', 'atau', 'saya', 'kamu', 'dia', 'the', 'a', 'an',
  'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'are', 'you',
  'your', 'how', 'what', 'part', 'episode', 'eps', 'video',
]);

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

export default function SEOAnalyticsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [videos, setVideos] = useState<SyncedVideo[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Semua video tersync yang tersedia (batas aman 500 baris).
      setVideos(await getSyncedVideos(500));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat video tersync');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const summary = useMemo(() => {
    const total = videos.length;
    const totalViews = videos.reduce((s, v) => s + (v.view_count || 0), 0);
    const avgTitleLength = total
      ? Math.round(videos.reduce((s, v) => s + (v.title || '').length, 0) / total)
      : 0;
    const titlesInRange = videos.filter((v) => {
      const len = (v.title || '').length;
      return len >= 20 && len <= 70;
    }).length;
    const descriptionsLong = videos.filter((v) => (v.description || '').length >= 100).length;
    const withHashtags = videos.filter((v) => /#\w+/.test(v.description || '')).length;
    const withChapters = videos.filter((v) =>
      /(^|\n)\s*\d{1,2}:\d{2}(:\d{2})?\s+\S/.test(v.description || ''),
    ).length;
    const avgTags = total
      ? videos.reduce((s, v) => s + (v.tags?.length || 0), 0) / total
      : 0;
    const withoutTags = videos.filter((v) => !(v.tags?.length)).length;
    const lastSyncedAt = videos.reduce<string | null>(
      (latest, v) => (v.synced_at && (!latest || v.synced_at > latest) ? v.synced_at : latest),
      null,
    );

    // Tag tersering + total views video yang memakainya (korelasi deskriptif
    // saja, bukan bukti tag menyebabkan views).
    const tagMap = new Map<string, { count: number; views: number }>();
    for (const v of videos) {
      for (const tag of v.tags || []) {
        const key = tag.trim().toLowerCase();
        if (!key) continue;
        const entry = tagMap.get(key) || { count: 0, views: 0 };
        entry.count += 1;
        entry.views += v.view_count || 0;
        tagMap.set(key, entry);
      }
    }
    const topTags = Array.from(tagMap.entries())
      .map(([tag, stats]) => ({ tag, ...stats }))
      .sort((a, b) => b.count - a.count || b.views - a.views)
      .slice(0, 15);

    // Kata judul tersering (di luar stopword).
    const wordMap = new Map<string, number>();
    for (const v of videos) {
      const words = new Set(
        (v.title || '')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}\s]/gu, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
      );
      words.forEach((w) => wordMap.set(w, (wordMap.get(w) || 0) + 1));
    }
    const topTitleWords = Array.from(wordMap.entries())
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    const topVideos = [...videos]
      .sort((a, b) => (b.view_count || 0) - (a.view_count || 0))
      .slice(0, 10);

    return {
      total,
      totalViews,
      avgTitleLength,
      titlesInRange,
      descriptionsLong,
      withHashtags,
      withChapters,
      avgTags,
      withoutTags,
      lastSyncedAt,
      topTags,
      topTitleWords,
      topVideos,
    };
  }, [videos]);

  const checklist = [
    {
      label: 'Judul 20-70 karakter',
      value: pct(summary.titlesInRange, summary.total),
      detail: `${summary.titlesInRange}/${summary.total} video · rata-rata ${summary.avgTitleLength} karakter`,
      icon: Type,
    },
    {
      label: 'Deskripsi ≥100 karakter',
      value: pct(summary.descriptionsLong, summary.total),
      detail: `${summary.descriptionsLong}/${summary.total} video`,
      icon: FileText,
    },
    {
      label: 'Punya hashtag di deskripsi',
      value: pct(summary.withHashtags, summary.total),
      detail: `${summary.withHashtags}/${summary.total} video`,
      icon: Hash,
    },
    {
      label: 'Punya chapter/timestamp di deskripsi',
      value: pct(summary.withChapters, summary.total),
      detail: `${summary.withChapters}/${summary.total} video`,
      icon: Clock,
    },
    {
      label: 'Punya tags',
      value: pct(summary.total - summary.withoutTags, summary.total),
      detail: `${summary.total - summary.withoutTags}/${summary.total} video · rata-rata ${summary.avgTags.toFixed(1)} tag/video`,
      icon: Tags,
    },
  ];

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Analitik SEO"
        description="Ringkasan nyata dari video tersync (youtube_videos): kelengkapan judul/deskripsi/tag dan tag serta kata judul tersering. Ranking keyword & posisi pencarian belum tersedia di CreatorOS (menunggu data search terms disync) — tidak dikarang di sini."
        actions={
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`mr-2 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat ulang
          </Button>
        }
      />

      {loading ? (
        <Card className="bg-card border border-border shadow-xs p-8">
          <div className="flex items-center justify-center gap-3 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            Memuat video tersync…
          </div>
        </Card>
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : videos.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="Belum ada video tersync"
          description="Hubungkan dan sinkronkan channel YouTube dulu (Otomasi > Integrasi), lalu ringkasan SEO dari judul/tag/video akan tampil di sini."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Video tersync dianalisis"
              value={formatNumber(summary.total)}
              icon={Video}
              color="text-primary"
              bg="bg-primary/10"
              change={summary.lastSyncedAt
                ? `sync terakhir ${new Date(summary.lastSyncedAt).toLocaleString('id-ID')}`
                : undefined}
            />
            <StatCard
              label="Total views video tersync"
              value={formatNumber(summary.totalViews)}
              icon={Eye}
              color="text-info"
              bg="bg-info/10"
              delay={0.05}
            />
            <StatCard
              label="Rata-rata panjang judul"
              value={`${summary.avgTitleLength} karakter`}
              icon={Type}
              color="text-primary"
              bg="bg-primary/10"
              delay={0.1}
            />
            <StatCard
              label="Rata-rata tags per video"
              value={summary.avgTags.toFixed(1)}
              icon={Tags}
              color="text-success"
              bg="bg-success/10"
              change={`${summary.withoutTags} video tanpa tags`}
              delay={0.15}
            />
          </div>

          {/* Checklist kelengkapan metadata (lokal, bukan skor ranking) */}
          <Card className="bg-card border border-border shadow-xs p-5">
            <h3 className="mb-1 font-display text-lg font-semibold">
              Kelengkapan Metadata SEO (checklist lokal)
            </h3>
            <p className="mb-4 text-xs text-muted-foreground">
              Persen video tersync yang memenuhi tiap item. Ini bukan skor ranking YouTube.
            </p>
            <div className="space-y-4">
              {checklist.map((item, i) => (
                <motion.div
                  key={item.label}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.05 }}
                >
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      <item.icon className="h-4 w-4 text-muted-foreground" />
                      {item.label}
                    </span>
                    <span className="text-muted-foreground">
                      {item.value}% · {item.detail}
                    </span>
                  </div>
                  <Progress value={item.value} className="h-2" />
                </motion.div>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Tag tersering */}
            <Card className="bg-card border border-border shadow-xs p-5">
              <h3 className="mb-1 font-display text-lg font-semibold">Tag Tersering</h3>
              <p className="mb-3 text-xs text-muted-foreground">
                Views = total views video yang memakai tag itu (deskriptif, bukan bukti sebab-akibat).
              </p>
              {summary.topTags.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada tags di video tersync. Tambahkan lewat SEO Studio &gt; Tags lalu pakai di draft publishing.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {summary.topTags.map((t) => (
                    <Badge key={t.tag} variant="secondary" className="gap-1.5 py-1">
                      {t.tag}
                      <span className="text-xs text-muted-foreground">
                        {t.count}× · {formatNumber(t.views)} views
                      </span>
                    </Badge>
                  ))}
                </div>
              )}
            </Card>

            {/* Kata judul tersering */}
            <Card className="bg-card border border-border shadow-xs p-5">
              <h3 className="mb-1 font-display text-lg font-semibold">Kata Judul Tersering</h3>
              <p className="mb-3 text-xs text-muted-foreground">
                Jumlah video tersync yang judulnya memuat kata itu (stopword dibuang).
              </p>
              {summary.topTitleWords.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada kata judul yang bisa dihitung.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {summary.topTitleWords.map((w) => (
                    <Badge key={w.word} variant="outline" className="gap-1.5 py-1">
                      {w.word}
                      <span className="text-xs text-muted-foreground">{w.count} video</span>
                    </Badge>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Video teratas */}
          <Card className="bg-card border border-border shadow-xs p-5">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Trophy className="h-5 w-5 text-warning" />
              <h3 className="font-display text-lg font-semibold">
                Video Teratas dari yang Tersync
              </h3>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[45%] min-w-[220px]">Video</TableHead>
                    <TableHead>Penayangan</TableHead>
                    <TableHead>Panjang judul</TableHead>
                    <TableHead>Tag</TableHead>
                    <TableHead>Deskripsi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.topVideos.map((v) => (
                    <TableRow key={v.video_id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          {v.thumbnail_url ? (
                            <RemoteImage
                              src={v.thumbnail_url}
                              alt={v.title}
                              className="h-10 w-16 shrink-0 rounded object-cover"
                            />
                          ) : (
                            <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded bg-muted/40">
                              <Video className="h-4 w-4 text-muted-foreground" />
                            </div>
                          )}
                          <span className="line-clamp-2 text-sm font-medium">{v.title}</span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-sm">{formatNumber(v.view_count)}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {(v.title || '').length} karakter
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {v.tags?.length || 0}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {(v.description || '').length} karakter
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>

          <p className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
            Menunggu data: ranking keyword, posisi pencarian, dan impressions per keyword belum
            disync ke CreatorOS, jadi tidak ditampilkan. Yang tampil di atas seluruhnya dihitung
            dari {summary.total} video tersync.
          </p>
        </>
      )}
    </div>
  );
}
