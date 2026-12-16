'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  Plus,
  Play,
  XCircle,
  Copy,
  Trash2,
  Activity,
  Inbox,
  Calendar,
  Timer,
  RotateCw,
  Zap,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  StatCard,
} from '@/components/dashboard/shared';
import {
  fetchJobs,
  insertJob,
  updateJob,
  deleteJob,
  fetchWorkflows,
  fetchAgents,
  insertActivityLog,
  type ScheduledJobRow,
  type WorkflowRow,
  type AIAgentRow,
} from '@/lib/automation';
import {
  runScheduledJob,
  reconcileAutomation,
  AUTOMATION_LIMITS_NOTE,
} from '@/lib/automation-executor';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
type JobStatus = ScheduledJobRow['status'];

function formatDateTime(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDurationMs(ms: number | null): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3600000) return `${(ms / 60000).toFixed(1)}m`;
  return `${(ms / 3600000).toFixed(1)}h`;
}

function computeDuration(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  return new Date(end).getTime() - new Date(start).getTime();
}

function getStatusMeta(status: JobStatus) {
  switch (status) {
    case 'completed':
      return { icon: CheckCircle2, color: 'text-success', bg: 'bg-success/10', label: 'Selesai' };
    case 'failed':
      return { icon: AlertCircle, color: 'text-destructive', bg: 'bg-destructive/10', label: 'Gagal' };
    case 'running':
      return { icon: Loader2, color: 'text-warning', bg: 'bg-warning/10', label: 'Berjalan' };
    case 'queued':
      return { icon: Clock, color: 'text-info', bg: 'bg-info/10', label: 'Dalam antrean' };
    case 'cancelled':
      return { icon: XCircle, color: 'text-muted-foreground', bg: 'bg-muted/30', label: 'Dibatalkan' };
    default:
      return { icon: Clock, color: 'text-muted-foreground', bg: 'bg-muted/20', label: status };
  }
}

