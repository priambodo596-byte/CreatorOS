'use client';

import * as React from 'react';
import {
  Send,
  Sparkles,
  Zap,
  Link as LinkIcon,
  Languages,
  Edit3,
  Clapperboard,
  PenLine,
  MessageSquare,
  Loader2,
  Inbox,
  Clock,
  Save,
  ExternalLink,
} from 'lucide-react';
import Link from 'next/link';

import {
  StudioMode,
  ChatMessage,
  REWRITE_STYLES,
  TRANSLATE_LANGUAGES,
  TONES,
  TARGET_AUDIENCES,
  SCRIPT_LANGUAGES,
} from '@/lib/ai-studio-models';
import {
  queueScriptGeneration,
  queueStoryboard,
  queueHooks,
  queueCTAs,
  queueRewrite,
  queueTranslation,
  type CTAType,
} from '@/lib/ai-studio';
import { jobKindForMode, type AIStudioJob } from '@/lib/ai-studio-jobs';
import { JobQueue } from '@/components/ai-studio/job-queue';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { createContent } from '@/lib/content';
import { cn } from '@/lib/utils';

/**
 * AI Studio panels queue requests for Muse (personal agent) instead of
 * calling an AI provider. Submitting a form creates a pending job in
 * `ai_studio_jobs`; the JobQueue below each form shows the honest status
 * ("menunggu dikerjakan Muse") and the result once Muse finishes it.
 */

export interface ModePanelProps {
  mode: StudioMode;
  title?: string;
  content: string;
  setContent: (c: string) => void;
  onGenerate: () => void;
  isGenerating: boolean;
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  model: string;
  language: string;
  tone: string;
  audience: string;
  temperature: number;
  jobsRefreshSignal?: number;
}

function PanelShell({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-w-0 flex-col gap-4 overflow-y-auto p-3 pb-4 sm:p-4 sm:pb-28">{children}</div>;
}

function FormCard({ children }: { children: React.ReactNode }) {
  return <Card className="bg-card border border-border shadow-xs min-w-0 p-3 sm:p-4">{children}</Card>;
}

function QueueNote() {
  return (
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      Permintaan masuk antrean dan dikerjakan Muse secara pribadi. Hasilnya muncul di
      antrean di bawah, bukan instan.
    </p>
  );
}

function useQueueSubmit() {
  const { toast } = useToast();
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = React.useState(0);

  const submit = React.useCallback(
    async (fn: () => Promise<AIStudioJob>) => {
      setSubmitting(true);
      setError(null);
      try {
        await fn();
        setRefreshSignal((n) => n + 1);
        toast({
          title: 'Permintaan masuk antrean',
          description: 'Menunggu dikerjakan Muse. Hasilnya muncul di antrean AI Studio.',
        });
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Gagal mengirim permintaan ke antrean.');
        return false;
      } finally {
        setSubmitting(false);
      }
    },
    [toast],
  );

  return { submitting, error, refreshSignal, submit };
}

function SubmitButton({
  submitting,
  icon: Icon,
  children,
}: {
  submitting: boolean;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-4 space-y-2">
      <QueueNote />
      <div className="flex justify-end">
        <Button type="submit" disabled={submitting} className="min-h-11 w-full sm:min-h-10 sm:w-auto">
          {submitting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Icon className="mr-2 h-4 w-4" />
          )}
          {children}
        </Button>
      </div>
    </div>
  );
}

function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
      {error}
    </p>
  );
}

// ─── Simpan hasil ke Content ─────────────────────────────────────────────────

/**
 * Setelah hasil job dipakai (tombol di antrean mengisi editor), teks editor
 * bisa disimpan sebagai content item draft. Ini jembatan AI Studio -> Content
 * -> Publishing; tidak ada yang dipublish otomatis.
 */
