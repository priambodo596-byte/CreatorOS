'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useCallback, useEffect } from 'react';
import {
  FolderKanban,
  Plus,
  Search,
  MoreHorizontal,
  Pencil,
  Copy,
  Archive,
  Trash2,
  Video,
  Calendar,
  TrendingUp,
  Loader2,
  SearchX,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/hooks/use-toast';
import { useDebounce } from '@/hooks/use-supabase-query';
import { supabase } from '@/lib/supabase-client';
import { PageHeader, EmptyState, ErrorState } from '@/components/dashboard/shared';
import { useYouTubeSync } from '@/hooks/use-youtube-sync';

interface Project {
  id: string;
  name: string;
  description: string | null;
  channel_id: string | null;
  status: string;
  progress: number;
  thumbnail_url: string | null;
  created_at: string;
  updated_at: string;
  last_published_at: string | null;
}

const STATUS_OPTIONS = ['planning', 'in_progress', 'review', 'published', 'archived'] as const;

const STATUS_LABELS: Record<string, string> = {
  planning: 'Perencanaan',
  in_progress: 'Dikerjakan',
  review: 'Peninjauan',
  published: 'Terbit',
  archived: 'Arsip',
};

const STATUS_BADGE: Record<string, string> = {
  planning: 'border-border bg-muted text-muted-foreground',
  in_progress: 'border-primary/30 bg-primary/10 text-primary',
  review: 'border-warning/30 bg-warning/10 text-warning',
  published: 'border-success/30 bg-success/10 text-success',
  archived: 'border-border bg-muted/60 text-muted-foreground',
};

const NAME_MAX = 120;
const DESCRIPTION_MAX = 1000;

interface ProjectFormValues {
  name: string;
  description: string;
}

function validateProjectForm(values: ProjectFormValues): string | null {
  if (!values.name.trim()) return 'Nama proyek wajib diisi.';
  if (values.name.trim().length > NAME_MAX) return `Nama proyek maksimal ${NAME_MAX} karakter.`;
  if (values.description.length > DESCRIPTION_MAX)
    return `Deskripsi maksimal ${DESCRIPTION_MAX} karakter.`;
  return null;
}

function ProjectFormFields({
  idPrefix,
  values,
  onChange,
  error,
  disabled,
}: {
  idPrefix: string;
  values: ProjectFormValues;
  onChange: (values: ProjectFormValues) => void;
  error: string | null;
  disabled: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-name`}>Nama proyek</Label>
        <Input
          id={`${idPrefix}-name`}
          value={values.name}
          onChange={(e) => onChange({ ...values, name: e.target.value })}
          placeholder="Contoh: Seri drama chat episode 7"
          maxLength={NAME_MAX}
          disabled={disabled}
          autoFocus
          aria-invalid={!!error && !values.name.trim()}
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor={`${idPrefix}-description`}>Deskripsi</Label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {values.description.length}/{DESCRIPTION_MAX}
          </span>
        </div>
        <Textarea
          id={`${idPrefix}-description`}
          value={values.description}
          onChange={(e) => onChange({ ...values, description: e.target.value })}
          placeholder="Tujuan, target penonton, atau catatan singkat proyek ini…"
          maxLength={DESCRIPTION_MAX}
          rows={4}
          disabled={disabled}
        />
      </div>
      {error && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function formatDateId(iso: string): string {
  return new Date(iso).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function ProjectsPage() {
  const { toast } = useToast();
  useYouTubeSync();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<string>('updated_at');

  const [createOpen, setCreateOpen] = useState(false);
  const [newProject, setNewProject] = useState<ProjectFormValues>({ name: '', description: '' });
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editing, setEditing] = useState<Project | null>(null);
  const [editForm, setEditForm] = useState<ProjectFormValues>({ name: '', description: '' });
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let query = supabase.from('projects').select('*');
      if (debouncedSearch) query = query.ilike('name', `%${debouncedSearch}%`);
      if (statusFilter !== 'all') query = query.eq('status', statusFilter);
      query = query.order(sortBy, { ascending: false });
      const { data, error: err } = await query;
      if (err) throw err;
      setProjects(data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat proyek.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, sortBy]);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateProjectForm(newProject);
    if (validation) {
      setCreateError(validation);
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      const { data, error: err } = await supabase
        .from('projects')
        .insert({
          name: newProject.name.trim(),
          description: newProject.description.trim() || null,
        })
        .select()
        .single();
      if (err) throw err;
      setProjects((prev) => [data, ...prev]);
      setNewProject({ name: '', description: '' });
      setCreateOpen(false);
      toast({ title: 'Proyek dibuat', description: `“${data.name}” siap dikerjakan.` });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan yang tidak diketahui.';
      setCreateError(message);
      toast({ title: 'Gagal membuat proyek', description: message, variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (project: Project) => {
    setEditing(project);
    setEditForm({ name: project.name, description: project.description ?? '' });
    setEditError(null);
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const validation = validateProjectForm(editForm);
    if (validation) {
      setEditError(validation);
      return;
    }
    setEditError(null);
    setSavingEdit(true);
    try {
      const { data, error: err } = await supabase
        .from('projects')
        .update({
          name: editForm.name.trim(),
          description: editForm.description.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editing.id)
        .select()
        .single();
      if (err) throw err;
      setProjects((prev) => prev.map((p) => (p.id === data.id ? data : p)));
      setEditing(null);
      toast({ title: 'Proyek diperbarui', description: `“${data.name}” sudah disimpan.` });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan yang tidak diketahui.';
      setEditError(message);
      toast({ title: 'Gagal memperbarui proyek', description: message, variant: 'destructive' });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDuplicate = async (p: Project) => {
    try {
      const { data, error: err } = await supabase
        .from('projects')
        .insert({ name: `${p.name} (salinan)`, description: p.description, channel_id: p.channel_id })
        .select()
        .single();
      if (err) throw err;
      setProjects((prev) => [data, ...prev]);
      toast({ title: 'Proyek diduplikat', description: `“${data.name}” dibuat.` });
    } catch (err) {
      toast({
        title: 'Gagal menduplikat proyek',
        description: err instanceof Error ? err.message : 'Terjadi kesalahan yang tidak diketahui.',
        variant: 'destructive',
      });
    }
  };

  const handleArchive = async (p: Project) => {
    try {
      const { error: err } = await supabase
        .from('projects')
        .update({ status: 'archived', updated_at: new Date().toISOString() })
        .eq('id', p.id);
      if (err) throw err;
      setProjects((prev) =>
        prev.map((x) =>
          x.id === p.id ? { ...x, status: 'archived', updated_at: new Date().toISOString() } : x,
        ),
      );
      toast({ title: 'Proyek diarsipkan', description: `“${p.name}” dipindah ke arsip.` });
    } catch (err) {
      toast({
        title: 'Gagal mengarsipkan proyek',
        description: err instanceof Error ? err.message : 'Terjadi kesalahan yang tidak diketahui.',
        variant: 'destructive',
      });
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const { error: err } = await supabase.from('projects').delete().eq('id', confirmDelete.id);
      if (err) throw err;
      setProjects((prev) => prev.filter((x) => x.id !== confirmDelete.id));
      toast({ title: 'Proyek dihapus', description: `“${confirmDelete.name}” sudah dihapus.` });
      setConfirmDelete(null);
    } catch (err) {
      toast({
        title: 'Gagal menghapus proyek',
        description: err instanceof Error ? err.message : 'Terjadi kesalahan yang tidak diketahui.',
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  };

  const stats = {
    total: projects.length,
    inProgress: projects.filter((p) => p.status === 'in_progress').length,
    published: projects.filter((p) => p.status === 'published').length,
    archived: projects.filter((p) => p.status === 'archived').length,
  };

  const isFiltering = debouncedSearch.trim() !== '' || statusFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('all');
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Proyek"
        description="Kelola proyek konten Anda dari ide sampai terbit."
        actions={
          <Dialog
            open={createOpen}
            onOpenChange={(open) => {
              setCreateOpen(open);
              if (!open) setCreateError(null);
            }}
          >
            <DialogTrigger asChild>
              <Button size="sm" className="h-9">
                <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                Proyek Baru
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Buat proyek baru</DialogTitle>
                <DialogDescription>
                  Beri nama yang mudah dikenali. Deskripsi bisa dilengkapi kapan saja lewat menu Ubah.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4">
                <ProjectFormFields
                  idPrefix="create-project"
                  values={newProject}
                  onChange={setNewProject}
                  error={createError}
                  disabled={creating}
                />
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
                    Batal
                  </Button>
                  <Button type="submit" disabled={creating || !newProject.name.trim()}>
                    {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                    Buat proyek
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      {/* Ringkasan */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[
          { label: 'Total proyek', value: stats.total, icon: FolderKanban },
          { label: 'Sedang dikerjakan', value: stats.inProgress, icon: TrendingUp },
          { label: 'Sudah terbit', value: stats.published, icon: Video },
          { label: 'Diarsipkan', value: stats.archived, icon: Archive },
        ].map((s) => (
          <Card key={s.label} className="p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm text-muted-foreground">{s.label}</p>
              <s.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
              {s.value}
            </p>
          </Card>
        ))}
      </div>

      {/* Pencarian & filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama proyek…"
            aria-label="Cari nama proyek"
            className="h-10 pl-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-10 w-full sm:w-44" aria-label="Filter status proyek">
            <SelectValue placeholder="Semua status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger className="h-10 w-full sm:w-44" aria-label="Urutkan proyek">
            <SelectValue placeholder="Urutkan" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="updated_at">Terakhir diperbarui</SelectItem>
            <SelectItem value="created_at">Tanggal dibuat</SelectItem>
            <SelectItem value="name">Nama</SelectItem>
            <SelectItem value="progress">Kemajuan</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Isi */}
      {loading ? (
        <div
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
          aria-busy="true"
          aria-label="Memuat daftar proyek"
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="overflow-hidden p-0">
              <div className="aspect-video w-full animate-pulse bg-muted/70" />
              <div className="space-y-3 p-4">
                <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                <div className="h-3 w-full animate-pulse rounded bg-muted/70" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted/70" />
                <div className="h-1.5 w-full animate-pulse rounded-full bg-muted" />
              </div>
            </Card>
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={fetchProjects} />
      ) : projects.length === 0 ? (
        isFiltering ? (
          <EmptyState
            icon={SearchX}
            title="Tidak ada proyek yang cocok"
            description="Coba ubah kata kunci pencarian atau filter status yang dipakai."
            action={
              <Button size="sm" variant="outline" onClick={resetFilters}>
                Atur ulang pencarian &amp; filter
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={FolderKanban}
            title="Belum ada proyek"
            description="Buat proyek pertama Anda untuk mulai mengelola alur produksi konten."
            action={
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                Buat proyek
              </Button>
            }
          />
        )
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <li key={p.id} className="min-w-0">
              <Card className="flex h-full flex-col overflow-hidden p-0">
                {p.thumbnail_url ? (
                  <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-muted">
                    <RemoteImage src={p.thumbnail_url} alt="" className="h-full w-full object-cover" />
                  </div>
                ) : (
                  <div className="flex aspect-video w-full shrink-0 items-center justify-center bg-muted/60">
                    <FolderKanban className="h-8 w-8 text-muted-foreground/60" aria-hidden />
                  </div>
                )}
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={p.name}>
                      {p.name}
                    </h3>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Menu proyek ${p.name}`}
                          className="-mr-1.5 -mt-1.5 h-10 w-10 shrink-0 sm:h-8 sm:w-8"
                        >
                          <MoreHorizontal className="h-4 w-4" aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => openEdit(p)}>
                          <Pencil className="mr-2 h-4 w-4" aria-hidden /> Ubah nama &amp; deskripsi
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleDuplicate(p)}>
                          <Copy className="mr-2 h-4 w-4" aria-hidden /> Duplikat
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleArchive(p)}
                          disabled={p.status === 'archived'}
                        >
                          <Archive className="mr-2 h-4 w-4" aria-hidden />
                          {p.status === 'archived' ? 'Sudah diarsipkan' : 'Arsipkan'}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setConfirmDelete(p)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" aria-hidden /> Hapus
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {p.description ? (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{p.description}</p>
                  ) : (
                    <p className="mt-1 text-sm italic text-muted-foreground/70">Belum ada deskripsi.</p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={`font-normal ${STATUS_BADGE[p.status] ?? STATUS_BADGE.planning}`}>
                      {STATUS_LABELS[p.status] ?? p.status}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      Diperbarui {formatDateId(p.updated_at)}
                    </span>
                  </div>

                  <div className="mt-auto pt-4">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Kemajuan</span>
                      <span className="font-medium tabular-nums text-foreground">{p.progress}%</span>
                    </div>
                    <Progress value={p.progress} className="h-1.5" aria-label={`Kemajuan ${p.progress}%`} />
                    {p.last_published_at && (
                      <p className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Calendar className="h-3.5 w-3.5" aria-hidden />
                        Terakhir terbit {formatDateId(p.last_published_at)}
                      </p>
                    )}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {/* Dialog ubah proyek */}
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open && !savingEdit) {
            setEditing(null);
            setEditError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah proyek</DialogTitle>
            <DialogDescription>
              Perbarui nama dan deskripsi proyek. Status dan kemajuan tidak berubah.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4">
            <ProjectFormFields
              idPrefix="edit-project"
              values={editForm}
              onChange={setEditForm}
              error={editError}
              disabled={savingEdit}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(null)}
                disabled={savingEdit}
              >
                Batal
              </Button>
              <Button type="submit" disabled={savingEdit || !editForm.name.trim()}>
                {savingEdit && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                Simpan perubahan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi hapus */}
      <Dialog
        open={!!confirmDelete}
        onOpenChange={(open) => {
          if (!open && !deleting) setConfirmDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus proyek ini?</DialogTitle>
            <DialogDescription>
              {confirmDelete
                ? `“${confirmDelete.name}” beserta tugas di dalamnya akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.`
                : 'Proyek akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)} disabled={deleting}>
              Batal
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              Hapus permanen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
