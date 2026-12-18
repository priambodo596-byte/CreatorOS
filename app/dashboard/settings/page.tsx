'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  User,
  CreditCard,
  KeyRound,
  Cpu,
  Bell,
  Plug,
  Users,
  Settings as SettingsIcon,
  Check,
  Copy,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Sparkles,
  Loader2,
  Youtube,
  Mail,
  ArrowRight,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { cn } from '@/lib/utils';
import { VideoModelsPanel } from '@/components/dashboard/video-models-panel';
import {
  TEXT_PROVIDER_LABEL,
  TEXT_TIER_LABEL,
  TEXT_TIER_MODELS,
  type TextTier,
} from '@/lib/text-provider';

interface TeamMember {
  id: string;
  email: string;
  role: string;
  status: string;
  invited_at: string;
}

interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  created_at: string;
}

// Status jujur: AI Studio dikerjakan Muse lewat antrean; provider AI lain
// belum terhubung, jadi tidak ada model yang bisa diaktifkan di sini.
const AI_MODELS = [
  { name: 'AI Studio (antrean Muse)', provider: 'Permintaan dikerjakan Muse lewat antrean ai_studio_jobs', status: 'Aktif via antrean' },
  { name: 'Provider gambar AI', provider: 'Thumbnail saat ini render lokal oleh worker Muse', status: 'Belum terhubung' },
  { name: 'Provider suara (TTS)', provider: 'Voice over saat ini hanya preferensi + antrean Muse', status: 'Belum terhubung' },
];

