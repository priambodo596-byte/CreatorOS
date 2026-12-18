'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, Loader2, Mail, RefreshCw, Trash2, Users } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { PageHeader, EmptyState, ErrorState, LoadingState } from '@/components/dashboard/shared';
import {
  listOwnerUsers, markNewUsersSeen, setNotifyNewUserEmail,
  setUserDisabled, deleteOwnerUser, type OwnerUser,
} from '@/lib/owner-users';

/**
 * Menu Pengguna khusus pemilik: siapa saja yang daftar di CreatorOS,
 * kapan daftar, kapan terakhir masuk, dan aksi aman pemilik
 * (nonaktifkan/aktifkan, hapus dengan konfirmasi).
 * Pendaftar baru ditandai "Baru" dan badge sidebar hilang setelah
 * halaman ini dibuka. Pemberitahuan email ke pemilik bisa dimatikan
 * di sini; otomatisasi email ke pengguna tetap terpisah dan nonaktif.
 */

function formatWib(dateStr: string | null): string {
  if (!dateStr) return 'Belum pernah';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(dateStr)) + ' WIB';
}

export default function UsersPage() {
  const { toast } = useToast();
  const [users, setUsers] = useState<OwnerUser[] | null>(null);
  const [notifyEnabled, setNotifyEnabled] = useState(true);
  const [notifyTo, setNotifyTo] = useState('admin@creatoros.biz.id');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OwnerUser | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await listOwnerUsers();
      setUsers(data.users);
      setNotifyEnabled(data.notifyEmailEnabled);
      setNotifyTo(data.notifyEmailTo);
      // Sudah dilihat pemilik: badge sidebar dibersihkan.
      if (data.newCount > 0) {
        markNewUsersSeen().catch(() => undefined);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat pengguna.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function toggleNotify(enabled: boolean) {
    setNotifyEnabled(enabled);
    try {
      await setNotifyNewUserEmail(enabled);
      toast({
        title: enabled
          ? 'Pemberitahuan email dinyalakan'
          : 'Pemberitahuan email dimatikan',
        description: enabled
          ? `Pendaftar baru akan diemail ke ${notifyTo}.`
          : 'Pendaftar baru hanya tampil sebagai tanda di menu Pengguna.',
      });
    } catch (e) {
      setNotifyEnabled(!enabled);
      toast({
        title: 'Gagal menyimpan',
        description: e instanceof Error ? e.message : 'Coba lagi sebentar lagi.',
        variant: 'destructive',
      });
    }
  }

  async function toggleDisabled(user: OwnerUser) {
    setBusyId(user.id);
    try {
      await setUserDisabled(user.id, !user.disabled);
      toast({
        title: user.disabled ? 'Akun diaktifkan lagi' : 'Akun dinonaktifkan',
        description: user.disabled
          ? `${user.email} bisa masuk lagi.`
          : `${user.email} tidak bisa masuk sampai kamu aktifkan lagi.`,
      });
      await load();
    } catch (e) {
      toast({
        title: 'Gagal mengubah status akun',
        description: e instanceof Error ? e.message : 'Coba lagi sebentar lagi.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await deleteOwnerUser(deleteTarget.id);
      toast({
        title: 'Akun dihapus',
        description: `${deleteTarget.email} sudah dihapus permanen.`,
      });
      setDeleteTarget(null);
      await load();
    } catch (e) {
      toast({
        title: 'Gagal menghapus akun',
        description: e instanceof Error ? e.message : 'Coba lagi sebentar lagi.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  }

  const newUsers = users?.filter((u) => u.isNew) ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Pengguna"
        description="Semua akun yang daftar di CreatorOS. Menu ini hanya bisa dibuka pemilik."
        actions={
          <Button variant="outline" onClick={load} className="min-h-11">
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
            Muat ulang
          </Button>
        }
      />

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-xl">
            <p className="flex items-center gap-2 font-medium">
              <Mail className="h-4 w-4 text-primary" aria-hidden />
              Email pemberitahuan pendaftar baru
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Setiap ada yang daftar, email pemberitahuan dikirim ke{' '}
              <span className="font-medium text-foreground">{notifyTo}</span>{' '}
              dan tanda jumlah baru muncul di menu Pengguna. Ini hanya
              pemberitahuan ke kamu sebagai pemilik, bukan email otomatis
              ke pengguna.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="notify-new-user">
              {notifyEnabled ? 'Aktif' : 'Nonaktif'}
            </Label>
            <Switch
              id="notify-new-user"
              checked={notifyEnabled}
              onCheckedChange={toggleNotify}
              aria-label="Email pemberitahuan pendaftar baru"
            />
          </div>
        </div>
      </Card>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : users === null ? (
        <LoadingState message="Memuat pengguna…" />
      ) : users.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Belum ada pengguna"
          description="Akun yang daftar di CreatorOS akan muncul di sini."
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Total {users.length} pengguna
            {newUsers.length > 0 &&
              `, ${newUsers.length} baru sejak terakhir kamu membuka menu ini`}
            .
          </p>
          <div className="space-y-3">
            {users.map((user) => (
              <Card key={user.id} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span className="break-all">{user.email}</span>
                      {user.isNew && <Badge>Baru</Badge>}
                      {user.isOwner && <Badge variant="secondary">Pemilik</Badge>}
                      {user.disabled && (
                        <Badge variant="destructive">Nonaktif</Badge>
                      )}
                      {!user.emailConfirmed && (
                        <Badge variant="outline">Email belum terverifikasi</Badge>
                      )}
                    </p>
                    {user.name && (
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {user.name}
                      </p>
                    )}
                    <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm text-muted-foreground sm:grid-cols-4">
                      <div>
                        <dt className="text-xs uppercase tracking-wide">Daftar</dt>
                        <dd className="text-foreground">{formatWib(user.createdAt)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide">Terakhir masuk</dt>
                        <dd className="text-foreground">{formatWib(user.lastSignInAt)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide">Konten</dt>
                        <dd className="text-foreground">{user.contentCount}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide">Proyek</dt>
                        <dd className="text-foreground">{user.projectCount}</dd>
                      </div>
                    </dl>
                  </div>
                  {!user.isOwner && (
                    <div className="flex shrink-0 gap-2">
                      <Button
                        variant="outline"
                        className="min-h-11"
                        disabled={busyId === user.id}
                        onClick={() => toggleDisabled(user)}
                      >
                        {busyId === user.id ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                        ) : user.disabled ? (
                          <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden />
                        ) : (
                          <Ban className="mr-2 h-4 w-4" aria-hidden />
                        )}
                        {user.disabled ? 'Aktifkan' : 'Nonaktifkan'}
                      </Button>
                      <Button
                        variant="outline"
                        className="min-h-11 text-destructive hover:text-destructive"
                        disabled={busyId === user.id}
                        onClick={() => setDeleteTarget(user)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                        Hapus
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus akun ini permanen?</AlertDialogTitle>
            <AlertDialogDescription>
              Akun {deleteTarget?.email} beserta konten dan proyeknya akan
              dihapus permanen dan tidak bisa dikembalikan. Bila hanya ingin
              memblokir sementara, pakai Nonaktifkan saja.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Batal</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={confirmDelete}
            >
              Ya, hapus permanen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