function SaveResultToContent({
  content,
  title,
  kind,
}: {
  content: string;
  title?: string;
  kind: string;
}) {
  const { toast } = useToast();
  const [saving, setSaving] = React.useState(false);
  const [savedId, setSavedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSavedId(null);
  }, [content]);

  if (!content.trim()) return null;

  const handleSave = async () => {
    if (saving || savedId) return;
    setSaving(true);
    try {
      const firstLine = content.trim().split('\n').find((l) => l.trim())?.trim() || '';
      const item = await createContent({
        title: (title?.trim() || firstLine.replace(/^#+\s*/, '').slice(0, 90) || `Hasil AI Studio (${kind})`),
        description: content,
        content_type: 'video',
        status: 'draft',
        visibility: 'private',
        tags: ['ai-studio', kind],
      });
      setSavedId(item.id);
      toast({ title: 'Tersimpan ke Content', description: 'Berstatus draft; kirim ke Publishing dari halaman Content bila siap.' });
    } catch (e) {
      toast({
        title: 'Gagal menyimpan ke Content',
        description: e instanceof Error ? e.message : 'Coba lagi.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="bg-card border border-border shadow-xs p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Teks di editor</p>
          <p className="line-clamp-2 text-xs text-muted-foreground">{content.trim().slice(0, 200)}</p>
        </div>
        {savedId ? (
          <Button asChild variant="outline" size="sm">
            <Link href={`/dashboard/content/detail?id=${savedId}`}>
              Buka di Content <ExternalLink className="ml-2 h-3.5 w-3.5" />
            </Link>
          </Button>
        ) : (
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Simpan hasil ke Content
          </Button>
        )}
      </div>
    </Card>
  );
}

// ─── Chat ────────────────────────────────────────────────────────────────────

function ChatPanel({
  messages,
  onSendMessage,
  isGenerating,
  jobsRefreshSignal,
  content,
  setContent,
  title,
}: {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  isGenerating: boolean;
  jobsRefreshSignal?: number;
  content: string;
  setContent: (c: string) => void;
  title?: string;
}) {
  const [input, setInput] = React.useState('');
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed || isGenerating) return;
    onSendMessage(trimmed);
    setInput('');
  };

  return (
    <PanelShell>
      <Card className="bg-card border border-border shadow-xs flex min-h-[320px] flex-col p-0 sm:min-h-[400px]">
        <div ref={scrollRef} className="max-h-[50dvh] flex-1 space-y-4 overflow-y-auto p-3 sm:p-4">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground">
              <MessageSquare className="mb-2 h-10 w-10 opacity-40" />
              <p className="text-sm font-medium">Tulis permintaan untuk Muse</p>
              <p className="text-xs">
                Pesanmu masuk antrean AI Studio dan dikerjakan Muse secara pribadi.
              </p>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={cn('flex gap-3', m.role === 'user' ? 'justify-end' : 'justify-start')}>
              {m.role !== 'user' && (
                <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                </div>
              )}
              <div
                className={cn(
                  'min-w-0 max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2.5 text-sm leading-relaxed sm:max-w-[80%] sm:px-4',
                  m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted/50 text-foreground',
                )}
              >
                {m.content}
              </div>
              {m.role === 'user' && (
                <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary">
                  <MessageSquare className="h-3.5 w-3.5 text-primary-foreground" />
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="border-t border-border/40 p-3">
          <div className="flex items-end gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Tulis permintaan… (Enter untuk kirim ke antrean)"
              className="min-h-[56px] min-w-0 flex-1 resize-none sm:min-h-[44px]"
              rows={1}
            />
            <Button onClick={handleSend} disabled={!input.trim() || isGenerating} className="min-h-11 shrink-0">
              <Send className="mr-1 h-4 w-4" /> Kirim ke antrean
            </Button>
          </div>
        </div>
      </Card>
      <SaveResultToContent content={content} title={title} kind="chat" />
      <JobQueue
        kind="chat"
        refreshSignal={jobsRefreshSignal}
        onUseResult={(job) => job.result_text && setContent(job.result_text)}
      />
    </PanelShell>
  );
}

// ─── Script ──────────────────────────────────────────────────────────────────

function ScriptPanel(props: ModePanelProps) {
  const { toast } = useToast();
  const { submitting, error, refreshSignal, submit } = useQueueSubmit();
  const [keyword, setKeyword] = React.useState('');
  const [audience, setAudience] = React.useState(props.audience || TARGET_AUDIENCES[0]);
  const [duration, setDuration] = React.useState(5);
  const [language, setLanguage] = React.useState(props.language || 'id');
  const [tone, setTone] = React.useState(props.tone || TONES[0]);

  return (
    <PanelShell>
      <FormCard>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!keyword.trim()) {
              toast({ title: 'Topik wajib diisi', description: 'Tulis topik/keyword dulu.' });
              return;
            }
            await submit(() =>
              queueScriptGeneration({
                keyword,
                audience,
                durationMinutes: duration,
                language,
                tone,
                modelPreference: props.model,
              }),
            );
          }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Keyword / Topik</Label>
              <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="mis. pejuang rupiah pulang kerja" />
            </div>
            <div className="space-y-2">
              <Label>Audiens</Label>
              <Select value={audience} onValueChange={setAudience}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TARGET_AUDIENCES.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Bahasa</Label>
              <Select value={language} onValueChange={setLanguage}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SCRIPT_LANGUAGES.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Nada</Label>
              <Select value={tone} onValueChange={setTone}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TONES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center justify-between">
                <Label>Durasi</Label>
                <Badge variant="secondary">{duration} menit</Badge>
              </div>
              <Slider value={[duration]} min={1} max={30} step={1} onValueChange={(v) => setDuration(v[0] ?? 5)} />
            </div>
          </div>
          <SubmitButton submitting={submitting} icon={PenLine}>Minta script ke Muse</SubmitButton>
        </form>
      </FormCard>
      <ErrorNote error={error} />
      <SaveResultToContent content={props.content} title={props.title} kind="script" />
      <JobQueue
        kind="script"
        refreshSignal={refreshSignal + (props.jobsRefreshSignal ?? 0)}
        onUseResult={(job) => job.result_text && props.setContent(job.result_text)}
      />
    </PanelShell>
  );
}

// ─── Storyboard ──────────────────────────────────────────────────────────────

function StoryboardPanel(props: ModePanelProps) {
  const { toast } = useToast();
  const { submitting, error, refreshSignal, submit } = useQueueSubmit();
  const [script, setScript] = React.useState(props.content || '');

  return (
    <PanelShell>
      <FormCard>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!script.trim()) {
              toast({ title: 'Script wajib diisi', description: 'Tempel script yang mau dibuat storyboard.' });
              return;
            }
            await submit(() => queueStoryboard(script, props.model));
          }}
        >
          <div className="space-y-2">
            <Label>Naskah</Label>
            <Textarea value={script} onChange={(e) => setScript(e.target.value)} placeholder="Tempel script di sini…" rows={6} />
          </div>
          <SubmitButton submitting={submitting} icon={Clapperboard}>Minta storyboard ke Muse</SubmitButton>
        </form>
      </FormCard>
      <ErrorNote error={error} />
      <SaveResultToContent content={props.content} title={props.title} kind="storyboard" />
      <JobQueue
        kind="storyboard"
        refreshSignal={refreshSignal + (props.jobsRefreshSignal ?? 0)}
        onUseResult={(job) => job.result_text && props.setContent(job.result_text)}
      />
    </PanelShell>
  );
}