export default function SettingsPage() {
  const { toast } = useToast();
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<{ full_name: string; avatar_url: string; bio: string } | null>(null);
  const [authUser, setAuthUser] = useState<{ email: string; id: string } | null>(null);
  const [fullName, setFullName] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [showInviteDialog, setShowInviteDialog] = useState(false);

  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(true);
  const [showKeyDialog, setShowKeyDialog] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);

  const [ytConnected, setYtConnected] = useState(false);
  const [loadingIntegrations, setLoadingIntegrations] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData.user) {
      setLoading(false);
      return;
    }
    setAuthUser({ email: userData.user.email || '', id: userData.user.id });

    const { data: profileData } = await supabase
      .from('user_profiles')
      .select('full_name, avatar_url, bio')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profileData) {
      setProfile(profileData);
      setFullName(profileData.full_name || '');
      setBio(profileData.bio || '');
      setAvatarUrl(profileData.avatar_url || '');
    } else {
      setProfile({ full_name: '', avatar_url: '', bio: '' });
      setFullName(userData.user.email?.split('@')[0] || '');
    }
    setLoading(false);
  }, []);

  const loadTeam = useCallback(async () => {
    setLoadingTeam(true);
    const { data, error } = await supabase
      .from('team_members')
      .select('*')
      .order('invited_at', { ascending: false });
    if (error) {
      toast({ title: 'Gagal memuat tim', description: error.message, variant: 'destructive' });
    } else {
      setTeamMembers(data || []);
    }
    setLoadingTeam(false);
  }, [toast]);

  const loadApiKeys = useCallback(async () => {
    setLoadingKeys(true);
    const { data, error } = await supabase
      .from('api_keys')
      .select('id, name, key_prefix, last_used_at, created_at')
      .order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Gagal memuat API key', description: error.message, variant: 'destructive' });
    } else {
      setApiKeys(data || []);
    }
    setLoadingKeys(false);
  }, [toast]);

  const loadIntegrations = useCallback(async () => {
    setLoadingIntegrations(true);
    const { data } = await supabase
      .from('youtube_connections')
      .select('id')
      .maybeSingle();
    setYtConnected(!!data);
    setLoadingIntegrations(false);
  }, []);

  useEffect(() => {
    loadData();
    loadTeam();
    loadApiKeys();
    loadIntegrations();
  }, [loadData, loadTeam, loadApiKeys, loadIntegrations]);

  const handleSaveProfile = async () => {
    if (!authUser) return;
    setSavingProfile(true);
    const { error } = await supabase
      .from('user_profiles')
      .upsert({
        id: authUser.id,
        full_name: fullName,
        avatar_url: avatarUrl,
        bio,
        updated_at: new Date().toISOString(),
      });
    setSavingProfile(false);
    if (error) {
      toast({ title: 'Gagal menyimpan', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: 'Profil tersimpan' });
    }
  };

  const handleInvite = async () => {
    if (!inviteEmail.trim()) {
      toast({ title: 'Email wajib diisi', variant: 'destructive' });
      return;
    }
    const { error } = await supabase
      .from('team_members')
      .insert({ email: inviteEmail.trim(), role: inviteRole, status: 'pending' });
    if (error) {
      toast({ title: 'Gagal mengundang', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Anggota tercatat (menunggu)', description: `Tidak ada email undangan terkirim — undangan email dan berbagi akses workspace belum tersedia. ${inviteEmail} hanya tercatat di sini sebagai ${inviteRole}.` });
    setInviteEmail('');
    setShowInviteDialog(false);
    loadTeam();
  };

  const handleRemoveMember = async (id: string) => {
    const { error } = await supabase.from('team_members').delete().eq('id', id);
    if (error) {
      toast({ title: 'Gagal menghapus anggota', description: error.message, variant: 'destructive' });
      return;
    }
    setTeamMembers((prev) => prev.filter((m) => m.id !== id));
    toast({ title: 'Anggota dihapus' });
  };

  const handleGenerateKey = async () => {
    if (!newKeyName.trim()) {
      toast({ title: 'Nama wajib diisi', variant: 'destructive' });
      return;
    }
    // Same scheme as the dedicated API Keys page (lib/automation insertApiKey):
    // CSPRNG bytes for the key, only its SHA-256 hash is stored.
    const randomBytes = new Uint8Array(16);
    crypto.getRandomValues(randomBytes);
    const rawKey = `cko_${Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    const keyPrefix = rawKey.slice(0, 12);
    const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawKey));
    const keyHash = Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, '0')).join('');
    const { data, error } = await supabase
      .from('api_keys')
      .insert({ name: newKeyName.trim(), key_prefix: keyPrefix, key_hash: keyHash })
      .select('id, name, key_prefix, last_used_at, created_at')
      .single();
    if (error || !data) {
      toast({ title: 'Gagal membuat key', description: error?.message, variant: 'destructive' });
      return;
    }
    setApiKeys((prev) => [data, ...prev]);
    setGeneratedKey(rawKey);
    setNewKeyName('');
    toast({ title: 'API key dibuat', description: 'Salin sekarang, key tidak bisa dilihat lagi. Developer API belum tersedia, jadi key ini belum bisa dipakai.' });
  };

  const handleDeleteKey = async (id: string) => {
    const { error } = await supabase.from('api_keys').delete().eq('id', id);
    if (error) {
      toast({ title: 'Gagal menghapus', description: error.message, variant: 'destructive' });
      return;
    }
    setApiKeys((prev) => prev.filter((k) => k.id !== id));
    toast({ title: 'API key dicabut' });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">Pengaturan</h1>
          <p className="mt-1 text-sm text-muted-foreground">Profil, workspace, tim, dan integrasi akunmu.</p>
        </div>
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Memuat pengaturan…</span>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">Pengaturan</h1>
        <p className="mt-1 text-sm text-muted-foreground">Profil, workspace, tim, dan integrasi akunmu.</p>
      </motion.div>

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
            <Mail className="h-5 w-5 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Email</p>
            <p className="break-words text-xs text-muted-foreground">
              halo@creatoros.biz.id &amp; admin@creatoros.biz.id — konfigurasi SMTP, catatan DNS, dan tes kirim email.
            </p>
          </div>
          <Button className="w-full sm:w-auto" asChild>
            <a href="/dashboard/settings/email">
              Buka Email<ArrowRight className="ml-1.5 h-4 w-4" />
            </a>
          </Button>
        </div>
      </Card>

      <Tabs defaultValue="profile">
        <TabsList className="flex-wrap">
          <TabsTrigger value="profile"><User className="mr-1.5 h-4 w-4" />Profil</TabsTrigger>
          <TabsTrigger value="workspace"><SettingsIcon className="mr-1.5 h-4 w-4" />Workspace</TabsTrigger>
          <TabsTrigger value="team"><Users className="mr-1.5 h-4 w-4" />Tim</TabsTrigger>
          <TabsTrigger value="billing"><CreditCard className="mr-1.5 h-4 w-4" />Tagihan</TabsTrigger>
          <TabsTrigger value="api"><KeyRound className="mr-1.5 h-4 w-4" />API Keys</TabsTrigger>
          <TabsTrigger value="models"><Cpu className="mr-1.5 h-4 w-4" />Model AI</TabsTrigger>
          <TabsTrigger value="notifications"><Bell className="mr-1.5 h-4 w-4" />Notifikasi</TabsTrigger>
          <TabsTrigger value="integrations"><Plug className="mr-1.5 h-4 w-4" />Integrasi</TabsTrigger>
        </TabsList>

        {/* Profile */}
        <TabsContent value="profile">
          <Card className="p-6">
            <h2 className="mb-6 font-display text-lg font-semibold">Pengaturan Profil</h2>
            <div className="mb-6 flex items-center gap-4">
              <Avatar className="h-20 w-20">
                {avatarUrl ? <AvatarImage src={avatarUrl} /> : null}
                <AvatarFallback>{fullName?.charAt(0)?.toUpperCase() || 'U'}</AvatarFallback>
              </Avatar>
              <div>
                <Input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  id="avatar-upload"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || !authUser) return;
                    const path = `avatars/${authUser.id}/${file.name}`;
                    const { error: upErr } = await supabase.storage.from('avatars').upload(path, file, { upsert: true });
                    if (upErr) {
                      toast({ title: 'Upload gagal', description: upErr.message, variant: 'destructive' });
                      return;
                    }
                    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
                    setAvatarUrl(urlData.publicUrl);
                  }}
                />
                <Button variant="outline" size="sm" onClick={() => document.getElementById('avatar-upload')?.click()}>
                  Ganti Foto Profil
                </Button>
                <p className="mt-2 text-xs text-muted-foreground">JPG, PNG, atau GIF. Maksimal 2 MB.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Nama Lengkap</label>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nama kamu" />
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Email</label>
                <Input value={authUser?.email || ''} disabled className="opacity-60" />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-sm text-muted-foreground">URL Foto Profil</label>
                <Input value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-sm text-muted-foreground">Bio</label>
                <Input value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Ceritakan sedikit tentang kamu" />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="outline" onClick={() => { if (profile) { setFullName(profile.full_name); setBio(profile.bio); setAvatarUrl(profile.avatar_url); } }}>Batal</Button>
              <Button onClick={handleSaveProfile} disabled={savingProfile}>
                {savingProfile ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Simpan Perubahan
              </Button>
            </div>
          </Card>
        </TabsContent>

        {/* Workspace */}
        <TabsContent value="workspace">
          <Card className="p-6">
            <h2 className="mb-2 font-display text-lg font-semibold">Pengaturan Workspace</h2>
            <p className="mb-6 rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              Belum tersedia: pengaturan workspace belum disimpan ke mana pun, jadi kontrol di bawah dinonaktifkan.
            </p>
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Nama Workspace</label>
                <Input defaultValue="Studio Saya" disabled />
              </div>
              <div>
                <label className="mb-1.5 block text-sm text-muted-foreground">Bahasa Bawaan</label>
                <Input defaultValue="Bahasa Indonesia" disabled />
              </div>
              <Separator className="my-4" />
              <div className="space-y-3">
                {[
                  { label: 'Mode gelap', desc: 'Pakai tema gelap sebagai bawaan', on: true },
                  { label: 'Simpan draft otomatis', desc: 'Pekerjaan tersimpan otomatis', on: true },
                  { label: 'Saran AI', desc: 'Tampilkan saran AI di editor', on: true },
                  { label: 'Fitur beta', desc: 'Aktifkan fitur eksperimental', on: false },
                ].map((setting) => (
                  <div key={setting.label} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{setting.label}</p>
                      <p className="text-xs text-muted-foreground">{setting.desc}</p>
                    </div>
                    <Switch defaultChecked={setting.on} disabled />
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </TabsContent>

        {/* Team */}
        <TabsContent value="team">
          <Card className="p-6">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Anggota Tim</h2>
              <Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => setShowInviteDialog(true)}>
                <Plus className="mr-1.5 h-4 w-4" />Undang
              </Button>
            </div>
            {loadingTeam ? (
              <div className="flex items-center gap-3 py-8">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Memuat tim…</span>
              </div>
            ) : teamMembers.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Users className="mb-2 h-8 w-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Belum ada anggota tim. Catatan: berbagi workspace belum tersedia — menambah anggota hanya mencatatnya di sini; tidak ada email terkirim dan mereka tidak mendapat akses workspace.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {teamMembers.map((member) => (
                  <div key={member.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:gap-4">
                    <Avatar className="h-10 w-10">
                      <AvatarFallback>{member.email.charAt(0).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="break-all text-sm font-medium">{member.email}</p>
                      <p className="text-xs text-muted-foreground">Diundang {new Date(member.invited_at).toLocaleDateString()}</p>
                    </div>
                    <Badge variant="secondary" className={cn(member.role === 'owner' && 'bg-primary/15 text-primary')}>
                      {member.role}
                    </Badge>
                    <Badge variant="outline" className={cn(member.status === 'pending' && 'bg-warning/10 text-warning', member.status === 'active' && 'bg-success/10 text-success')}>
                      {member.status}
                    </Badge>
                    <Button variant="ghost" size="sm" onClick={() => handleRemoveMember(member.id)}>
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* Billing */}
        <TabsContent value="billing">
          <div className="space-y-4">
            <Card className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-semibold">Paket Saat Ini</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Langganan dan pemakaian</p>
                </div>
                <Badge className="bg-primary text-primary-foreground hover:bg-primary/90">Gratis</Badge>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
                {[
                  { label: 'Naskah AI', used: '—', total: 'tidak dilacak' },
                  { label: 'Thumbnail', used: '—', total: 'tidak dilacak' },
                  { label: 'Anggota Tim', used: String(teamMembers.length), total: '3' },
                  { label: 'Penyimpanan', used: '—', total: 'lihat halaman Storage' },
                ].map((usage) => (
                  <div key={usage.label} className="rounded-xl border border-border bg-muted/40 p-4">
                    <p className="text-xs text-muted-foreground">{usage.label}</p>
                    <p className="mt-1 text-sm font-medium">{usage.used} / {usage.total}</p>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex items-center gap-3">
                <Button variant="outline" disabled>Upgrade Paket (belum tersedia)</Button>
                <span className="text-xs text-muted-foreground">Billing belum tersedia — CreatorOS saat ini untuk pemakaian pribadi Rio, tanpa langganan berbayar.</span>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* API Keys */}
        <TabsContent value="api">
          <Card className="p-6">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">API Keys</h2>
              <Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => { setGeneratedKey(null); setShowKeyDialog(true); }}>
                <Plus className="mr-1.5 h-4 w-4" />Buat Key
              </Button>
            </div>
            <p className="mb-4 rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              Developer API belum tersedia: belum ada REST/GraphQL API yang memvalidasi key ini, jadi key yang dibuat
              di sini belum bisa dipakai untuk apa pun. Key disimpan hanya sebagai hash SHA-256.
            </p>
            {loadingKeys ? (
              <div className="flex items-center gap-3 py-8">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Memuat API key…</span>
              </div>
            ) : apiKeys.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <KeyRound className="mb-2 h-8 w-8 text-muted-foreground/40" />
                <p className="text-sm text-muted-foreground">Belum ada API key. Developer API juga belum tersedia, jadi key belum bisa dipakai.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {apiKeys.map((apiKey) => (
                  <div key={apiKey.id} className="rounded-xl border border-border bg-muted/40 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium">{apiKey.name}</p>
                        <p className="text-xs text-muted-foreground">
                          Dibuat {new Date(apiKey.created_at).toLocaleDateString()}
                          {apiKey.last_used_at && ` · Terakhir dipakai ${new Date(apiKey.last_used_at).toLocaleDateString()}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs font-mono">
                          {showKey ? apiKey.key_prefix : `${apiKey.key_prefix.slice(0, 8)}••••`}
                        </code>
                        <Button variant="ghost" size="sm" onClick={() => setShowKey(!showKey)}>
                          {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => copyToClipboard(apiKey.key_prefix)}>
                          {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleDeleteKey(apiKey.id)}>
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* AI Models */}
        <TabsContent value="models">
          <Card className="space-y-8 p-6">
            <div>
              <h2 className="mb-2 font-display text-lg font-semibold">Konfigurasi Model AI</h2>
              <p className="text-sm text-muted-foreground">
                Semua model yang dipakai agen CreatorOS diatur di navtab ini:
                model teks untuk riset/naskah/analisis, dan model video AI
                untuk gaya animasi premium seperti Vegetable World.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="font-display text-base font-semibold">Model Teks</h3>
              <p className="text-sm text-muted-foreground">
                Provider teks {TEXT_PROVIDER_LABEL} (dipantau Muse lewat antrean):
                pekerjaan teks agen berjalan sesuai tingkat model di bawah, hasil +
                model + pemakaian token tercatat di riwayat agen dan draft approval.
              </p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(TEXT_TIER_MODELS) as TextTier[]).map((tier) => (
                  <Badge key={tier} variant="outline" className="text-[11px]">
                    {TEXT_TIER_LABEL[tier]}: {TEXT_TIER_MODELS[tier].join(' → ')}
                  </Badge>
                ))}
              </div>
              <div className="space-y-3">
                {AI_MODELS.map((model) => (
                  <div key={model.name} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-4 opacity-60">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                        <Sparkles className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="text-sm font-medium">{model.name}</p>
                        <p className="text-xs text-muted-foreground">{model.provider}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-4">
                      <Badge variant="secondary" className="hidden sm:inline-flex">{model.status}</Badge>
                      <Switch checked={false} disabled />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <Separator />
            <VideoModelsPanel />
          </Card>
        </TabsContent>

        {/* Notifications */}
        <TabsContent value="notifications">
          <Card className="p-6">
            <h2 className="mb-2 font-display text-lg font-semibold">Preferensi Notifikasi</h2>
            <p className="mb-6 rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              Belum tersedia: preferensi notifikasi belum disimpan dan belum ada pengiriman notifikasi, jadi kontrol di bawah dinonaktifkan.
            </p>
            <div className="space-y-3">
              {[
                { label: 'Video terpublikasi', desc: 'Saat video berhasil dipublikasikan', on: true },
                { label: 'Pekerjaan AI selesai', desc: 'Saat permintaan AI selesai dikerjakan', on: true },
                { label: 'Peringatan topik trending', desc: 'Saat topik trending baru terdeteksi', on: true },
                { label: 'Laporan analitik mingguan', desc: 'Ringkasan performa channel tiap minggu', on: false },
                { label: 'Aktivitas tim', desc: 'Saat anggota tim membuat perubahan', on: true },
                { label: 'Pengingat tagihan', desc: 'Notifikasi pembayaran dan langganan', on: true },
              ].map((notif) => (
                <div key={notif.label} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{notif.label}</p>
                    <p className="text-xs text-muted-foreground">{notif.desc}</p>
                  </div>
                  <Switch defaultChecked={notif.on} disabled />
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        {/* Integrations */}
        <TabsContent value="integrations">
          <Card className="p-6">
            <h2 className="mb-6 font-display text-lg font-semibold">Integrasi</h2>
            {loadingIntegrations ? (
              <div className="flex items-center gap-3 py-8">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Memuat integrasi…</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-xl border border-border bg-muted/40 p-4 hover:border-primary/30 transition-colors">
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-destructive">
                      <Youtube className="h-5 w-5" />
                    </div>
                    <Badge variant="secondary" className={ytConnected ? 'bg-success/15 text-success' : ''}>
                      {ytConnected ? 'Terhubung' : 'Belum terhubung'}
                    </Badge>
                  </div>
                  <p className="text-sm font-medium">YouTube</p>
                  <p className="mt-1 text-xs text-muted-foreground">Sinkronkan data dan analitik channel</p>
                  <Button variant={ytConnected ? 'outline' : 'default'} size="sm" className="mt-3 w-full" asChild>
                    <a href="/dashboard/automation/integrations">{ytConnected ? 'Kelola' : 'Hubungkan'}</a>
                  </Button>
                </div>
                {[
                  { name: 'OpenAI', connected: false },
                  { name: 'Anthropic', connected: false },
                  { name: 'ElevenLabs', connected: false },
                  { name: 'Zapier', connected: false },
                  { name: 'Slack', connected: false },
                ].map((int) => (
                  <div key={int.name} className="rounded-xl border border-border bg-muted/40 p-4 hover:border-primary/30 transition-colors">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-sm font-semibold text-muted-foreground">
                        {int.name.charAt(0)}
                      </div>
                      <Badge variant="secondary" className={int.connected ? 'bg-success/15 text-success' : ''}>
                        {int.connected ? 'Terhubung' : 'Belum terhubung'}
                      </Badge>
                    </div>
                    <p className="text-sm font-medium">{int.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Belum tersedia — integrasi ini belum dibangun.</p>
                    <Button variant="outline" size="sm" className="mt-3 w-full" disabled>
                      Hubungkan (belum tersedia)
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Invite Dialog */}
      <Dialog open={showInviteDialog} onOpenChange={setShowInviteDialog}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle>Undang Anggota Tim</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Alamat Email</label>
              <Input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="rekan@contoh.com" type="email" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Peran</label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm"
              >
                <option value="member">Anggota</option>
                <option value="editor">Editor</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowInviteDialog(false)}>Batal</Button>
            <Button onClick={handleInvite}><Plus className="mr-2 h-4 w-4" />Kirim Undangan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* API Key Dialog */}
      <Dialog open={showKeyDialog} onOpenChange={setShowKeyDialog}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle>{generatedKey ? 'API Key Dibuat' : 'Buat API Key'}</DialogTitle>
          </DialogHeader>
          {generatedKey ? (
            <div className="space-y-4 py-2">
              <div className="rounded-lg bg-warning/10 p-3">
                <p className="text-xs text-warning">Salin API key ini sekarang; setelah dialog ditutup key tidak bisa dilihat lagi. Developer API belum tersedia, jadi key ini belum bisa dipakai.</p>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-mono break-all">{generatedKey}</code>
                <Button size="sm" variant="outline" onClick={() => copyToClipboard(generatedKey)}>
                  {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Nama Key</label>
                <Input value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} placeholder="mis. API Produksi" />
              </div>
            </div>
          )}
          <DialogFooter>
            {generatedKey ? (
              <Button onClick={() => { setShowKeyDialog(false); setGeneratedKey(null); setNewKeyName(''); }}>Selesai</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setShowKeyDialog(false)}>Batal</Button>
                <Button onClick={handleGenerateKey}>Buat Key</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
