'use client';

import { motion } from 'framer-motion';
import { Sparkles, X, Send, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  AI_STUDIO_JOB_STATUS_LABEL,
  enqueueAIStudioJob,
  listAIStudioJobs,
  type AIStudioJob,
} from '@/lib/ai-studio-jobs';

/** Topbar button opens this panel via a window event. */
export const OPEN_COPILOT_EVENT = 'creatoros:open-copilot';

/**
 * AI Copilot = front door to the personal AI Studio queue (kind "chat").
 * Sending enqueues a pending job that Muse works personally; it is not an
 * instant AI-provider chat, and the panel says so.
 */
export function AICopilot() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [jobs, setJobs] = useState<AIStudioJob[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setJobs(await listAIStudioJobs('chat', 5));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membaca antrean.');
    }
  }, []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_COPILOT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_COPILOT_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const hasActive = jobs.some((j) => j.status === 'pending' || j.status === 'in_progress');
  useEffect(() => {
    if (!open || !hasActive) return;
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [open, hasActive, load]);

  const handleSend = async () => {
    const prompt = draft.trim();
    if (!prompt || sending) return;
    setSending(true);
    setError(null);
    try {
      const job = await enqueueAIStudioJob({
        kind: 'chat',
        prompt,
        params: { source: 'ai-copilot' },
      });
      setJobs((prev) => [job, ...prev].slice(0, 5));
      setDraft('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memasukkan permintaan ke antrean.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {/* Floating button */}
      <button
        onClick={() => setOpen(true)}
        title="AI Copilot — antrean Muse"
        className="fixed bottom-6 right-4 z-40 flex h-14 w-14 sm:right-6 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-white neon-glow transition-transform hover:scale-110"
      >
        <Sparkles className="h-6 w-6" />
      </button>

      {/* Copilot panel */}
      {open && (
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.95 }}
          className="fixed bottom-24 right-4 z-40 max-h-[calc(100dvh-8rem)] w-[400px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl glass-strong p-4 sm:right-6"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent">
                <Sparkles className="h-4 w-4 text-white" />
              </div>
              <div>
                <p className="text-sm font-semibold">AI Copilot</p>
                <p className="text-xs text-muted-foreground">
                  Antrean Muse — bukan jawaban instan
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => void load()}
                title="Muat ulang antrean"
                className="text-muted-foreground hover:text-foreground"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mb-3 max-h-72 overflow-y-auto scrollbar-thin space-y-2">
            <div className="rounded-lg bg-muted/30 p-3 text-sm">
              <p className="text-muted-foreground">
                Tulis permintaanmu; permintaan masuk antrean AI Studio dan dikerjakan Muse
                secara pribadi. Status dan hasilnya muncul di sini dan di AI Studio.
              </p>
            </div>
            {jobs.map((job) => (
              <div key={job.id} className="rounded-lg bg-muted/30 p-3 text-sm">
                <p className="mb-1 font-medium">{job.prompt}</p>
                <p className="text-xs text-muted-foreground">
                  {AI_STUDIO_JOB_STATUS_LABEL[job.status]}
                  {' · '}
                  {new Date(job.created_at).toLocaleString()}
                </p>
                {job.status === 'done' && job.result_text && (
                  <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{job.result_text}</p>
                )}
                {job.status === 'failed' && job.error_message && (
                  <p className="mt-2 text-destructive">{job.error_message}</p>
                )}
              </div>
            ))}
            {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          </div>

          <div className="flex gap-2">
            <Textarea
              placeholder="Minta bantuan Muse… (masuk antrean)"
              className="min-h-[44px] resize-none"
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
            <Button
              size="icon" aria-label="Kirim"
              className="shrink-0 bg-gradient-to-r from-primary to-accent text-white"
              onClick={() => void handleSend()}
              disabled={sending || !draft.trim()}
              title="Kirim ke antrean Muse"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </div>
        </motion.div>
      )}
    </>
  );
}
