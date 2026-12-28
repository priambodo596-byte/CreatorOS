'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check, ChevronDown, ChevronUp, Clapperboard, Loader2, PencilLine,
  Play, RefreshCw, X, Download, Film,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageHeader, EmptyState, ErrorState, LoadingState } from '@/components/dashboard/shared';
import { cn } from '@/lib/utils';
import { PIPELINE_STAGES } from '@/lib/video-pipeline-engine.mjs';
import { PipelinePlatformPicker } from '@/components/dashboard/pipeline-platform-picker';
import {
  listPipelines, listStages, listAgentMessages, createPipeline, approveStage,
  approveFinal, reviseStage, rejectPipeline, runAnalyticsStage, nextCycle,
  PIPELINE_STATUS_LABEL, STAGE_STATUS_LABEL, AGENT_MESSAGE_KIND_LABEL,
  type VideoPipeline, type PipelineStage, type AgentMessage,
} from '@/lib/video-pipeline';
import { agentRoleByStage } from '@/lib/agent-orchestration.mjs';
import { videoStyleById, VOICE_CHOICES } from '@/lib/video-standard.mjs';

const FORMATS = [
  'Shorts/Reels vertikal 30-60 detik',
  'Video vertikal 1-3 menit',
  'Video horizontal 3-8 menit',
  'Cerita chat vertikal 45-60 detik',
];

const OUTPUT_LABEL: Record<string, string> = {
  teks: 'Hasil: teks',
  'paket-teks': 'Hasil: paket teks (belum file)',
  'file-video': 'Hasil: FILE VIDEO MP4',
  publikasi: 'Hasil: publikasi (approval Rio)',
};

interface PipelineVideoFile {
  public_url: string;
  duration_seconds?: number;
  width?: number;
  height?: number;
  size_bytes?: number;
  voice_source?: string;
  visual_source?: string;
  music_source?: string;
}

function stageBadgeClass(status: PipelineStage['status']): string {
  switch (status) {
    case 'done':
    case 'approved':
      return 'bg-teal-700 text-white';
    case 'waiting_approval':
      return 'bg-amber-500 text-white';
    case 'failed':
    case 'rejected':
      return 'bg-red-600 text-white';
    case 'queued':
    case 'running':
      return 'bg-sky-600 text-white';
    default:
      return 'bg-muted text-muted-foreground';
  }
}

