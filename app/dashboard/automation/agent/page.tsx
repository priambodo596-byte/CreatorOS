'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Bot,
  Plus,
  Play,
  Square,
  Trash2,
  History,
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Search,
  TrendingUp,
  Image as ImageIcon,
  FileText,
  Users,
  Video,
  BarChart3,
  Lightbulb,
  Inbox,
  Check,
  X,
  PencilLine,
  Sparkles,
  ChevronDown,
  ChevronUp,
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
  updateAgent,
  deleteAgent,
  fetchAgentRuns,
  deleteAgentRun,
  insertActivityLog,
  type AIAgentRow,
  type AgentRunRow,
} from '@/lib/automation';
import { TEXT_TIER_MODELS, TEXT_TIER_LABEL, type TextTier } from '@/lib/text-provider';
import { AI_CAPABILITY_MAP, AGENT_ROLES } from '@/lib/agent-orchestration.mjs';
import {
  runAgent,
  reconcileAutomation,
  nextRunAt,
  scheduleLabel,
  AUTOMATION_LIMITS_NOTE,
} from '@/lib/automation-executor';
import {
  AGENT_PRESETS,
  installAgentPresets,
  installedPresetKeys,
} from '@/lib/agent-presets';
import {
  fetchPendingApprovals,
  approveApproval,
  rejectApproval,
  requestRevision,
  type AgentApprovalRow,
  type ApproveMode,
} from '@/lib/agent-approvals';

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
  | 'improvement_recommendation'
  | 'content_editing';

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
  { value: 'content_editing', label: 'Penyuntingan Konten', icon: PencilLine, color: 'text-primary', bg: 'bg-primary/10' },
];

