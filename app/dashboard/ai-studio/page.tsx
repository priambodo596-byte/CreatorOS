'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Command,
  Save,
  History,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import {
  StudioMode,
  STUDIO_MODES,
  AI_MODELS,
  ChatMessage,
  SavedDocument,
  getModelById,
  getModeById,
} from '@/lib/ai-studio-models';
import { StudioLeftSidebar } from '@/components/ai-studio/studio-left-sidebar';
import { StudioRightSidebar } from '@/components/ai-studio/studio-right-sidebar';
import { StudioBottomToolbar } from '@/components/ai-studio/studio-bottom-toolbar';
import { ModePanel } from '@/components/ai-studio/studio-mode-panels';
import { enqueueAIStudioJob, jobKindForMode } from '@/lib/ai-studio-jobs';

export default function AIStudioPage() {
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const [mode, setMode] = useState<StudioMode>('chat');
  const [model, setModel] = useState('antrean-muse');
  const [temperature, setTemperature] = useState(70);
  const [creativity, setCreativity] = useState(80);
  const [language, setLanguage] = useState('en');
  const [tone, setTone] = useState('Casual');
  const [audience, setAudience] = useState('General');

  const [content, setContent] = useState('');
  const [title, setTitle] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(false);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [jobsRefreshSignal, setJobsRefreshSignal] = useState(0);
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [savedDocs, setSavedDocs] = useState<
    { id: string; title: string; type: string; content: string; version: number | null; updated_at: string }[]
  >([]);
  const [savedDocsLoading, setSavedDocsLoading] = useState(false);
  const [savedDocsError, setSavedDocsError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Sidebar studio hanya default terbuka di layar lebar (>= xl);
  // di bawah itu tertutup dan dibuka sebagai drawer overlay.
  useEffect(() => {
    if (window.matchMedia('(min-width: 1280px)').matches) {
      setLeftSidebarOpen(true);
      setRightSidebarOpen(true);
    }
  }, []);

  // Set mode from URL params
  useEffect(() => {
    const modeParam = searchParams.get('mode') as StudioMode;
    if (modeParam && STUDIO_MODES.some((m) => m.id === modeParam)) {
      setMode(modeParam);
    }
  }, [searchParams]);

  // Keyboard shortcuts (registered after handleSave is defined, see below)

  const handleNewConversation = useCallback(async () => {
    const { data, error } = await supabase
      .from('ai_conversations')
      .insert({
        title: `Baru — ${getModeById(mode)?.label ?? 'Chat'}`,
        mode,
        model,
      })
      .select('*')
      .single();

    if (error || !data) {
      toast({ title: 'Gagal membuat percakapan', description: error?.message, variant: 'destructive' });
      return;
    }

    setActiveConversationId(data.id);
    setMessages([]);
    setContent('');
    setTitle('');
  }, [mode, model, toast]);

  const handleSelectConversation = useCallback(async (id: string) => {
    if (!id) {
      setActiveConversationId(null);
      setMessages([]);
      setContent('');
      return;
    }
    setActiveConversationId(id);
    const { data } = await supabase
      .from('ai_messages')
      .select('*')
      .eq('conversation_id', id)
      .order('created_at', { ascending: true });
    if (data) {
      setMessages(
        data.map((m: any) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          reasoning: m.metadata?.reasoning,
          timestamp: new Date(m.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          attachments: m.attachments || [],
        })),
      );
      const conv = data[0];
      if (conv?.metadata?.content) setContent(conv.metadata.content);
    }
  }, []);

  const handleSendMessage = useCallback(async (text: string) => {
    if (!text.trim() || isGenerating) return;

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsGenerating(true);

    try {
      if (activeConversationId) {
        await supabase.from('ai_messages').insert({
          conversation_id: activeConversationId,
          role: 'user',
          content: text,
        });
      }
      await enqueueAIStudioJob({
        kind: 'chat',
        prompt: text,
        params: {
          conversation_id: activeConversationId,
          modelPreference: model,
          language,
          tone,
          audience,
          temperature,
          creativity,
        },
      });
      setJobsRefreshSignal((n) => n + 1);
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-queued`,
          role: 'assistant' as const,
          content:
            'Permintaanmu masuk antrean AI Studio; job teks dijalankan worker server memakai DeepSeek, Gemini sebagai cadangan, lewat VPS Murah. ' +
            'Hasilnya akan muncul di daftar antrean di bawah, bukan jawaban instan.',
          timestamp: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        },
      ]);
      toast({ title: 'Masuk antrean', description: 'Dijalankan worker server: DeepSeek utama, Gemini cadangan, lewat VPS Murah.' });
    } catch (e) {
      toast({
        title: 'Gagal masuk antrean',
        description: e instanceof Error ? e.message : 'Coba lagi.',
        variant: 'destructive',
      });
    } finally {
      setIsGenerating(false);
    }
  }, [activeConversationId, isGenerating, model, language, tone, audience, temperature, creativity, toast]);

  const handleGenerate = useCallback(async () => {
    if (mode === 'chat') {
      handleSendMessage(content);
      return;
    }
    if (!content.trim()) {
      toast({
        title: 'Isi dulu permintaannya',
        description: 'Tulis topik/script di panel, atau pakai tombol kirim di panel mode ini.',
        variant: 'destructive',
      });
      return;
    }
    setIsGenerating(true);
    try {
      await enqueueAIStudioJob({
        kind: jobKindForMode(mode),
        prompt: content,
        params: {
          title,
          modelPreference: model,
          language,
          tone,
          audience,
          temperature,
          creativity,
        },
      });
      setJobsRefreshSignal((n) => n + 1);
      toast({ title: 'Masuk antrean', description: 'Dijalankan worker server: DeepSeek utama, Gemini cadangan, lewat VPS Murah.' });
    } catch (e) {
      toast({
        title: 'Gagal masuk antrean',
        description: e instanceof Error ? e.message : 'Coba lagi.',
        variant: 'destructive',
      });
    } finally {
      setIsGenerating(false);
    }
  }, [mode, content, title, model, language, tone, audience, temperature, creativity, handleSendMessage, toast]);

  const handleStop = useCallback(() => {
    // Queue jobs are worked by Muse personally; there is no live generation
    // to stop. Pending jobs can be deleted from the queue list data if needed.
    setIsGenerating(false);
    toast({ title: 'Tidak ada generasi live', description: 'Permintaan AI Studio masuk antrean untuk Muse.' });
  }, [toast]);

  const handleContinue = useCallback(async () => {
    if (!content.trim()) return;
    setIsGenerating(true);
    try {
      await enqueueAIStudioJob({
        kind: jobKindForMode(mode),
        prompt: `Lanjutkan hasil/konten berikut:\n\n${content}`,
        params: { continue: true, modelPreference: model, language, tone, audience },
      });
      setJobsRefreshSignal((n) => n + 1);
      toast({ title: 'Permintaan lanjutan masuk antrean', description: 'Dijalankan worker server: DeepSeek utama, Gemini cadangan, lewat VPS Murah.' });
    } catch (e) {
      toast({
        title: 'Gagal masuk antrean',
        description: e instanceof Error ? e.message : 'Coba lagi.',
        variant: 'destructive',
      });
    } finally {
      setIsGenerating(false);
    }
  }, [mode, content, model, language, tone, audience, toast]);

  const handleSave = useCallback(async () => {
    if (!content.trim()) {
      toast({ title: 'Belum ada yang bisa disimpan', variant: 'destructive' });
      return;
    }
    const { error } = await supabase.from('ai_documents').insert({
      title: title || `Tanpa judul — ${getModeById(mode)?.label ?? 'Dokumen'}`,
      type: mode,
      content,
      model,
      metadata: { language, tone, audience },
    });
    if (error) {
      toast({ title: 'Gagal menyimpan', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: 'Dokumen tersimpan' });
    }
  }, [content, title, mode, model, language, tone, audience, toast]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        handleSave();
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'L') {
        e.preventDefault();
        setLeftSidebarOpen((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'R') {
        e.preventDefault();
        setRightSidebarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleSave]);

  const handleSelectPrompt = useCallback((promptContent: string) => {
    setContent(promptContent);
    if (mode === 'chat') {
      handleSendMessage(promptContent);
    }
  }, [mode, handleSendMessage]);

  const handleSelectDocument = useCallback((doc: SavedDocument) => {
    setContent(doc.content);
    setTitle(doc.title);
    if (doc.type !== mode) {
      setMode(doc.type);
    }
    toast({ title: `Dimuat: ${doc.title}` });
  }, [mode, toast]);

  useEffect(() => {
    if (!showVersionHistory) return;
    let cancelled = false;
    setSavedDocsLoading(true);
    setSavedDocsError(null);
    supabase
      .from('ai_documents')
      .select('id, title, type, content, version, updated_at')
      .order('updated_at', { ascending: false })
      .limit(30)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) setSavedDocsError(error.message);
        else setSavedDocs(data || []);
        setSavedDocsLoading(false);
      });
    return () => { cancelled = true; };
  }, [showVersionHistory]);

  const currentModel = getModelById(model);
  const currentMode = getModeById(mode);

  return (
    <div className="relative flex h-[calc(100dvh-4rem)] min-w-0 overflow-hidden bg-background/50">
      {/* Backdrop drawer sidebar di < xl */}
      {(leftSidebarOpen || rightSidebarOpen) && (
        <button
          type="button"
          aria-label="Tutup panel studio"
          className="fixed inset-0 z-40 bg-black/50 xl:hidden"
          onClick={() => {
            setLeftSidebarOpen(false);
            setRightSidebarOpen(false);
          }}
        />
      )}

      {/* Left Sidebar */}
      <AnimatePresence>
        {leftSidebarOpen && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 280, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="shrink-0 overflow-hidden border-r border-border/50 max-xl:fixed max-xl:inset-y-0 max-xl:left-0 max-xl:z-50 max-xl:max-w-[85vw] max-xl:bg-background max-xl:shadow-2xl"
          >
            <StudioLeftSidebar
              activeConversationId={activeConversationId}
              onSelectConversation={handleSelectConversation}
              onNewConversation={handleNewConversation}
              onSelectPrompt={handleSelectPrompt}
              onSelectDocument={handleSelectDocument}
              mode={mode}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Center Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <h1 className="sr-only">Studio AI — job teks via provider VPS Murah, dipantau Muse lewat antrean</h1>
        {/* Top bar */}
        <div className="flex min-h-12 items-center justify-between gap-2 border-b border-border/50 bg-card px-2 py-1 sm:px-3">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-10 w-10 shrink-0 p-0 sm:h-8 sm:w-8"
              onClick={() => setLeftSidebarOpen((prev) => !prev)}
            >
              {leftSidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
            </Button>

            {/* Mode tabs */}
            <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto scrollbar-thin">
              {STUDIO_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setMode(m.id)}
                  className={cn(
                    'flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap sm:min-h-0',
                    mode === m.id
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                  )}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', mode === m.id ? m.bg : 'bg-muted-foreground/30')} />
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {/* Model badge */}
            <Badge variant="outline" className="hidden gap-1.5 text-xs lg:inline-flex">
              {currentModel && (
                <>
                  <span className={cn('h-1.5 w-1.5 rounded-full', currentModel.bg)} />
                  Preferensi: {currentModel.name} · teks via VPS Murah, dipantau Muse
                </>
              )}
            </Badge>

            <Button variant="ghost" size="sm" className="h-10 w-10 shrink-0 p-0 sm:h-8 sm:w-8" onClick={handleSave} title="Simpan (Ctrl+S)">
              <Save className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-10 w-10 shrink-0 p-0 sm:h-8 sm:w-8"
              onClick={() => setShowVersionHistory((prev) => !prev)}
              title="Riwayat dokumen tersimpan"
            >
              <History className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-10 w-10 shrink-0 p-0 sm:h-8 sm:w-8"
              onClick={() => setIsFullscreen((prev) => !prev)}
              title="Layar penuh"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-10 w-10 shrink-0 p-0 sm:h-8 sm:w-8"
              onClick={() => setRightSidebarOpen((prev) => !prev)}
            >
              {rightSidebarOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {showVersionHistory && (
          <div className="border-b border-border/50 bg-muted/10 px-3 py-3 sm:px-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium">Riwayat dokumen tersimpan</p>
              <Button variant="ghost" size="sm" onClick={() => setShowVersionHistory(false)}>Tutup</Button>
            </div>
            <p className="mb-2 text-xs text-muted-foreground">
              Ini daftar dokumen yang pernah disimpan (tombol Save / Ctrl+S), bukan versioning otomatis per perubahan.
              Klik untuk memuatnya ke editor.
            </p>
            {savedDocsLoading ? (
              <p className="text-sm text-muted-foreground">Memuat…</p>
            ) : savedDocsError ? (
              <p className="text-sm text-destructive">Gagal memuat riwayat: {savedDocsError}</p>
            ) : savedDocs.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada dokumen tersimpan.</p>
            ) : (
              <div className="flex max-h-40 flex-col gap-1 overflow-y-auto scrollbar-thin">
                {savedDocs.map((doc) => (
                  <button
                    key={doc.id}
                    onClick={() => {
                      setContent(doc.content);
                      setTitle(doc.title);
                      if (STUDIO_MODES.some((m) => m.id === doc.type)) setMode(doc.type as StudioMode);
                      setShowVersionHistory(false);
                      toast({ title: `Dimuat: ${doc.title}` });
                    }}
                    className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-muted/50 sm:gap-3"
                  >
                    <History className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="flex-1 truncate font-medium">{doc.title}</span>
                    <Badge variant="outline" className="hidden shrink-0 text-xs capitalize sm:inline-flex">{doc.type}</Badge>
                    {doc.version != null && <span className="text-xs text-muted-foreground">v{doc.version}</span>}
                    <span className="hidden shrink-0 text-xs text-muted-foreground md:block">{new Date(doc.updated_at).toLocaleString()}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Editor area */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Title input */}
          {mode !== 'chat' && (
            <div className="px-4 pt-3 sm:px-6 sm:pt-4">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`Judul ${currentMode?.label ?? 'dokumen'} (belum diberi nama)`}
                className="w-full min-w-0 bg-transparent font-display text-lg font-bold tracking-tight outline-none placeholder:text-muted-foreground/40 sm:text-xl"
              />
            </div>
          )}

          {/* Mode panel */}
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <ModePanel
              mode={mode}
              title={title}
              content={content}
              setContent={setContent}
              onGenerate={handleGenerate}
              isGenerating={isGenerating}
              messages={messages}
              onSendMessage={handleSendMessage}
              model={model}
              language={language}
              tone={tone}
              audience={audience}
              temperature={temperature}
              jobsRefreshSignal={jobsRefreshSignal}
            />
          </div>

          {/* Bottom toolbar */}
          <StudioBottomToolbar
            model={model}
            setModel={setModel}
            temperature={temperature}
            setTemperature={setTemperature}
            creativity={creativity}
            setCreativity={setCreativity}
            language={language}
            setLanguage={setLanguage}
            tone={tone}
            setTone={setTone}
            audience={audience}
            setAudience={setAudience}
            onGenerate={handleGenerate}
            onStop={handleStop}
            onContinue={handleContinue}
            isGenerating={isGenerating}
            canContinue={mode !== 'chat' && !!content.trim()}
            canGenerate={!!content.trim() || mode === 'chat'}
          />
        </div>
      </div>

      {/* Right Sidebar */}
      <AnimatePresence>
        {rightSidebarOpen && !isFullscreen && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 280, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="shrink-0 overflow-hidden border-l border-border/50 max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-50 max-xl:max-w-[85vw] max-xl:bg-background max-xl:shadow-2xl"
          >
            <StudioRightSidebar
              content={content}
              title={title}
              mode={mode}
              model={model}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Command Palette */}
      <AnimatePresence>
        {showCommandPalette && (
          <CommandPalette
            mode={mode}
            setMode={setMode}
            model={model}
            setModel={setModel}
            onClose={() => setShowCommandPalette(false)}
            onNewConversation={handleNewConversation}
            onSave={handleSave}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Command Palette ──────────────────────────────────────────────────────────

function CommandPalette({
  mode,
  setMode,
  model,
  setModel,
  onClose,
  onNewConversation,
  onSave,
}: {
  mode: StudioMode;
  setMode: (m: StudioMode) => void;
  model: string;
  setModel: (m: string) => void;
  onClose: () => void;
  onNewConversation: () => void;
  onSave: () => void;
}) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const commands = [
    ...STUDIO_MODES.map((m) => ({
      label: `Buka mode ${m.label}`,
      icon: m.icon,
      action: () => { setMode(m.id); onClose(); },
      category: 'Mode',
    })),
    ...AI_MODELS.map((m) => ({
      label: `Pakai preferensi ${m.name}`,
      icon: m.icon,
      action: () => { setModel(m.id); onClose(); },
      category: 'Model',
    })),
    { label: 'Percakapan baru', icon: 'plus', action: () => { onNewConversation(); onClose(); }, category: 'Aksi' },
    { label: 'Simpan dokumen', icon: 'save', action: () => { onSave(); onClose(); }, category: 'Aksi' },
  ];

  const filtered = commands.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-50 bg-black/60"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: -20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: -20 }}
        className="fixed left-1/2 top-16 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 sm:top-1/3"
      >
        <div className="rounded-xl border border-border bg-card shadow-lg">
          <div className="flex items-center gap-2 border-b border-border/50 px-4 py-3">
            <Command className="h-4 w-4 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ketik perintah…"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose();
                if (e.key === 'Enter' && filtered[0]) filtered[0].action();
              }}
            />
            <kbd className="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-xs text-muted-foreground">ESC</kbd>
          </div>
          <div className="max-h-80 overflow-y-auto scrollbar-thin p-2">
            {filtered.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada perintah yang cocok</p>
            ) : (
              filtered.map((cmd, i) => (
                <button
                  key={i}
                  onClick={cmd.action}
                  className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-primary/10 sm:min-h-0"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-muted/40">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{cmd.label}</span>
                  <Badge variant="outline" className="text-xs">{cmd.category}</Badge>
                </button>
              ))
            )}
          </div>
        </div>
      </motion.div>
    </>
  );
}
