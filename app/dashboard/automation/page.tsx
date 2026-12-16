"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Workflow,
  Plus,
  Trash2,
  Play,
  Pause,
  Settings2,
  Loader2,
  Zap,
  Youtube,
  FileText,
  Mic,
  Image as ImageIcon,
  Calendar,
  Mail,
  GripVertical,
  ArrowRight,
  Copy,
  Save,
  Search,
  Clock,
  History,
  Download,
  Upload,
  Send,
  Database,
  GitBranch,
  Repeat,
  Webhook,
  Globe,
  MessageSquare,
  Hash,
  Bell,
  Subtitles,
  TrendingUp,
  CloudUpload,
  Film,
  Clapperboard,
  Timer,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Repeat as RepeatIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/dashboard/shared";
import { cn } from "@/lib/utils";
import {
  fetchWorkflows,
  insertWorkflow,
  updateWorkflow,
  deleteWorkflow,
  duplicateWorkflow,
  fetchVersions,
  insertVersion,
  deleteVersion,
  fetchExecutions,
  insertActivityLog,
  type WorkflowRow,
  type WorkflowExecutionRow,
  type WorkflowVersionRow,
} from "@/lib/automation";
import {
  runWorkflow,
  reconcileAutomation,
  classifyNode,
  summarizeNodeResults,
  AUTOMATION_LIMITS_NOTE,
} from "@/lib/automation-executor";

// NOTE: This file is intentionally reconstructed to keep the automation module stable.
// Integrations UI issue should not depend on the exact automation UI internals.

type NodeType =
  | "trigger"
  | "research_topic"
  | "youtube_research"
  | "research_analysis"
  | "content_ideas"
  | "hook_titles"
  | "generate_script"
  | "generate_storyboard"
  | "generate_thumbnail"
  | "generate_voiceover"
  | "generate_video"
  | "generate_subtitle"
  | "seo_optimizer"
  | "upload_supabase"
  | "upload_youtube"
  | "schedule_publish"
  | "send_notification"
  | "save_to_database"
  | "delay"
  | "condition"
  | "loop"
  | "webhook"
  | "http_request"
  | "email"
  | "slack"
  | "discord"
  | "telegram";

interface WorkflowNode {
  id: string;
  type: NodeType;
  label: string;
  config: Record<string, string>;
}

