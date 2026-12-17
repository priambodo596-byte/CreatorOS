'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowLeft, Video, Edit, Copy, Archive, Trash2, Gauge, ImageIcon, Send,
  Calendar, User, Tag, Clock, Loader2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { LoadingState } from '@/components/dashboard/shared';
import {
  getContentById, getContentActivities, deleteContent, duplicateContent, archiveContent,
  sendContentToPublishing,
  type ContentItem, type ContentActivity,
} from '@/lib/content';

const STATUS_COLORS: Record<string, string> = {
  draft: 'bg-warning/15 text-warning',
  scheduled: 'bg-info/15 text-info',
  published: 'bg-success/15 text-success',
  archived: 'bg-muted text-muted-foreground',
};

function ContentDetail() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  // Rute statis detail?id=<uuid>: deploy CreatorOS berupa zip statis di
  // Netlify, jadi rute dinamis [id] tidak punya HTML hasil prerender dan
  // URL langsung/refresh selalu 404. URL lama /dashboard/content/<uuid>
  // dialihkan ke sini lewat public/_redirects.
  const id = searchParams?.get('id') || '';

  const [item, setItem] = useState<ContentItem | null>(null);
  const [activities, setActivities] = useState<ContentActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [contentRes, activitiesRes] = await Promise.all([
        getContentById(id),
        getContentActivities(id),
      ]);
      setItem(contentRes);
      setActivities(activitiesRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load content');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { if (id) load(); else setLoading(false); }, [id, load]);

  async function handleSendToPublishing() {
    if (!item || sending) return;
    setSending(true);
    try {
      const { draftId, reused } = await sendContentToPublishing(item);
      toast({
        title: reused ? 'Draft publishing sudah ada' : 'Dikirim ke Publishing',
        description: 'Title/description/tags tersalin. Upload file video di Publishing untuk melanjutkan.',
      });
      router.push(`/dashboard/publishing?draft=${draftId}`);
    } catch (err) {
      toast({
        title: 'Gagal mengirim ke Publishing',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      });
      setSending(false);
    }
  }

  async function handleDuplicate() {
    if (!item) return;
    try {
      const copy = await duplicateContent(item.id);
      toast({ title: 'Konten diduplikat' });
      router.push(`/dashboard/content/detail?id=${copy.id}`);
    } catch {
      toast({ title: 'Gagal menduplikat konten', variant: 'destructive' });
    }
  }

  async function handleArchive() {
    if (!item) return;
    try {
      await archiveContent(item.id);
      toast({ title: 'Konten diarsipkan' });
      setArchiveOpen(false);
      load();
    } catch {
      toast({ title: 'Gagal mengarsipkan konten', variant: 'destructive' });
    }
  }

  async function handleDelete() {
    if (!item) return;
    try {
      await deleteContent(item.id);
      toast({ title: 'Konten dipindah ke sampah' });
      router.push('/dashboard/content');
    } catch {
      toast({ title: 'Gagal menghapus konten', variant: 'destructive' });
    }
  }

  if (loading) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <LoadingState message="Memuat konten..." />
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <Card className="mx-auto max-w-lg border border-border bg-card p-6 text-center shadow-xs">
          <h1 className="text-lg font-semibold text-foreground">Konten tidak ditemukan</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {error
              ? 'Konten ini gagal dimuat. Coba lagi, atau kembali ke daftar konten.'
              : 'Konten dengan tautan ini tidak ada, sudah dihapus, atau bukan milik akunmu.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link href="/dashboard/content">
              <Button size="sm"><ArrowLeft className="mr-2 h-4 w-4" />Kembali ke daftar konten</Button>
            </Link>
            {id && (
              <Button variant="outline" size="sm" onClick={load}>Coba lagi</Button>
            )}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/dashboard/content" className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Kembali ke Konten
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={handleSendToPublishing} disabled={sending} className="bg-primary text-primary-foreground">
            {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Kirim ke Publishing
          </Button>
          <Link href={`/dashboard/content?edit=${item.id}`}>
            <Button variant="outline" size="sm"><Edit className="mr-2 h-4 w-4" />Ubah</Button>
          </Link>
          <Button variant="outline" size="sm" onClick={handleDuplicate}><Copy className="mr-2 h-4 w-4" />Duplikat</Button>
          <Button variant="outline" size="sm" onClick={() => setArchiveOpen(true)}><Archive className="mr-2 h-4 w-4" />Arsipkan</Button>
          <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleteOpen(true)}><Trash2 className="mr-2 h-4 w-4" />Hapus</Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <Card className="bg-card border border-border shadow-xs overflow-hidden p-0">
              <div className="relative aspect-video bg-muted">
                {item.thumbnail_url ? (
                  <RemoteImage src={item.thumbnail_url} alt={item.title} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center"><Video className="h-10 w-10 text-muted-foreground" /></div>
                )}
              </div>
              <div className="p-5">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className={STATUS_COLORS[item.status]}>{item.status}</Badge>
                  <Badge variant="outline" className="capitalize">{item.visibility}</Badge>
                  <Badge variant="outline" className="capitalize">{item.content_type}</Badge>
                </div>
                <h1 className="mt-3 text-xl font-semibold tracking-tight text-foreground md:text-2xl">{item.title}</h1>
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{item.description || 'Belum ada deskripsi.'}</p>
                {item.tags?.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {item.tags.map((tag) => (
                      <Link
                        key={tag}
                        href={`/dashboard/content?tag=${encodeURIComponent(tag)}`}
                        className="flex items-center gap-1 rounded-full bg-muted/50 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Tag className="h-3 w-3" />{tag}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <Card className="bg-card border border-border shadow-xs p-5">
              <h2 className="mb-4 font-display text-lg font-semibold">Linimasa Aktivitas</h2>
              {activities.length > 0 ? (
                <div className="space-y-4">
                  {activities.map((a) => (
                    <div key={a.id} className="flex gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/50 text-primary">
                        <Clock className="h-4 w-4" />
                      </div>
                      <div className="flex-1">
                        <p className="text-sm font-medium capitalize">{a.action}</p>
                        {a.detail && <p className="text-xs text-muted-foreground">{a.detail}</p>}
                        <p className="mt-0.5 text-xs text-muted-foreground/60">{new Date(a.created_at).toLocaleString()}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">Belum ada aktivitas tercatat.</p>
              )}
            </Card>
          </motion.div>
        </div>

        <div className="space-y-6">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
            <Card className="bg-card border border-border shadow-xs p-5">
              <h2 className="mb-4 font-display text-lg font-semibold">Detail</h2>
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 text-muted-foreground"><User className="h-4 w-4" />Penulis</span><span>{item.author || '—'}</span></div>
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 text-muted-foreground"><Calendar className="h-4 w-4" />Dibuat</span><span>{new Date(item.created_at).toLocaleDateString()}</span></div>
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 text-muted-foreground"><Calendar className="h-4 w-4" />Diperbarui</span><span>{new Date(item.updated_at).toLocaleDateString()}</span></div>
                {item.scheduled_at && (
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 text-muted-foreground"><Clock className="h-4 w-4" />Jadwal (internal)</span><span>{new Date(item.scheduled_at).toLocaleString()}</span></div>
                )}
                {item.published_at && (
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-2 text-muted-foreground"><Clock className="h-4 w-4" />Ditandai terbit (internal)</span><span>{new Date(item.published_at).toLocaleString()}</span></div>
                )}
              </div>
            </Card>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
            <Card className="bg-card border border-border shadow-xs p-5">
              <h2 className="mb-4 font-display text-lg font-semibold">Skor</h2>
              <div className="space-y-4">
                <div>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 text-muted-foreground"><Gauge className="h-4 w-4" />SEO Score</span>
                    <span className="font-medium">{item.seo_score != null ? `${item.seo_score}/100` : 'Belum dinilai'}</span>
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 text-muted-foreground"><ImageIcon className="h-4 w-4" />Thumbnail Score</span>
                    <span className="font-medium">{item.thumbnail_score != null ? `${item.thumbnail_score}/100` : 'Belum dinilai'}</span>
                  </div>
                </div>
              </div>
            </Card>
          </motion.div>
        </div>
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pindah ke Sampah?</AlertDialogTitle>
            <AlertDialogDescription>&quot;{item.title}&quot; akan dipindah ke Sampah. Kamu bisa memulihkannya nanti.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Pindah ke Sampah</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arsipkan Konten?</AlertDialogTitle>
            <AlertDialogDescription>&quot;{item.title}&quot; akan diarsipkan dan disembunyikan dari tampilan aktif.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleArchive}>Arsipkan</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function ContentDetailPage() {
  return (
    <Suspense fallback={<div className="space-y-6 p-4 md:p-6 lg:p-8"><LoadingState message="Memuat konten..." /></div>}>
      <ContentDetail />
    </Suspense>
  );
}