// ─── Hooks ───────────────────────────────────────────────────────────────────

function HookPanel(props: ModePanelProps) {
  const { toast } = useToast();
  const { submitting, error, refreshSignal, submit } = useQueueSubmit();
  const [topic, setTopic] = React.useState('');
  const [count, setCount] = React.useState(5);

  return (
    <PanelShell>
      <FormCard>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!topic.trim()) {
              toast({ title: 'Topik wajib diisi', description: 'Tulis topik video dulu.' });
              return;
            }
            await submit(() => queueHooks(topic, count, props.model));
          }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Topik</Label>
              <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="mis. pulang kerja baterai 1%" />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Jumlah</Label>
                <Badge variant="secondary">{count} hook</Badge>
              </div>
              <Slider value={[count]} min={1} max={10} step={1} onValueChange={(v) => setCount(v[0] ?? 5)} />
            </div>
          </div>
          <SubmitButton submitting={submitting} icon={Zap}>Minta hook ke Muse</SubmitButton>
        </form>
      </FormCard>
      <ErrorNote error={error} />
      <SaveResultToContent content={props.content} title={props.title} kind="hook" />
      <JobQueue
        kind="hook"
        refreshSignal={refreshSignal + (props.jobsRefreshSignal ?? 0)}
        onUseResult={(job) => job.result_text && props.setContent(job.result_text)}
      />
    </PanelShell>
  );
}

// ─── CTA ─────────────────────────────────────────────────────────────────────

const CTA_TYPES: { value: CTAType; label: string }[] = [
  { value: 'subscribe', label: 'Berlangganan' },
  { value: 'like', label: 'Suka' },
  { value: 'comment', label: 'Komentar' },
  { value: 'link', label: 'Tautan' },
  { value: 'custom', label: 'Kustom' },
];

function CTAPanel(props: ModePanelProps) {
  const { toast } = useToast();
  const { submitting, error, refreshSignal, submit } = useQueueSubmit();
  const [topic, setTopic] = React.useState('');
  const [ctaType, setCtaType] = React.useState<CTAType>('subscribe');

  return (
    <PanelShell>
      <FormCard>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!topic.trim()) {
              toast({ title: 'Topik wajib diisi', description: 'Tulis topik video dulu.' });
              return;
            }
            await submit(() => queueCTAs(topic, ctaType, undefined, props.model));
          }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Topik</Label>
              <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="mis. channel pejuang rupiah" />
            </div>
            <div className="space-y-2">
              <Label>Tipe CTA</Label>
              <Select value={ctaType} onValueChange={(v) => setCtaType(v as CTAType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CTA_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <SubmitButton submitting={submitting} icon={LinkIcon}>Minta CTA ke Muse</SubmitButton>
        </form>
      </FormCard>
      <ErrorNote error={error} />
      <SaveResultToContent content={props.content} title={props.title} kind="cta" />
      <JobQueue
        kind="cta"
        refreshSignal={refreshSignal + (props.jobsRefreshSignal ?? 0)}
        onUseResult={(job) => job.result_text && props.setContent(job.result_text)}
      />
    </PanelShell>
  );
}

