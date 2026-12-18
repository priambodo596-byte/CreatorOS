'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Save,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  emailSettingsStatus,
  saveEmailSettings,
  sendEmailTest,
  type EmailSettings,
} from '@/lib/email-settings';

const ADDRESSES = [
  { address: 'halo@creatoros.biz.id', note: 'Alamat utama untuk kirim/terima email CreatorOS.' },
  { address: 'admin@creatoros.biz.id', note: 'Alamat admin, misalnya laporan DMARC dan urusan teknis.' },
];

interface DnsRecord {
  title: string;
  type: string;
  host: string;
  value: string;
  note: string;
  copyText: string;
}

const DNS_RECORDS: DnsRecord[] = [
  {
    title: 'A — alamat mail server',
    type: 'A',
    host: 'mail',
    value: '191.222.39.22',
    note: 'Menunjuk mail.creatoros.biz.id ke IP VPS. Tanpa ini MX tidak bisa dijangkau.',
    copyText: 'mail A 191.222.39.22',
  },
  {
    title: 'MX — server penerima email',
    type: 'MX',
    host: '@',
    value: 'mail.creatoros.biz.id (prioritas 10)',
    note: 'Email ke @creatoros.biz.id diarahkan ke mail server di VPS.',
    copyText: '@ MX 10 mail.creatoros.biz.id',
  },
  {
    title: 'SPF — server yang boleh mengirim',
    type: 'TXT',
    host: '@',
    value: 'v=spf1 mx -all',
    note: 'Hanya server MX yang boleh mengirim atas nama creatoros.biz.id.',
    copyText: '@ TXT v=spf1 mx -all',
  },
  {
    title: 'DKIM — tanda tangan email (selector mail)',
    type: 'TXT',
    host: 'mail._domainkey',
    value: 'v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAp+ev5zpQCz9Q6fg9kkqyEws8oAFFZOjWT4JCpZAbyYYoCyLp1zbEe8+qBf4xLMQO3XRrMdymiqruaGMuDL5klbSa6vlUJ5HSyVuloAJodqGhgZCBR/wO2ZJLhXZrVe/lw1yFHO6K5FVQfHEeX93VEb0j2kfU22YS2whJ78hW+fyLH+46C+0MJGbIeL/83Vw1+mRJYlqkin3F/dJO06xopXqxJy5o1Yol+Cj5wmMWfn+0/f4/Etau+pOgjdTpZoicl2/qnjV4B9KoMjpHZPeeEbh1grl5p1FeR8gFLV9B+zcsSq3Y2bTJnX3Vi1ZbfbX3lG0Fe3ecHRJhtGe576ox7wIDAQAB',
    note: 'Kunci publik DKIM asli dari mail server (selector mail). Pasang persis seperti ini sebagai TXT mail._domainkey.',
    copyText: 'mail._domainkey TXT v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAp+ev5zpQCz9Q6fg9kkqyEws8oAFFZOjWT4JCpZAbyYYoCyLp1zbEe8+qBf4xLMQO3XRrMdymiqruaGMuDL5klbSa6vlUJ5HSyVuloAJodqGhgZCBR/wO2ZJLhXZrVe/lw1yFHO6K5FVQfHEeX93VEb0j2kfU22YS2whJ78hW+fyLH+46C+0MJGbIeL/83Vw1+mRJYlqkin3F/dJO06xopXqxJy5o1Yol+Cj5wmMWfn+0/f4/Etau+pOgjdTpZoicl2/qnjV4B9KoMjpHZPeeEbh1grl5p1FeR8gFLV9B+zcsSq3Y2bTJnX3Vi1ZbfbX3lG0Fe3ecHRJhtGe576ox7wIDAQAB',
  },
  {
    title: 'DMARC — kebijakan anti-pemalsuan',
    type: 'TXT',
    host: '_dmarc',
    value: 'v=DMARC1; p=none; rua=mailto:admin@creatoros.biz.id; adkim=s; aspf=s',
    note: 'Mulai p=none untuk memantau laporan ke admin@. Setelah SPF+DKIM terbukti lolos, naikkan ke quarantine lalu reject.',
    copyText: '_dmarc TXT v=DMARC1; p=none; rua=mailto:admin@creatoros.biz.id; adkim=s; aspf=s',
  },
];

function formatWaktu(iso: string): string {
  return new Date(iso).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB';
}

