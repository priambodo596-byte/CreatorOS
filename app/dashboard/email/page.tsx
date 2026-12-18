'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Forward,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  Save,
  Search,
  Send,
  Settings2,
  Workflow,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { DEFAULT_EMAIL_TEMPLATES } from '@/lib/email-templates-default.mjs';
import {
  deleteTemplate,
  downloadAttachment,
  listAutomation,
  listMail,
  listTemplates,
  mailboxStatus,
  markMailRead,
  readMail,
  saveAutomationRule,
  saveMailAccount,
  saveTemplate,
  scheduleAutomationReminder,
  sendMail,
  testAutomationRule,
  type MailAccount,
  type MailMessage,
  type MailSummary,
  type MailAutomationJob,
  type MailAutomationRule,
  type MailTemplate,
  type MailboxStatus,
} from '@/lib/email-mailbox';

type Folder = 'INBOX' | 'Sent';
type Tab = 'masuk' | 'terkirim' | 'tulis' | 'template' | 'otomatisasi' | 'konfigurasi';

function formatWaktu(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB';
}

function formatUkuran(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function alamatSaja(header: string): string {
  const m = header.match(/<([^>]+)>/);
  return (m ? m[1] : header).trim();
}

function terapkanVariabel(teks: string, nama: string): string {
  return teks.replace(/\{\{\s*nama\s*\}\}/gi, nama || 'Bapak/Ibu');
}

export default function KotakEmailPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('masuk');
  const [status, setStatus] = useState<MailboxStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [account, setAccount] = useState('halo@creatoros.biz.id');

  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState<MailMessage | null>(null);
  const [openedFolder, setOpenedFolder] = useState<Folder>('INBOX');
  const [reading, setReading] = useState(false);

  // Tulis email
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [useHtml, setUseHtml] = useState(false);
  const [namaPenerima, setNamaPenerima] = useState('');
  const [usedTemplateName, setUsedTemplateName] = useState('');
  const [inReplyTo, setInReplyTo] = useState<string | undefined>(undefined);
  const [references, setReferences] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  // Template
  const [templates, setTemplates] = useState<MailTemplate[]>([]);
  const [tplId, setTplId] = useState<string | undefined>(undefined);
  const [tplName, setTplName] = useState('');
  const [tplSubject, setTplSubject] = useState('');
  const [tplHtml, setTplHtml] = useState('');
  const [tplText, setTplText] = useState('');
  const [tplSaving, setTplSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Konfigurasi per akun
  const [cfg, setCfg] = useState<Record<string, { displayName: string; replyTo: string; signature: string; password: string }>>({});
  const [cfgSaving, setCfgSaving] = useState<string | null>(null);

  // Otomatisasi
  const [automationRules, setAutomationRules] = useState<MailAutomationRule[]>([]);
  const [automationJobs, setAutomationJobs] = useState<MailAutomationJob[]>([]);
  const [automationLoading, setAutomationLoading] = useState(false);
  const [automationSaving, setAutomationSaving] = useState<string | null>(null);
  const [automationDraft, setAutomationDraft] = useState<Record<string, { templateId: string; sender: string; delayValue: string }>>({});
  const [testRecipient, setTestRecipient] = useState('antoniusprio66@gmail.com');
  const [scheduleDraft, setScheduleDraft] = useState<Record<string, { recipient: string; recipientName: string; eventAt: string; detail: string; link: string; amount: string }>>({});

  const folder: Folder = tab === 'terkirim' ? 'Sent' : 'INBOX';

  const muatStatus = useCallback(async () => {
    try {
      const s = await mailboxStatus();
      setStatus(s);
      setLoadError(null);
      setCfg(Object.fromEntries(s.accounts.map((a) => [a.address, {
        displayName: a.displayName || '',
        replyTo: a.replyTo || '',
        signature: a.signature || '',
        password: '',
      }])));
      if (s.accounts.length && !s.accounts.some((a) => a.address === account)) {
        setAccount(s.accounts[0].address);
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Gagal memuat kotak email.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const muatDaftar = useCallback(async () => {
    setListLoading(true);
    try {
      const r = await listMail({ account, folder, search: search.trim() || undefined, limit: 30 });
      setMessages(r.messages);
      setTotal(r.total);
    } catch (e) {
      toast({
        title: 'Gagal memuat email',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
    } finally {
      setListLoading(false);
    }
  }, [account, folder, search, toast]);

  const muatTemplate = useCallback(async () => {
    try {
      setTemplates((await listTemplates()).templates);
    } catch (e) {
      toast({
        title: 'Gagal memuat template',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
    }
  }, [toast]);

  const muatOtomatisasi = useCallback(async () => {
    setAutomationLoading(true);
    try {
      const r = await listAutomation();
      setAutomationRules(r.rules);
      setAutomationJobs(r.jobs);
      setAutomationDraft(Object.fromEntries(r.rules.map((rule) => [rule.key, {
        templateId: rule.templateId || '',
        sender: rule.sender,
        delayValue: String(
          rule.key === 'offer_followup' || rule.key === 'payment_reminder'
            ? Math.round(rule.delayMinutes / 1440)
            : rule.delayMinutes,
        ),
      }])));
    } catch (e) {
      toast({
        title: 'Gagal memuat otomatisasi',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
    } finally {
      setAutomationLoading(false);
    }
  }, [toast]);

  useEffect(() => { muatStatus(); muatTemplate(); }, [muatStatus, muatTemplate]);
  useEffect(() => {
    if (tab === 'otomatisasi') muatOtomatisasi();
  }, [tab, muatOtomatisasi]);
  useEffect(() => {
    if (tab === 'masuk' || tab === 'terkirim') muatDaftar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, account]);

  // Balasan dari luar (mis. Gmail) harus muncul tanpa muat ulang manual:
  // segarkan daftar tiap 30 detik dan saat tab kembali fokus.
  useEffect(() => {
    if (tab !== 'masuk' && tab !== 'terkirim') return;
    const timer = setInterval(() => { if (!opened) muatDaftar(); }, 30_000);
    const onFocus = () => { if (!opened) muatDaftar(); };
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [tab, opened, muatDaftar]);

  const bukaEmail = async (m: MailSummary) => {
    setReading(true);
    setOpenedFolder(folder);
    try {
      const r = await readMail({ account, folder, uid: m.uid });
      setOpened(r.message);
      setMessages((prev) => prev.map((x) => (x.uid === m.uid ? { ...x, seen: true } : x)));
    } catch (e) {
      toast({
        title: 'Gagal membuka email',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
    } finally {
      setReading(false);
    }
  };

  const tandaiBelumDibaca = async () => {
    if (!opened) return;
    try {
      await markMailRead({ account, folder: openedFolder, uid: opened.uid, seen: false });
      setMessages((prev) => prev.map((x) => (x.uid === opened.uid ? { ...x, seen: false } : x)));
      setOpened(null);
      toast({ title: 'Ditandai belum dibaca' });
    } catch (e) {
      toast({ title: 'Gagal menandai', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    }
  };

  const unduhLampiran = async (index: number, filename: string) => {
    if (!opened) return;
    try {
      const r = await downloadAttachment({ account, folder: openedFolder, uid: opened.uid, index });
      const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: r.contentType || 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = r.filename || filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast({ title: 'Gagal mengunduh lampiran', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    }
  };

  const mulaiBalas = (teruskan: boolean) => {
    if (!opened) return;
    const kutipan = (opened.text || '').split('\n').map((l) => `> ${l}`).join('\n');
    setTo(teruskan ? '' : alamatSaja(opened.from));
    setCc('');
    setSubject(`${teruskan ? 'Fwd' : 'Re'}: ${opened.subject.replace(/^(Re|Fwd):\s*/i, '')}`);
    setBodyText(`\n\n--- Email sebelumnya dari ${opened.from} (${formatWaktu(opened.date)}) ---\n${kutipan}`);
    setBodyHtml('');
    setUseHtml(false);
    setInReplyTo(teruskan ? undefined : opened.messageId || undefined);
    setReferences(teruskan ? undefined : [opened.references, opened.messageId].filter(Boolean).join(' ') || undefined);
    setSendError(null);
    setOpened(null);
    setTab('tulis');
    setTimeout(() => {
      bodyRef.current?.focus();
      bodyRef.current?.setSelectionRange(0, 0);
      bodyRef.current?.scrollIntoView({ block: 'center' });
    }, 50);
  };

  const pakaiTemplate = (t: MailTemplate) => {
    setSubject(terapkanVariabel(t.subject, namaPenerima));
    setBodyText(terapkanVariabel(t.bodyText, namaPenerima));
    setBodyHtml(terapkanVariabel(t.bodyHtml, namaPenerima));
    setUseHtml(Boolean(t.bodyHtml.trim()));
    setUsedTemplateName(t.name);
    setTab('tulis');
    toast({ title: `Template "${t.name}" dipakai`, description: 'Variabel {{nama}} sudah diganti. Periksa sebelum kirim.' });
  };

  const kirim = async () => {
    if (!to.trim() || !subject.trim() || (!bodyText.trim() && !bodyHtml.trim())) {
      setSendError('Lengkapi tujuan, subjek, dan isi email dulu, lalu ketuk Kirim lagi.');
      toast({ title: 'Lengkapi tujuan, subjek, dan isi email dulu', variant: 'destructive' });
      return;
    }
    setSendError(null);
    setSending(true);
    try {
      const r = await sendMail({
        account,
        to: to.trim(),
        cc: cc.trim() || undefined,
        subject: terapkanVariabel(subject, namaPenerima),
        text: terapkanVariabel(bodyText, namaPenerima),
        html: useHtml && bodyHtml.trim() ? terapkanVariabel(bodyHtml, namaPenerima) : undefined,
        inReplyTo,
        references,
        templateName: usedTemplateName || undefined,
        recipientName: namaPenerima.trim() || undefined,
      });
      if (!r.ok) throw new Error(r.message || 'Server email menolak kiriman ini.');
      toast({ title: 'Email terkirim', description: r.message });
      setTo(''); setCc(''); setSubject(''); setBodyText(''); setBodyHtml(''); setUsedTemplateName('');
      setInReplyTo(undefined); setReferences(undefined);
      setTab('terkirim');
    } catch (e) {
      const pesan = e instanceof Error ? e.message : 'Gagal mengirim email.';
      setSendError(pesan);
      toast({ title: 'Gagal mengirim', description: pesan, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  const simpanTemplate = async () => {
    if (!tplName.trim()) {
      toast({ title: 'Nama template wajib diisi', variant: 'destructive' });
      return;
    }
    setTplSaving(true);
    try {
      await saveTemplate({ id: tplId, name: tplName.trim(), subject: tplSubject, bodyHtml: tplHtml, bodyText: tplText });
      toast({ title: 'Template tersimpan' });
      setTplId(undefined); setTplName(''); setTplSubject(''); setTplHtml(''); setTplText('');
      await muatTemplate();
    } catch (e) {
      toast({ title: 'Gagal menyimpan template', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally {
      setTplSaving(false);
    }
  };

  const [tplInstalling, setTplInstalling] = useState(false);

  const pasangTemplateBawaan = async () => {
    const existing = new Set(templates.map((t) => t.name.trim().toLowerCase()));
    const missing = DEFAULT_EMAIL_TEMPLATES.filter(
      (t) => !existing.has(t.name.trim().toLowerCase()),
    );
    if (missing.length === 0) {
      toast({ title: 'Template bawaan sudah terpasang semua' });
      return;
    }
    setTplInstalling(true);
    try {
      for (const t of missing) {
        await saveTemplate({ name: t.name, subject: t.subject, bodyHtml: t.bodyHtml, bodyText: t.bodyText });
      }
      toast({ title: `${missing.length} template bawaan terpasang` });
      await muatTemplate();
    } catch (e) {
      toast({ title: 'Gagal memasang template bawaan', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally {
      setTplInstalling(false);
    }
  };

  const duplikatTemplate = async (t: MailTemplate) => {
    try {
      await saveTemplate({
        name: `${t.name} (salinan)`,
        subject: t.subject,
        bodyHtml: t.bodyHtml,
        bodyText: t.bodyText,
      });
      toast({ title: `Template "${t.name}" diduplikat` });
      await muatTemplate();
    } catch (e) {
      toast({ title: 'Gagal menduplikat template', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    }
  };

  const unggahTemplate = (file: File) => {
    if (!/\.html?$/i.test(file.name)) {
      toast({ title: 'File template harus .html', variant: 'destructive' });
      return;
    }
    if (file.size > 512 * 1024) {
      toast({ title: 'File template terlalu besar (maks 512 KB)', variant: 'destructive' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const html = String(reader.result || '');
      setTplHtml(html);
      if (!tplName.trim()) setTplName(file.name.replace(/\.html?$/i, ''));
      if (!tplText.trim()) {
        setTplText(html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      }
      toast({ title: 'Template HTML dimuat', description: 'Periksa isinya, lalu klik Simpan template.' });
    };
    reader.readAsText(file);
  };

  const simpanKonfigurasi = async (a: MailAccount) => {
    const c = cfg[a.address];
    if (!c) return;
    setCfgSaving(a.address);
    try {
      await saveMailAccount({
        address: a.address,
        displayName: c.displayName.trim(),
        replyTo: c.replyTo.trim(),
        signature: c.signature,
        password: c.password || undefined,
      });
      toast({ title: `Konfigurasi ${a.address} tersimpan` });
      await muatStatus();
    } catch (e) {
      toast({ title: 'Gagal menyimpan konfigurasi', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally {
      setCfgSaving(null);
    }
  };

  const delayMinutesDariDraft = (rule: MailAutomationRule) => {
    const value = Number(automationDraft[rule.key]?.delayValue ?? 0);
    const safe = Number.isFinite(value) && value >= 0 ? value : 0;
    return rule.key === 'offer_followup' || rule.key === 'payment_reminder'
      ? Math.round(safe * 1440)
      : Math.round(safe);
  };

  const simpanAturan = async (rule: MailAutomationRule, enabled: boolean, approve = false) => {
    const draft = automationDraft[rule.key];
    setAutomationSaving(rule.key);
    try {
      await saveAutomationRule({
        key: rule.key,
        templateId: draft?.templateId || rule.templateId,
        sender: draft?.sender || rule.sender,
        delayMinutes: delayMinutesDariDraft(rule),
        enabled,
        approve,
      });
      toast({
        title: enabled ? `Otomatisasi "${rule.name}" aktif` : `Pengaturan "${rule.name}" tersimpan`,
        description: enabled ? 'Aturan berjalan sesuai pemicunya.' : undefined,
      });
      await muatOtomatisasi();
    } catch (e) {
      toast({ title: 'Gagal menyimpan otomatisasi', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally {
      setAutomationSaving(null);
    }
  };

  const tesAturan = async (rule: MailAutomationRule) => {
    if (!testRecipient.trim()) {
      toast({ title: 'Isi alamat email tes dulu', variant: 'destructive' });
      return;
    }
    setAutomationSaving(`tes-${rule.key}`);
    try {
      const r = await testAutomationRule({ key: rule.key, recipient: testRecipient.trim(), recipientName: 'Rio' });
      if (!r.ok) throw new Error(r.message);
      toast({ title: 'Email tes terkirim', description: r.message });
      await muatOtomatisasi();
    } catch (e) {
      toast({ title: 'Email tes gagal', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
      await muatOtomatisasi();
    } finally {
      setAutomationSaving(null);
    }
  };

  const jadwalkanPengingat = async (rule: MailAutomationRule) => {
    const draft = scheduleDraft[rule.key];
    if (!draft?.recipient.trim() || !draft.eventAt) {
      toast({ title: 'Lengkapi penerima dan tanggal/jamnya', variant: 'destructive' });
      return;
    }
    const eventDate = new Date(draft.eventAt);
    const tanggal = eventDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
    const waktu = eventDate.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' }).replace(':', '.');
    const variables: Record<string, string> = rule.key === 'meeting_reminder'
      ? {
          tanggal_meeting: tanggal,
          waktu_meeting: waktu,
          media_meeting: draft.link.trim() ? 'tautan online' : 'sesuai kesepakatan',
          agenda_meeting: draft.detail.trim() || 'Meeting CreatorOS',
          tautan_meeting: draft.link.trim() || 'https://creatoros.biz.id/dashboard/email',
        }
      : {
          nomor_invoice: draft.detail.trim() || 'INV-CreatorOS',
          layanan: 'CreatorOS',
          periode: tanggal,
          total_tagihan: draft.amount.trim() || '-',
          jatuh_tempo: tanggal,
          tautan_invoice: draft.link.trim() || 'https://creatoros.biz.id/dashboard/email',
        };
    setAutomationSaving(`jadwal-${rule.key}`);
    try {
      const r = await scheduleAutomationReminder({
        key: rule.key as 'meeting_reminder' | 'payment_reminder',
        recipient: draft.recipient.trim(),
        recipientName: draft.recipientName.trim() || undefined,
        eventAt: eventDate.toISOString(),
        variables,
      });
      if (!r.ok) throw new Error(r.message);
      toast({ title: 'Pengingat terantre', description: r.message });
      await muatOtomatisasi();
    } catch (e) {
      toast({ title: 'Gagal menjadwalkan pengingat', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    } finally {
      setAutomationSaving(null);
    }
  };

  const tabButton = (key: Tab, label: string, Icon: typeof Inbox) => (
    <Button
      key={key}
      variant={tab === key ? 'default' : 'outline'}
      size="sm"
      className="min-h-11 shrink-0"
      onClick={() => { setTab(key); setOpened(null); }}
    >
      <Icon className="mr-1.5 h-4 w-4" /> {label}
    </Button>
  );

  const statusKoneksi = (label: string, s?: { ok: boolean; message: string; host: string; port: number }) => (
    <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3">
      {s?.ok
        ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />}
      <div className="min-w-0 text-sm">
        <p className="font-medium">{label} {s ? `${s.host}:${s.port}` : ''}</p>
        <p className="break-words text-xs text-muted-foreground">{s?.message || 'Belum dicek.'}</p>
      </div>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-4 md:p-6 lg:p-8">
      <div>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight md:text-3xl">
          <Mail className="h-6 w-6 shrink-0 text-primary" /> Kotak Email
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Baca, balas, dan kirim email halo@ / admin@creatoros.biz.id langsung dari CreatorOS.
          Pengaturan DNS dan SMTP ada di <a className="underline" href="/dashboard/settings/email">Pengaturan &gt; Email</a>.
        </p>
      </div>

      {loadError && (
        <Card className="p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0">
              <p className="text-sm font-medium">Kotak email tidak bisa dibuka</p>
              <p className="mt-1 break-words text-sm text-muted-foreground">{loadError}</p>
              <Button variant="outline" size="sm" className="mt-3 min-h-11" onClick={muatStatus}>Coba lagi</Button>
            </div>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={account}
          onChange={(e) => { setAccount(e.target.value); setOpened(null); }}
          className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-transparent px-3 text-sm sm:flex-none"
          aria-label="Pilih akun email"
        >
          {(status?.accounts.length ? status.accounts : [{ address: 'halo@creatoros.biz.id' }, { address: 'admin@creatoros.biz.id' }] as MailAccount[])
            .map((a) => <option key={a.address} value={a.address}>{a.address}</option>)}
        </select>
        {tabButton('masuk', 'Kotak Masuk', Inbox)}
        {tabButton('terkirim', 'Terkirim', Send)}
        {tabButton('tulis', 'Tulis Email', PenSquare)}
        {tabButton('template', 'Template', Save)}
        {tabButton('otomatisasi', 'Otomatisasi', Workflow)}
        {tabButton('konfigurasi', 'Konfigurasi', Settings2)}
      </div>

      {(tab === 'masuk' || tab === 'terkirim') && !opened && (
        <Card className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') muatDaftar(); }}
                placeholder="Cari pengirim, subjek, atau isi…"
                className="h-11 pl-9"
              />
            </div>
            <Button variant="outline" size="sm" className="min-h-11" onClick={muatDaftar} disabled={listLoading}>
              {listLoading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
              Muat ulang
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {tab === 'masuk' ? 'Kotak masuk' : 'Email terkirim'} {account} — {total} email, menampilkan {messages.length} terbaru.
          </p>
          <div className="mt-3 space-y-2">
            {listLoading && messages.length === 0 ? (
              <div className="flex items-center gap-3 py-6">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Memuat email…</span>
              </div>
            ) : messages.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {search ? 'Tidak ada email yang cocok dengan pencarian.' : 'Belum ada email di folder ini.'}
              </p>
            ) : messages.map((m) => (
              <button
                key={m.uid}
                onClick={() => bukaEmail(m)}
                className="block w-full rounded-xl border border-border bg-muted/40 p-3 text-left hover:bg-muted"
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className={`break-words text-sm ${m.seen ? '' : 'font-semibold'}`}>
                      {tab === 'masuk' ? m.from : `Ke: ${m.to}`}
                    </p>
                    <p className={`break-words text-sm ${m.seen ? 'text-muted-foreground' : 'font-medium'}`}>
                      {m.subject || '(tanpa subjek)'}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-xs text-muted-foreground">{formatWaktu(m.date)}</span>
                    <span className="flex gap-1">
                      {m.hasAttachments && <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />}
                      {!m.seen && <Badge variant="secondary" className="bg-primary/10 text-primary">baru</Badge>}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {reading && (
            <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Membuka email…
            </div>
          )}
        </Card>
      )}

      {opened && (
        <Card className="p-4 sm:p-5">
          <Button variant="outline" size="sm" className="min-h-11" onClick={() => setOpened(null)}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Kembali ke daftar
          </Button>
          <h2 className="mt-3 break-words font-display text-lg font-semibold">{opened.subject || '(tanpa subjek)'}</h2>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Dari</dt><dd className="min-w-0 break-words">{opened.from}</dd></div>
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Ke</dt><dd className="min-w-0 break-words">{opened.to}</dd></div>
            {opened.cc && <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">CC</dt><dd className="min-w-0 break-words">{opened.cc}</dd></div>}
            <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Waktu</dt><dd>{formatWaktu(opened.date)}</dd></div>
          </dl>
          <div className="mt-4 rounded-xl border border-border bg-background p-3">
            {opened.html ? (
              <iframe
                title="Isi email"
                sandbox=""
                srcDoc={opened.html}
                className="h-[420px] w-full rounded-lg border-0 bg-white"
              />
            ) : (
              <pre className="whitespace-pre-wrap break-words font-sans text-sm">{opened.text || '(isi email kosong)'}</pre>
            )}
          </div>
          {opened.attachments.length > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-sm font-medium">Lampiran</p>
              {opened.attachments.map((a) => (
                <div key={a.index} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 p-3">
                  <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 break-all text-sm">{a.filename} <span className="text-xs text-muted-foreground">({formatUkuran(a.size)})</span></span>
                  <Button variant="outline" size="sm" className="min-h-11" onClick={() => unduhLampiran(a.index, a.filename)}>
                    <Download className="mr-1.5 h-4 w-4" /> Unduh
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" className="min-h-11" onClick={() => mulaiBalas(false)}>
              <Reply className="mr-1.5 h-4 w-4" /> Balas
            </Button>
            <Button variant="outline" size="sm" className="min-h-11" onClick={() => mulaiBalas(true)}>
              <Forward className="mr-1.5 h-4 w-4" /> Teruskan
            </Button>
            <Button variant="outline" size="sm" className="min-h-11" onClick={tandaiBelumDibaca}>
              <MailOpen className="mr-1.5 h-4 w-4" /> Tandai belum dibaca
            </Button>
          </div>
        </Card>
      )}

      {tab === 'tulis' && (
        <Card className="p-4 sm:p-5">
          <h2 className="font-display text-base font-semibold">Tulis email</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Dikirim dari {account}. Variabel {'{{nama}}'} diganti nama penerima di bawah.
            Tanda tangan akun ditambahkan otomatis.
          </p>
          {templates.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {templates.map((t) => (
                <Button key={t.id} variant="outline" size="sm" className="min-h-11" onClick={() => pakaiTemplate(t)}>
                  Pakai template: {t.name}
                </Button>
              ))}
            </div>
          )}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm text-muted-foreground">Ke</label>
              <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="tujuan@contoh.com" type="email" autoCapitalize="none" className="h-11" />
            </div>
            <div>
              <label className="mb-1.5 block text-sm text-muted-foreground">CC (opsional)</label>
              <Input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="cc@contoh.com" type="email" autoCapitalize="none" className="h-11" />
            </div>
            <div>
              <label className="mb-1.5 block text-sm text-muted-foreground">Nama penerima untuk {'{{nama}}'}</label>
              <Input value={namaPenerima} onChange={(e) => setNamaPenerima(e.target.value)} placeholder="mis. Pak Budi" className="h-11" />
            </div>
            <div>
              <label className="mb-1.5 block text-sm text-muted-foreground">Subjek</label>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subjek email" className="h-11" />
            </div>
          </div>
          <div className="mt-4">
            <label className="mb-1.5 block text-sm text-muted-foreground">Isi email (teks)</label>
            <Textarea ref={bodyRef} value={bodyText} onChange={(e) => setBodyText(e.target.value)} rows={9} placeholder={'Tulis balasanmu di sini…\n\nHalo {{nama}}, …'} />
          </div>
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={useHtml} onChange={(e) => setUseHtml(e.target.checked)} className="h-4 w-4" />
            Sertakan versi HTML (dari template)
          </label>
          {useHtml && (
            <div className="mt-2">
              <label className="mb-1.5 block text-sm text-muted-foreground">Isi HTML</label>
              <Textarea value={bodyHtml} onChange={(e) => setBodyHtml(e.target.value)} rows={7} className="font-mono text-xs" />
            </div>
          )}
          {sendError && (
            <p role="alert" className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {sendError}
            </p>
          )}
          <div className="sticky bottom-3 z-10 mt-5 flex justify-end rounded-xl border border-border bg-background/95 p-2 shadow-sm backdrop-blur">
            <Button className="min-h-11 w-full sm:w-auto" onClick={kirim} disabled={sending}>
              {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              {sending ? 'Mengirim…' : `Kirim dari ${account}`}
            </Button>
          </div>
        </Card>
      )}

      {tab === 'template' && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <h2 className="font-display text-base font-semibold">{tplId ? 'Edit template' : 'Template baru'}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Tulis sendiri, unggah file .html, atau pasang 20 template profesional bawaan CreatorOS
              (berlogo dan bertanda tangan). Variabel {'{{nama}}'} diganti otomatis dari nama penerima;
              variabel lain seperti {'{{brand}}'}, {'{{tautan}}'}, dan {'{{tanggal}}'} isi/ubah dulu
              di formulir Tulis sebelum mengirim.
            </p>
            <div className="mt-3">
              <Button variant="outline" className="min-h-11 w-full sm:w-auto" onClick={pasangTemplateBawaan} disabled={tplInstalling}>
                {tplInstalling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Pasang 20 template bawaan
              </Button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Nama template</label>
                <Input value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="mis. Penawaran kerja sama" className="h-11" />
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Subjek bawaan</label>
                <Input value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} placeholder="Halo {{nama}}, …" className="h-11" />
              </div>
            </div>
            <div className="mt-4">
              <label className="mb-1.5 block text-sm text-muted-foreground">Isi teks</label>
              <Textarea value={tplText} onChange={(e) => setTplText(e.target.value)} rows={6} placeholder={'Halo {{nama}},\n\n…'} />
            </div>
            <div className="mt-4">
              <label className="mb-1.5 block text-sm text-muted-foreground">Isi HTML (opsional)</label>
              <Textarea value={tplHtml} onChange={(e) => setTplHtml(e.target.value)} rows={6} className="font-mono text-xs" placeholder="<html>…</html>" />
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".html,.htm,text/html"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) unggahTemplate(f); e.target.value = ''; }}
            />
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" className="min-h-11" onClick={() => fileRef.current?.click()}>
                <Upload className="mr-2 h-4 w-4" /> Unggah file template HTML
              </Button>
              {tplId && (
                <Button variant="outline" className="min-h-11" onClick={() => { setTplId(undefined); setTplName(''); setTplSubject(''); setTplHtml(''); setTplText(''); }}>
                  Batal edit
                </Button>
              )}
              <Button className="min-h-11" onClick={simpanTemplate} disabled={tplSaving}>
                {tplSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Simpan template
              </Button>
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <h2 className="font-display text-base font-semibold">Template tersimpan ({templates.length})</h2>
            <div className="mt-3 space-y-2">
              {templates.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">Belum ada template. Buat atau unggah di atas.</p>
              ) : templates.map((t) => (
                <div key={t.id} className="rounded-xl border border-border bg-muted/40 p-3">
                  <p className="break-words text-sm font-medium">{t.name}</p>
                  <p className="break-words text-xs text-muted-foreground">{t.subject || '(tanpa subjek bawaan)'}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" className="min-h-11" onClick={() => pakaiTemplate(t)}>Pakai</Button>
                    <Button
                      variant="outline" size="sm" className="min-h-11"
                      onClick={() => { setTplId(t.id); setTplName(t.name); setTplSubject(t.subject); setTplHtml(t.bodyHtml); setTplText(t.bodyText); }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="outline" size="sm" className="min-h-11"
                      onClick={() => duplikatTemplate(t)}
                    >
                      Duplikat
                    </Button>
                    <Button
                      variant="outline" size="sm" className="min-h-11"
                      onClick={async () => {
                        try {
                          await deleteTemplate(t.id);
                          toast({ title: 'Template dihapus' });
                          await muatTemplate();
                        } catch (e) {
                          toast({ title: 'Gagal menghapus', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
                        }
                      }}
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" /> Hapus
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'otomatisasi' && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <h2 className="font-display text-base font-semibold">Otomatisasi email</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Aturan memakai template yang sama dengan tab Template. Tidak ada aturan yang aktif
              sebelum kamu menekan <strong>Setujui &amp; aktifkan</strong>. Antrean diperiksa
              berkala oleh sistem CreatorOS dan riwayatnya tampil di bawah.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Alamat email untuk tes aturan</label>
                <Input value={testRecipient} onChange={(e) => setTestRecipient(e.target.value)} type="email" autoCapitalize="none" className="h-11" />
              </div>
              <Button variant="outline" className="min-h-11" onClick={muatOtomatisasi} disabled={automationLoading}>
                {automationLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                Muat ulang
              </Button>
            </div>
          </Card>

          {automationLoading && automationRules.length === 0 ? (
            <Card className="p-5">
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Memuat aturan otomatisasi…</span>
              </div>
            </Card>
          ) : automationRules.map((rule) => {
            const draft = automationDraft[rule.key] || { templateId: rule.templateId || '', sender: rule.sender, delayValue: '0' };
            const schedule = scheduleDraft[rule.key] || { recipient: '', recipientName: '', eventAt: '', detail: '', link: '', amount: '' };
            const delayLabel = rule.key === 'welcome'
              ? 'Jeda setelah daftar (menit)'
              : rule.key === 'meeting_reminder'
                ? 'Kirim sebelum meeting (menit)'
                : rule.key === 'offer_followup'
                  ? 'Follow-up setelah penawaran terkirim (hari)'
                  : rule.key === 'payment_reminder'
                    ? 'Kirim sebelum jatuh tempo (hari)'
                    : 'Jeda (menit)';
            const setDraft = (patch: Partial<typeof draft>) =>
              setAutomationDraft((prev) => ({ ...prev, [rule.key]: { ...draft, ...patch } }));
            const setSchedule = (patch: Partial<typeof schedule>) =>
              setScheduleDraft((prev) => ({ ...prev, [rule.key]: { ...schedule, ...patch } }));
            // Verifikasi email & reset kata sandi dikirim sistem Auth yang
            // sudah tersinkron ke mail CreatorOS, bukan antrean Kotak Email,
            // jadi tidak ada saklar/template/jeda yang perlu diatur di sini.
            const isAuthRule = rule.key === 'verification' || rule.key === 'password_reset';
            return (
              <Card key={rule.key} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-display text-base font-semibold">{rule.name}</h3>
                    <p className="mt-1 break-words text-sm text-muted-foreground">{rule.description}</p>
                  </div>
                  {isAuthRule && rule.available ? (
                    <Badge variant="secondary" className="bg-success/15 text-success">aktif · tersinkron Auth</Badge>
                  ) : !rule.available ? (
                    <Badge variant="secondary" className="bg-warning/10 text-warning">belum aktif</Badge>
                  ) : rule.enabled ? (
                    <Badge variant="secondary" className="bg-success/15 text-success">aktif</Badge>
                  ) : (
                    <Badge variant="secondary">nonaktif</Badge>
                  )}
                </div>

                {!rule.available && rule.unavailableReason && (
                  <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
                    {rule.unavailableReason}
                  </p>
                )}

                {isAuthRule && rule.available && (
                  <p className="mt-3 rounded-xl border border-success/40 bg-success/10 p-3 text-sm">
                    Sudah tersinkron ke mail CreatorOS dari sisi sistem, kamu tidak perlu membuka
                    Supabase. Template: {rule.templateName} berlogo · Pengirim: {rule.sender}
                  </p>
                )}

                {!isAuthRule && (
                <>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-sm text-muted-foreground">Template</label>
                    <select
                      value={draft.templateId}
                      onChange={(e) => setDraft({ templateId: e.target.value })}
                      className="h-11 w-full rounded-lg border border-border bg-transparent px-3 text-sm"
                      aria-label={`Template ${rule.name}`}
                    >
                      <option value="">{rule.templateName} (bawaan)</option>
                      {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm text-muted-foreground">Pengirim</label>
                    <select
                      value={draft.sender}
                      onChange={(e) => setDraft({ sender: e.target.value })}
                      className="h-11 w-full rounded-lg border border-border bg-transparent px-3 text-sm"
                      aria-label={`Pengirim ${rule.name}`}
                    >
                      <option value="halo@creatoros.biz.id">halo@creatoros.biz.id</option>
                      <option value="admin@creatoros.biz.id">admin@creatoros.biz.id</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm text-muted-foreground">{delayLabel}</label>
                    <Input
                      value={draft.delayValue}
                      onChange={(e) => setDraft({ delayValue: e.target.value })}
                      type="number"
                      min="0"
                      className="h-11"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {rule.available && !rule.enabled && (
                    <Button className="min-h-11" onClick={() => simpanAturan(rule, true, true)} disabled={automationSaving === rule.key}>
                      {automationSaving === rule.key ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                      Setujui &amp; aktifkan
                    </Button>
                  )}
                  {rule.available && rule.enabled && (
                    <Button variant="outline" className="min-h-11" onClick={() => simpanAturan(rule, false)} disabled={automationSaving === rule.key}>
                      Matikan aturan
                    </Button>
                  )}
                  <Button variant="outline" className="min-h-11" onClick={() => simpanAturan(rule, rule.enabled)} disabled={automationSaving === rule.key}>
                    <Save className="mr-2 h-4 w-4" /> Simpan pengaturan
                  </Button>
                  {rule.available && (
                    <Button variant="outline" className="min-h-11" onClick={() => tesAturan(rule)} disabled={automationSaving === `tes-${rule.key}`}>
                      {automationSaving === `tes-${rule.key}` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                      Tes kirim
                    </Button>
                  )}
                </div>
                </>
                )}

                {(rule.key === 'meeting_reminder' || rule.key === 'payment_reminder') && (
                  <div className="mt-5 rounded-xl border border-border bg-muted/40 p-3 sm:p-4">
                    <p className="text-sm font-medium">
                      {rule.key === 'meeting_reminder' ? 'Catat jadwal meeting' : 'Catat invoice belum lunas'}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {rule.enabled
                        ? 'Pengingat akan terantre otomatis sesuai jeda di atas.'
                        : 'Aktifkan aturan dulu, lalu catat jadwalnya di sini.'}
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input value={schedule.recipient} onChange={(e) => setSchedule({ recipient: e.target.value })} placeholder="Email penerima" type="email" autoCapitalize="none" className="h-11" />
                      <Input value={schedule.recipientName} onChange={(e) => setSchedule({ recipientName: e.target.value })} placeholder="Nama penerima" className="h-11" />
                      <Input value={schedule.eventAt} onChange={(e) => setSchedule({ eventAt: e.target.value })} type="datetime-local" className="h-11" aria-label={rule.key === 'meeting_reminder' ? 'Tanggal dan jam meeting' : 'Tanggal jatuh tempo'} />
                      <Input
                        value={schedule.detail}
                        onChange={(e) => setSchedule({ detail: e.target.value })}
                        placeholder={rule.key === 'meeting_reminder' ? 'Agenda meeting' : 'Nomor invoice'}
                        className="h-11"
                      />
                      {rule.key === 'payment_reminder' && (
                        <Input value={schedule.amount} onChange={(e) => setSchedule({ amount: e.target.value })} placeholder="Total tagihan, mis. Rp500.000" className="h-11" />
                      )}
                      <Input
                        value={schedule.link}
                        onChange={(e) => setSchedule({ link: e.target.value })}
                        placeholder={rule.key === 'meeting_reminder' ? 'Tautan meeting (opsional)' : 'Tautan invoice (opsional)'}
                        className="h-11"
                      />
                    </div>
                    <Button
                      className="mt-3 min-h-11 w-full sm:w-auto"
                      onClick={() => jadwalkanPengingat(rule)}
                      disabled={!rule.enabled || automationSaving === `jadwal-${rule.key}`}
                    >
                      {automationSaving === `jadwal-${rule.key}` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Workflow className="mr-2 h-4 w-4" />}
                      Jadwalkan pengingat
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}

          <Card className="p-4 sm:p-5">
            <h3 className="font-display text-base font-semibold">Riwayat email otomatis</h3>
            <div className="mt-3 space-y-2">
              {automationJobs.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">Belum ada email otomatis yang terantre atau terkirim.</p>
              ) : automationJobs.map((job) => {
                const rule = automationRules.find((r) => r.key === job.ruleKey);
                return (
                  <div key={job.id} className="rounded-xl border border-border bg-muted/40 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 flex-1 break-words text-sm font-medium">
                        {rule?.name || job.ruleKey} → {job.recipient}
                      </p>
                      <Badge variant="secondary" className={job.status === 'sent' ? 'bg-success/15 text-success' : job.status === 'failed' ? 'bg-destructive/10 text-destructive' : ''}>
                        {job.status === 'sent' ? 'terkirim' : job.status === 'failed' ? 'gagal' : job.status === 'skipped' ? 'dilewati' : job.status === 'sending' ? 'mengirim' : 'menunggu'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Jadwal {formatWaktu(job.scheduledFor)}
                      {job.sentAt ? ` · terkirim ${formatWaktu(job.sentAt)}` : ''}
                      {job.sourceType === 'test' ? ' · tes' : ''}
                    </p>
                    {job.lastError && <p className="mt-1 break-words text-xs text-destructive">{job.lastError}</p>}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {tab === 'konfigurasi' && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <h2 className="font-display text-base font-semibold">Status koneksi</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {statusKoneksi('IMAP (terima)', status?.imap)}
              {statusKoneksi('SMTP (kirim)', status?.smtp)}
            </div>
            <Button variant="outline" size="sm" className="mt-3 min-h-11" onClick={muatStatus}>
              <RefreshCw className="mr-1.5 h-4 w-4" /> Cek lagi
            </Button>
            <p className="mt-3 text-xs text-muted-foreground">
              Catatan DNS (MX/SPF/DKIM/DMARC) dan formulir SMTP ada di{' '}
              <a className="underline" href="/dashboard/settings/email">Pengaturan &gt; Email</a>.
              Kata sandi akun mail tersimpan terenkripsi di server dan tidak pernah ditampilkan di sini.
            </p>
          </Card>

          {(status?.accounts || []).map((a) => (
            <Card key={a.address} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 flex-1 break-all font-display text-base font-semibold">{a.address}</h2>
                {a.passwordSaved
                  ? <Badge variant="secondary" className="bg-success/15 text-success">kata sandi tersimpan</Badge>
                  : <Badge variant="secondary" className="bg-warning/10 text-warning">kata sandi belum tersimpan</Badge>}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm text-muted-foreground">Nama pengirim</label>
                  <Input
                    value={cfg[a.address]?.displayName || ''}
                    onChange={(e) => setCfg((p) => ({ ...p, [a.address]: { ...p[a.address], displayName: e.target.value } }))}
                    placeholder="CreatorOS"
                    className="h-11"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm text-muted-foreground">Alamat balasan (Reply-To)</label>
                  <Input
                    value={cfg[a.address]?.replyTo || ''}
                    onChange={(e) => setCfg((p) => ({ ...p, [a.address]: { ...p[a.address], replyTo: e.target.value } }))}
                    placeholder={a.address}
                    type="email" autoCapitalize="none" className="h-11"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-sm text-muted-foreground">Tanda tangan</label>
                  <Textarea
                    value={cfg[a.address]?.signature || ''}
                    onChange={(e) => setCfg((p) => ({ ...p, [a.address]: { ...p[a.address], signature: e.target.value } }))}
                    rows={3}
                    placeholder={'Salam,\nRio — CreatorOS\nhttps://creatoros.biz.id'}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-sm text-muted-foreground">Kata sandi akun mail (kosongkan bila tidak diganti)</label>
                  <Input
                    value={cfg[a.address]?.password || ''}
                    onChange={(e) => setCfg((p) => ({ ...p, [a.address]: { ...p[a.address], password: e.target.value } }))}
                    type="password" autoComplete="new-password" className="h-11"
                    placeholder={a.passwordSaved ? 'Sudah tersimpan terenkripsi' : 'Isi kata sandi akun ini'}
                  />
                </div>
              </div>
              <div className="mt-4 flex justify-end">
                <Button className="min-h-11 w-full sm:w-auto" onClick={() => simpanKonfigurasi(a)} disabled={cfgSaving === a.address}>
                  {cfgSaving === a.address ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  Simpan konfigurasi
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