interface WorkflowDef {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNode[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface NodeCatalogEntry {
  type: NodeType;
  label: string;
  icon: typeof Zap;
  color: string;
  bg: string;
  description: string;
  category:
    | "trigger"
    | "content"
    | "media"
    | "distribution"
    | "logic"
    | "notification";
}

const NODE_CATALOG: NodeCatalogEntry[] = [
  {
    type: "trigger",
    label: "Pemicu",
    icon: Zap,
    color: "text-warning",
    bg: "bg-warning/10",
    description: "Mulai workflow manual, terjadwal, atau dari peristiwa",
    category: "trigger",
  },
  {
    type: "research_topic",
    label: "Riset Topik",
    icon: Search,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Riset topik trending dan kata kunci",
    category: "content",
  },
  {
    type: "youtube_research",
    label: "Riset YouTube (data nyata)",
    icon: Youtube,
    color: "text-destructive",
    bg: "bg-destructive/10",
    description: "Ambil trending/keyword YouTube asli; hasilnya jadi masukan langkah berikutnya",
    category: "content",
  },
  {
    type: "research_analysis",
    label: "Analisis Pola Riset",
    icon: Search,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Olah hasil Riset YouTube: pola judul/hook/format + celah Pridev",
    category: "content",
  },
  {
    type: "content_ideas",
    label: "Ide Konten dari Riset",
    icon: FileText,
    color: "text-success",
    bg: "bg-success/10",
    description: "Buat ide orisinal dari riset, tersimpan draft di Content",
    category: "content",
  },
  {
    type: "hook_titles",
    label: "Hook & Judul Orisinal",
    icon: TrendingUp,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Hook 3 detik + judul orisinal dari hasil riset/ide sebelumnya",
    category: "content",
  },
  {
    type: "generate_script",
    label: "Buat Naskah",
    icon: FileText,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Buat naskah video lewat antrean Muse",
    category: "content",
  },
  {
    type: "generate_storyboard",
    label: "Buat Storyboard",
    icon: Clapperboard,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Storyboard per adegan dari naskah",
    category: "content",
  },
  {
    type: "seo_optimizer",
    label: "Optimasi SEO",
    icon: TrendingUp,
    color: "text-success",
    bg: "bg-success/10",
    description: "Judul, deskripsi, dan kata kunci via antrean Muse",
    category: "content",
  },
  {
    type: "generate_thumbnail",
    label: "Buat Thumbnail",
    icon: ImageIcon,
    color: "text-success",
    bg: "bg-success/10",
    description: "Buat gambar thumbnail",
    category: "media",
  },
  {
    type: "generate_voiceover",
    label: "Buat Voice Over",
    icon: Mic,
    color: "text-muted-foreground",
    bg: "bg-muted",
    description: "Audio voice over (ElevenLabs belum terhubung)",
    category: "media",
  },
  {
    type: "generate_video",
    label: "Buat Video",
    icon: Film,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Rakit atau buat video final",
    category: "media",
  },
  {
    type: "generate_subtitle",
    label: "Buat Subtitle",
    icon: Subtitles,
    color: "text-muted-foreground",
    bg: "bg-muted",
    description: "Subtitle/caption dari audio atau naskah",
    category: "media",
  },
  {
    type: "upload_supabase",
    label: "Upload ke Supabase",
    icon: Database,
    color: "text-success",
    bg: "bg-success/10",
    description: "Upload aset ke Supabase Storage",
    category: "distribution",
  },
  {
    type: "upload_youtube",
    label: "Upload ke YouTube",
    icon: Youtube,
    color: "text-destructive",
    bg: "bg-destructive/10",
    description: "Upload video ke channel YouTube",
    category: "distribution",
  },
  {
    type: "schedule_publish",
    label: "Jadwalkan Publish",
    icon: Calendar,
    color: "text-warning",
    bg: "bg-warning/10",
    description: "Jadwalkan konten tayang pada waktu tertentu",
    category: "distribution",
  },
  {
    type: "delay",
    label: "Jeda",
    icon: Timer,
    color: "text-muted-foreground",
    bg: "bg-muted/20",
    description: "Tunggu selama durasi tertentu sebelum lanjut",
    category: "logic",
  },
  {
    type: "condition",
    label: "Kondisi",
    icon: GitBranch,
    color: "text-muted-foreground",
    bg: "bg-muted/20",
    description: "Cabang berdasarkan kondisi",
    category: "logic",
  },
  {
    type: "loop",
    label: "Perulangan",
    icon: RepeatIcon,
    color: "text-muted-foreground",
    bg: "bg-muted/20",
    description: "Ulangi untuk tiap item",
    category: "logic",
  },
  {
    type: "webhook",
    label: "Webhook",
    icon: Webhook,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Picu atau terima lewat endpoint webhook",
    category: "logic",
  },
  {
    type: "http_request",
    label: "Permintaan HTTP",
    icon: Globe,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Kirim permintaan HTTP ke URL tujuan",
    category: "logic",
  },
  {
    type: "save_to_database",
    label: "Simpan Hasil (Log Aktivitas)",
    icon: Database,
    color: "text-success",
    bg: "bg-success/10",
    description: "Simpan hasil langkah sebelumnya sebagai catatan Activity Logs",
    category: "distribution",
  },
  {
    type: "send_notification",
    label: "Notifikasi (Log Aktivitas)",
    icon: Bell,
    color: "text-warning",
    bg: "bg-warning/10",
    description: "Catat notifikasi di Activity Logs (bukan push/email)",
    category: "notification",
  },
  {
    type: "email",
    label: "Email",
    icon: Mail,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Kirim email notifikasi",
    category: "notification",
  },
  {
    type: "slack",
    label: "Slack",
    icon: Hash,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Kirim pesan ke channel Slack",
    category: "notification",
  },
  {
    type: "discord",
    label: "Discord",
    icon: MessageSquare,
    color: "text-muted-foreground",
    bg: "bg-muted",
    description: "Kirim pesan ke channel Discord",
    category: "notification",
  },
  {
    type: "telegram",
    label: "Telegram",
    icon: Send,
    color: "text-primary",
    bg: "bg-primary/10",
    description: "Kirim pesan lewat bot Telegram",
    category: "notification",
  },
];

const NODE_CATEGORIES: {
  label: string;
  value: NodeCatalogEntry["category"];
}[] = [
  { label: "Konten", value: "content" },
  { label: "Media", value: "media" },
  { label: "Distribusi", value: "distribution" },
  { label: "Logika", value: "logic" },
  { label: "Notifikasi", value: "notification" },
];

function getNodeTypeMeta(type: NodeType): NodeCatalogEntry {
  return NODE_CATALOG.find((n) => n.type === type) ?? NODE_CATALOG[0];
}

function genNodeId(): string {
  return `node_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function dbToWorkflow(row: WorkflowRow): WorkflowDef {
  const triggerNode: WorkflowNode =
    row.trigger &&
    typeof row.trigger === "object" &&
    "id" in (row.trigger as Record<string, unknown>)
      ? (row.trigger as WorkflowNode)
      : {
          id: genNodeId(),
          type: "trigger",
          label: "Mulai",
          config: {},
        };

  const actionNodes: WorkflowNode[] = Array.isArray(row.actions)
    ? (row.actions as WorkflowNode[])
    : [];

  return {
    id: row.id,
    name: row.name,
    description: row.description || "",
    nodes: [triggerNode, ...actionNodes],
    active: row.enabled ?? false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function workflowToDb(wf: WorkflowDef) {
  const [triggerNode, ...actionNodes] = wf.nodes;
  return {
    name: wf.name,
    description: wf.description,
    trigger: (triggerNode as unknown as Record<string, unknown>) ?? {},
    actions: actionNodes,
    enabled: wf.active,
    updated_at: new Date().toISOString(),
  };
}

function getConfigFields(
  type: NodeType
): { key: string; label: string; placeholder: string }[] {
  switch (type) {
    case "trigger":
      // Trigger tidak punya config executor: workflow dimulai manual (Run)
      // atau lewat Scheduled Job jatuh tempo.
      return [];
    case "generate_script":
      return [
        { key: "topic", label: "Topik", placeholder: "pejuang rupiah" },
        { key: "length", label: "Panjang", placeholder: "10 menit" },
        { key: "tone", label: "Nada", placeholder: "santai" },
      ];
    case "generate_storyboard":
      return [
        { key: "scenes", label: "Jumlah adegan", placeholder: "8" },
        { key: "style", label: "Gaya", placeholder: "sinematik" },
      ];
    case "generate_thumbnail":
      return [
        { key: "style", label: "Gaya", placeholder: "sinematik" },
        { key: "size", label: "Ukuran", placeholder: "1280x720" },
      ];
    case "generate_voiceover":
      return [
        { key: "voice", label: "Suara", placeholder: "nama suara" },
        { key: "stability", label: "Stabilitas", placeholder: "0.5" },
      ];
    case "generate_video":
      return [
        { key: "resolution", label: "Resolusi", placeholder: "1920x1080" },
        { key: "format", label: "Format", placeholder: "mp4" },
      ];
    case "generate_subtitle":
      return [
        { key: "transcript", label: "Transcript / Script", placeholder: "Naskah yang disusun jadi SRT" },
        { key: "language", label: "Bahasa", placeholder: "id" },
      ];
    case "research_topic":
      return [{ key: "topic", label: "Topik", placeholder: "pejuang rupiah" }];
    case "youtube_research":
      return [
        { key: "keyword", label: "Keyword (opsional)", placeholder: "pejuang rupiah" },
        { key: "region", label: "Region", placeholder: "ID" },
        { key: "category", label: "Kategori (ID/nama, kosong=semua)", placeholder: "24 / hiburan" },
        { key: "limit", label: "Jumlah video (maks 25)", placeholder: "10" },
      ];
    case "research_analysis":
      return [{ key: "focus", label: "Fokus analisis (opsional)", placeholder: "pola hook Shorts pekerja" }];
    case "content_ideas":
      return [{ key: "count", label: "Jumlah ide (min 3)", placeholder: "5" }];
    case "hook_titles":
      return [
        { key: "count", label: "Jumlah hook/judul", placeholder: "10" },
        { key: "topic", label: "Topik (opsional)", placeholder: "pejuang rupiah" },
      ];
    case "seo_optimizer":
      return [
        { key: "topic", label: "Topik / Judul", placeholder: "Judul atau topik konten" },
        { key: "keyword", label: "Kata kunci", placeholder: "kata kunci utama" },
      ];
    case "webhook":
    case "http_request":
      return [
        { key: "url", label: "URL tujuan", placeholder: "https://example.com/webhook" },
        { key: "webhook_id", label: "Webhook ID (opsional, dari halaman Webhooks)", placeholder: "uuid webhook tersimpan" },
        { key: "method", label: "Metode", placeholder: "POST" },
        { key: "event", label: "Event", placeholder: "automation.webhook" },
        { key: "message", label: "Pesan", placeholder: "Pesan yang dikirim" },
      ];
    case "delay":
      return [{ key: "duration", label: "Durasi (maks 60 detik)", placeholder: "30s" }];
    case "send_notification":
    case "save_to_database":
      return [{ key: "message", label: "Pesan", placeholder: "Catatan untuk Log Aktivitas" }];
    default:
      return [];
  }
}

function NodeCard({
  node,
  index,
  total,
  onRemove,
  onEdit,
}: {
  node: WorkflowNode;
  index: number;
  total: number;
  onRemove: () => void;
  onEdit: () => void;
}) {
  const meta = getNodeTypeMeta(node.type);
  const Icon = meta.icon;

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      transition={{ delay: index * 0.05 }}
      className="relative"
    >
      <Card className="transition-colors hover:border-primary/40 group p-4">
        <div className="flex items-start gap-3">
          <div className="flex flex-col items-center gap-1">
            <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground/50" />
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Icon className="h-5 w-5 text-white" />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Langkah {index + 1}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn("max-w-full whitespace-normal break-words text-left text-xs", meta.color, meta.bg)}
                  >
                    {meta.label}
                  </Badge>
                  {node.type !== "trigger" &&
                    (classifyNode(node).supported ? (
                      <Badge variant="outline" className="max-w-full whitespace-normal break-words text-left bg-success/10 text-xs text-success">
                        Didukung executor
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="max-w-full whitespace-normal break-words text-left bg-destructive/10 text-xs text-destructive">
                        Belum didukung — Run akan gagal di langkah ini
                      </Badge>
                    ))}
                </div>
                <h3 className="mt-1 break-words font-display text-sm font-semibold">
                  {node.label}
                </h3>
                {node.type === "trigger" && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Mulai manual lewat Run, atau terjadwal lewat Scheduled Job. Config schedule/event lama tidak dipakai executor.
                  </p>
                )}
                {node.type !== "trigger" && Object.keys(node.config).length > 0 && (
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">
                    {Object.entries(node.config)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(" · ")}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 gap-1 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100">
                <Button
                  size="icon" aria-label="Pengaturan"
                  variant="ghost"
                  className="h-10 w-10 lg:h-7 lg:w-7"
                  onClick={onEdit}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </Button>
                {node.type !== "trigger" && (
                  <Button
                    size="icon" aria-label="Hapus"
                    variant="ghost"
                    className="h-10 w-10 text-destructive lg:h-7 lg:w-7"
                    onClick={onRemove}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </Card>
      {index < total - 1 && (
        <div className="flex justify-center py-1">
          <ArrowRight className="h-4 w-4 rotate-90 text-muted-foreground/40" />
        </div>
      )}
    </motion.div>
  );
}

function NodeEditorDialog({
  open,
  node,
  onClose,
  onSave,
}: {
  open: boolean;
  node: WorkflowNode | null;
  onClose: () => void;
  onSave: (label: string, config: Record<string, string>) => void;
}) {
  const [label, setLabel] = useState("");
  const [config, setConfig] = useState<Record<string, string>>({});

  useEffect(() => {
    if (node) {
      setLabel(node.label);
      setConfig(node.config);
    }
  }, [node]);

  if (!node) return null;

  const meta = getNodeTypeMeta(node.type);
  const configFields = getConfigFields(node.type);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <meta.icon className={cn("h-5 w-5", meta.color)} />
            Atur {meta.label}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Node Label
            </label>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Nama langkah ini"
            />
          </div>

          {configFields.length > 0 && (
            <div className="space-y-3">
              {configFields.map((field) => (
                <div key={field.key}>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    {field.label}
                  </label>
                  <Input
                    value={config[field.key] ?? ""}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    placeholder={field.placeholder}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(label, config)}>
            <Save className="mr-2 h-4 w-4" />
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function WorkflowBuilderPage() {
  const { toast } = useToast();

  const [workflows, setWorkflows] = useState<WorkflowDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [showNewDialog, setShowNewDialog] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const [editingNode, setEditingNode] = useState<WorkflowDef | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const [saving, setSaving] = useState(false);

  const [versionDialogOpen, setVersionDialogOpen] = useState(false);
  const [versions, setVersions] = useState<WorkflowVersionRow[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);

  const [executions, setExecutions] = useState<WorkflowExecutionRow[]>([]);
  const [executionsLoading, setExecutionsLoading] = useState(false);
  const [runningWorkflow, setRunningWorkflow] = useState(false);
  const [newStepType, setNewStepType] = useState<NodeType>("research_topic");

  const dropZoneRef = useRef<HTMLDivElement>(null);

  const selected = workflows.find((w) => w.id === selectedId) ?? null;

  const loadWorkflows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWorkflows();
      const mapped = data.map(dbToWorkflow);
      setWorkflows(mapped);
      if (mapped.length > 0 && !selectedId) setSelectedId(mapped[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load workflows");
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadWorkflows();
  }, [loadWorkflows]);

  const loadExecutions = useCallback(async (workflowId: string) => {
    setExecutionsLoading(true);
    try {
      setExecutions(await fetchExecutions(workflowId, 20));
    } catch {
      // Panel riwayat bukan jalur kritis; kegagalan baca tidak memblokir Run.
      setExecutions([]);
    } finally {
      setExecutionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) loadExecutions(selectedId);
  }, [selectedId, loadExecutions]);

  // Lanjutkan execution yang menunggu hasil AI (worker cron juga melakukan
  // ini; polling halaman membuat status tetap jujur tanpa menunggu cron).
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      await reconcileAutomation().catch(() => undefined);
      if (!cancelled && selectedId) loadExecutions(selectedId);
    };
    tick();
    const timer = setInterval(tick, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedId, loadExecutions]);

  const persistWorkflow = useCallback(
    async (wf: WorkflowDef, changeNote?: string) => {
      setSaving(true);
      try {
        await updateWorkflow(wf.id, workflowToDb(wf));

        const [triggerNode, ...actionNodes] = wf.nodes;
        const existingVersions = await fetchVersions(wf.id);
        const nextVersionNumber =
          existingVersions.length > 0
            ? Math.max(...existingVersions.map((v) => v.version_number)) + 1
            : 1;

        await insertVersion({
          workflow_id: wf.id,
          version_number: nextVersionNumber,
          name: wf.name,
          description: wf.description,
          trigger: (triggerNode as unknown as Record<string, unknown>) ?? {},
          actions: actionNodes,
          change_note: changeNote ?? `Saved v${nextVersionNumber}`,
        });

        await insertActivityLog({
          module: "automation",
          action: "workflow_saved",
          entity_type: "workflow",
          entity_id: wf.id,
          details: { name: wf.name, version: nextVersionNumber },
          level: "info",
        });

        toast({
          title: "Workflow tersimpan",
          description: `"${wf.name}" tersimpan (v${nextVersionNumber}).`,
        });
      } catch (e) {
        toast({
          title: "Gagal menyimpan",
          description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
          variant: "destructive",
        });
      } finally {
        setSaving(false);
      }
    },
    [toast]
  );

  const handleCreateWorkflow = async () => {
    if (!newName.trim()) {
      toast({
        title: "Nama wajib diisi",
        description: "Isi nama workflow.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const triggerNode: WorkflowNode = {
        id: genNodeId(),
        type: "trigger",
        label: "Mulai",
        config: {},
      };

      const data = await insertWorkflow({
        name: newName.trim(),
        description: newDesc.trim(),
        trigger: triggerNode,
        actions: [],
        enabled: false,
      });

      const wf = dbToWorkflow(data);
      setWorkflows((prev) => [wf, ...prev]);
      setSelectedId(wf.id);
      setShowNewDialog(false);
      setNewName("");
      setNewDesc("");

      toast({
        title: "Workflow dibuat",
        description: `"${wf.name}" siap disusun langkahnya.`,
      });
    } catch (e) {
      toast({
        title: "Gagal membuat workflow",
        description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWorkflow = async (id: string) => {
    try {
      await deleteWorkflow(id);
      setWorkflows((prev) => prev.filter((w) => w.id !== id));
      if (selectedId === id) setSelectedId(null);
      toast({ title: "Workflow dihapus" });
    } catch (e) {
      toast({
        title: "Gagal menghapus",
        description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
        variant: "destructive",
      });
    }
  };

  const handleDuplicate = async (id: string) => {
    setSaving(true);
    try {
      const data = await duplicateWorkflow(id);
      const copy = dbToWorkflow(data);
      setWorkflows((prev) => [copy, ...prev]);
      toast({ title: "Workflow diduplikasi" });
    } catch (e) {
      toast({
        title: "Gagal menduplikasi",
        description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (id: string) => {
    const wf = workflows.find((w) => w.id === id);
    if (!wf) return;

    const newActive = !wf.active;
    setWorkflows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, active: newActive } : w))
    );

    try {
      await updateWorkflow(id, { enabled: newActive });
      toast({
        title: newActive ? "Workflow ditandai aktif" : "Workflow ditandai jeda",
        description: `Flag enabled "${wf.name}" tersimpan. Flag ini tidak menjadwalkan apa pun; yang menjalankan workflow adalah tombol Jalankan, Scheduled Job jatuh tempo, atau agent terjadwal.`,
      });
    } catch (e) {
      setWorkflows((prev) =>
        prev.map((w) => (w.id === id ? { ...w, active: !newActive } : w))
      );
      toast({
        title: "Gagal mengubah status",
        description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
        variant: "destructive",
      });
    }
  };

  // Executor nyata: Run membuat workflow_executions dan menjalankan langkah
  // yang didukung sekarang juga; langkah AI masuk antrean Muse dan
  // execution tetap running sampai hasilnya masuk (worker/polling halaman).
  const handleRunWorkflow = async (wf: WorkflowDef) => {
    setRunningWorkflow(true);
    try {
      // Simpan definisi terbaru dulu agar snapshot execution = yang terlihat.
      await updateWorkflow(wf.id, workflowToDb(wf));
      const execution = await runWorkflow(wf.id, { source: "manual" });
      await loadExecutions(wf.id);
      if (execution.status === "completed") {
        toast({ title: "Workflow selesai", description: `"${wf.name}" selesai dijalankan. Detail per langkah ada di riwayat eksekusi.` });
      } else if (execution.status === "failed") {
        toast({
          title: "Workflow gagal",
          description: execution.error_message ?? "Eksekusi gagal; lihat riwayat eksekusi.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Workflow berjalan — menunggu Muse",
          description: `Langkah AI "${wf.name}" masuk antrean dan dikerjakan Muse (cron ±2 menit). Eksekusi tetap berjalan sampai hasilnya masuk; halaman ini memantau otomatis.`,
        });
      }
    } catch (e) {
      toast({
        title: "Gagal memulai eksekusi",
        description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
        variant: "destructive",
      });
    } finally {
      setRunningWorkflow(false);
    }
  };

  const handleAddStep = async (wf: WorkflowDef) => {
    const meta = getNodeTypeMeta(newStepType);
    const node: WorkflowNode = {
      id: genNodeId(),
      type: newStepType,
      label: meta.label,
      config: {},
    };
    const updated = { ...wf, nodes: [...wf.nodes, node], updatedAt: new Date().toISOString() };
    setWorkflows((prev) => prev.map((w) => (w.id === wf.id ? updated : w)));
    try {
      await updateWorkflow(wf.id, workflowToDb(updated));
      toast({
        title: "Langkah ditambah",
        description: classifyNode(node).supported
          ? `"${meta.label}" ditambah. Klik ikon pengaturan pada langkah untuk mengisi config-nya sebelum Run.`
          : `"${meta.label}" ditambah, tetapi executor belum mendukungnya — Run akan gagal di langkah ini dengan alasan jelas.`,
      });
    } catch (e) {
      setWorkflows((prev) => prev.map((w) => (w.id === wf.id ? wf : w)));
      toast({
        title: "Gagal menambah langkah",
        description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
        variant: "destructive",
      });
    }
  };

  const handleEditNode = (node: WorkflowNode, workflow: WorkflowDef) => {
    setEditingNode({ ...workflow, nodes: [node] });
    setEditorOpen(true);
  };

  const handleSaveNode = async (
    label: string,
    config: Record<string, string>
  ) => {
    if (!editingNode || !selectedId) return;
    const nodeToEdit = editingNode.nodes[0];
    const wf = workflows.find((w) => w.id === selectedId);
    if (!wf) return;

    const updatedWf = {
      ...wf,
      nodes: wf.nodes.map((n) =>
        n.id === nodeToEdit.id ? { ...n, label, config } : n
      ),
      updatedAt: new Date().toISOString(),
    };

    setWorkflows((prev) =>
      prev.map((w) => (w.id === selectedId ? updatedWf : w))
    );
    setEditorOpen(false);
    setEditingNode(null);

    try {
      await updateWorkflow(selectedId, workflowToDb(updatedWf));
      toast({ title: "Langkah diperbarui" });
    } catch (e) {
      toast({
        title: "Gagal menyimpan langkah",
        description: e instanceof Error ? e.message : "Kesalahan tidak dikenal",
        variant: "destructive",
      });
    }
  };

  // For stability, keep DnD / versions/executions UI minimal (integrations is the target).
  if (loading) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <PageHeader
          title="Pembuat Workflow"
          description="Susun pipeline konten dari langkah-langkah yang dijalankan executor."
        />
        <LoadingState message="Memuat workflow…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <PageHeader
          title="Pembuat Workflow"
          description="Susun pipeline konten dari langkah-langkah yang dijalankan executor."
        />
        <ErrorState message={error} onRetry={loadWorkflows} />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Pembuat Workflow"
        description="Pipeline konten dengan executor nyata: tombol Jalankan menjalankan langkah yang didukung; langkah AI dikerjakan Muse lewat antrean."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled
              title="Belum tersedia: impor workflow belum dibangun"
            >
              <Upload className="mr-2 h-4 w-4" />
              Impor (belum tersedia)
            </Button>
            <Button
              size="sm"
              onClick={() => setShowNewDialog(true)}
              disabled={saving}
            >
              <Plus className="mr-2 h-4 w-4" />
              Workflow Baru
            </Button>
          </div>
        }
      />

      <Card className="border-warning/40 p-4 text-sm text-muted-foreground">
        <span className="font-medium text-warning">Batas executor:</span> {AUTOMATION_LIMITS_NOTE}{" "}
        Riwayat eksekusi lama (sebelum executor ini) mungkin hasil simulasi versi sebelumnya.
      </Card>

      {workflows.length === 0 ? (
        <EmptyState
          icon={Workflow}
          title="Belum ada workflow"
          description="Buat workflow pertama untuk merangkai langkah pipeline kontenmu."
          action={
            <Button size="sm" onClick={() => setShowNewDialog(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Buat Workflow
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
          <div className="space-y-2">
            {workflows.map((wf) => (
              <motion.div
                key={wf.id}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
              >
                <Card
                  className={cn(
                    "cursor-pointer p-4 transition-colors",
                    selectedId === wf.id
                      ? "border-primary/50 ring-1 ring-primary/30"
                      : "hover:border-primary/40"
                  )}
                  onClick={() => setSelectedId(wf.id)}
                >
                  <div className="flex items-start justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 break-words font-display text-sm font-semibold">
                          {wf.name}
                        </h3>
                        {wf.active && (
                          <Badge className="bg-success/15 text-success text-xs">
                            Aktif
                          </Badge>
                        )}
                      </div>
                      {wf.description && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {wf.description}
                        </p>
                      )}
                      <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                        <span>{wf.nodes.length} langkah</span>
                        <span>·</span>
                        <span>
                          {new Date(wf.updatedAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </div>
                    </div>
                    <Button
                      size="icon" aria-label="Hapus"
                      variant="ghost"
                      className="h-10 w-10 shrink-0 lg:h-7 lg:w-7"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteWorkflow(wf.id);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                  <div className="mt-3 flex gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-10 flex-1 text-xs lg:h-7"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleActive(wf.id);
                      }}
                    >
                      {wf.active ? (
                        <>
                          <Pause className="mr-1 h-3 w-3" />
                          Jeda
                        </>
                      ) : (
                        <>
                          <Play className="mr-1 h-3 w-3" />
                          Aktifkan
                        </>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-10 w-10 p-0 lg:h-7 lg:w-7"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDuplicate(wf.id);
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              </motion.div>
            ))}
          </div>

          <div>
            {selected ? (
              <div className="space-y-4">
                <Card className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="break-words font-display text-lg font-semibold">
                        {selected.name}
                      </h2>
                      {selected.description && (
                        <p className="text-sm text-muted-foreground">
                          {selected.description}
                        </p>
                      )}
                    </div>
                    <Badge variant="outline" className="text-xs">
                      {selected.nodes.length} langkah
                    </Badge>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleRunWorkflow(selected)}
                      disabled={runningWorkflow || saving}
                      title="Jalankan workflow sekarang; langkah AI masuk antrean Muse"
                    >
                      {runningWorkflow ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Play className="mr-2 h-4 w-4" />
                      )}
                      Jalankan
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => persistWorkflow(selected)}
                      disabled={saving}
                    >
                      <Save className="mr-2 h-4 w-4" />
                      Simpan
                    </Button>
                    <span className="mx-1 hidden h-6 w-px bg-border sm:block" />
                    <select
                      aria-label="Tipe langkah baru"
                      className="h-10 max-w-full rounded-md border border-input bg-background px-2 text-sm lg:h-9"
                      value={newStepType}
                      onChange={(e) => setNewStepType(e.target.value as NodeType)}
                    >
                      {NODE_CATALOG.filter((n) => n.type !== "trigger").map((n) => (
                        <option key={n.type} value={n.type}>
                          {n.label}
                          {classifyNode({ type: n.type }).supported ? "" : " (belum didukung)"}
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="outline" onClick={() => handleAddStep(selected)}>
                      <Plus className="mr-2 h-4 w-4" />
                      Tambah Langkah
                    </Button>
                  </div>
                </Card>

                <div className="space-y-3">
                  <AnimatePresence>
                    {selected.nodes.map((node, i) => (
                      <NodeCard
                        key={node.id}
                        node={node}
                        index={i}
                        total={selected.nodes.length}
                        onRemove={() => {
                          // minimal remove
                          const updated = {
                            ...selected,
                            nodes: selected.nodes.filter(
                              (n) => n.id !== node.id
                            ),
                            updatedAt: new Date().toISOString(),
                          };
                          setWorkflows((prev) =>
                            prev.map((w) =>
                              w.id === selected.id ? updated : w
                            )
                          );
                          updateWorkflow(
                            selected.id,
                            workflowToDb(updated)
                          ).catch(() => {
                            toast({
                              title: "Remove failed",
                              variant: "destructive",
                            });
                          });
                        }}
                        onEdit={() => handleEditNode(node, selected)}
                      />
                    ))}
                  </AnimatePresence>
                </div>

                <Card className="p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-2 font-display text-sm font-semibold">
                      <History className="h-4 w-4" />
                      Riwayat Eksekusi
                    </h3>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await reconcileAutomation().catch(() => undefined);
                        loadExecutions(selected.id);
                      }}
                    >
                      <Clock className="mr-1 h-3.5 w-3.5" />
                      Perbarui
                    </Button>
                  </div>
                  {executionsLoading ? (
                    <p className="mt-3 text-sm text-muted-foreground">Memuat riwayat…</p>
                  ) : executions.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">
                      Belum ada eksekusi untuk workflow ini. Tekan Run untuk menjalankannya.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {executions.map((execution) => (
                        <div key={execution.id} className="rounded-lg border border-border/30 p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            {execution.status === "completed" ? (
                              <CheckCircle2 className="h-4 w-4 text-success" />
                            ) : execution.status === "failed" ? (
                              <XCircle className="h-4 w-4 text-destructive" />
                            ) : (
                              <Loader2 className="h-4 w-4 animate-spin text-warning" />
                            )}
                            <Badge variant="outline" className="text-xs">
                              {execution.status === "completed"
                                ? "Selesai"
                                : execution.status === "failed"
                                  ? "Gagal"
                                  : execution.status === "running"
                                    ? "Berjalan / menunggu Muse"
                                    : execution.status}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {new Date(execution.created_at).toLocaleString("id-ID")}
                              {execution.duration_ms != null
                                ? ` · ${(execution.duration_ms / 1000).toFixed(1)} detik`
                                : ""}
                            </span>
                          </div>
                          <pre className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs text-muted-foreground">
                            {summarizeNodeResults(execution.node_results)}
                          </pre>
                          {execution.error_message && (
                            <p className="mt-2 flex items-start gap-1.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
                              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                              <span className="min-w-0 break-words">{execution.error_message}</span>
                            </p>
                          )}
                          {Array.isArray(execution.node_results) &&
                            execution.node_results.some(
                              (entry) =>
                                typeof (entry as Record<string, unknown>).result_text === "string" &&
                                (entry as Record<string, unknown>).result_text,
                            ) && (
                              <details className="mt-2">
                                <summary className="cursor-pointer text-xs font-medium text-primary">
                                  Lihat hasil langkah AI
                                </summary>
                                <div className="mt-2 space-y-2">
                                  {execution.node_results
                                    .filter(
                                      (entry) =>
                                        typeof (entry as Record<string, unknown>).result_text === "string" &&
                                        (entry as Record<string, unknown>).result_text,
                                    )
                                    .map((entry, i) => (
                                      <div key={i} className="rounded-md bg-muted/30 p-2">
                                        <p className="text-xs font-medium">
                                          {String((entry as Record<string, unknown>).label ?? "Langkah AI")}
                                        </p>
                                        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs text-muted-foreground">
                                          {String((entry as Record<string, unknown>).result_text)}
                                        </pre>
                                      </div>
                                    ))}
                                </div>
                              </details>
                            )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            ) : (
              <Card className="flex h-64 items-center justify-center p-5">
                <div className="text-center">
                  <Workflow className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">
                    Select a workflow from the left to start building
                  </p>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      <Dialog open={showNewDialog} onOpenChange={setShowNewDialog}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle>Buat Workflow Baru</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Nama Workflow
              </label>
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="mis. Pipeline Publish Otomatis"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Deskripsi (opsional)
              </label>
              <Textarea
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Workflow ini untuk apa?"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewDialog(false)}>
              Batal
            </Button>
            <Button onClick={handleCreateWorkflow} disabled={saving}>
              {saving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Plus className="mr-2 h-4 w-4" />
              )}
              Buat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <NodeEditorDialog
        open={editorOpen}
        node={editingNode?.nodes[0] ?? null}
        onClose={() => {
          setEditorOpen(false);
          setEditingNode(null);
        }}
        onSave={handleSaveNode}
      />
    </div>
  );
}