export default function EmailSettingsPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<EmailSettings | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [host, setHost] = useState('mail.creatoros.biz.id');
  const [port, setPort] = useState('587');
  const [security, setSecurity] = useState<'starttls' | 'tls'>('starttls');
  const [username, setUsername] = useState('halo@creatoros.biz.id');
  const [password, setPassword] = useState('');
  const [fromName, setFromName] = useState('CreatorOS');
  const [fromAddress, setFromAddress] = useState('halo@creatoros.biz.id');
  const [testRecipient, setTestRecipient] = useState('antoniusprio66@gmail.com');

  const applySettings = useCallback((s: EmailSettings) => {
    setSettings(s);
    setHost(s.host);
    setPort(String(s.port));
    setSecurity(s.security);
    setUsername(s.username);
    setFromName(s.fromName);
    setFromAddress(s.fromAddress);
    setTestRecipient(s.testRecipient || 'antoniusprio66@gmail.com');
    setPassword('');
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      applySettings(await emailSettingsStatus());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Gagal memuat pengaturan email.');
    }
    setLoading(false);
  }, [applySettings]);

  useEffect(() => {
    load();
  }, [load]);

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast({ title: 'Gagal menyalin', description: 'Salin manual teksnya ya.', variant: 'destructive' });
    }
  };

  const formInput = () => ({
    host: host.trim(),
    port: Number(port),
    security,
    username: username.trim(),
    password,
    fromName: fromName.trim(),
    // Pengirim dikunci sama dengan pengguna SMTP.
    fromAddress: username.trim().toLowerCase(),
    testRecipient: testRecipient.trim(),
  });

  const handleSave = async (): Promise<EmailSettings | null> => {
    setSaving(true);
    try {
      const saved = await saveEmailSettings(formInput());
      applySettings(saved);
      toast({ title: 'Pengaturan email tersimpan' });
      return saved;
    } catch (e) {
      toast({
        title: 'Gagal menyimpan',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!testRecipient.trim()) {
      toast({ title: 'Isi email tujuan tes dulu', variant: 'destructive' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      // Simpan formulir dulu supaya tes memakai konfigurasi yang terlihat,
      // termasuk kata sandi yang baru diketik.
      const saved = await saveEmailSettings(formInput());
      applySettings(saved);
      if (!saved.passwordSaved) {
        setTestResult({
          ok: false,
          message: 'Kata sandi SMTP belum tersimpan. Isi kata sandi akun halo@creatoros.biz.id, lalu tes lagi.',
        });
        return;
      }
      const result = await sendEmailTest(testRecipient.trim());
      applySettings(result.settings);
      setTestResult({ ok: result.ok, message: result.message });
      toast({
        title: result.ok ? 'Email tes terkirim' : 'Email tes gagal',
        description: result.message,
        variant: result.ok ? undefined : 'destructive',
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Tes kirim gagal.';
      setTestResult({ ok: false, message });
      toast({ title: 'Email tes gagal', description: message, variant: 'destructive' });
    } finally {
      setTesting(false);
    }
  };

  const statusBadge = !settings
    ? null
    : !settings.configured
      ? <Badge variant="secondary" className="bg-warning/10 text-warning">Belum lengkap — kata sandi belum tersimpan</Badge>
      : settings.lastTest?.status === 'sukses'
        ? <Badge variant="secondary" className="bg-success/15 text-success">Siap — tes terakhir sukses</Badge>
        : settings.lastTest?.status === 'gagal'
          ? <Badge variant="secondary" className="bg-destructive/10 text-destructive">Terkonfigurasi — tes terakhir gagal</Badge>
          : <Badge variant="secondary" className="bg-success/15 text-success">Siap dites</Badge>;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 md:p-6 lg:p-8">
      <div>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight md:text-3xl">
          <Mail className="h-6 w-6 shrink-0 text-primary" /> Email
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Alamat email CreatorOS, catatan DNS, dan konfigurasi SMTP untuk mengirim email
          dari creatoros.biz.id. Baca, balas, dan tulis email di{' '}
          <a className="underline" href="/dashboard/email">Kotak Email</a>.
        </p>
      </div>

      {loading ? (
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Memuat pengaturan email…</span>
          </div>
        </Card>
      ) : loadError ? (
        <Card className="p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0">
              <p className="text-sm font-medium">Pengaturan email tidak bisa dibuka</p>
              <p className="mt-1 break-words text-sm text-muted-foreground">{loadError}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={load}>
                Coba lagi
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <>
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">Alamat email</h2>
              {statusBadge}
            </div>
            <div className="mt-3 space-y-2">
              {ADDRESSES.map((item) => (
                <div
                  key={item.address}
                  className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-all text-sm font-medium">{item.address}</p>
                    <p className="text-xs text-muted-foreground">{item.note}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copy(item.address, item.address)}
                  >
                    {copied === item.address
                      ? <Check className="mr-1.5 h-4 w-4 text-success" />
                      : <Copy className="mr-1.5 h-4 w-4" />}
                    Salin
                  </Button>
                </div>
              ))}
            </div>
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              Kata sandi SMTP disimpan terenkripsi di server dan tidak pernah ditampilkan
              kembali di halaman ini — yang terlihat hanya status tersimpan atau belum.
            </p>
          </Card>

          <Card className="p-4 sm:p-5">
            <h2 className="font-display text-base font-semibold">Konfigurasi SMTP</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Isi kata sandi akun email dari mail server, klik Simpan, lalu Tes kirim email
              ke alamatmu sendiri (misalnya Gmail) untuk membuktikan.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Host SMTP</label>
                <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="mail.creatoros.biz.id" autoCapitalize="none" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm text-muted-foreground">Port</label>
                  <Input value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" placeholder="587" />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm text-muted-foreground">Keamanan</label>
                  <select
                    value={security}
                    onChange={(e) => {
                      const next = e.target.value as 'starttls' | 'tls';
                      setSecurity(next);
                      if (next === 'tls' && port === '587') setPort('465');
                      if (next === 'starttls' && port === '465') setPort('587');
                    }}
                    className="h-10 w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm"
                  >
                    <option value="starttls">STARTTLS</option>
                    <option value="tls">TLS langsung</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Pengguna SMTP</label>
                <Input value={username} onChange={(e) => { setUsername(e.target.value); setFromAddress(e.target.value); }} placeholder="halo@creatoros.biz.id" type="email" autoCapitalize="none" />
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">
                  Kata sandi SMTP{' '}
                  {settings?.passwordSaved && (
                    <Badge variant="secondary" className="ml-1 bg-success/15 text-success">sudah tersimpan</Badge>
                  )}
                </label>
                <div className="flex gap-2">
                  <Input
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    type={showPassword ? 'text' : 'password'}
                    placeholder={settings?.passwordSaved ? 'Kosongkan bila tidak diganti' : 'Kata sandi akun email'}
                    autoComplete="new-password"
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Nama pengirim</label>
                <Input value={fromName} onChange={(e) => setFromName(e.target.value)} placeholder="CreatorOS" />
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Alamat pengirim</label>
                <Input value={username} disabled placeholder="halo@creatoros.biz.id" type="email" autoCapitalize="none" />
                <p className="mt-1 text-xs text-muted-foreground">Dikunci sama dengan pengguna SMTP agar tidak ditolak mail server.</p>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-sm text-muted-foreground">Email tujuan tes</label>
                <Input value={testRecipient} onChange={(e) => setTestRecipient(e.target.value)} placeholder="emailmu@gmail.com" type="email" autoCapitalize="none" />
              </div>
            </div>

            {testResult && (
              <div
                className={`mt-4 flex items-start gap-2 rounded-xl border p-3 text-sm ${
                  testResult.ok
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-destructive/30 bg-destructive/10 text-destructive'
                }`}
              >
                {testResult.ok
                  ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                <p className="min-w-0 break-words">{testResult.message}</p>
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" className="w-full sm:w-auto" onClick={handleSave} disabled={saving || testing}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Simpan
              </Button>
              <Button className="w-full sm:w-auto" onClick={handleTest} disabled={saving || testing}>
                {testing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                {testing ? 'Mengirim tes…' : 'Tes kirim email'}
              </Button>
            </div>
            <p className="mt-2 text-right text-xs text-muted-foreground">
              Tes kirim menyimpan formulir ini dulu, lalu mengirim email sungguhan.
            </p>

            {settings?.lastTest && (
              <div className="mt-4 rounded-xl border border-border bg-muted/40 p-3 text-sm">
                <p className="font-medium">
                  Tes terakhir: {settings.lastTest.status === 'sukses' ? 'sukses' : 'gagal'}
                  {settings.lastTest.to ? ` ke ${settings.lastTest.to}` : ''}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{formatWaktu(settings.lastTest.at)}</p>
                {settings.lastTest.message && (
                  <p className="mt-1 break-words text-xs text-muted-foreground">{settings.lastTest.message}</p>
                )}
              </div>
            )}
          </Card>

          <Card className="p-4 sm:p-5">
            <h2 className="font-display text-base font-semibold">Catatan DNS yang dibutuhkan</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Record ini dipasang di pengelola DNS creatoros.biz.id. Tanpa MX/SPF/DKIM/DMARC,
              email bisa gagal sampai atau masuk spam — terutama ke Gmail.
            </p>
            <div className="mt-3 space-y-2">
              {DNS_RECORDS.map((record) => (
                <div key={record.title} className="rounded-xl border border-border bg-muted/40 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 text-sm font-medium">{record.title}</p>
                    <Button variant="outline" size="sm" onClick={() => copy(record.title, record.copyText)}>
                      {copied === record.title
                        ? <Check className="mr-1.5 h-4 w-4 text-success" />
                        : <Copy className="mr-1.5 h-4 w-4" />}
                      Salin
                    </Button>
                  </div>
                  <dl className="mt-2 space-y-1 text-xs">
                    <div className="flex gap-2">
                      <dt className="w-12 shrink-0 text-muted-foreground">Tipe</dt>
                      <dd className="font-mono">{record.type}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="w-12 shrink-0 text-muted-foreground">Host</dt>
                      <dd className="min-w-0 break-all font-mono">{record.host}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="w-12 shrink-0 text-muted-foreground">Nilai</dt>
                      <dd className="min-w-0 break-all font-mono">{record.value}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-xs text-muted-foreground">{record.note}</p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