export default function PipelineVideoPage() {
  const { toast } = useToast();
  const [pipelines, setPipelines] = useState<VideoPipeline[]>([]);
  const [selected, setSelected] = useState<VideoPipeline | null>(null);
  const [stages, setStages] = useState<PipelineStage[]>([]);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openStage, setOpenStage] = useState<number | null>(null);
  const [revisionNotes, setRevisionNotes] = useState<Record<number, string>>({});
  const [idea, setIdea] = useState('');
  const [notes, setNotes] = useState('');
  const [format, setFormat] = useState(FORMATS[0]);
  const [voiceChoice, setVoiceChoice] = useState('campuran');
  const [platforms, setPlatforms] = useState<string[]>(['youtube', 'facebook', 'instagram']);
  const [publishAt, setPublishAt] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const refresh = useCallback(async (keepId?: string) => {
    try {
      const list = await listPipelines();
      setPipelines(list);
      const current = list.find((p) => p.id === (keepId ?? selected?.id)) ?? list[0] ?? null;
      setSelected(current);
      setStages(current ? await listStages(current.id) : []);
      setMessages(current ? await listAgentMessages(current.id).catch(() => []) : []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat pipeline.');
    } finally {
      setLoading(false);
    }
     
  }, [selected?.id]);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('id') ?? undefined;
    void refresh(id);
    const timer = setInterval(() => void refresh(), 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast({ title: ok });
      await refresh(selected?.id);
    } catch (e) {
      toast({
        title: 'Gagal',
        description: e instanceof Error ? e.message : 'Terjadi kesalahan.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingState message="Memuat Pipeline Video…" />;
  if (error) return <ErrorState message={error} onRetry={() => void refresh()} />;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <PageHeader
        title="Pipeline Video"
        description="Ide video berjalan 9 tahap: riset, strategi, script, aset, produksi, QC, optimasi, publishing, analitik. Kamu hanya approval di gerbang tahap 3, tahap 7, dan publish. Tidak ada yang terbit tanpa persetujuanmu."
        actions={
          <Button variant="outline" onClick={() => void refresh()} disabled={busy}>
            <RefreshCw className="mr-2 h-4 w-4" /> Muat ulang
          </Button>
        }
      />

      <div className="rounded-lg border border-teal-700/30 bg-teal-700/5 p-4 text-sm">
        <p className="font-medium">Cukup masukkan ide, agen yang mengerjakan.</p>
        <p className="mt-1 text-muted-foreground">
          Status tiap tahap terlihat di halaman ini. Saat script dan hasil akhir
          siap, keduanya masuk menu <strong>Approval</strong> (badge-nya menunjukkan
          jumlah menunggu) untuk kamu setujui, minta revisi, atau tolak. Hasil
          akhir yang kamu review memuat file video MP4 yang bisa diputar.
        </p>
      </div>

      <Card className="space-y-4 p-4 sm:p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <Clapperboard className="h-5 w-5 text-teal-700" /> Ide video baru
        </h2>
        <p className="text-sm text-muted-foreground">
          Untuk iklan produk, pakai tombol <strong>Video baru</strong> di header
          lalu pilih gaya <strong>Iklan Produk</strong>: ada formulir nama
          produk, harga/promo, keunggulan, target, CTA, dan foto produk.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="idea">Ide video</Label>
            <Input
              id="idea"
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
              placeholder="Contoh: Teknologi AI yang akan mengubah dunia pendidikan"
            />
          </div>
          <div className="space-y-2">
            <Label>Format</Label>
            <Select value={format} onValueChange={setFormat}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {FORMATS.map((f) => (
                  <SelectItem key={f} value={f}>{f}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="notes">Catatan (opsional)</Label>
          <Textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Sudut pandang, target penonton, hal yang harus dihindari…"
            rows={2}
          />
        </div>
        <div className="space-y-2">
          <Label>Suara manusia (dewasa natural)</Label>
          <Select value={voiceChoice} onValueChange={setVoiceChoice}>
            <SelectTrigger className="h-12 text-base"><SelectValue /></SelectTrigger>
            <SelectContent>
              {VOICE_CHOICES.map((v) => (
                <SelectItem key={v.id} value={v.id}>{v.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <PipelinePlatformPicker platforms={platforms} onChange={setPlatforms} disabled={busy} />
        {formError ? (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm font-medium text-destructive">
            {formError}
          </p>
        ) : !idea.trim() || !platforms.length ? (
          <p className="text-sm text-muted-foreground">
            Untuk mulai, isi dulu: {[!idea.trim() && 'ide video', !platforms.length && 'platform tujuan (pilih minimal satu)'].filter(Boolean).join(', ')}.
          </p>
        ) : null}
        <Button
          disabled={busy}
          onClick={() => {
            // Klik selalu bereaksi: pesan jelas bila belum lengkap,
            // bukan tombol mati diam-diam.
            if (!idea.trim() || !platforms.length) {
              setFormError(
                `Belum bisa mulai: isi dulu ${[!idea.trim() && 'ide video', !platforms.length && 'platform tujuan (pilih minimal satu)'].filter(Boolean).join(', ')}.`,
              );
              return;
            }
            setFormError(null);
            void act(async () => {
              const created = await createPipeline({ idea, notes, format, platforms, voiceChoice });
              setIdea('');
              setNotes('');
              await refresh(created.id);
            }, 'Pipeline dimulai, tahap 1 riset masuk antrean');
          }}
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
          {busy ? 'Memulai…' : 'Mulai pipeline'}
        </Button>
      </Card>

      {pipelines.length === 0 ? (
        <EmptyState
          title="Belum ada pipeline"
          description="Tulis ide video di atas, lalu pipeline berjalan tahap demi tahap. Kamu approval di tahap script, hasil akhir, dan publish."
        />
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {pipelines.map((p) => (
              <Button
                key={p.id}
                variant={selected?.id === p.id ? 'default' : 'outline'}
                className="min-h-11 shrink-0"
                onClick={() => void refresh(p.id)}
              >
                {p.idea.slice(0, 42)}
                <Badge variant="secondary" className="ml-2">
                  {PIPELINE_STATUS_LABEL[p.status]}
                </Badge>
              </Button>
            ))}
          </div>

          {selected && (
            <Card className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-words font-semibold">{selected.idea}</h2>
                  <p className="text-sm text-muted-foreground">
                    {selected.format} · {videoStyleById(selected.style).label} · {selected.platforms.join(', ')} ·{' '}
                    {PIPELINE_STATUS_LABEL[selected.status]} · tahap {selected.current_stage}/9
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!stages.some(
                    (s) => s.stage_no === 9 && ['queued', 'running'].includes(s.status),
                  ) && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void act(
                          () => runAnalyticsStage(selected),
                          'Agen Analitik server memonitoring channel, hasil tampil di tahap 9',
                        )
                      }
                    >
                      {stages.some((s) => s.stage_no === 9 && s.status === 'done')
                        ? 'Perbarui analitik channel'
                        : 'Jalankan Agen Analitik'}
                    </Button>
                  )}
                  {stages.some((s) => s.stage_no === 9 && s.status === 'done') && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          const created = await nextCycle(selected);
                          await refresh(created.id);
                        }, 'Siklus berikutnya dimulai, tetap butuh approvalmu')
                      }
                    >
                      Siklus berikutnya
                    </Button>
                  )}
                  {selected.status !== 'rejected' && selected.status !== 'done' && (
                    <Button
                      variant="destructive"
                      disabled={busy}
                      onClick={() =>
                        void act(() => rejectPipeline(selected), 'Pipeline dihentikan')
                      }
                    >
                      <X className="mr-1 h-4 w-4" /> Hentikan
                    </Button>
                  )}
                </div>
              </div>

              {(() => {
                const videoStage = stages.find(
                  (st) => (st.provider as { video?: PipelineVideoFile })?.video?.public_url,
                );
                const video = (videoStage?.provider as { video?: PipelineVideoFile })?.video;
                const stage5 = stages.find((st) => st.stage_no === 5);
                if (!video) {
                  return stage5 && stage5.status === 'done' ? (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
                      <p className="font-medium">File video belum jadi</p>
                      <p className="text-muted-foreground">
                        Tahap 5 baru selesai sebagai paket produksi teks. Worker render
                        Muse akan membuat MP4-nya dari storyboard tahap 3 dan pemutarnya
                        muncul di sini. Belum ada yang bisa diputar atau diterbitkan.
                      </p>
                    </div>
                  ) : null;
                }
                return (
                  <div className="rounded-lg border border-teal-700/30 bg-teal-700/5 p-4">
                    <h3 className="flex items-center gap-2 font-semibold">
                      <Film className="h-5 w-5 text-teal-700" /> Hasil video pipeline
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {video.duration_seconds ? `${Math.round(video.duration_seconds)} detik` : ''}
                      {video.width && video.height ? ` · ${video.width}x${video.height}` : ''}
                      {' · '}
                      {video.visual_source?.includes('video-ai')
                        ? 'hasil model video AI terpilih, tanpa dialog/dubbing (musik + efek suara).'
                        : `animasi vektor 2D: karakter bergerak dengan mulut lip-sync dialog, suara berbeda per karakter (bukan animasi AI fotorealistik), suara ${video.voice_source === 'tanpa-suara' || video.voice_source === 'tanpa-narasi' ? 'belum ada (teks di layar)' : `suara manusia natural (${video.voice_source})`}, subtitle terbakar, musik orisinal.`}
                      {' '}Berhenti di approval kamu, belum diterbitkan.
                    </p>
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={video.public_url}
                      style={{
                        aspectRatio:
                          video.width && video.height
                            ? `${video.width} / ${video.height}`
                            : '9 / 16',
                      }}
                      className={`mx-auto mt-3 w-full rounded-lg bg-black ${
                        video.width && video.height && video.width > video.height
                          ? 'max-w-[560px]'
                          : 'max-w-[320px]'
                      }`}
                    />
                    <div className="mt-3 flex justify-center">
                      <Button asChild variant="outline">
                        <a href={video.public_url} download target="_blank" rel="noreferrer">
                          <Download className="mr-2 h-4 w-4" /> Unduh MP4
                        </a>
                      </Button>
                    </div>
                  </div>
                );
              })()}

              <ol className="space-y-3">
                {PIPELINE_STAGES.map((def) => {
                  const stage = stages.find((s) => s.stage_no === def.no);
                  if (!stage) return null;
                  const open = openStage === def.no;
                  const provider = stage.provider as {
                    model?: string; usage?: { total_tokens?: number };
                  };
                  return (
                    <li key={def.no} className="rounded-lg border p-3 sm:p-4">
                      <button
                        type="button"
                        className="flex min-h-11 w-full items-center gap-3 text-left"
                        onClick={() => setOpenStage(open ? null : def.no)}
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700/10 font-semibold text-teal-700">
                          {def.no}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">
                            {agentRoleByStage(def.no)?.agent ?? def.title}
                            <span className="font-normal text-muted-foreground"> · {def.title}</span>
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {agentRoleByStage(def.no)?.role ?? def.desc}
                          </span>
                        </span>
                        <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
                          {OUTPUT_LABEL[def.output] ?? def.output}
                        </Badge>
                        <Badge className={cn('shrink-0', stageBadgeClass(stage.status))}>
                          {STAGE_STATUS_LABEL[stage.status]}
                        </Badge>
                        {open ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                      </button>

                      {open && (
                        <div className="mt-3 space-y-3">
                          <p className="text-xs text-muted-foreground">
                            {def.no === 1
                              ? 'Konteks diterima: ide, catatan, format, dan platform dari Rio.'
                              : `Konteks diterima resmi dari agen tahap sebelumnya (hasil + handoff tahap 1-${def.no - 1} diteruskan ke prompt tahap ini, bukan berdiri sendiri).`}
                            {' '}Hasil tahap ini diteruskan ke agen berikutnya.
                          </p>
                          {provider.model && (
                            <p className="text-xs text-muted-foreground">
                              VPS Murah · {provider.model}
                              {provider.usage?.total_tokens
                                ? ` · ${provider.usage.total_tokens.toLocaleString('id-ID')} token`
                                : ''}
                            </p>
                          )}
                          {stage.error_message && (
                            <p className="text-sm text-red-600">{stage.error_message}</p>
                          )}
                          {stage.handoff && Object.keys(stage.handoff).length > 0 && (
                            <div className="rounded-md border border-teal-700/30 bg-teal-700/5 p-3 text-sm">
                              <p className="font-medium">Handoff ke agen berikutnya</p>
                              {typeof stage.handoff.keputusan === 'string' && (
                                <p className="mt-1"><span className="text-muted-foreground">Keputusan:</span> {stage.handoff.keputusan}</p>
                              )}
                              {typeof stage.handoff.alasan === 'string' && (
                                <p className="mt-1"><span className="text-muted-foreground">Alasan:</span> {stage.handoff.alasan}</p>
                              )}
                              {Array.isArray(stage.handoff.untuk_berikutnya) && (
                                <ul className="mt-1 list-disc pl-5">
                                  {(stage.handoff.untuk_berikutnya as string[]).map((item, i) => (
                                    <li key={i}>{item}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                          {stage.return_count > 0 && (
                            <p className="text-xs text-amber-600">
                              Dikembalikan agen berikutnya {stage.return_count}x untuk dilengkapi.
                            </p>
                          )}
                          {def.no === 8 && (
                            <p className="text-sm text-muted-foreground">
                              Publish hanya setelah approval final tahap 7. YouTube lewat
                              Upload Center, Facebook/Instagram lewat jalur yang ada dengan
                              label AI untuk video AI. TikTok belum terhubung.
                              {selected.publishing_draft_id
                                ? ' Draft publishing sudah dibuat dan menunggu keputusanmu di Upload Center.'
                                : ''}
                            </p>
                          )}
                          {stage.result_text ? (
                            <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3 text-sm">
                              {stage.result_text}
                            </pre>
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              {stage.status === 'queued' || stage.status === 'running'
                                ? 'Sedang dikerjakan, hasil muncul di sini otomatis.'
                                : 'Belum ada hasil tahap ini.'}
                            </p>
                          )}

                          {stage.status === 'waiting_approval' && def.no === 3 && (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                disabled={busy}
                                onClick={() =>
                                  void act(
                                    () => approveStage(selected, 3),
                                    'Script disetujui, lanjut tahap aset',
                                  )
                                }
                              >
                                <Check className="mr-1 h-4 w-4" /> Setujui, lanjut
                              </Button>
                            </div>
                          )}
                          {stage.status === 'waiting_approval' && def.no === 7 && (
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="space-y-1">
                                <Label htmlFor="publish-at">Usulan jadwal publish (opsional)</Label>
                                <Input
                                  id="publish-at"
                                  type="datetime-local"
                                  value={publishAt}
                                  onChange={(e) => setPublishAt(e.target.value)}
                                />
                              </div>
                              <Button
                                disabled={
                                  busy ||
                                  !stages.some(
                                    (st) =>
                                      (st.provider as { video?: PipelineVideoFile })?.video
                                        ?.public_url,
                                  )
                                }
                                title={
                                  stages.some(
                                    (st) =>
                                      (st.provider as { video?: PipelineVideoFile })?.video
                                        ?.public_url,
                                  )
                                    ? undefined
                                    : 'Menunggu file video MP4 selesai dirender'
                                }
                                onClick={() =>
                                  void act(
                                    async () => {
                                      await approveFinal(
                                        selected,
                                        publishAt ? new Date(publishAt).toISOString() : null,
                                      );
                                    },
                                    'Disetujui final, draft siap publish menunggu keputusanmu',
                                  )
                                }
                              >
                                <Check className="mr-1 h-4 w-4" /> Setujui final
                              </Button>
                            </div>
                          )}
                          {stage.status === 'waiting_approval' && (
                            <div className="space-y-2">
                              <Label htmlFor={`rev-${def.no}`}>Catatan revisi</Label>
                              <Textarea
                                id={`rev-${def.no}`}
                                rows={2}
                                value={revisionNotes[def.no] ?? ''}
                                onChange={(e) =>
                                  setRevisionNotes((prev) => ({ ...prev, [def.no]: e.target.value }))
                                }
                                placeholder="Apa yang harus diubah di tahap ini?"
                              />
                              <Button
                                variant="outline"
                                disabled={busy || !(revisionNotes[def.no] ?? '').trim()}
                                onClick={() =>
                                  void act(
                                    () => reviseStage(selected, def.no, revisionNotes[def.no]),
                                    'Revisi masuk antrean',
                                  )
                                }
                              >
                                <PencilLine className="mr-1 h-4 w-4" /> Minta revisi
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>

              <section aria-label="Log komunikasi antaragen" className="space-y-3">
                <h3 className="font-semibold">Log komunikasi antaragen</h3>
                <p className="text-sm text-muted-foreground">
                  Setiap agen mengirim konteks terstruktur ke agen berikutnya. Bila hasil
                  tidak lengkap, agen berikutnya mengembalikannya dengan catatan, bukan
                  melanjutkan asal. Keputusan approval-mu juga tercatat di sini.
                </p>
                {messages.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Belum ada log untuk pipeline ini. Pipeline baru akan mencatat kiriman
                    antaragen sejak tahap riset.
                  </p>
                ) : (
                  <ol className="space-y-2">
                    {messages.map((m) => (
                      <li key={m.id} className="rounded-lg border p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{m.from_agent}</span>
                          <span aria-hidden>→</span>
                          <span className="font-medium">{m.to_agent}</span>
                          <Badge
                            className={cn(
                              'shrink-0',
                              m.kind === 'return'
                                ? 'bg-amber-500 text-white'
                                : m.kind === 'approval'
                                  ? 'bg-teal-700 text-white'
                                  : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {AGENT_MESSAGE_KIND_LABEL[m.kind]}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {new Date(m.created_at).toLocaleString('id-ID', {
                              day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="mt-1 break-words text-muted-foreground">{m.summary}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