// ─── Rewrite ─────────────────────────────────────────────────────────────────

function RewritePanel(props: ModePanelProps) {
  const { toast } = useToast();
  const { submitting, error, refreshSignal, submit } = useQueueSubmit();
  const [original, setOriginal] = React.useState(props.content || '');
  const [style, setStyle] = React.useState(REWRITE_STYLES[0].value);

  return (
    <PanelShell>
      <FormCard>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!original.trim()) {
              toast({ title: 'Script wajib diisi', description: 'Tempel script yang mau ditulis ulang.' });
              return;
            }
            await submit(() => queueRewrite(original, props.tone || 'Casual', style, props.model));
          }}
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Script asli</Label>
              <Textarea value={original} onChange={(e) => setOriginal(e.target.value)} placeholder="Tempel script…" rows={6} />
            </div>
            <div className="space-y-2">
              <Label>Gaya</Label>
              <Select value={style} onValueChange={setStyle}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {REWRITE_STYLES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>{s.label} — {s.description}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <SubmitButton submitting={submitting} icon={Edit3}>Minta rewrite ke Muse</SubmitButton>
        </form>
      </FormCard>
      <ErrorNote error={error} />
      <SaveResultToContent content={props.content} title={props.title} kind="rewrite" />
      <JobQueue
        kind="rewrite"
        refreshSignal={refreshSignal + (props.jobsRefreshSignal ?? 0)}
        onUseResult={(job) => job.result_text && props.setContent(job.result_text)}
      />
    </PanelShell>
  );
}

// ─── Translate ───────────────────────────────────────────────────────────────

function TranslatePanel(props: ModePanelProps) {
  const { toast } = useToast();
  const { submitting, error, refreshSignal, submit } = useQueueSubmit();
  const [script, setScript] = React.useState(props.content || '');
  const [target, setTarget] = React.useState('id');

  return (
    <PanelShell>
      <FormCard>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!script.trim()) {
              toast({ title: 'Script wajib diisi', description: 'Tempel script yang mau diterjemahkan.' });
              return;
            }
            await submit(() => queueTranslation(script, target, props.model));
          }}
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Naskah</Label>
              <Textarea value={script} onChange={(e) => setScript(e.target.value)} placeholder="Tempel script…" rows={6} />
            </div>
            <div className="space-y-2">
              <Label>Bahasa tujuan</Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TRANSLATE_LANGUAGES.map((l) => (
                    <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <SubmitButton submitting={submitting} icon={Languages}>Minta terjemahan ke Muse</SubmitButton>
        </form>
      </FormCard>
      <ErrorNote error={error} />
      <SaveResultToContent content={props.content} title={props.title} kind="translate" />
      <JobQueue
        kind="translate"
        refreshSignal={refreshSignal + (props.jobsRefreshSignal ?? 0)}
        onUseResult={(job) => job.result_text && props.setContent(job.result_text)}
      />
    </PanelShell>
  );
}

// ─── Switcher ────────────────────────────────────────────────────────────────

export function ModePanel(props: ModePanelProps) {
  switch (props.mode) {
    case 'chat':
      return (
        <ChatPanel
          messages={props.messages}
          onSendMessage={props.onSendMessage}
          isGenerating={props.isGenerating}
          jobsRefreshSignal={props.jobsRefreshSignal}
          content={props.content}
          setContent={props.setContent}
          title={props.title}
        />
      );
    case 'script':
      return <ScriptPanel {...props} />;
    case 'storyboard':
      return <StoryboardPanel {...props} />;
    case 'hooks':
      return <HookPanel {...props} />;
    case 'cta':
      return <CTAPanel {...props} />;
    case 'rewrite':
      return <RewritePanel {...props} />;
    case 'translate':
      return <TranslatePanel {...props} />;
    default:
      return (
        <PanelShell>
          <Card className="bg-card border border-border shadow-xs flex flex-col items-center gap-2 p-8 text-center text-muted-foreground">
            <Inbox className="h-10 w-10 opacity-40" />
            <p className="text-sm">Mode &quot;{props.mode}&quot; tidak didukung. Antrean: {jobKindForMode(props.mode)}</p>
          </Card>
        </PanelShell>
      );
  }
}

export default ModePanel;
