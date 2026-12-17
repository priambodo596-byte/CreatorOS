'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bot,
  Plus,
  Play,
  Square,
  Trash2,
  History,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Search,
  Brain,
  TrendingUp,
  Image as ImageIcon,
  FileText,
  Users,
  Video,
  BarChart3,
  Lightbulb,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  StatCard,
} from '@/components/dashboard/shared';
import { cn } from '@/lib/utils';
import {
  fetchAgents,
  insertAgent,
  deleteAgent,
  fetchAgentRuns,
  deleteAgentRun,
  insertActivityLog,
  type AIAgentRow,
  type AgentRunRow,
} from '@/lib/automation';
import { TEXT_TIER_MODELS, TEXT_TIER_LABEL, type TextTier } from '@/lib/text-provider';
import {
  runAgent,
  reconcileAutomation,
  nextRunAt,
  AUTOMATION_LIMITS_NOTE,
} from '@/lib/automation-executor';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

type AgentType =
  | 'research'
  | 'script_generation'
  | 'competitor_analysis'
  | 'thumbnail_generation'
  | 'seo_optimization'
  | 'shorts_generation'
  | 'video_publishing'
  | 'analytics_analysis'
  | 'improvement_recommendation';

type AgentStatus = 'idle' | 'running' | 'paused' | 'stopped' | 'error';

const AGENT_TYPES: { value: AgentType; label: string; icon: typeof Bot; color: string; bg: string }[] = [
  { value: 'research', label: 'Riset', icon: Search, color: 'text-info', bg: 'bg-info/10' },
  { value: 'script_generation', label: 'Pembuatan Naskah', icon: FileText, color: 'text-primary', bg: 'bg-primary/10' },
  { value: 'competitor_analysis', label: 'Analisis Kompetitor', icon: Users, color: 'text-warning', bg: 'bg-warning/10' },
  { value: 'thumbnail_generation', label: 'Pembuatan Thumbnail', icon: ImageIcon, color: 'text-primary', bg: 'bg-primary/10' },
  { value: 'seo_optimization', label: 'Optimasi SEO', icon: TrendingUp, color: 'text-success', bg: 'bg-success/10' },
  { value: 'shorts_generation', label: 'Pembuatan Shorts', icon: Video, color: 'text-destructive', bg: 'bg-destructive/10' },
  { value: 'video_publishing', label: 'Publikasi Video', icon: Bot, color: 'text-primary', bg: 'bg-primary/10' },
  { value: 'analytics_analysis', label: 'Analisis Analitik', icon: BarChart3, color: 'text-info', bg: 'bg-info/10' },
  { value: 'improvement_recommendation', label: 'Rekomendasi Perbaikan', icon: Lightbulb, color: 'text-warning', bg: 'bg-warning/10' },
];

const STATUS_CONFIG: Record<AgentStatus, { label: string; color: string; bg: string; dot: string }> = {
  idle: { label: 'Menganggur', color: 'text-muted-foreground', bg: 'bg-muted/20', dot: 'bg-muted-foreground' },
  running: { label: 'Berjalan', color: 'text-info', bg: 'bg-info/10', dot: 'bg-info' },
  paused: { label: 'Dijeda', color: 'text-warning', bg: 'bg-warning/10', dot: 'bg-warning' },
  stopped: { label: 'Berhenti', color: 'text-muted-foreground', bg: 'bg-muted/20', dot: 'bg-muted-foreground' },
  error: { label: 'Error', color: 'text-destructive', bg: 'bg-destructive/10', dot: 'bg-destructive' },
};

const RUN_STATUS_CONFIG: Record<string, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  pending: { label: 'Menunggu', color: 'text-muted-foreground', icon: Clock },
  running: { label: 'Berjalan', color: 'text-info', icon: Loader2 },
  completed: { label: 'Selesai', color: 'text-success', icon: CheckCircle2 },
  failed: { label: 'Gagal', color: 'text-destructive', icon: AlertCircle },
  stopped: { label: 'Berhenti', color: 'text-muted-foreground', icon: Square },
};