// Tabs that map to status filters. 'all' and 'upcoming' are virtual tabs.
const TAB_VALUES = ['all', 'upcoming', 'queued', 'running', 'completed', 'failed'] as const;
type TabValue = (typeof TAB_VALUES)[number];

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export default function ScheduledJobsPage() {
  const { toast } = useToast();

  const [jobs, setJobs] = useState<ScheduledJobRow[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowRow[]>([]);
  const [agents, setAgents] = useState<AIAgentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabValue>('all');

  // Schedule-new-job dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTargetType, setNewTargetType] = useState<'workflow' | 'agent'>('workflow');
  const [newWorkflowId, setNewWorkflowId] = useState<string>('');
  const [newAgentId, setNewAgentId] = useState<string>('');
  const [newScheduledFor, setNewScheduledFor] = useState<string>('');
  const [newPriority, setNewPriority] = useState<string>('5');
  const [submitting, setSubmitting] = useState(false);

  // Per-job action in-flight tracking (by job id)
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------
  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJobs();
      setJobs(data);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load jobs.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkflows = useCallback(async () => {
    try {
      const data = await fetchWorkflows();
      setWorkflows(data);
    } catch {
      // Non-fatal: workflows selector will just be empty.
    }
  }, []);

  const loadAgents = useCallback(async () => {
    try {
      setAgents(await fetchAgents());
    } catch {
      // Non-fatal: agent selector will just be empty.
    }
  }, []);

  useEffect(() => {
    loadJobs();
    loadWorkflows();
    loadAgents();
  }, [loadJobs, loadWorkflows, loadAgents]);

  // Jalankan job jatuh tempo + lanjutkan job yang menunggu hasil AI saat
  // halaman dibuka (worker cron Muse melakukan hal yang sama tiap ±2 menit).
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      await reconcileAutomation({ runDue: true }).catch(() => undefined);
      if (cancelled) return;
      try {
        setJobs(await fetchJobs());
      } catch {
        // Pertahankan daftar terakhir bila refresh gagal.
      }
    };
    tick();
    const timer = setInterval(tick, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // -------------------------------------------------------------------------
  // Derived data
  // -------------------------------------------------------------------------
  const stats = useMemo(() => {
    const total = jobs.length;
    const completed = jobs.filter((j) => j.status === 'completed').length;
    const failed = jobs.filter((j) => j.status === 'failed').length;
    const running = jobs.filter((j) => j.status === 'running').length;
    return { total, completed, failed, running };
  }, [jobs]);

  const tabCounts = useMemo(() => {
    const now = Date.now();
    return {
      all: jobs.length,
      upcoming: jobs.filter((j) => j.status === 'queued' && new Date(j.scheduled_for).getTime() > now).length,
      queued: jobs.filter((j) => j.status === 'queued').length,
      running: jobs.filter((j) => j.status === 'running').length,
      completed: jobs.filter((j) => j.status === 'completed').length,
      failed: jobs.filter((j) => j.status === 'failed').length,
    } as Record<TabValue, number>;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const now = Date.now();
    switch (tab) {
      case 'all':
        return jobs;
      case 'upcoming':
        return jobs.filter((j) => j.status === 'queued' && new Date(j.scheduled_for).getTime() > now);
      case 'queued':
        return jobs.filter((j) => j.status === 'queued');
      case 'running':
        return jobs.filter((j) => j.status === 'running');
      case 'completed':
        return jobs.filter((j) => j.status === 'completed');
      case 'failed':
        return jobs.filter((j) => j.status === 'failed');
      default:
        return jobs;
    }
  }, [jobs, tab]);

  const workflowMap = useMemo(() => {
    const m = new Map<string, WorkflowRow>();
    workflows.forEach((w) => m.set(w.id, w));
    return m;
  }, [workflows]);

  const agentMap = useMemo(() => {
    const m = new Map<string, AIAgentRow>();
    agents.forEach((a) => m.set(a.id, a));
    return m;
  }, [agents]);

  // -------------------------------------------------------------------------
  // Busy helpers
  // -------------------------------------------------------------------------
  const setBusy = (id: string, busy: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  // Replace a job in local state immediately (optimistic) — used after updates.
  const patchJob = (id: string, patch: Partial<ScheduledJobRow>) => {
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  };

  const removeJob = (id: string) => {
    setJobs((prev) => prev.filter((j) => j.id !== id));
  };

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  const handleRetry = async (job: ScheduledJobRow) => {
    setBusy(job.id, true);
    try {
      const updated = await updateJob(job.id, {
        status: 'queued',
        started_at: null,
        finished_at: null,
        duration_ms: null,
        error_message: null,
        retry_count: job.retry_count + 1,
      });
      patchJob(job.id, updated);
      await insertActivityLog({
        module: 'automation',
        action: 'job.retry',
        entity_type: 'scheduled_job',
        entity_id: job.id,
        details: { name: job.name, retry_count: job.retry_count + 1 },
        level: 'info',
      });
      toast({ title: 'Job ditandai queued', description: `"${job.name}" kembali berstatus queued dan akan dijalankan worker Muse (cron ±2 menit) karena waktunya sudah lewat, atau tekan Run Now.` });
    } catch (e: any) {
      toast({
        title: 'Retry failed',
        description: e?.message ?? 'Could not retry job.',
        variant: 'destructive',
      });
    } finally {
      setBusy(job.id, false);
    }
  };

  const handleCancel = async (job: ScheduledJobRow) => {
    setBusy(job.id, true);
    try {
      const updated = await updateJob(job.id, { status: 'cancelled' });
      patchJob(job.id, updated);
      await insertActivityLog({
        module: 'automation',
        action: 'job.cancel',
        entity_type: 'scheduled_job',
        entity_id: job.id,
        details: { name: job.name },
        level: 'warning',
      });
      toast({ title: 'Job cancelled', description: `"${job.name}" dibatalkan. Bila execution/agent run anaknya sudah berjalan, proses itu tetap menyelesaikan langkahnya; hasil akhirnya tidak menimpa status cancelled job ini.` });
    } catch (e: any) {
      toast({
        title: 'Cancel failed',
        description: e?.message ?? 'Could not cancel job.',
        variant: 'destructive',
      });
    } finally {
      setBusy(job.id, false);
    }
  };

  // Executor nyata: Run Now menjalankan workflow/agent target sekarang;
  // langkah AI masuk antrean Muse dan job tetap running sampai anaknya
  // (execution/agent run) selesai.
  const handleRunNow = async (job: ScheduledJobRow) => {
    setBusy(job.id, true);
    try {
      const updated = await runScheduledJob(job.id);
      patchJob(job.id, updated);
      if (updated.status === 'completed') {
        toast({ title: 'Job selesai', description: `"${job.name}" selesai dijalankan.` });
      } else if (updated.status === 'failed') {
        toast({
          title: 'Job gagal',
          description: updated.error_message ?? 'Job gagal; lihat detail job.',
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Job berjalan — menunggu Muse',
          description: `"${job.name}" sedang berjalan; langkah AI dikerjakan Muse (cron ±2 menit) dan status job diperbarui otomatis.`,
        });
      }
    } catch (e: any) {
      toast({
        title: 'Run Now gagal',
        description: e?.message ?? 'Could not run job.',
        variant: 'destructive',
      });
    } finally {
      setBusy(job.id, false);
    }
  };

  const handleDuplicate = async (job: ScheduledJobRow) => {
    setBusy(job.id, true);
    try {
      const dup = await insertJob({
        name: `${job.name} (copy)`,
        workflow_id: job.workflow_id ?? undefined,
        agent_id: job.agent_id ?? undefined,
        scheduled_for: new Date().toISOString(),
        priority: job.priority,
        max_retries: job.max_retries,
      });
      setJobs((prev) => [dup, ...prev]);
      await insertActivityLog({
        module: 'automation',
        action: 'job.duplicate',
        entity_type: 'scheduled_job',
        entity_id: dup.id,
        details: { name: dup.name, source_id: job.id },
        level: 'info',
      });
      toast({ title: 'Job duplicated', description: `Created "${dup.name}".` });
    } catch (e: any) {
      toast({
        title: 'Duplicate failed',
        description: e?.message ?? 'Could not duplicate job.',
        variant: 'destructive',
      });
    } finally {
      setBusy(job.id, false);
    }
  };

  const handleDelete = async (job: ScheduledJobRow) => {
    setBusy(job.id, true);
    try {
      await deleteJob(job.id);
      removeJob(job.id);
      await insertActivityLog({
        module: 'automation',
        action: 'job.delete',
        entity_type: 'scheduled_job',
        entity_id: job.id,
        details: { name: job.name },
        level: 'warning',
      });
      toast({ title: 'Job deleted', description: `"${job.name}" was removed.` });
    } catch (e: any) {
      toast({
        title: 'Delete failed',
        description: e?.message ?? 'Could not delete job.',
        variant: 'destructive',
      });
    } finally {
      setBusy(job.id, false);
    }
  };

  const handleCreateJob = async () => {
    if (!newName.trim()) {
      toast({ title: 'Name required', description: 'Please enter a job name.', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      const scheduledFor = newScheduledFor
        ? new Date(newScheduledFor).toISOString()
        : new Date().toISOString();
      const created = await insertJob({
        name: newName.trim(),
        workflow_id: newTargetType === 'workflow' ? newWorkflowId || undefined : undefined,
        agent_id: newTargetType === 'agent' ? newAgentId || undefined : undefined,
        scheduled_for: scheduledFor,
        priority: Number(newPriority) || 5,
      });
      setJobs((prev) => [created, ...prev]);
      await insertActivityLog({
        module: 'automation',
        action: 'job.create',
        entity_type: 'scheduled_job',
        entity_id: created.id,
        details: { name: created.name, scheduled_for: scheduledFor },
        level: 'success',
      });
      toast({ title: 'Job tersimpan', description: `"${created.name}" tersimpan berstatus queued dan akan dijalankan worker Muse (cron ±2 menit) pada waktunya. Job tanpa target workflow/agent akan gagal dengan alasan jelas.` });
      // Reset form
      setNewName('');
      setNewWorkflowId('');
      setNewAgentId('');
      setNewScheduledFor('');
      setNewPriority('5');
      setDialogOpen(false);
    } catch (e: any) {
      toast({
        title: 'Create failed',
        description: e?.message ?? 'Could not schedule job.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------------------------------------------------------------
  // Render helpers
  // -------------------------------------------------------------------------
  const renderActions = (job: ScheduledJobRow) => {
    const busy = busyIds.has(job.id);
    const isRunning = job.status === 'running';
    const isFailed = job.status === 'failed';
    const isQueued = job.status === 'queued';

    return (
      <div className="flex items-center gap-1.5">
        {/* Retry — only for failed jobs */}
        {isFailed && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => handleRetry(job)}
            title="Coba lagi"
          >
            <RotateCw className={cn('h-4 w-4', busy && 'animate-spin')} />
            <span className="sr-only">Coba lagi</span>
          </Button>
        )}

        {/* Cancel — for queued or running jobs */}
        {(isQueued || isRunning) && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => handleCancel(job)}
            title="Batal"
          >
            <XCircle className="h-4 w-4" />
            <span className="sr-only">Batal</span>
          </Button>
        )}

        {/* Run Now — executor nyata */}
        {!isRunning && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => handleRunNow(job)}
            title="Run Now — jalankan workflow/agent target sekarang"
          >
            <Play className={cn('h-4 w-4', busy && 'animate-pulse')} />
            <span className="sr-only">Jalankan Sekarang</span>
          </Button>
        )}

        {/* Duplicate — always available */}
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => handleDuplicate(job)}
          title="Duplikat"
        >
          <Copy className="h-4 w-4" />
          <span className="sr-only">Duplikat</span>
        </Button>

        {/* Delete — always available */}
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => handleDelete(job)}
          title="Hapus"
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
          <span className="sr-only">Hapus</span>
        </Button>
      </div>
    );
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Job Terjadwal"
        description="Job terjadwal yang dijalankan worker Muse (cron ±2 menit) saat jatuh tempo, atau Run Now sekarang."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={loadJobs} disabled={loading}>
              <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
              Muat ulang
            </Button>
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="mr-2 h-4 w-4" />
                  Jadwalkan Job Baru
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Jadwalkan Job Baru</DialogTitle>
                  <DialogDescription>
                    Hubungkan job ke satu workflow atau agent. Worker Muse menjalankannya pada waktu terjadwal (cron ±2 menit); langkah AI tetap menunggu antrean Muse.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                  {/* Name */}
                  <div className="space-y-2">
                    <Label htmlFor="job-name">Nama Job</Label>
                    <Input
                      id="job-name"
                      placeholder="e.g. Daily channel sync"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </div>

                  {/* Target selector: satu workflow ATAU satu agent */}
                  <div className="space-y-2">
                    <Label>Target</Label>
                    <Select
                      value={newTargetType}
                      onValueChange={(v) => setNewTargetType(v as 'workflow' | 'agent')}
                    >
                      <SelectTrigger className="max-w-full">
                        <SelectValue placeholder="Pilih jenis target" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="workflow">Workflow</SelectItem>
                        <SelectItem value="agent">Agen AI</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {newTargetType === 'workflow' ? (
                    <div className="space-y-2">
                      <Label>Workflow</Label>
                      <Select value={newWorkflowId} onValueChange={setNewWorkflowId}>
                        <SelectTrigger className="max-w-full">
                          <SelectValue placeholder="Pilih workflow" />
                        </SelectTrigger>
                        <SelectContent>
                          {workflows.length === 0 ? (
                            <SelectItem value="__none" disabled>
                              Tidak ada workflow
                            </SelectItem>
                          ) : (
                            workflows.map((w) => (
                              <SelectItem key={w.id} value={w.id}>
                                {w.name}
                              </SelectItem>
                            ))
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label>Agen AI</Label>
                      <Select value={newAgentId} onValueChange={setNewAgentId}>
                        <SelectTrigger className="max-w-full">
                          <SelectValue placeholder="Pilih agen" />
                        </SelectTrigger>
                        <SelectContent>
                          {agents.length === 0 ? (
                            <SelectItem value="__none" disabled>
                              Tidak ada agen
                            </SelectItem>
                          ) : (
                            agents.map((a) => (
                              <SelectItem key={a.id} value={a.id}>
                                {a.name}
                              </SelectItem>
                            ))
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Scheduled for */}
                  <div className="space-y-2">
                    <Label htmlFor="job-scheduled-for">Dijadwalkan Untuk</Label>
                    <Input
                      id="job-scheduled-for"
                      type="datetime-local"
                      value={newScheduledFor}
                      onChange={(e) => setNewScheduledFor(e.target.value)}
                    />
                  </div>

                  {/* Priority */}
                  <div className="space-y-2">
                    <Label>Prioritas</Label>
                    <Select value={newPriority} onValueChange={setNewPriority}>
                      <SelectTrigger className="max-w-full">
                        <SelectValue placeholder="Pilih prioritas" />
                      </SelectTrigger>
                      <SelectContent>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((p) => (
                          <SelectItem key={p} value={String(p)}>
                            {p} {p <= 3 ? '(High)' : p >= 8 ? '(Low)' : '(Normal)'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={submitting}>
                    Batal
                  </Button>
                  <Button onClick={handleCreateJob} disabled={submitting}>
                    {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                    Schedule Job
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        }
      />

      <Card className="bg-card border shadow-xs border-warning/40 p-4 text-sm text-muted-foreground">
        <span className="font-medium text-warning">Batas executor:</span> {AUTOMATION_LIMITS_NOTE}{" "}
        Retry otomatis tidak dijalankan (retry_count hanya catatan; gunakan tombol Retry/Run Now) agar langkah webhook/AI tidak terulang tanpa persetujuan. Status lama sebelum executor ini mungkin hasil simulasi versi sebelumnya.
      </Card>

      {/* Stats cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Job"
          value={stats.total}
          icon={Activity}
          color="text-primary"
          bg="bg-primary/10"
          delay={0}
        />
        <StatCard
          label="Selesai"
          value={stats.completed}
          icon={CheckCircle2}
          color="text-success"
          bg="bg-success/10"
          delay={0.05}
        />
        <StatCard
          label="Gagal"
          value={stats.failed}
          icon={AlertCircle}
          color="text-destructive"
          bg="bg-destructive/10"
          delay={0.1}
        />
        <StatCard
          label="Berjalan"
          value={stats.running}
          icon={Loader2}
          color="text-warning"
          bg="bg-warning/10"
          delay={0.15}
        />
      </div>

      {/* Loading */}
      {loading && <LoadingState message="Loading scheduled jobs…" />}

      {/* Error */}
      {error && !loading && <ErrorState message={error} onRetry={loadJobs} />}

      {/* Empty */}
      {!loading && !error && jobs.length === 0 && (
        <EmptyState
          icon={Inbox}
          title="Belum ada job terjadwal"
          description="Jadwalkan job pertama yang terhubung ke workflow atau agent."
          action={
            <Button size="sm" onClick={() => setDialogOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Jadwalkan Job Baru
            </Button>
          }
        />
      )}

      {/* Main content */}
      {!loading && !error && jobs.length > 0 && (
        <Tabs value={tab} onValueChange={(v) => setTab(v as TabValue)}>
          <TabsList className="bg-muted border border-border">
            {TAB_VALUES.map((t) => (
              <TabsTrigger key={t} value={t} className="capitalize">
                {t} ({tabCounts[t]})
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Job list */}
          <div className="mt-4 space-y-3">
            <AnimatePresence mode="popLayout">
              {filteredJobs.length === 0 ? (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Card className="bg-card border border-border shadow-xs p-8 text-center">
                    <Calendar className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
                    <p className="text-sm text-muted-foreground">
                      No {tab !== 'all' ? tab : ''} jobs found.
                    </p>
                  </Card>
                </motion.div>
              ) : (
                filteredJobs.map((job, i) => {
                  const meta = getStatusMeta(job.status);
                  const StatusIcon = meta.icon;
                  const wf = job.workflow_id ? workflowMap.get(job.workflow_id) : null;
                  const linkedAgent = job.agent_id ? agentMap.get(job.agent_id) : null;
                  const resultSummary =
                    typeof (job.result as Record<string, unknown> | null)?.summary === 'string'
                      ? String((job.result as Record<string, unknown>).summary)
                      : null;
                  const duration = job.duration_ms ?? computeDuration(job.started_at, job.finished_at);
                  const busy = busyIds.has(job.id);

                  return (
                    <motion.div
                      key={job.id}
                      layout
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={{ delay: i * 0.02 }}
                    >
                      <Card className={cn('bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 p-4', busy && 'opacity-70')}>
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                          {/* Status icon */}
                          <div
                            className={cn(
                              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                              meta.bg,
                            )}
                          >
                            <StatusIcon
                              className={cn('h-5 w-5', meta.color, job.status === 'running' && 'animate-spin')}
                            />
                          </div>

                          {/* Job info */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate font-display text-sm font-semibold">
                                {job.name}
                              </span>
                              <Badge variant="outline" className={cn('text-xs', meta.color)}>
                                {meta.label}
                              </Badge>
                              <Badge variant="secondary" className="text-xs">
                                Priority {job.priority}
                              </Badge>
                            </div>

                            {/* Workflow / agent link */}
                            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                              {wf ? (
                                <span className="flex items-center gap-1">
                                  <Zap className="h-3 w-3" />
                                  Workflow:{' '}
                                  <a
                                    href={`/dashboard/automation`}
                                    className="font-medium text-primary hover:underline"
                                  >
                                    {wf.name}
                                  </a>
                                </span>
                              ) : job.workflow_id ? (
                                <span className="flex items-center gap-1">
                                  <Zap className="h-3 w-3" />
                                  Workflow: <span className="font-mono">{job.workflow_id.slice(0, 8)}…</span>
                                </span>
                              ) : linkedAgent ? (
                                <span className="flex items-center gap-1">
                                  <Zap className="h-3 w-3" />
                                  Agent:{' '}
                                  <a
                                    href={`/dashboard/automation/agent`}
                                    className="font-medium text-primary hover:underline"
                                  >
                                    {linkedAgent.name}
                                  </a>
                                </span>
                              ) : job.agent_id ? (
                                <span className="flex items-center gap-1">
                                  <Zap className="h-3 w-3" />
                                  Agent: <span className="font-mono">{job.agent_id.slice(0, 8)}…</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-1">
                                  <Zap className="h-3 w-3" />
                                  Tidak terhubung workflow/agent — Run akan gagal dengan alasan jelas
                                </span>
                              )}
                            </div>

                            {/* Timestamps row */}
                            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <Calendar className="h-3 w-3" />
                                Scheduled: {formatDateTime(job.scheduled_for)}
                              </span>
                              <span className="flex items-center gap-1">
                                <Play className="h-3 w-3" />
                                Started: {formatDateTime(job.started_at)}
                              </span>
                              <span className="flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" />
                                Finished: {formatDateTime(job.finished_at)}
                              </span>
                              <span className="flex items-center gap-1">
                                <Timer className="h-3 w-3" />
                                Duration: {formatDurationMs(duration)}
                              </span>
                              <span className="flex items-center gap-1">
                                <RotateCw className="h-3 w-3" />
                                Retries: {job.retry_count}
                              </span>
                            </div>

                            {/* Executor result summary */}
                            {resultSummary && (
                              <pre className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs text-muted-foreground">
                                {resultSummary}
                              </pre>
                            )}

                            {/* Error message */}
                            {job.error_message && (
                              <p className="mt-1 flex items-start gap-1 text-xs text-destructive"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{job.error_message}</p>
                            )}
                          </div>

                          {/* Action buttons */}
                          {renderActions(job)}
                        </div>
                      </Card>
                    </motion.div>
                  );
                })
              )}
            </AnimatePresence>
          </div>
        </Tabs>
      )}
    </div>
  );
}