const STATUS_CONFIG: Record<AgentStatus, { label: string; color: string; bg: string; dot: string }> = {
  idle: { label: 'Siaga', color: 'text-muted-foreground', bg: 'bg-muted/20', dot: 'bg-muted-foreground' },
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

/** Pilihan jadwal: jam dinding WIB + format interval lama. */
const SCHEDULE_OPTIONS = [
  { value: 'manual', label: 'Manual (jalankan sendiri)' },
  { value: 'daily@05:30', label: 'Setiap hari 05.30 WIB' },
  { value: 'daily@06:00', label: 'Setiap hari 06.00 WIB' },
  { value: 'daily@07:00', label: 'Setiap hari 07.00 WIB' },
  { value: 'daily@17:30', label: 'Setiap hari 17.30 WIB' },
  { value: 'daily@19:00', label: 'Setiap hari 19.00 WIB' },
  { value: 'weekly@1 07:00', label: 'Setiap Senin 07.00 WIB' },
  { value: 'every 1h', label: 'Setiap 1 jam' },
  { value: 'every 6h', label: 'Setiap 6 jam' },
  { value: 'every 24h', label: 'Setiap 24 jam' },
  { value: 'every 7d', label: 'Setiap 7 hari' },
];

function getAgentTypeMeta(type: string) {
  return AGENT_TYPES.find((t) => t.value === type) ?? AGENT_TYPES[0];
}

function formatWib(dateStr: string | null): string {
  if (!dateStr) return '—';
  return (
    new Date(dateStr).toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

function formatRelativeTime(dateStr: string | null): string {
  if (!dateStr) return 'Belum pernah';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const future = diffMs < 0;
  const absMin = Math.floor(Math.abs(diffMs) / 60000);
  const absHr = Math.floor(absMin / 60);
  const absDay = Math.floor(absHr / 24);
  let amount: string;
  if (absMin < 1) return future ? 'Sebentar lagi' : 'Baru saja';
  if (absMin < 60) amount = `${absMin} menit`;
  else if (absHr < 24) amount = `${absHr} jam`;
  else if (absDay < 30) amount = `${absDay} hari`;
  else return formatWib(dateStr);
  return future ? `${amount} lagi` : `${amount} lalu`;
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

function agentConfig(agent: AIAgentRow): Record<string, unknown> {
  return (agent.config as Record<string, unknown> | null) ?? {};
}

function providerBadge(provider: Record<string, unknown> | null | undefined): string | null {
  if (!provider || typeof provider !== 'object') return null;
  const parts: string[] = [];
  if (provider.provider === 'muse') parts.push('Dikerjakan Muse');
  else if (provider.model) parts.push(`VPS Murah · ${String(provider.model)}`);
  const tier = provider.tier;
  if (typeof tier === 'string' && TEXT_TIER_LABEL[tier as TextTier]) {
    parts.push(TEXT_TIER_LABEL[tier as TextTier]);
  }
  const usage = provider.usage as Record<string, unknown> | undefined;
  if (typeof usage?.total_tokens === 'number') {
    parts.push(`${usage.total_tokens.toLocaleString('id-ID')} token`);
  }
  return parts.length ? parts.join(' · ') : null;
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function AutomationAgentPage() {
  const { toast } = useToast();

  const [agents, setAgents] = useState<AIAgentRow[]>([]);
  const [approvals, setApprovals] = useState<AgentApprovalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);

  // Approval state
  const [expandedApprovals, setExpandedApprovals] = useState<Set<string>>(new Set());
  const [approveModes, setApproveModes] = useState<Record<string, ApproveMode>>({});
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [revisionTarget, setRevisionTarget] = useState<AgentApprovalRow | null>(null);
  const [revisionNote, setRevisionNote] = useState('');

  // Editor run dialog state (Agen Editor butuh draft yang ditempel Rio)
  const [editorTarget, setEditorTarget] = useState<AIAgentRow | null>(null);
  const [editorDraft, setEditorDraft] = useState('');
  const [editorNote, setEditorNote] = useState('');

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
  const [scheduleBusyId, setScheduleBusyId] = useState<string | null>(null);

  // History dialog state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyAgent, setHistoryAgent] = useState<AIAgentRow | null>(null);
  const [historyRuns, setHistoryRuns] = useState<AgentRunRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadAll = useCallback(async () => {
    const [agentData, approvalData] = await Promise.all([
      fetchAgents(),
      fetchPendingApprovals().catch(() => [] as AgentApprovalRow[]),
    ]);
    setAgents(agentData);
    setApprovals(approvalData);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadAll();
      } catch (e: any) {
        if (!cancelled) setError(e?.message ?? 'Gagal memuat agen');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  // Lanjutkan run yang menunggu hasil AI + jalankan agen yang jatuh tempo
  // saat halaman dibuka (worker cron Muse melakukan hal yang sama),
  // lalu segarkan daftar agen dan kotak approval.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      await reconcileAutomation({ runDue: true }).catch(() => undefined);
      if (cancelled) return;
      try {
        await loadAll();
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
  }, [loadAll]);

  const missingPresets = AGENT_PRESETS.filter(
    (preset) => !installedPresetKeys(agents).has(preset.preset_key),
  );

  const handleInstallPresets = async () => {
    setInstalling(true);
    try {
      const installed = await installAgentPresets(agents);
      await loadAll();
      toast({
        title: installed.length ? 'Agen siap pakai terpasang' : 'Semua agen siap pakai sudah terpasang',
        description: installed.length
          ? `${installed.length} agen dipasang: ${installed.map((a) => a.name).join(', ')}. Hasilnya masuk kotak approval, tidak diterbitkan otomatis.`
          : 'Tidak ada preset yang belum terpasang.',
      });
    } catch (e: any) {
      toast({ title: 'Gagal memasang agen siap pakai', description: e?.message, variant: 'destructive' });
    } finally {
      setInstalling(false);
    }
  };

  // ── Approval actions ─────────────────────────────────────────────────────
  const handleApprove = async (approval: AgentApprovalRow) => {
    const mode = approveModes[approval.id] ?? 'draft';
    setApprovalBusyId(approval.id);
    try {
      const result = await approveApproval(approval, mode);
      setApprovals((prev) => prev.filter((a) => a.id !== approval.id));
      toast({
        title: 'Draft disetujui',
        description:
          mode === 'suggested' && result.scheduledAt
            ? `"${approval.title}" masuk Content + Publishing sebagai draft dengan usulan jam ${formatWib(result.scheduledAt)}. File video belum ada, jadi belum terbit sendiri — upload file di Publishing untuk menerbitkan.`
            : `"${approval.title}" masuk Content + Publishing sebagai draft. Upload file video di Publishing untuk menerbitkan.`,
      });
    } catch (e: any) {
      toast({ title: 'Gagal menyetujui draft', description: e?.message, variant: 'destructive' });
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleReject = async (approval: AgentApprovalRow) => {
    setApprovalBusyId(approval.id);
    try {
      await rejectApproval(approval);
      setApprovals((prev) => prev.filter((a) => a.id !== approval.id));
      toast({
        title: 'Draft ditolak',
        description: `"${approval.title}" ditolak dan tidak masuk Content.`,
      });
    } catch (e: any) {
      toast({ title: 'Gagal menolak draft', description: e?.message, variant: 'destructive' });
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleRequestRevision = async () => {
    if (!revisionTarget) return;
    if (!revisionNote.trim()) {
      toast({
        title: 'Catatan revisi wajib diisi',
        description: 'Tulis apa yang harus diubah agar agen bisa merevisi draft ini.',
        variant: 'destructive',
      });
      return;
    }
    setApprovalBusyId(revisionTarget.id);
    try {
      await requestRevision(revisionTarget, revisionNote);
      setApprovals((prev) => prev.filter((a) => a.id !== revisionTarget.id));
      toast({
        title: 'Revisi diminta — agen berjalan lagi',
        description: `Agen merevisi "${revisionTarget.title}" sesuai catatanmu. Draft hasil revisi masuk kotak approval ini saat selesai (±2 menit pengecekan antrean).`,
      });
      setRevisionTarget(null);
      setRevisionNote('');
      await loadAll().catch(() => undefined);
    } catch (e: any) {
      toast({ title: 'Gagal meminta revisi', description: e?.message, variant: 'destructive' });
    } finally {
      setApprovalBusyId(null);
    }
  };

  const toggleExpanded = (id: string) => {
    setExpandedApprovals((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // ── Create agent ─────────────────────────────────────────────────────────
  const handleCreate = async () => {
    if (!createForm.name.trim()) {
      toast({ title: 'Nama wajib diisi', description: 'Isi nama agen dulu.', variant: 'destructive' });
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
        title: 'Agen tersimpan',
        description:
          createForm.schedule === 'manual'
            ? `"${agent.name}" tersimpan. Tekan Jalankan sekarang untuk menjalankannya lewat antrean.`
            : `"${agent.name}" tersimpan dan dijadwalkan (${scheduleLabel(createForm.schedule)}); worker Muse menjalankannya saat jatuh tempo.`,
      });
      setCreateOpen(false);
      setCreateForm({ name: '', type: 'research', description: '', schedule: 'manual' });
    } catch (e: any) {
      toast({ title: 'Gagal membuat agen', description: e?.message, variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  // ── Edit schedule ────────────────────────────────────────────────────────
  const handleScheduleChange = async (agent: AIAgentRow, schedule: string) => {
    setScheduleBusyId(agent.id);
    try {
      const updated = await updateAgent(agent.id, {
        schedule,
        next_run_at: nextRunAt(schedule),
      });
      setAgents((prev) => prev.map((a) => (a.id === agent.id ? updated : a)));
      toast({
        title: 'Jadwal diperbarui',
        description:
          schedule === 'manual'
            ? `"${agent.name}" sekarang manual; tidak berjalan otomatis.`
            : `"${agent.name}": ${scheduleLabel(schedule)}, jalan berikutnya ${formatWib(updated.next_run_at)}.`,
      });
    } catch (e: any) {
      toast({ title: 'Gagal mengubah jadwal', description: e?.message, variant: 'destructive' });
    } finally {
      setScheduleBusyId(null);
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
      toast({ title: 'Agen dihapus', description: `"${agent.name}" sudah dihapus.` });
    } catch (e: any) {
      toast({ title: 'Gagal menghapus agen', description: e?.message, variant: 'destructive' });
    }
  };

  // Executor nyata: Jalankan sekarang membuat agent_run dan memasukkan tugas
  // agen ke antrean ai_studio_jobs (teks via VPS Murah); run tetap running
  // sampai hasilnya masuk, lalu draft approval dibuat bila agen approval.
  const handleRunAgent = async (agent: AIAgentRow) => {
    // Agen Editor menyunting draft yang ada: minta draft-nya dulu lewat dialog.
    const presetKey = (agent.config as Record<string, unknown> | null)?.preset_key;
    if (presetKey === 'editor' || agent.type === 'content_editing') {
      setEditorTarget(agent);
      return;
    }
    await startAgentRun(agent);
  };

  const handleRunEditor = async () => {
    if (!editorTarget || !editorDraft.trim()) return;
    const agent = editorTarget;
    const inputDraft = editorDraft.trim();
    const inputNote = editorNote.trim();
    setEditorTarget(null);
    setEditorDraft('');
    setEditorNote('');
    await startAgentRun(agent, { inputDraft, inputNote: inputNote || undefined });
  };

  const startAgentRun = async (
    agent: AIAgentRow,
    extra: { inputDraft?: string; inputNote?: string } = {},
  ) => {
    setRunningAgentId(agent.id);
    try {
      const run = await runAgent(agent.id, { source: 'manual', ...extra });
      await loadAll().catch(() => undefined);
      if (run.status === 'completed') {
        toast({ title: 'Agen selesai', description: `"${agent.name}" selesai. Hasilnya ada di Riwayat.` });
      } else if (run.status === 'failed') {
        toast({
          title: 'Agen gagal',
          description: run.error_message ?? 'Run agen gagal; lihat Riwayat.',
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Agen berjalan — masuk antrean',
          description: `Tugas "${agent.name}" masuk antrean; pekerjaan teks dijalankan worker server memakai DeepSeek, Gemini sebagai cadangan, lewat VPS Murah. Draft hasilnya masuk kotak approval di halaman ini.`,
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
      toast({ title: 'Gagal memuat riwayat', description: e?.message, variant: 'destructive' });
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleDeleteRun = async (run: AgentRunRow) => {
    try {
      await deleteAgentRun(run.id);
      setHistoryRuns((prev) => prev.filter((r) => r.id !== run.id));
      toast({ title: 'Run dihapus' });
    } catch (e: any) {
      toast({ title: 'Gagal menghapus run', description: e?.message, variant: 'destructive' });
    }
  };

  // ── Stats ─────────────────────────────────────────────────────────────────
  const stats = {
    total: agents.length,
    running: agents.filter((a) => a.status === 'running').length,
    pendingApprovals: approvals.length,
    error: agents.filter((a) => a.status === 'error').length,
  };

  const agentNameById = new Map(agents.map((a) => [a.id, a.name]));

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Agen AI"
        description="Agen siap pakai bekerja otomatis sesuai jadwal; hasilnya masuk kotak approval dan kamu tinggal menyetujui, minta revisi, atau menolak. Tidak ada yang diterbitkan otomatis."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={handleInstallPresets} disabled={installing}>
              {installing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-4 w-4" />
              )}
              Pasang agen siap pakai
              {missingPresets.length > 0 && !loading ? ` (${missingPresets.length} belum)` : ''}
            </Button>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Buat Agen
            </Button>
          </div>
        }
      />

      {/* ── Kotak approval ─────────────────────────────────────────────── */}
      <section aria-label="Menunggu approval" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Inbox className="h-5 w-5 text-primary" />
          <h2 className="font-display text-lg font-semibold">Menunggu approval</h2>
          <Badge variant={approvals.length > 0 ? 'default' : 'outline'}>{approvals.length} draft</Badge>
          <Link
            href="/dashboard/approval"
            className="text-xs font-medium text-primary hover:underline"
          >
            Buka semua approval (draft agen + pipeline) di menu Approval
          </Link>
        </div>
        {approvals.length === 0 ? (
          <Card className="bg-card border border-border shadow-xs p-4 text-sm text-muted-foreground">
            Belum ada draft menunggu approval. Agen terjadwal berjalan otomatis (Konten Harian
            05.30, Riset Tren 06.00, Cerita Chat 17.30, Analitik Senin 07.00 WIB) dan draft
            hasilnya muncul di sini untuk kamu setujui. Kamu juga bisa menekan
            &ldquo;Jalankan sekarang&rdquo; pada agen mana pun.
          </Card>
        ) : (
          <div className="space-y-3">
            {approvals.map((approval) => {
              const expanded = expandedApprovals.has(approval.id);
              const badge = providerBadge(approval.provider);
              const busy = approvalBusyId === approval.id;
              const mode = approveModes[approval.id] ?? 'draft';
              return (
                <Card
                  key={approval.id}
                  className="bg-card border border-border shadow-xs space-y-3 p-4 md:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold leading-snug [overflow-wrap:anywhere]">
                        {approval.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {approval.agent_id
                          ? agentNameById.get(approval.agent_id) ?? 'Agen AI'
                          : 'Agen AI'}{' '}
                        · dibuat {formatWib(approval.created_at)}
                        {approval.suggested_publish_at
                          ? ` · usulan jam tayang ${formatWib(approval.suggested_publish_at)}`
                          : ''}
                      </p>
                    </div>
                    {badge && (
                      <Badge variant="outline" className="shrink-0 text-[11px]">
                        {badge}
                      </Badge>
                    )}
                  </div>

                  <div
                    className={cn(
                      'whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg bg-muted/30 p-3 text-sm text-foreground',
                      !expanded && 'line-clamp-6',
                    )}
                  >
                    {approval.body}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-10 px-2 text-xs lg:h-8"
                    onClick={() => toggleExpanded(approval.id)}
                  >
                    {expanded ? (
                      <>
                        <ChevronUp className="mr-1 h-3.5 w-3.5" /> Tutup pratinjau
                      </>
                    ) : (
                      <>
                        <ChevronDown className="mr-1 h-3.5 w-3.5" /> Lihat draft penuh
                      </>
                    )}
                  </Button>

                  <div className="flex flex-col gap-3 border-t border-border/30 pt-3 sm:flex-row sm:flex-wrap sm:items-end">
                    <div className="space-y-1.5">
                      <Label className="text-xs">Saat disetujui</Label>
                      <Select
                        value={mode}
                        onValueChange={(v) =>
                          setApproveModes((prev) => ({ ...prev, [approval.id]: v as ApproveMode }))
                        }
                      >
                        <SelectTrigger className="h-11 w-full sm:w-56 lg:h-10">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="draft">Draft saja</SelectItem>
                          <SelectItem value="suggested" disabled={!approval.suggested_publish_at}>
                            Pakai usulan jam
                            {approval.suggested_publish_at
                              ? ` (${formatWib(approval.suggested_publish_at)})`
                              : ' (tidak ada usulan)'}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="max-w-sm text-[11px] leading-snug text-muted-foreground">
                        Setujui hanya membuat draft di Content + Publishing. File video belum
                        ada, jadi draft tidak terbit sendiri; usulan jam hanya mengisi jadwal
                        draft.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 sm:ml-auto">
                      <Button
                        size="sm"
                        className="h-11 lg:h-9"
                        disabled={busy}
                        onClick={() => handleApprove(approval)}
                      >
                        {busy ? (
                          <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                        ) : (
                          <Check className="mr-1 h-4 w-4" />
                        )}
                        Setujui
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-11 lg:h-9"
                        disabled={busy}
                        onClick={() => {
                          setRevisionTarget(approval);
                          setRevisionNote('');
                        }}
                      >
                        <PencilLine className="mr-1 h-4 w-4" />
                        Minta revisi
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-11 text-destructive hover:text-destructive lg:h-9"
                        disabled={busy}
                        onClick={() => handleReject(approval)}
                      >
                        <X className="mr-1 h-4 w-4" />
                        Tolak
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <Card className="bg-card border border-border shadow-xs space-y-2 p-4 text-sm">
        <p className="font-medium">Provider teks: DeepSeek → Gemini via VPS Murah</p>
        <p className="text-muted-foreground">
          Pekerjaan teks agen (riset, naskah, analisis, SEO) dikerjakan worker
          server begitu masuk antrean: DeepSeek murah sebagai utama, Gemini
          sebagai cadangan, lewat VPS Murah. AIport tidak dipakai untuk teks.
          Hasil + model + pemakaian token ditulis ke riwayat run dan draft
          approval. Bila key teks belum ditempel atau provider gagal, pekerjaan
          diteruskan ke antrean Muse dengan alasan jujur, bukan hilang.
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TEXT_TIER_MODELS) as TextTier[]).map((tier) => (
            <Badge key={tier} variant="outline" className="text-[11px]">
              {TEXT_TIER_LABEL[tier]}: {TEXT_TIER_MODELS[tier].join(' → ')}
            </Badge>
          ))}
        </div>
      </Card>

      <section aria-label="Peran agen pipeline" className="space-y-3">
        <h2 className="font-display text-lg font-semibold">Peran agen & komunikasi antaragen</h2>
        <p className="text-sm text-muted-foreground">
          Di Pipeline Video setiap agen punya peran sendiri dan berkomunikasi lewat
          handoff terstruktur (keputusan, alasan, arahan untuk agen berikutnya, risiko).
          Hasil yang tidak lengkap dikembalikan ke agen sebelumnya dengan catatan, dan
          semua kiriman terlihat di log Pipeline Video. Approval tetap di tanganmu di
          tahap script, hasil akhir, dan publish.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {AGENT_ROLES.map((r) => (
            <Card key={r.key} className="space-y-1 p-3 text-sm">
              <p className="font-medium">{r.stage}. {r.agent}</p>
              <p className="text-muted-foreground">{r.role}</p>
              <p className="text-xs text-muted-foreground">
                Terima: {r.inputs.join('; ')} · Kirim: {r.outputs.join('; ')}
              </p>
            </Card>
          ))}
        </div>
      </section>

      <section aria-label="Peta kemampuan AI" className="space-y-3">
        <h2 className="font-display text-lg font-semibold">Fitur yang bisa dioperasikan AI</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {AI_CAPABILITY_MAP.map((c) => (
            <Card key={c.feature} className="space-y-1 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{c.feature}</p>
                <Badge
                  className={
                    c.status === 'ai'
                      ? 'bg-teal-700 text-white'
                      : c.status === 'approval'
                        ? 'bg-amber-500 text-white'
                        : 'bg-muted text-muted-foreground'
                  }
                >
                  {c.status === 'ai'
                    ? 'Dioperasikan AI'
                    : c.status === 'approval'
                      ? 'AI siapkan, kamu approval'
                      : 'Belum bisa'}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">Menu: {c.menu}</p>
              <p className="text-muted-foreground">{c.how}</p>
              <p className="text-xs text-muted-foreground">Batas: {c.limit}</p>
            </Card>
          ))}
        </div>
      </section>

      <Card className="bg-card border shadow-xs border-warning/40 p-4 text-sm text-muted-foreground">
        <span className="font-medium text-warning">Batas executor:</span> {AUTOMATION_LIMITS_NOTE}{' '}
        Tipe agen thumbnail/shorts/publikasi belum didukung dan run-nya akan gagal dengan
        alasan jelas. Progres hanya 0% saat menunggu dan 100% saat selesai — tidak ada
        progres simulasi.
      </Card>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total Agen" value={stats.total} icon={Bot} color="text-primary" bg="bg-primary/10" delay={0} />
        <StatCard label="Menunggu approval" value={stats.pendingApprovals} icon={Inbox} color="text-warning" bg="bg-warning/10" delay={0.05} />
        <StatCard label="Berjalan" value={stats.running} icon={Play} color="text-info" bg="bg-info/10" delay={0.1} />
        <StatCard label="Error" value={stats.error} icon={AlertCircle} color="text-destructive" bg="bg-destructive/10" delay={0.15} />
      </div>

      {/* Loading / Error / Empty / Grid */}
      {loading ? (
        <LoadingState message="Memuat agen..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      ) : agents.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="Belum ada agen"
          description="Pasang 5 agen siap pakai (Riset Tren, Script & Hook, Konten Harian Pejuang Rupiah, Cerita Chat, Analitik Channel) atau buat agen sendiri."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={handleInstallPresets} disabled={installing}>
                {installing ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-2 h-4 w-4" />
                )}
                Pasang agen siap pakai
              </Button>
              <Button variant="outline" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Buat Agen
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {agents.map((agent, idx) => {
            const typeMeta = getAgentTypeMeta(agent.type);
            const statusCfg = STATUS_CONFIG[agent.status] ?? STATUS_CONFIG.idle;
            const TypeIcon = typeMeta.icon;
            const config = agentConfig(agent);
            const tier = typeof config.tier === 'string' ? (config.tier as TextTier) : null;
            const isPreset = typeof config.preset_key === 'string' && config.preset_key;
            const scheduleValue = agent.schedule ?? 'manual';
            const scheduleOptions = SCHEDULE_OPTIONS.some((o) => o.value === scheduleValue)
              ? SCHEDULE_OPTIONS
              : [...SCHEDULE_OPTIONS, { value: scheduleValue, label: scheduleLabel(scheduleValue) }];
            return (
              <motion.div
                key={agent.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
              >
                <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 flex h-full flex-col p-5">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', typeMeta.bg)}>
                        <TypeIcon className={cn('h-5 w-5', typeMeta.color)} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{agent.name}</h3>
                        <p className="text-xs text-muted-foreground">{typeMeta.label}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className={cn('shrink-0 gap-1.5 text-xs', statusCfg.color, statusCfg.bg)}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', statusCfg.dot, agent.status === 'running' && 'animate-pulse')} />
                      {statusCfg.label}
                    </Badge>
                  </div>

                  {/* Badges preset/tier/approval */}
                  {(isPreset || tier || config.approval === true) && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {isPreset && (
                        <Badge variant="outline" className="text-[11px]">Siap pakai</Badge>
                      )}
                      {config.approval === true && (
                        <Badge variant="outline" className="text-[11px]">Hasil ke kotak approval</Badge>
                      )}
                      {tier && TEXT_TIER_LABEL[tier] && (
                        <Badge variant="outline" className="text-[11px]">
                          Model {TEXT_TIER_LABEL[tier]}
                        </Badge>
                      )}
                    </div>
                  )}

                  {/* Description */}
                  {agent.description && (
                    <p className="mt-3 line-clamp-3 text-xs text-muted-foreground">{agent.description}</p>
                  )}

                  {/* Current task */}
                  {agent.current_task && (
                    <div className="mt-3 rounded-lg border border-border/30 bg-muted/20 p-2.5">
                      <p className="line-clamp-2 text-xs font-medium text-foreground">{agent.current_task}</p>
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Jadwal</span>
                      <span className="text-right font-medium">{scheduleLabel(agent.schedule)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Terakhir jalan</span>
                      <span className="text-right font-medium">
                        {agent.last_run_at
                          ? `${formatWib(agent.last_run_at)} (${formatRelativeTime(agent.last_run_at)})`
                          : 'Belum pernah'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Jalan berikutnya</span>
                      <span className="text-right font-medium">
                        {agent.next_run_at
                          ? `${formatWib(agent.next_run_at)} (${formatRelativeTime(agent.next_run_at)})`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  {/* Edit schedule */}
                  <div className="mt-3 space-y-1.5">
                    <Label className="text-xs">Ubah jadwal</Label>
                    <Select
                      value={scheduleValue}
                      disabled={scheduleBusyId === agent.id}
                      onValueChange={(v) => handleScheduleChange(agent, v)}
                    >
                      <SelectTrigger className="h-11 w-full lg:h-10">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {scheduleOptions.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Actions */}
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border/30 pt-4">
                    <Button
                      size="sm"
                      variant="default"
                      className="h-11 lg:h-9"
                      disabled={runningAgentId === agent.id || agent.status === 'running'}
                      onClick={() => handleRunAgent(agent)}
                      title="Jalankan agen sekarang lewat antrean (teks via VPS Murah)"
                    >
                      {runningAgentId === agent.id ? (
                        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="mr-1 h-3.5 w-3.5" />
                      )}
                      {agent.status === 'running' ? 'Berjalan…' : 'Jalankan sekarang'}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-11 lg:h-9" onClick={() => handleViewHistory(agent)}>
                      <History className="mr-1 h-3.5 w-3.5" />
                      Riwayat
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto h-11 text-destructive hover:text-destructive lg:h-9"
                      onClick={() => handleDelete(agent)}
                      aria-label={`Hapus ${agent.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Editor Run Dialog */}
      <Dialog
        open={editorTarget !== null}
        onOpenChange={(open) => {
          if (!open) setEditorTarget(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>Sunting draft dengan {editorTarget?.name ?? 'Agen Editor'}</DialogTitle>
            <DialogDescription>
              Tempel draft yang mau disunting (script, caption, cerita chat, atau hook). Agen
              memperbaiki bahasa dan alur, menajamkan hook, memberi 3 pilihan judul dan teks
              thumbnail, menandai bagian berisiko, dan hasilnya masuk kotak approval — tidak
              ada yang terbit otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="editor-draft">Draft yang disunting (wajib)</Label>
              <Textarea
                id="editor-draft"
                placeholder="Tempel draft script/caption/cerita chat/hook di sini…"
                rows={10}
                value={editorDraft}
                onChange={(e) => setEditorDraft(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="editor-note">Catatan untuk editor (opsional)</Label>
              <Textarea
                id="editor-note"
                placeholder="Contoh: pertahankan gaya santai, caption jangan terlalu panjang, target tayang 19.00."
                rows={3}
                value={editorNote}
                onChange={(e) => setEditorNote(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditorTarget(null)}>
              Batal
            </Button>
            <Button onClick={handleRunEditor} disabled={!editorDraft.trim()}>
              <PencilLine className="mr-2 h-4 w-4" />
              Sunting draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revision Dialog */}
      <Dialog
        open={revisionTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevisionTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Minta revisi draft</DialogTitle>
            <DialogDescription>
              Tulis catatan revisi untuk &ldquo;{revisionTarget?.title}&rdquo;. Agen berjalan
              ulang membawa catatan ini + draft sebelumnya, dan hasil revisinya masuk kotak
              approval sebagai draft baru.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="revision-note">Catatan revisi (wajib)</Label>
            <Textarea
              id="revision-note"
              placeholder="Contoh: hook kurang nendang, buat lebih spesifik soal ongkos; caption tambahkan pertanyaan untuk penonton."
              rows={4}
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevisionTarget(null)} disabled={approvalBusyId !== null}>
              Batal
            </Button>
            <Button onClick={handleRequestRevision} disabled={approvalBusyId !== null || !revisionNote.trim()}>
              {approvalBusyId !== null ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <PencilLine className="mr-2 h-4 w-4" />
              )}
              Kirim revisi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Agent Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Buat Agen Baru</DialogTitle>
            <DialogDescription>
              Atur agen AI untuk tugas tertentu di pipeline kontenmu. Untuk agen siap pakai
              dengan kotak approval, gunakan tombol &ldquo;Pasang agen siap pakai&rdquo;.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="agent-name">Nama</Label>
              <Input
                id="agent-name"
                placeholder="Contoh: Agen Riset Harian"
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
              <Label htmlFor="agent-desc">Deskripsi tugas</Label>
              <Textarea
                id="agent-desc"
                placeholder="Apa tugas agen ini?"
                rows={3}
                value={createForm.description}
                onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Jadwal</Label>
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
              {creating ? 'Menyimpan...' : 'Buat Agen'}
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
              Riwayat Run — {historyAgent?.name}
            </DialogTitle>
            <DialogDescription>
              Daftar run terakhir agen ini beserta hasilnya.
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[450px]">
            {historyLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : historyRuns.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Belum ada run untuk agen ini.
              </div>
            ) : (
              <div className="space-y-3 p-1">
                {historyRuns.map((run) => {
                  const cfg = RUN_STATUS_CONFIG[run.status] ?? RUN_STATUS_CONFIG.pending;
                  const RunIcon = cfg.icon;
                  const result = (run.result as Record<string, unknown> | null) ?? {};
                  const badge = providerBadge(
                    typeof result.provider === 'object' && result.provider !== null
                      ? (result.provider as Record<string, unknown>)
                      : null,
                  );
                  return (
                    <div key={run.id} className="rounded-lg border border-border/30 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <RunIcon className={cn('h-4 w-4 shrink-0', cfg.color, run.status === 'running' && 'animate-spin')} />
                          <div className="min-w-0">
                            <p className="line-clamp-2 text-sm font-medium">{run.task ?? 'Tugas agen'}</p>
                            <p className="text-xs text-muted-foreground">{formatWib(run.started_at)}</p>
                          </div>
                        </div>
                        <Badge variant="outline" className={cn('shrink-0 text-xs', cfg.color)}>
                          {cfg.label}
                        </Badge>
                      </div>

                      {run.duration_ms != null && (
                        <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3" />
                          Durasi: {formatDuration(run.duration_ms)}
                        </div>
                      )}

                      {run.status === 'running' && (
                        <div className="mt-2">
                          <Progress value={run.progress} className="h-1.5" />
                        </div>
                      )}

                      {run.error_message && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                          <span>{run.error_message}</span>
                        </div>
                      )}

                      {badge && <p className="mt-2 text-xs text-muted-foreground">Provider: {badge}</p>}

                      {typeof result.approval_id === 'string' && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Draft approval dibuat dari run ini (lihat kotak Menunggu approval).
                        </p>
                      )}

                      {typeof result.result_text === 'string' && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs font-medium text-primary">
                            Lihat hasil agen
                          </summary>
                          <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-md bg-muted/30 p-2 text-xs text-muted-foreground">
                            {String(result.result_text)}
                          </pre>
                        </details>
                      )}

                      {run.logs && run.logs.length > 0 && (
                        <div className="mt-2 space-y-1 rounded-md bg-muted/30 p-2">
                          {run.logs.map((log, i) => (
                            <div key={i} className="flex items-start gap-2 text-xs">
                              <span className="shrink-0 text-muted-foreground">
                                {new Date(log.time).toLocaleTimeString('id-ID', {
                                  timeZone: 'Asia/Jakarta',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              <span className={cn(
                                'font-medium [overflow-wrap:anywhere]',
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