const SCHEDULE_OPTIONS = [
  { value: 'manual', label: 'Manual' },
  { value: 'every 1h', label: 'Setiap 1 jam' },
  { value: 'every 6h', label: 'Setiap 6 jam' },
  { value: 'every 24h', label: 'Setiap 24 jam' },
  { value: 'every 7d', label: 'Setiap 7 hari' },
];

function getAgentTypeMeta(type: string) {
  return AGENT_TYPES.find((t) => t.value === type) ?? AGENT_TYPES[0];
}

function formatRelativeTime(dateStr: string | null): string {
  if (!dateStr) return 'Never';
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay < 30) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

function formatDateTime(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(ms: number | null): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m ${rem}s`;
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function AutomationAgentPage() {
  const { toast } = useToast();

  const [agents, setAgents] = useState<AIAgentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    type: 'research' as AgentType,
    description: '',
    schedule: 'manual',
  });
  const [creating, setCreating] = useState(false);
  const [runningAgentId, setRunningAgentId] = useState<string | null>(null);

  // History dialog state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyAgent, setHistoryAgent] = useState<AIAgentRow | null>(null);
  const [historyRuns, setHistoryRuns] = useState<AgentRunRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // ── Load agents ──────────────────────────────────────────────────────────
  const loadAgents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAgents();
      setAgents(data);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load agents');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAgents();
  }, [loadAgents]);

  // Lanjutkan run yang menunggu hasil AI + jalankan agent yang jatuh tempo
  // saat halaman dibuka (worker cron Muse melakukan hal yang sama).
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      await reconcileAutomation({ runDue: true }).catch(() => undefined);
      if (cancelled) return;
      try {
        setAgents(await fetchAgents());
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

  // ── Create agent ─────────────────────────────────────────────────────────
  const handleCreate = async () => {
    if (!createForm.name.trim()) {
      toast({ title: 'Name required', description: 'Please enter an agent name.', variant: 'destructive' });
      return;
    }
    setCreating(true);
    try {
      const agent = await insertAgent({
        name: createForm.name.trim(),
        type: createForm.type,
        description: createForm.description.trim(),
        schedule: createForm.schedule,
        next_run_at: nextRunAt(createForm.schedule),
      });
      setAgents((prev) => [agent, ...prev]);
      await insertActivityLog({
        module: 'automation',
        action: 'agent_created',
        entity_type: 'ai_agent',
        entity_id: agent.id,
        details: { name: agent.name, type: agent.type },
        level: 'info',
      });
      toast({
        title: 'Agent tersimpan',
        description:
          createForm.schedule === 'manual'
            ? `"${agent.name}" tersimpan. Tekan Run untuk menjalankannya sekarang lewat antrean Muse.`
            : `"${agent.name}" tersimpan dan dijadwalkan (${createForm.schedule}); worker Muse menjalankannya saat jatuh tempo.`,
      });
      setCreateOpen(false);
      setCreateForm({ name: '', type: 'research', description: '', schedule: 'manual' });
    } catch (e: any) {
      toast({ title: 'Failed to create agent', description: e?.message, variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  // ── Delete agent ─────────────────────────────────────────────────────────
  const handleDelete = async (agent: AIAgentRow) => {
    try {
      await deleteAgent(agent.id);
      setAgents((prev) => prev.filter((a) => a.id !== agent.id));
      await insertActivityLog({
        module: 'automation',
        action: 'agent_deleted',
        entity_type: 'ai_agent',
        entity_id: agent.id,
        details: { name: agent.name },
        level: 'warning',
      });
      toast({ title: 'Agent deleted', description: `"${agent.name}" was removed.` });
    } catch (e: any) {
      toast({ title: 'Delete failed', description: e?.message, variant: 'destructive' });
    }
  };

  // Executor nyata: Run membuat agent_run dan memasukkan tugas agent ke
  // antrean ai_studio_jobs untuk dikerjakan Muse; run tetap running sampai
  // hasilnya masuk (worker cron / polling halaman ini yang memfinalkan).
  const handleRunAgent = async (agent: AIAgentRow) => {
    setRunningAgentId(agent.id);
    try {
      const run = await runAgent(agent.id, { source: 'manual' });
      setAgents(await fetchAgents());
      if (run.status === 'completed') {
        toast({ title: 'Agent selesai', description: `"${agent.name}" selesai. Hasilnya ada di History.` });
      } else if (run.status === 'failed') {
        toast({
          title: 'Agent gagal',
          description: run.error_message ?? 'Agent run gagal; lihat History.',
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Agent berjalan — masuk antrean',
          description: `Tugas "${agent.name}" masuk antrean; pekerjaan teks dijalankan provider VPS Murah pada pengecekan Muse (±2 menit). Status diperbarui otomatis di halaman ini.`,
        });
      }
    } catch (e: any) {
      toast({ title: 'Run gagal dimulai', description: e?.message, variant: 'destructive' });
    } finally {
      setRunningAgentId(null);
    }
  };

  // ── View history ─────────────────────────────────────────────────────────
  const handleViewHistory = async (agent: AIAgentRow) => {
    setHistoryAgent(agent);
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const runs = await fetchAgentRuns(agent.id, 50);
      setHistoryRuns(runs);
    } catch (e: any) {
      toast({ title: 'Failed to load history', description: e?.message, variant: 'destructive' });
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleDeleteRun = async (run: AgentRunRow) => {
    try {
      await deleteAgentRun(run.id);
      setHistoryRuns((prev) => prev.filter((r) => r.id !== run.id));
      toast({ title: 'Run deleted' });
    } catch (e: any) {
      toast({ title: 'Delete failed', description: e?.message, variant: 'destructive' });
    }
  };

  // ── Stats ─────────────────────────────────────────────────────────────────
  const stats = {
    total: agents.length,
    running: agents.filter((a) => a.status === 'running').length,
    idle: agents.filter((a) => a.status === 'idle').length,
    error: agents.filter((a) => a.status === 'error').length,
  };

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Agen AI"
        description="Agen AI teks dijalankan provider VPS Murah lewat antrean yang dipantau Muse: jalankan sekarang, atau terjadwal saat jatuh tempo."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Buat Agen
          </Button>
        }
      />

      <Card className="bg-card border border-border shadow-xs space-y-2 p-4 text-sm">
        <p className="font-medium">Provider teks: VPS Murah (dipantau Muse)</p>
        <p className="text-muted-foreground">
          Pekerjaan teks agen (riset, naskah, analisis, SEO) masuk antrean, lalu pada
          pengecekan ±2 menit Muse menjalankannya lewat model VPS Murah sesuai tingkat,
          menulis hasil + model + pemakaian token ke riwayat run. Bila provider gagal
          (mis. saldo habis), pekerjaan diteruskan ke Muse sendiri, bukan hilang.
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TEXT_TIER_MODELS) as TextTier[]).map((tier) => (
            <Badge key={tier} variant="outline" className="text-[11px]">
              {TEXT_TIER_LABEL[tier]}: {TEXT_TIER_MODELS[tier].join(' → ')}
            </Badge>
          ))}
        </div>
      </Card>

      <Card className="bg-card border shadow-xs border-warning/40 p-4 text-sm text-muted-foreground">
        <span className="font-medium text-warning">Batas executor:</span> {AUTOMATION_LIMITS_NOTE}{" "}
        Tipe agent thumbnail/shorts/publishing belum didukung dan Run-nya akan gagal dengan alasan jelas.
        Progress hanya 0% saat menunggu Muse dan 100% saat selesai — tidak ada progress simulasi.
        Riwayat run lama (sebelum executor ini) mungkin hasil simulasi versi sebelumnya.
      </Card>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total Agen" value={stats.total} icon={Bot} color="text-primary" bg="bg-primary/10" delay={0} />
        <StatCard label="Berjalan" value={stats.running} icon={Play} color="text-info" bg="bg-info/10" delay={0.05} />
        <StatCard label="Menganggur" value={stats.idle} icon={Clock} color="text-muted-foreground" bg="bg-muted/20" delay={0.1} />
        <StatCard label="Error" value={stats.error} icon={AlertCircle} color="text-destructive" bg="bg-destructive/10" delay={0.15} />
      </div>

      {/* Loading / Error / Empty / Grid */}
      {loading ? (
        <LoadingState message="Loading agents..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAgents} />
      ) : agents.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="Belum ada agen"
          description="Buat agent pertama, lalu Run untuk menjalankannya lewat antrean (teks via VPS Murah, dipantau Muse)."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Buat Agen
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {agents.map((agent, idx) => {
            const typeMeta = getAgentTypeMeta(agent.type);
            const statusCfg = STATUS_CONFIG[agent.status];
            const TypeIcon = typeMeta.icon;
            return (
              <motion.div
                key={agent.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
              >
                <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 flex flex-col p-5">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className={cn('flex h-10 w-10 items-center justify-center rounded-xl', typeMeta.bg)}>
                        <TypeIcon className={cn('h-5 w-5', typeMeta.color)} />
                      </div>
                      <div>
                        <h3 className="font-display text-sm font-semibold leading-tight">{agent.name}</h3>
                        <p className="text-xs text-muted-foreground">{typeMeta.label}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className={cn('gap-1.5 text-xs', statusCfg.color, statusCfg.bg)}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', statusCfg.dot, agent.status === 'running' && 'animate-pulse')} />
                      {statusCfg.label}
                    </Badge>
                  </div>

                  {/* Description */}
                  {agent.description && (
                    <p className="mt-3 line-clamp-2 text-xs text-muted-foreground">{agent.description}</p>
                  )}

                  {/* Current task */}
                  {agent.current_task && (
                    <div className="mt-3 rounded-lg border border-border/30 bg-muted/20 p-2.5">
                      <p className="text-xs font-medium text-foreground">{agent.current_task}</p>
                    </div>
                  )}

                  {/* Progress */}
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Progres</span>
                      <span className="font-medium">{agent.progress}%</span>
                    </div>
                    <Progress value={agent.progress} className="h-2" />
                  </div>

                  {/* Schedule + times */}
                  <div className="mt-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Jadwalkan</span>
                      <span className="font-medium">{agent.schedule ?? 'manual'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Terakhir jalan</span>
                      <span className="font-medium">{formatRelativeTime(agent.last_run_at)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Jalan berikutnya</span>
                      <span className="font-medium">{formatRelativeTime(agent.next_run_at)}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border/30 pt-4">
                    <Button
                      size="sm"
                      variant="default"
                      disabled={runningAgentId === agent.id || agent.status === 'running'}
                      onClick={() => handleRunAgent(agent)}
                      title="Jalankan agent sekarang lewat antrean (teks via VPS Murah)"
                    >
                      {runningAgentId === agent.id ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="mr-1 h-3.5 w-3.5" />
                      )}
                      {agent.status === 'running' ? 'Berjalan…' : 'Run'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleViewHistory(agent)}>
                      <History className="mr-1 h-3.5 w-3.5" />
                      Riwayat
                    </Button>
                    <Button size="sm" variant="ghost" className="ml-auto text-destructive hover:text-destructive" onClick={() => handleDelete(agent)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Create Agent Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Buat Agen Baru</DialogTitle>
            <DialogDescription>
              Configure a new AI agent to automate a specific task in your content pipeline.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="agent-name">Nama</Label>
              <Input
                id="agent-name"
                placeholder="e.g. Daily Research Agent"
                value={createForm.name}
                onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Jenis</Label>
              <Select
                value={createForm.type}
                onValueChange={(v) => setCreateForm((p) => ({ ...p, type: v as AgentType }))}
              >
                <SelectTrigger className="max-w-full">
                  <SelectValue placeholder="Pilih jenis agen" />
                </SelectTrigger>
                <SelectContent>
                  {AGENT_TYPES.map((t) => {
                    const Icon = t.icon;
                    return (
                      <SelectItem key={t.value} value={t.value}>
                        <div className="flex items-center gap-2">
                          <Icon className={cn('h-4 w-4', t.color)} />
                          {t.label}
                        </div>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="agent-desc">Deskripsi</Label>
              <Textarea
                id="agent-desc"
                placeholder="Apa tugas agen ini?"
                rows={3}
                value={createForm.description}
                onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Jadwalkan</Label>
              <Select
                value={createForm.schedule}
                onValueChange={(v) => setCreateForm((p) => ({ ...p, schedule: v }))}
              >
                <SelectTrigger className="max-w-full">
                  <SelectValue placeholder="Pilih jadwal" />
                </SelectTrigger>
                <SelectContent>
                  {SCHEDULE_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              Batal
            </Button>
            <Button onClick={handleCreate} disabled={creating}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              {creating ? 'Creating...' : 'Create Agent'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* History Dialog */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-4 w-4" />
              Run History — {historyAgent?.name}
            </DialogTitle>
            <DialogDescription>
              Timeline of recent execution runs for this agent.
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[450px]">
            {historyLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : historyRuns.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">No runs yet for this agent.</div>
            ) : (
              <div className="space-y-3 p-1">
                {historyRuns.map((run) => {
                  const cfg = RUN_STATUS_CONFIG[run.status] ?? RUN_STATUS_CONFIG.pending;
                  const RunIcon = cfg.icon;
                  return (
                    <div key={run.id} className="rounded-lg border border-border/30 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <RunIcon className={cn('h-4 w-4', cfg.color, run.status === 'running' && 'animate-spin')} />
                          <div>
                            <p className="text-sm font-medium">{run.task ?? 'Untitled task'}</p>
                            <p className="text-xs text-muted-foreground">
                              {formatDateTime(run.started_at)}
                            </p>
                          </div>
                        </div>
                        <Badge variant="outline" className={cn('text-xs', cfg.color)}>
                          {cfg.label}
                        </Badge>
                      </div>

                      {/* Duration */}
                      {run.duration_ms != null && (
                        <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3" />
                          Duration: {formatDuration(run.duration_ms)}
                        </div>
                      )}

                      {/* Progress */}
                      {run.status === 'running' && (
                        <div className="mt-2">
                          <Progress value={run.progress} className="h-1.5" />
                        </div>
                      )}

                      {/* Error message */}
                      {run.error_message && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                          <span>{run.error_message}</span>
                        </div>
                      )}

                      {typeof (run.result as Record<string, unknown> | null)?.provider === 'object' &&
                        (run.result as Record<string, unknown>).provider !== null && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Provider: VPS Murah · model{' '}
                            {String(((run.result as Record<string, unknown>).provider as Record<string, unknown>).model ?? '-')}
                            {typeof (((run.result as Record<string, unknown>).provider as Record<string, unknown>).usage as Record<string, unknown> | undefined)?.total_tokens === 'number'
                              ? ` · ${Number((((run.result as Record<string, unknown>).provider as Record<string, unknown>).usage as Record<string, unknown>).total_tokens).toLocaleString('id-ID')} token`
                              : ''}
                          </p>
                        )}

                      {/* Result text from the AI queue job */}
                      {typeof (run.result as Record<string, unknown> | null)?.result_text === 'string' && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs font-medium text-primary">
                            Lihat hasil agent
                          </summary>
                          <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-md bg-muted/30 p-2 text-xs text-muted-foreground">
                            {String((run.result as Record<string, unknown>).result_text)}
                          </pre>
                        </details>
                      )}

                      {/* Logs */}
                      {run.logs && run.logs.length > 0 && (
                        <div className="mt-2 space-y-1 rounded-md bg-muted/30 p-2">
                          {run.logs.map((log, i) => (
                            <div key={i} className="flex items-start gap-2 text-xs">
                              <span className="text-muted-foreground">{new Date(log.time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</span>
                              <span className={cn(
                                'font-medium',
                                log.level === 'error' && 'text-destructive',
                                log.level === 'success' && 'text-success',
                                log.level === 'warning' && 'text-warning',
                                log.level === 'info' && 'text-muted-foreground',
                              )}>
                                {log.message}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Delete run */}
                      <div className="mt-2 flex justify-end">
                        <Button size="sm" variant="ghost" className="h-10 text-xs text-destructive hover:text-destructive lg:h-7" onClick={() => handleDeleteRun(run)}>
                          <Trash2 className="mr-1 h-3 w-3" />
                          Hapus
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHistoryOpen(false)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
