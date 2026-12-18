'use client';

import { useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  HelpCircle,
  BookOpen,
  LifeBuoy,
  Loader2,
  CheckCircle2,
  Send,
  Search,
  Sparkles,
  Clapperboard,
  UploadCloud,
  BarChart3,
  Workflow,
  FolderKanban,
  Plug,
  ArrowRight,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { PageHeader, ErrorState } from '@/components/dashboard/shared';

// ─── Panduan cepat: tautan internal ke fitur yang benar-benar ada ────────────

const GUIDE_LINKS = [
  {
    title: 'Riset',
    description:
      'Topik tren, kata kunci, dan analisis kompetitor dari data YouTube asli. Skor viral adalah estimasi heuristik lokal, bukan metrik resmi YouTube.',
    href: '/dashboard/research',
    icon: Search,
  },
  {
    title: 'AI Studio (provider teks VPS Murah + antrean Muse)',
    description:
      'Permintaan naskah, hook, storyboard, CTA, tulis ulang, dan terjemahan masuk antrean, lalu dijalankan worker server memakai DeepSeek sebagai utama dan Gemini sebagai cadangan lewat VPS Murah (model dan pemakaian token tampil di tiap job; bila key belum ditempel atau provider gagal, job diteruskan ke antrean Muse). Hasilnya muncul di halaman tempat kamu meminta.',
    href: '/dashboard/ai-studio',
    icon: Sparkles,
  },
  {
    title: 'Editor Video & AI Clipper',
    description:
      'Upload video milikmu sendiri, susun klip di timeline, atau minta worker ffmpeg Muse memotong momen terbaik jadi klip vertikal 9:16.',
    href: '/dashboard/video-studio',
    icon: Clapperboard,
  },
  {
    title: 'Upload Center',
    description:
      'Upload video, lengkapi judul/deskripsi/tag/thumbnail, lalu publikasikan ke channel YouTube yang terhubung.',
    href: '/dashboard/publishing',
    icon: UploadCloud,
  },
  {
    title: 'Analitik',
    description:
      'Data channel hasil sinkronisasi YouTube: penayangan, audiens, retensi, dan pendapatan bila izinnya sudah diberikan.',
    href: '/dashboard/analytics',
    icon: BarChart3,
  },
  {
    title: 'Otomasi',
    description:
      'Workflow dengan executor nyata, agen dan job terjadwal yang dijalankan worker Muse, serta webhook yang benar-benar mengirim POST.',
    href: '/dashboard/automation',
    icon: Workflow,
  },
  {
    title: 'Proyek',
    description: 'Kelola proyek konten dari ide sampai terbit, terhubung dengan kalender, tugas, dan pustaka media.',
    href: '/dashboard/projects',
    icon: FolderKanban,
  },
  {
    title: 'Integrasi',
    description:
      'Hubungkan channel YouTube dan lihat status koneksi nyata. Layanan yang belum terhubung ditandai apa adanya, tidak dianggap aktif.',
    href: '/dashboard/automation/integrations',
    icon: Plug,
  },
];

// ─── FAQ: sesuai kemampuan CreatorOS saat ini ────────────────────────────────

const FAQ_ITEMS = [
  {
    question: 'Bagaimana AI Studio bekerja? Apakah ada model AI yang terhubung langsung?',
    answer:
      'Provider teks memakai DeepSeek murah sebagai utama dan Gemini sebagai cadangan lewat VPS Murah, dikerjakan worker server begitu job masuk. AIport tidak dipakai untuk teks, saldonya khusus video. Setiap permintaan teks AI Studio (naskah, hook, storyboard, CTA, tulis ulang, terjemahan, riset) masuk antrean pekerjaan, dengan model dan pemakaian token tercatat di job. Bila API key teks belum ditempel di Pengaturan > Model AI atau provider gagal, misalnya saldo habis, pekerjaan diteruskan ke antrean Muse dengan alasan jujur. Job video/berat tetap dikerjakan worker Muse. Kamu bisa memantau tahapnya — menunggu antrean, diambil Muse, sedang dikerjakan, selesai/gagal — dari indikator proses di halaman tersebut, dan hasilnya tampil di halaman tempat kamu meminta. Karena dikerjakan lewat antrean, hasil tidak selalu muncul seketika.',
  },
  {
    question: 'Bagaimana cara menghubungkan channel YouTube dan mengupload video?',
    answer:
      'Hubungkan channel lewat menu Integrasi; kamu akan diarahkan ke persetujuan (consent) Google dan harus menyetujuinya sendiri di akun Google-mu. Setelah terhubung, data channel dan video disinkronkan untuk Analitik dan pustaka video. Untuk menerbitkan, buka Upload Center, upload file, lengkapi detailnya, lalu publikasikan. Beberapa fitur tambahan (mis. menerapkan playlist dan subtitle lewat API, atau izin pendapatan) bisa meminta reconnect dengan izin tambahan; end screen dan cards memang tidak bisa diatur aplikasi pihak ketiga, jadi atur langsung di YouTube Studio.',
  },
  {
    question: 'AI Clipper dan Editor Video bisa memproses video apa saja?',
    answer:
      'Video yang kamu upload sendiri dan kamu punya haknya — kamu diminta mencentang pernyataan hak sebelum memproses. Worker ffmpeg Muse mendeteksi pergantian adegan dan energi audio, lalu memotong klip vertikal 720×1280 (maksimal 60 detik per klip) yang bisa diunduh. Link YouTube di halaman Clipper hanya dipakai untuk analisis metadata; CreatorOS tidak mengunduh video orang lain untuk diupload ulang. Editor Video memakai pustaka upload yang sama: susun trim/urutan klip di timeline, lalu ekspor jadi MP4 lewat antrean Muse.',
  },
  {
    question: 'Subtitle dan voice over: mana yang sudah bisa dipakai?',
    answer:
      'Subtitle sudah nyata: transkripsi memakai AssemblyAI (Universal-2, bahasa Indonesia) lewat worker Muse, menghasilkan transkrip plus file SRT/VTT yang bisa diunduh; biayanya mengikuti pemakaian di akun AssemblyAI (sekitar $0,15/jam audio setelah kredit gratis). Voice over belum tersedia karena belum ada provider text-to-speech yang terhubung — halaman Voice Over hanya menyimpan naskah dan preferensi suaramu, lalu mengirimnya ke antrean Muse.',
  },
  {
    question: 'Thumbnail dibuat dengan AI image generator?',
    answer:
      'Belum. Belum ada provider gambar AI yang terhubung. Generator Thumbnail mengirim permintaan ke antrean Muse dan worker render lokal membuat gambar 1280×720 nyata (frame dari video upload atau latar + teks hook), lalu menyimpannya ke Saved Thumbnails dan Pustaka Aset. Itu render lokal, bukan hasil AI image generator, dan tidak ada skor CTR yang dikarang. Editor Thumbnail adalah editor canvas manual (layer, bentuk, filter), dan perbandingan Uji A/B bisa dikirim ke antrean untuk dinilai Muse.',
  },
  {
    question: 'Data Analitik berasal dari mana? Kenapa pendapatan bisa tetap $0?',
    answer:
      'Angka Analitik berasal dari YouTube Data/Analytics API hasil sinkronisasi channel-mu (mis. 28 hari terakhir), bukan karangan dan bukan hitungan RPM. Pendapatan hanya terisi setelah kamu memberi izin pendapatan lewat reconnect lalu sinkronisasi; channel yang belum masuk YouTube Partner Program bisa tetap menunjukkan $0. Kurva retensi per detik dan drop-off per video belum tersedia di CreatorOS — lihat di YouTube Studio untuk data itu.',
  },
  {
    question: 'Otomasi: apa yang benar-benar dijalankan?',
    answer:
      'Executor workflow menjalankan langkah yang didukung secara nyata; langkah AI dikirim ke antrean Muse, dan langkah webhook/HTTP benar-benar mengirim POST lewat Edge Function. Langkah yang belum didukung akan gagal dengan pesan jujur, bukan dianggap berhasil. Agen AI dan job terjadwal dijalankan worker Muse saat jatuh tempo (pemeriksaan berkala sekitar tiap 2 menit) atau saat kamu menekan Jalankan Sekarang.',
  },
  {
    question: 'Apakah ada plan, kuota AI, atau batas penyimpanan?',
    answer:
      'CreatorOS ini dipakai pribadi dan tidak punya plan berbayar, kuota generasi AI, atau halaman billing. Yang mungkin berbayar adalah layanan eksternal yang kamu hubungkan sendiri (mis. AssemblyAI per jam audio) — biayanya ditagih provider tersebut ke akunmu, bukan lewat CreatorOS. Pemakaian penyimpanan file bisa dipantau di Pengaturan → Penyimpanan.',
  },
  {
    question: 'Bisakah CreatorOS dipakai dari HP?',
    answer:
      'Bisa. Semua menu dirancang responsif untuk HP, tablet, dan desktop; tabel dan linimasa lebar bergeser di dalam wadahnya sendiri, bukan membuat halaman melebar. Untuk meminta Muse mengerjakan sesuatu di luar antrean AI Studio — atau memberi persetujuan saat Muse menerbitkan konten — sampaikan lewat chat Muse (termasuk WhatsApp bila kamu sedang tidak di depan komputer).',
  },
  {
    question: 'Bagaimana data saya disimpan? Bolehkah menempel API key di chat?',
    answer:
      'Data CreatorOS disimpan di Supabase (PostgreSQL + Storage) dengan Row Level Security, sehingga baris data terikat ke akunmu. Jangan pernah menempel API key, secret, atau password di chat — gunakan alur entri aman (secure entry) yang disediakan Muse. Catatan: API key di Pengaturan → API Key saat ini hanya disimpan sebagai hash dan belum bisa dipakai, karena Developer API-nya belum tersedia.',
  },
  {
    question: 'Bisakah mengundang anggota tim ke workspace?',
    answer:
      'Belum. Menu Manajemen Tim saat ini hanya mencatat daftar anggota; undangan email dan akses workspace bersama belum tersedia, jadi orang yang dicatat di sana belum bisa masuk ke CreatorOS-mu.',
  },
];

const TICKET_CATEGORIES = [
  { value: 'general', label: 'Pertanyaan umum' },
  { value: 'bug', label: 'Laporan bug' },
  { value: 'feature', label: 'Usulan fitur' },
  { value: 'billing', label: 'Tagihan/biaya provider' },
  { value: 'account', label: 'Masalah akun' },
  { value: 'technical', label: 'Masalah teknis' },
];

const TICKET_PRIORITIES = [
  { value: 'low', label: 'Rendah' },
  { value: 'medium', label: 'Sedang' },
  { value: 'high', label: 'Tinggi' },
  { value: 'urgent', label: 'Mendesak' },
];

// ─── Halaman ─────────────────────────────────────────────────────────────────

export default function HelpPage() {
  const { toast } = useToast();

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [recentTickets, setRecentTickets] = useState<
    Array<{ id: string; subject: string; status: string; created_at: string }>
  >([]);

  const [form, setForm] = useState({
    subject: '',
    category: 'general',
    priority: 'medium',
    message: '',
  });

  const handleFieldChange = (field: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subject.trim() || !form.message.trim()) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) throw new Error('Kamu harus masuk dulu untuk menyimpan catatan masalah');

      const { data, error } = await supabase
        .from('support_tickets')
        .insert({
          user_id: user.id,
          subject: form.subject.trim(),
          category: form.category,
          priority: form.priority,
          message: form.message.trim(),
          status: 'open',
        })
        .select('id, subject, status, created_at')
        .single();

      if (error) throw error;

      setSubmitted(true);
      setRecentTickets((prev) => [data, ...prev]);
      setForm({ subject: '', category: 'general', priority: 'medium', message: '' });

      toast({
        title: 'Catatan tersimpan',
        description: 'Sampaikan juga ke Muse lewat chat agar segera ditindaklanjuti.',
      });

      setTimeout(() => setSubmitted(false), 5000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan catatan';
      setSubmitError(msg);
      toast({
        title: 'Gagal menyimpan',
        description: msg,
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Bantuan"
        description="Panduan fitur yang benar-benar ada di CreatorOS, jawaban pertanyaan umum, dan cara mencatat masalah."
      />

      {/* Panduan cepat */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <Card className="p-4 sm:p-6">
          <div className="mb-5 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" />
            <h2 className="font-display text-lg font-semibold">Panduan Cepat</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {GUIDE_LINKS.map((guide) => (
              <Link
                key={guide.href}
                href={guide.href}
                className="group rounded-lg border border-border bg-card p-4 shadow-xs transition-colors hover:border-muted-foreground/40"
              >
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                  <guide.icon className="h-5 w-5 text-primary" />
                </div>
                <div className="flex items-center gap-1">
                  <h3 className="min-w-0 truncate text-sm font-medium transition-colors group-hover:text-primary">
                    {guide.title}
                  </h3>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{guide.description}</p>
              </Link>
            ))}
          </div>
        </Card>
      </motion.div>

      {/* FAQ */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
        <Card className="p-4 sm:p-6">
          <div className="mb-5 flex items-center gap-2">
            <HelpCircle className="h-5 w-5 text-primary" />
            <h2 className="font-display text-lg font-semibold">Pertanyaan Umum</h2>
          </div>
          <Accordion type="single" collapsible className="w-full">
            {FAQ_ITEMS.map((item, i) => (
              <AccordionItem key={i} value={`item-${i}`}>
                <AccordionTrigger className="text-left text-sm font-medium hover:no-underline">
                  {item.question}
                </AccordionTrigger>
                <AccordionContent className="text-sm leading-relaxed text-muted-foreground">
                  {item.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Card>
      </motion.div>

      {/* Catatan masalah */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
        <Card className="p-4 sm:p-6">
          <div className="mb-5 flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-primary" />
            <h2 className="font-display text-lg font-semibold">Catat Masalah</h2>
          </div>
          <p className="mb-4 rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
            CreatorOS tidak punya tim support 24/7 dan tidak ada janji waktu balas. Formulir ini hanya
            menyimpan catatanmu ke database agar tidak hilang. Cara tercepat agar masalah ditindaklanjuti:
            sampaikan ke Muse lewat chat (termasuk WhatsApp), sebutkan halaman dan pesan error-nya.
          </p>

          <AnimatePresence>
            {submitted && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-4"
              >
                <div className="flex items-center gap-3 rounded-lg border border-success/30 bg-success/10 p-4">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
                  <div>
                    <p className="text-sm font-medium">Catatan tersimpan.</p>
                    <p className="text-xs text-muted-foreground">
                      Sampaikan juga ke Muse lewat chat agar segera ditindaklanjuti.
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {submitError && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-4"
              >
                <ErrorState message={submitError} onRetry={() => setSubmitError(null)} />
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <Label htmlFor="subject" className="mb-1.5 block">
                  Judul masalah
                </Label>
                <Input
                  id="subject"
                  value={form.subject}
                  onChange={(e) => handleFieldChange('subject', e.target.value)}
                  placeholder="Ringkas masalahnya, mis. upload gagal di Upload Center"
                  required
                  maxLength={200}
                />
              </div>

              <div>
                <Label className="mb-1.5 block">Kategori</Label>
                <Select value={form.category} onValueChange={(v) => handleFieldChange('category', v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TICKET_CATEGORIES.map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="mb-1.5 block">Prioritas</Label>
                <Select value={form.priority} onValueChange={(v) => handleFieldChange('priority', v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TICKET_PRIORITIES.map((pri) => (
                      <SelectItem key={pri.value} value={pri.value}>
                        {pri.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="md:col-span-2">
                <Label htmlFor="message" className="mb-1.5 block">
                  Detail
                </Label>
                <Textarea
                  id="message"
                  value={form.message}
                  onChange={(e) => handleFieldChange('message', e.target.value)}
                  placeholder="Jelaskan masalahnya: di halaman mana, langkah yang kamu lakukan, dan pesan error yang muncul (jangan tempel password/API key)."
                  required
                  rows={6}
                  maxLength={5000}
                />
                <p className="mt-1 text-xs text-muted-foreground">{form.message.length} / 5000 karakter</p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setForm({ subject: '', category: 'general', priority: 'medium', message: '' })}
                disabled={submitting}
              >
                Bersihkan
              </Button>
              <Button type="submit" disabled={submitting || !form.subject.trim() || !form.message.trim()}>
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Menyimpan…
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Simpan Catatan
                  </>
                )}
              </Button>
            </div>
          </form>

          {recentTickets.length > 0 && (
            <div className="mt-6 border-t border-border pt-4">
              <p className="mb-3 text-sm font-medium">Baru Saja Dicatat</p>
              <div className="space-y-2">
                {recentTickets.map((ticket) => (
                  <div
                    key={ticket.id}
                    className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 shadow-xs"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Badge
                        variant="secondary"
                        className={
                          'shrink-0 ' +
                          (ticket.status === 'open' ? 'bg-warning/15 text-warning' : 'bg-success/15 text-success')
                        }
                      >
                        {ticket.status === 'open' ? 'Terbuka' : ticket.status}
                      </Badge>
                      <span className="min-w-0 truncate text-sm font-medium">{ticket.subject}</span>
                    </div>
                    <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                      {new Date(ticket.created_at).toLocaleString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </motion.div>
    </div>
  );
}
