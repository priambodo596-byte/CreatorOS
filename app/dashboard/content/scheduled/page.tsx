"use client";
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  Table as TableIcon,
  LayoutGrid,
  GalleryVertical,
  MoreHorizontal,
  Copy,
  Archive,
  Trash2,
  Video,
  Send,
  Clock,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Calendar,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useDebounce } from "@/hooks/use-supabase-query";
import {
  PageHeader,
  EmptyState,
  ErrorState,
  SkeletonTable,
} from "@/components/dashboard/shared";
import { ContentStatusNotice } from '@/components/dashboard/content-status-notice';
import {
  listContent,
  updateContent,
  deleteContent,
  duplicateContent,
  archiveContent,
  bulkPublish,
  bulkArchive,
  bulkDelete,
  listCategories,
  type ContentItem,
  type ContentCategory,
} from "@/lib/content";

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-warning/15 text-warning",
  scheduled: "bg-info/15 text-info",
  published: "bg-success/15 text-success",
  archived: "bg-muted text-muted-foreground",
};

const PAGE_SIZE = 12;
type ViewMode = "table" | "grid" | "card";

export default function ScheduledContentPage() {
  const { toast } = useToast();

  const [items, setItems] = useState<ContentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 350);
  const [categoryId, setCategoryId] = useState<string>("all");
  const [sortBy, setSortBy] = useState<
    "created_at" | "updated_at" | "published_at" | "title"
  >("updated_at");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<ViewMode>("table");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [categories, setCategories] = useState<ContentCategory[]>([]);

  const [deleteTarget, setDeleteTarget] = useState<ContentItem | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ContentItem | null>(null);
  const [publishTarget, setPublishTarget] = useState<ContentItem | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<ContentItem | null>(
    null
  );
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [bulkActionLoading, setBulkActionLoading] = useState(false);

  useEffect(() => {
    listCategories()
      .then(setCategories)
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listContent({
        search: debouncedSearch || undefined,
        status: "scheduled",
        categoryId: categoryId !== "all" ? categoryId : undefined,
        sortBy,
        sortDir: "asc",
        page,
        pageSize: PAGE_SIZE,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load scheduled content"
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, categoryId, sortBy, page]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, categoryId]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }
  function toggleSelectAll() {
    setSelectedIds((prev) =>
      prev.length === items.length ? [] : items.map((i) => i.id)
    );
  }

  // Check which items are overdue
  const now = new Date();
  const overdueCount = items.filter(
    (item) => item.scheduled_at && new Date(item.scheduled_at) < now
  ).length;
  const upcomingCount = items.filter(
    (item) => item.scheduled_at && new Date(item.scheduled_at) >= now
  ).length;

  async function handlePublishNow(id: string) {
    try {
      await updateContent(id, {
        status: "published",
        published_at: new Date().toISOString(),
        scheduled_at: null,
      });
      toast({ title: "Marked as published in CreatorOS", description: "Internal status only — nothing was published to YouTube." });
      setPublishTarget(null);
      load();
    } catch {
      toast({ title: "Status update failed", variant: "destructive" });
    }
  }

  async function handleReschedule() {
    if (!rescheduleTarget || !rescheduleDate) {
      toast({ title: "Please select a new date/time", variant: "destructive" });
      return;
    }
    try {
      await updateContent(rescheduleTarget.id, {
        scheduled_at: new Date(rescheduleDate).toISOString(),
      });
      toast({ title: "Rescheduled successfully" });
      setRescheduleTarget(null);
      setRescheduleDate("");
      load();
    } catch {
      toast({ title: "Reschedule failed", variant: "destructive" });
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await deleteContent(deleteTarget.id);
      toast({ title: "Moved to trash" });
      setDeleteTarget(null);
      load();
    } catch {
      toast({ title: "Delete failed", variant: "destructive" });
    }
  }

  async function handleArchive() {
    if (!archiveTarget) return;
    try {
      await archiveContent(archiveTarget.id);
      toast({ title: "Scheduled content archived" });
      setArchiveTarget(null);
      load();
    } catch {
      toast({ title: "Archive failed", variant: "destructive" });
    }
  }

  async function handleDuplicate(item: ContentItem) {
    try {
      await duplicateContent(item.id);
      toast({ title: "Content duplicated" });
      load();
    } catch {
      toast({ title: "Duplicate failed", variant: "destructive" });
    }
  }

  async function handleBulkPublish() {
    setBulkActionLoading(true);
    try {
      await bulkPublish(selectedIds);
      toast({ title: `${selectedIds.length} items marked published in CreatorOS`, description: "Internal status only — nothing was published to YouTube." });
      setSelectedIds([]);
      load();
    } catch {
      toast({ title: "Bulk status update failed", variant: "destructive" });
    } finally {
      setBulkActionLoading(false);
    }
  }

  async function handleBulkArchive() {
    setBulkActionLoading(true);
    try {
      await bulkArchive(selectedIds);
      toast({ title: `${selectedIds.length} items archived` });
      setSelectedIds([]);
      load();
    } catch {
      toast({ title: "Bulk archive failed", variant: "destructive" });
    } finally {
      setBulkActionLoading(false);
    }
  }

  async function handleBulkDelete() {
    setBulkActionLoading(true);
    try {
      await bulkDelete(selectedIds);
      toast({ title: `${selectedIds.length} items moved to trash` });
      setSelectedIds([]);
      load();
    } catch {
      toast({ title: "Bulk delete failed", variant: "destructive" });
    } finally {
      setBulkActionLoading(false);
    }
  }

  function formatScheduledDate(dateStr: string | null): string {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    return (
      d.toLocaleDateString() +
      " " +
      d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    );
  }

  function isOverdue(dateStr: string | null): boolean {
    if (!dateStr) return false;
    return new Date(dateStr) < now;
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Terjadwal"
        description="Item yang ditandai terjadwal di CreatorOS. Tidak ada penerbit otomatis pada jam tersebut — upload lewat Upload Center."
        actions={
          <Link href="/dashboard/content">
            <Button
              size="sm"
              className="bg-primary text-primary-foreground"
            >
              <Plus className="mr-2 h-4 w-4" /> Konten Baru
            </Button>
          </Link>
        }
      />

      <ContentStatusNotice />

      {/* Status summary */}
      <div className="flex flex-wrap gap-3">
        <Card className="bg-card border border-border shadow-xs flex items-center gap-3 px-4 py-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-info/15">
            <Calendar className="h-4 w-4 text-info" />
          </div>
          <div>
            <p className="text-2xl font-bold">{total}</p>
            <p className="text-xs text-muted-foreground">Total Scheduled</p>
          </div>
        </Card>
        <Card className="bg-card border border-border shadow-xs flex items-center gap-3 px-4 py-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-success/15">
            <Clock className="h-4 w-4 text-success" />
          </div>
          <div>
            <p className="text-2xl font-bold">{upcomingCount}</p>
            <p className="text-xs text-muted-foreground">Akan Datang</p>
          </div>
        </Card>
        {overdueCount > 0 && (
          <Card className="bg-card border shadow-xs flex items-center gap-3 px-4 py-3 border-destructive/30">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-destructive/15">
              <Clock className="h-4 w-4 text-destructive" />
            </div>
            <div>
              <p className="text-2xl font-bold text-destructive">
                {overdueCount}
              </p>
              <p className="text-xs text-muted-foreground">Terlambat</p>
            </div>
          </Card>
        )}
      </div>

      {/* Quick actions for overdue */}
      {overdueCount > 0 && (
        <Card className="bg-card border shadow-xs p-4 border-destructive/30">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-destructive/15">
              <Clock className="h-5 w-5 text-destructive" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium">
                {overdueCount} scheduled item(s) past their scheduled time
              </p>
              <p className="text-xs text-muted-foreground">
                Mark as published (internal) or reschedule to a new date.
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setPage(1)}>
              Review
            </Button>
          </div>
        </Card>
      )}

      {/* Filters */}
      <Card className="bg-card border border-border shadow-xs p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari yang terjadwal..."
              className="h-10 pl-9 sm:h-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger className="h-10 w-[calc(50%-4px)] sm:h-9 sm:w-[150px]">
                <SelectValue placeholder="Kategori" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua Kategori</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={sortBy}
              onValueChange={(v) => setSortBy(v as typeof sortBy)}
            >
              <SelectTrigger className="h-10 w-[calc(50%-4px)] sm:h-9 sm:w-[140px]">
                <SelectValue placeholder="Urutkan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="scheduled_at">Schedule Date</SelectItem>
                <SelectItem value="updated_at">Terakhir Diperbarui</SelectItem>
                <SelectItem value="created_at">Tanggal Dibuat</SelectItem>
                <SelectItem value="title">Judul</SelectItem>
              </SelectContent>
            </Select>
            <Tabs value={view} onValueChange={(v) => setView(v as ViewMode)}>
              <TabsList className="h-10 sm:h-9">
                <TabsTrigger value="table" className="min-w-10 px-2 sm:min-w-0">
                  <TableIcon className="h-4 w-4" />
                </TabsTrigger>
                <TabsTrigger value="grid" className="min-w-10 px-2 sm:min-w-0">
                  <LayoutGrid className="h-4 w-4" />
                </TabsTrigger>
                <TabsTrigger value="card" className="min-w-10 px-2 sm:min-w-0">
                  <GalleryVertical className="h-4 w-4" />
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>
      </Card>

      {/* Bulk toolbar */}
      {selectedIds.length > 0 && (
        <Card className="bg-card border border-border shadow-xs flex flex-wrap items-center justify-between gap-2 p-3">
          <span className="text-sm font-medium">
            {selectedIds.length} selected
          </span>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button
              size="sm"
              variant="outline"
              className="min-h-10 flex-1 sm:min-h-0 sm:flex-none"
              onClick={handleBulkPublish}
              disabled={bulkActionLoading}
            >
              <Send className="mr-1.5 h-3.5 w-3.5" />
              Mark Published (internal)
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="min-h-10 flex-1 sm:min-h-0 sm:flex-none"
              onClick={handleBulkArchive}
              disabled={bulkActionLoading}
            >
              <Archive className="mr-1.5 h-3.5 w-3.5" />
              Arsipkan
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="min-h-10 flex-1 text-destructive sm:min-h-0 sm:flex-none"
              onClick={handleBulkDelete}
              disabled={bulkActionLoading}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Hapus
            </Button>
          </div>
        </Card>
      )}

      {/* Content list */}
      {loading ? (
        <SkeletonTable rows={6} cols={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Calendar}
          title="Belum ada konten terjadwal"
          description="Tandai konten sebagai terjadwal di CreatorOS (hanya pengingat internal; tidak ada yang otomatis terbit ke YouTube)."
          action={
            <Link href="/dashboard/content">
              <Button size="sm">
                <Plus className="mr-2 h-4 w-4" />
                Konten Baru
              </Button>
            </Link>
          }
        />
      ) : view === "table" ? (
        <Card className="bg-card border border-border shadow-xs overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={selectedIds.length === items.length}
                    onCheckedChange={toggleSelectAll}
                  />
                </TableHead>
                <TableHead>Judul</TableHead>
                <TableHead className="hidden md:table-cell">Kategori</TableHead>
                <TableHead>Dijadwalkan Untuk</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Diperbarui</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow
                  key={item.id}
                  className={
                    isOverdue(item.scheduled_at) ? "bg-destructive/5" : ""
                  }
                >
                  <TableCell>
                    <Checkbox
                      checked={selectedIds.includes(item.id)}
                      onCheckedChange={() => toggleSelect(item.id)}
                    />
                  </TableCell>
                  <TableCell className="max-w-[150px] sm:max-w-[220px] lg:max-w-[280px]">
                    <Link
                      href={`/dashboard/content/detail?id=${item.id}`}
                      className="flex items-center gap-3 hover:underline"
                    >
                      <div className="hidden h-9 w-16 shrink-0 overflow-hidden rounded bg-muted min-[430px]:block">
                        {item.thumbnail_url ? (
                          <RemoteImage
                            src={item.thumbnail_url}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <Video className="h-4 w-4 text-muted-foreground" />
                          </div>
                        )}
                      </div>
                      <span className="truncate text-sm font-medium">
                        {item.title}
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {categories.find((c) => c.id === item.category_id)?.name ||
                      "—"}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Clock
                        className={`h-3.5 w-3.5 ${
                          isOverdue(item.scheduled_at)
                            ? "text-destructive"
                            : "text-info"
                        }`}
                      />
                      <span
                        className={`text-sm ${
                          isOverdue(item.scheduled_at)
                            ? "text-destructive font-medium"
                            : ""
                        }`}
                      >
                        {formatScheduledDate(item.scheduled_at)}
                      </span>
                      {isOverdue(item.scheduled_at) && (
                        <Badge
                          variant="outline"
                          className="text-destructive border-destructive/50 text-xs"
                        >
                          Terlambat
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="secondary"
                      className={STATUS_COLORS[item.status]}
                    >
                      {item.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {new Date(item.updated_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <ScheduledRowActions
                      item={item}
                      onPublishNow={setPublishTarget}
                      onReschedule={setRescheduleTarget}
                      onDuplicate={handleDuplicate}
                      onArchive={setArchiveTarget}
                      onDelete={setDeleteTarget}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <ScheduledCard
              key={item.id}
              item={item}
              categories={categories}
              selected={selectedIds.includes(item.id)}
              onToggle={() => toggleSelect(item.id)}
              onPublishNow={setPublishTarget}
              onReschedule={setRescheduleTarget}
              onDuplicate={handleDuplicate}
              onArchive={setArchiveTarget}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <ScheduledRow
              key={item.id}
              item={item}
              categories={categories}
              selected={selectedIds.includes(item.id)}
              onToggle={() => toggleSelect(item.id)}
              onPublishNow={setPublishTarget}
              onReschedule={setRescheduleTarget}
              onDuplicate={handleDuplicate}
              onArchive={setArchiveTarget}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      {/* Publish Now Confirmation */}
      <AlertDialog
        open={!!publishTarget}
        onOpenChange={(o) => !o && setPublishTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark as Published Now (internal)?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{publishTarget?.title}&quot; will only be marked as published inside CreatorOS now. Nothing will be uploaded or published to YouTube.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                publishTarget && handlePublishNow(publishTarget.id)
              }
            >
              <Send className="mr-2 h-4 w-4" />
              Mark Published (internal)
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reschedule Dialog */}
      <AlertDialog
        open={!!rescheduleTarget}
        onOpenChange={(o) => !o && setRescheduleTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Jadwal Ulang</AlertDialogTitle>
            <AlertDialogDescription>
              Choose a new date and time for &quot;{rescheduleTarget?.title}&quot;.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <Input
              type="datetime-local"
              value={rescheduleDate}
              onChange={(e) => setRescheduleDate(e.target.value)}
              className="w-full"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleReschedule}>
              <Clock className="mr-2 h-4 w-4" />
              Jadwal Ulang
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move to Trash?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{deleteTarget?.title}&quot; will be moved to Trash. You can restore it
              later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Pindah ke Sampah
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Archive confirmation */}
      <AlertDialog
        open={!!archiveTarget}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive Content?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{archiveTarget?.title}&quot; will be archived and hidden from active
              views.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={handleArchive}>
              Arsipkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Pagination */}
      {!loading && items.length > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Showing {(page - 1) * PAGE_SIZE + 1}-
            {Math.min(page * PAGE_SIZE, total)} of {total}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm">
              {page} / {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function ScheduledRowActions({
  item,
  onPublishNow,
  onReschedule,
  onDuplicate,
  onArchive,
  onDelete,
}: {
  item: ContentItem;
  onPublishNow: (item: ContentItem) => void;
  onReschedule: (item: ContentItem) => void;
  onDuplicate: (item: ContentItem) => void;
  onArchive: (item: ContentItem) => void;
  onDelete: (item: ContentItem) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Menu lainnya" className="h-10 w-10 sm:h-8 sm:w-8">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href={`/dashboard/content/detail?id=${item.id}`}>Pratinjau</Link>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onPublishNow(item)}>
          <Send className="mr-2 h-3.5 w-3.5" />
          Mark Published (internal)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onReschedule(item)}>
          <Clock className="mr-2 h-3.5 w-3.5" />
          Jadwal Ulang
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onDuplicate(item)}>
          <Copy className="mr-2 h-3.5 w-3.5" />
          Duplikat
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onArchive(item)}>
          <Archive className="mr-2 h-3.5 w-3.5" />
          Arsipkan
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => onDelete(item)}
          className="text-destructive"
        >
          <Trash2 className="mr-2 h-3.5 w-3.5" />
          Pindah ke Sampah
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ScheduledCard({
  item,
  categories,
  selected,
  onToggle,
  onPublishNow,
  onReschedule,
  onDuplicate,
  onArchive,
  onDelete,
}: {
  item: ContentItem;
  categories: ContentCategory[];
  selected: boolean;
  onToggle: () => void;
  onPublishNow: (item: ContentItem) => void;
  onReschedule: (item: ContentItem) => void;
  onDuplicate: (item: ContentItem) => void;
  onArchive: (item: ContentItem) => void;
  onDelete: (item: ContentItem) => void;
}) {
  const overdue = item.scheduled_at && new Date(item.scheduled_at) < new Date();
  return (
    <Card
      className={`bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 overflow-hidden ${
        overdue ? "border-destructive/30" : ""
      }`}
    >
      <div className="relative aspect-video bg-muted">
        {item.thumbnail_url ? (
          <RemoteImage
            src={item.thumbnail_url}
            alt={item.title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Video className="h-8 w-8 text-muted-foreground" />
          </div>
        )}
        <div className="absolute left-2 top-2">
          <Checkbox
            checked={selected}
            onCheckedChange={onToggle}
            className="bg-background/80"
          />
        </div>
        <div className="absolute right-2 top-2">
          <ScheduledRowActions
            {...{
              item,
              onPublishNow,
              onReschedule,
              onDuplicate,
              onArchive,
              onDelete,
            }}
          />
        </div>
        {item.scheduled_at && (
          <div className="absolute bottom-2 left-2">
            <Badge
              variant="secondary"
              className={`bg-card border border-border shadow-xs ${
                overdue ? "text-destructive border-destructive/50" : ""
              }`}
            >
              <Clock className="mr-1 h-3 w-3" />
              {new Date(item.scheduled_at).toLocaleDateString()}
            </Badge>
          </div>
        )}
      </div>
      <div className="p-3">
        <Link
          href={`/dashboard/content/detail?id=${item.id}`}
          className="line-clamp-2 text-sm font-medium hover:underline"
        >
          {item.title}
        </Link>
        <div className="mt-2 flex items-center justify-between">
          <Badge variant="secondary" className={STATUS_COLORS[item.status]}>
            {item.status}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {categories.find((c) => c.id === item.category_id)?.name || "—"}
          </span>
        </div>
        <div className="mt-3 flex gap-2">
          <Button
            size="sm"
            variant="default"
            className="flex-1 h-8 text-xs"
            onClick={() => onPublishNow(item)}
          >
            <Send className="mr-1 h-3 w-3" />
            Mark Published (internal)
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={() => onReschedule(item)}
          >
            <Clock className="mr-1 h-3 w-3" />
            Jadwal Ulang
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ScheduledRow({
  item,
  categories,
  selected,
  onToggle,
  onPublishNow,
  onReschedule,
  onDuplicate,
  onArchive,
  onDelete,
}: {
  item: ContentItem;
  categories: ContentCategory[];
  selected: boolean;
  onToggle: () => void;
  onPublishNow: (item: ContentItem) => void;
  onReschedule: (item: ContentItem) => void;
  onDuplicate: (item: ContentItem) => void;
  onArchive: (item: ContentItem) => void;
  onDelete: (item: ContentItem) => void;
}) {
  const overdue = item.scheduled_at && new Date(item.scheduled_at) < new Date();
  return (
    <Card
      className={`bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 flex items-center gap-4 p-3 ${
        overdue ? "border-destructive/30" : ""
      }`}
    >
      <Checkbox checked={selected} onCheckedChange={onToggle} />
      <div className="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-muted sm:h-14 sm:w-24">
        {item.thumbnail_url ? (
          <RemoteImage
            src={item.thumbnail_url}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Video className="h-5 w-5 text-muted-foreground" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <Link
          href={`/dashboard/content/detail?id=${item.id}`}
          className="truncate text-sm font-medium hover:underline"
        >
          {item.title}
        </Link>
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          <Clock className={`h-3 w-3 ${overdue ? "text-destructive" : ""}`} />
          <span className={overdue ? "text-destructive font-medium" : ""}>
            {item.scheduled_at
              ? new Date(item.scheduled_at).toLocaleString()
              : "No date set"}
          </span>
          {overdue && (
            <Badge
              variant="outline"
              className="text-destructive border-destructive/50 text-xs"
            >
              Terlambat
            </Badge>
          )}
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="default"
          className="h-8 text-xs"
          onClick={() => onPublishNow(item)}
        >
          <Send className="mr-1 h-3 w-3" />
          Tandai Terbit
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          onClick={() => onReschedule(item)}
        >
          <Clock className="mr-1 h-3 w-3" />
        </Button>
        <ScheduledRowActions
          {...{
            item,
            onPublishNow,
            onReschedule,
            onDuplicate,
            onArchive,
            onDelete,
          }}
        />
      </div>
    </Card>
  );
}
