'use client';
import { RemoteImage } from '@/components/ui/remote-image';

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Palette,
  Plus,
  Upload,
  Trash2,
  Edit3,
  Star,
  Eye,
  Copy,
  Check,
  Loader2,
  ImageIcon,
  Type,
  Droplet,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase-client';
import { PageHeader, EmptyState, ErrorState, SearchInput } from '@/components/dashboard/shared';

// ─── Types ──────────────────────────────────────────────────────────────────
type LogoPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';
type FontSizeOption = 'small' | 'medium' | 'large';
type StylePreset = 'modern' | 'classic' | 'bold' | 'minimal' | 'gaming';

interface BrandKit {
  id: string;
  name: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
  font_family: string;
  font_size: FontSizeOption;
  logo_position: LogoPosition;
  watermark_url: string | null;
  watermark_opacity: number;
  style_preset: StylePreset;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

interface BrandKitForm {
  name: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
  font_family: string;
  font_size: FontSizeOption;
  logo_position: LogoPosition;
  watermark_url: string | null;
  watermark_opacity: number;
  style_preset: StylePreset;
}

// ─── Constants ──────────────────────────────────────────────────────────────
const FONT_FAMILIES = [
  'Inter, sans-serif',
  'Arial, sans-serif',
  'Georgia, serif',
  'Impact, sans-serif',
  'Roboto, sans-serif',
  'Poppins, sans-serif',
  'Montserrat, sans-serif',
  'Bebas Neue, sans-serif',
  'Oswald, sans-serif',
  'Anton, sans-serif',
];

const STYLE_PRESETS: { value: StylePreset; label: string }[] = [
  { value: 'modern', label: 'Modern' },
  { value: 'classic', label: 'Klasik' },
  { value: 'bold', label: 'Tebal' },
  { value: 'minimal', label: 'Minimalis' },
  { value: 'gaming', label: 'Gaming' },
];

const LOGO_POSITIONS: { value: LogoPosition; label: string }[] = [
  { value: 'top-left', label: 'Atas Kiri' },
  { value: 'top-right', label: 'Atas Kanan' },
  { value: 'bottom-left', label: 'Bawah Kiri' },
  { value: 'bottom-right', label: 'Bawah Kanan' },
  { value: 'center', label: 'Tengah' },
];

const FONT_SIZES: { value: FontSizeOption; label: string; px: number }[] = [
  { value: 'small', label: 'Kecil', px: 24 },
  { value: 'medium', label: 'Sedang', px: 42 },
  { value: 'large', label: 'Besar', px: 64 },
];

const DEFAULT_FORM: BrandKitForm = {
  name: '',
  logo_url: null,
  primary_color: '#6366f1',
  secondary_color: '#8b5cf6',
  accent_color: '#ec4899',
  background_color: '#0f0f1e',
  text_color: '#ffffff',
  font_family: 'Inter, sans-serif',
  font_size: 'medium',
  logo_position: 'top-left',
  watermark_url: null,
  watermark_opacity: 30,
  style_preset: 'modern',
};

// ─── Component ───────────────────────────────────────────────────────────────
export default function BrandKitPage() {
  const { toast } = useToast();
  const logoInputRef = useRef<HTMLInputElement>(null);
  const watermarkInputRef = useRef<HTMLInputElement>(null);

  const [brandKits, setBrandKits] = useState<BrandKit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<BrandKitForm>(DEFAULT_FORM);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingWatermark, setUploadingWatermark] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewKit, setPreviewKit] = useState<BrandKit | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // ─── Load brand kits ──────────────────────────────────────────────────────
  const loadBrandKits = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data: userData, error: userErr } = await supabase.auth.getUser();
      if (userErr) throw userErr;
      if (!userData.user) {
        setLoading(false);
        return;
      }
      const { data, error: fetchErr } = await supabase
        .from('brand_kits')
        .select('*')
        .eq('user_id', userData.user.id)
        .order('created_at', { ascending: false });

      if (fetchErr) throw fetchErr;
      setBrandKits((data as BrandKit[]) || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load brand kits');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBrandKits();
  }, [loadBrandKits]);

  // ─── Upload helpers ──────────────────────────────────────────────────────
  const uploadFile = async (file: File, folder: string): Promise<string | null> => {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id || 'anonymous';
    const ext = file.name.split('.').pop();
    const path = `${userId}/brand-kit/${folder}/${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage.from('assets').upload(path, file);
    if (upErr) throw upErr;
    const { data: urlData } = supabase.storage.from('assets').getPublicUrl(path);
    return urlData.publicUrl;
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadFile(file, 'logos');
      setForm((prev) => ({ ...prev, logo_url: url }));
      toast({ title: 'Logo uploaded', description: file.name });
    } catch (err) {
      toast({
        title: 'Logo upload failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleWatermarkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingWatermark(true);
    try {
      const url = await uploadFile(file, 'watermarks');
      setForm((prev) => ({ ...prev, watermark_url: url }));
      toast({ title: 'Watermark uploaded', description: file.name });
    } catch (err) {
      toast({
        title: 'Watermark upload failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setUploadingWatermark(false);
      e.target.value = '';
    }
  };

  // ─── CRUD ──────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!form.name.trim()) {
      toast({ title: 'Name required', description: 'Please enter a brand kit name', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const { data: userData, error: userErr } = await supabase.auth.getUser();
      if (userErr || !userData.user) throw new Error('Not authenticated');
      const userId = userData.user.id;

      const record = {
        user_id: userId,
        name: form.name.trim(),
        logo_url: form.logo_url,
        primary_color: form.primary_color,
        secondary_color: form.secondary_color,
        accent_color: form.accent_color,
        background_color: form.background_color,
        text_color: form.text_color,
        font_family: form.font_family,
        font_size: form.font_size,
        logo_position: form.logo_position,
        watermark_url: form.watermark_url,
        watermark_opacity: form.watermark_opacity,
        style_preset: form.style_preset,
        updated_at: new Date().toISOString(),
      };

      if (editingId) {
        const { error: updateErr } = await supabase.from('brand_kits').update(record).eq('id', editingId);
        if (updateErr) throw updateErr;
        toast({ title: 'Brand kit updated', description: form.name });
      } else {
        const { error: insertErr } = await supabase.from('brand_kits').insert(record);
        if (insertErr) throw insertErr;
        toast({ title: 'Brand kit created', description: form.name });
      }

      setShowForm(false);
      setEditingId(null);
      setForm(DEFAULT_FORM);
      loadBrandKits();
    } catch (err) {
      toast({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (kit: BrandKit) => {
    setEditingId(kit.id);
    setForm({
      name: kit.name,
      logo_url: kit.logo_url,
      primary_color: kit.primary_color,
      secondary_color: kit.secondary_color,
      accent_color: kit.accent_color,
      background_color: kit.background_color,
      text_color: kit.text_color,
      font_family: kit.font_family,
      font_size: kit.font_size,
      logo_position: kit.logo_position,
      watermark_url: kit.watermark_url,
      watermark_opacity: kit.watermark_opacity,
      style_preset: kit.style_preset,
    });
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    try {
      const { error: delErr } = await supabase.from('brand_kits').delete().eq('id', id);
      if (delErr) throw delErr;
      setBrandKits((prev) => prev.filter((k) => k.id !== id));
      setDeleteConfirm(null);
      toast({ title: 'Brand kit deleted' });
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const handleSetDefault = async (id: string) => {
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) return;

      // Unset all defaults for this user
      await supabase.from('brand_kits').update({ is_default: false }).eq('user_id', userId);
      // Set new default
      const { error: updErr } = await supabase.from('brand_kits').update({ is_default: true }).eq('id', id);
      if (updErr) throw updErr;

      setBrandKits((prev) => prev.map((k) => ({ ...k, is_default: k.id === id })));
      toast({ title: 'Default brand kit set' });
    } catch (err) {
      toast({
        title: 'Failed to set default',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const handleDuplicate = async (kit: BrandKit) => {
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) return;

      const { id, created_at, updated_at, is_default, ...rest } = kit;
      const { error: insertErr } = await supabase.from('brand_kits').insert({
        ...rest,
        user_id: userId,
        name: `${kit.name} (Copy)`,
        is_default: false,
      });
      if (insertErr) throw insertErr;
      toast({ title: 'Brand kit duplicated' });
      loadBrandKits();
    } catch (err) {
      toast({
        title: 'Duplicate failed',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const handleApplyToEditor = (kit: BrandKit) => {
    // Store the selected brand kit in sessionStorage for the editor to pick up
    sessionStorage.setItem('selectedBrandKit', JSON.stringify(kit));
    // Muat ulang penuh disengaja: halaman tujuan membaca sessionStorage/state OAuth.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/dashboard/thumbnail-studio/editor';
  };

  const resetForm = () => {
    setForm(DEFAULT_FORM);
    setEditingId(null);
    setShowForm(false);
  };

  // ─── Filtered kits ──────────────────────────────────────────────────────────
  const filteredKits = brandKits.filter((k) =>
    k.name.toLowerCase().includes(search.toLowerCase()),
  );

  // ─── Color picker helper ───────────────────────────────────────────────────
  const ColorField = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-12 cursor-pointer rounded-lg border border-border bg-transparent"
        />
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="min-w-0 flex-1 font-mono text-sm" />
      </div>
    </div>
  );

  // ─── Loading ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <PageHeader title="Brand Kit" description="Kelola identitas brand untuk thumbnail-mu." />
        <Card className="bg-card border border-border shadow-xs p-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">Loading brand kits...</span>
          </div>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <PageHeader title="Brand Kit" description="Kelola identitas brand untuk thumbnail-mu." />
        <ErrorState message={error} onRetry={loadBrandKits} />
      </div>
    );
  }

  // ─── Main render ────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Brand Kit"
        description="Kelola identitas brand: warna, font, logo, dan watermark."
        actions={
          <Button
            onClick={() => {
              if (showForm) resetForm();
              else setShowForm(true);
            }}
            className="bg-primary text-primary-foreground"
          >
            {showForm ? (
              <>Batal</>
            ) : (
              <>
                <Plus className="mr-2 h-4 w-4" /> Brand Kit Baru
              </>
            )}
          </Button>
        }
      />

      {/* Form */}
      <AnimatePresence>
        {showForm && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
          >
            <Card className="bg-card border border-border shadow-xs p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Palette className="h-5 w-5 text-primary" />
                <h2 className="min-w-0 font-display text-lg font-semibold">
                  {editingId ? 'Edit Brand Kit' : 'Create New Brand Kit'}
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {/* Name */}
                <div className="space-y-2 md:col-span-2 lg:col-span-1">
                  <Label>Nama Brand Kit</Label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. My Channel Brand"
                  />
                </div>

                {/* Style preset */}
                <div className="space-y-2">
                  <Label>Preset Gaya</Label>
                  <Select
                    value={form.style_preset}
                    onValueChange={(v) => setForm({ ...form, style_preset: v as StylePreset })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STYLE_PRESETS.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          <div className="flex items-center gap-2">
                            <div className={'h-4 w-4 rounded border border-border bg-primary/10'} />
                            {s.label}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Font family */}
                <div className="space-y-2">
                  <Label>Jenis Font</Label>
                  <Select
                    value={form.font_family}
                    onValueChange={(v) => setForm({ ...form, font_family: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FONT_FAMILIES.map((f) => (
                        <SelectItem key={f} value={f}>
                          <span style={{ fontFamily: f }}>{f.split(',')[0]}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Font size */}
                <div className="space-y-2">
                  <Label>Ukuran Font</Label>
                  <Select
                    value={form.font_size}
                    onValueChange={(v) => setForm({ ...form, font_size: v as FontSizeOption })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FONT_SIZES.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label} ({s.px}px)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Logo position */}
                <div className="space-y-2">
                  <Label>Posisi Logo</Label>
                  <Select
                    value={form.logo_position}
                    onValueChange={(v) => setForm({ ...form, logo_position: v as LogoPosition })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LOGO_POSITIONS.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Colors */}
                <ColorField label="Warna Utama" value={form.primary_color} onChange={(v) => setForm({ ...form, primary_color: v })} />
                <ColorField label="Warna Sekunder" value={form.secondary_color} onChange={(v) => setForm({ ...form, secondary_color: v })} />
                <ColorField label="Warna Aksen" value={form.accent_color} onChange={(v) => setForm({ ...form, accent_color: v })} />
                <ColorField label="Warna Latar" value={form.background_color} onChange={(v) => setForm({ ...form, background_color: v })} />
                <ColorField label="Warna Teks" value={form.text_color} onChange={(v) => setForm({ ...form, text_color: v })} />

                {/* Logo upload */}
                <div className="space-y-2">
                  <Label>Logo</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" className="min-h-10 sm:min-h-9" onClick={() => logoInputRef.current?.click()} disabled={uploadingLogo}>
                      {uploadingLogo ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
                      Upload Logo
                    </Button>
                    {form.logo_url && (
                      <>
                        <div className="h-10 w-10 overflow-hidden rounded-lg border border-border">
                          <RemoteImage src={form.logo_url} alt="Logo" className="h-full w-full object-contain" />
                        </div>
                        <Button variant="ghost" size="sm" className="min-h-10 min-w-10 sm:min-h-9 sm:min-w-9" onClick={() => setForm({ ...form, logo_url: null })}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                  <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
                </div>

                {/* Watermark upload */}
                <div className="space-y-2">
                  <Label>Watermark</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" className="min-h-10 sm:min-h-9" onClick={() => watermarkInputRef.current?.click()} disabled={uploadingWatermark}>
                      {uploadingWatermark ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
                      Upload Watermark
                    </Button>
                    {form.watermark_url && (
                      <>
                        <div className="h-10 w-10 overflow-hidden rounded-lg border border-border">
                          <RemoteImage src={form.watermark_url} alt="Watermark" className="h-full w-full object-contain" />
                        </div>
                        <Button variant="ghost" size="sm" className="min-h-10 min-w-10 sm:min-h-9 sm:min-w-9" onClick={() => setForm({ ...form, watermark_url: null })}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                  <input ref={watermarkInputRef} type="file" accept="image/*" className="hidden" onChange={handleWatermarkUpload} />
                </div>

                {/* Watermark opacity */}
                <div className="space-y-2 md:col-span-2 lg:col-span-1">
                  <Label>Watermark Opacity: {form.watermark_opacity}%</Label>
                  <Slider
                    value={[form.watermark_opacity]}
                    min={0}
                    max={100}
                    step={5}
                    onValueChange={(v) => setForm({ ...form, watermark_opacity: v[0] })}
                  />
                </div>
              </div>

              {/* Preview */}
              <div className="mt-6">
                <Label className="mb-2 block">Live Preview</Label>
                <div
                  className="relative flex items-center justify-center overflow-hidden rounded-xl px-4 text-center"
                  style={{
                    background: `linear-gradient(135deg, ${form.primary_color}, ${form.secondary_color})`,
                    height: 160,
                  }}
                >
                  {form.logo_url && (
                    <RemoteImage
                      src={form.logo_url}
                      alt="Logo"
                      className="absolute h-10 w-10 object-contain"
                      style={{
                        ...(form.logo_position === 'top-left' && { top: 12, left: 12 }),
                        ...(form.logo_position === 'top-right' && { top: 12, right: 12 }),
                        ...(form.logo_position === 'bottom-left' && { bottom: 12, left: 12 }),
                        ...(form.logo_position === 'bottom-right' && { bottom: 12, right: 12 }),
                        ...(form.logo_position === 'center' && { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }),
                      }}
                    />
                  )}
                  <span
                    style={{
                      fontFamily: form.font_family,
                      fontSize: FONT_SIZES.find((s) => s.value === form.font_size)?.px || 42,
                      color: form.text_color,
                      fontWeight: 700,
                      textShadow: '2px 2px 4px rgba(0,0,0,0.3)',
                    }}
                  >
                    Sample Text
                  </span>
                  {form.watermark_url && (
                    <RemoteImage
                      src={form.watermark_url}
                      alt="Watermark"
                      className="absolute inset-0 m-auto h-16 w-16 object-contain"
                      style={{ opacity: form.watermark_opacity / 100 }}
                    />
                  )}
                  <div
                    className="absolute bottom-2 right-2 h-4 w-4 rounded-full"
                    style={{ background: form.accent_color }}
                  />
                </div>
              </div>

              {/* Actions */}
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button variant="outline" className="min-h-10" onClick={resetForm}>
                  Batal
                </Button>
                <Button onClick={handleSave} disabled={saving} className="h-auto min-h-10 whitespace-normal bg-primary text-primary-foreground">
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
                  {editingId ? 'Update Brand Kit' : 'Create Brand Kit'}
                </Button>
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Search */}
      {brandKits.length > 0 && (
        <div className="w-full max-w-md">
          <SearchInput value={search} onChange={setSearch} placeholder="Cari brand kit..." />
        </div>
      )}

      {/* Brand kits grid */}
      {brandKits.length === 0 && !showForm ? (
        <EmptyState
          icon={Palette}
          title="Belum ada brand kit"
          description="Buat brand kit pertama agar gaya thumbnail-mu konsisten."
          action={
            <Button onClick={() => setShowForm(true)} className="bg-primary text-primary-foreground">
              <Plus className="mr-2 h-4 w-4" /> Buat Brand Kit
            </Button>
          }
        />
      ) : filteredKits.length === 0 ? (
        <EmptyState icon={Palette} title="Tidak ada brand kit yang cocok" description="Coba kata pencarian lain." />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredKits.map((kit, i) => (
            <motion.div
              key={kit.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
            >
              <Card className="bg-card border border-border shadow-xs transition-colors hover:border-muted-foreground/40 overflow-hidden">
                {/* Preview */}
                <div
                  className="relative flex h-32 items-center justify-center overflow-hidden"
                  style={{
                    background: `linear-gradient(135deg, ${kit.primary_color}, ${kit.secondary_color})`,
                  }}
                >
                  {kit.logo_url && (
                    <RemoteImage
                      src={kit.logo_url}
                      alt="Logo"
                      className="absolute h-8 w-8 object-contain"
                      style={{
                        ...(kit.logo_position === 'top-left' && { top: 8, left: 8 }),
                        ...(kit.logo_position === 'top-right' && { top: 8, right: 8 }),
                        ...(kit.logo_position === 'bottom-left' && { bottom: 8, left: 8 }),
                        ...(kit.logo_position === 'bottom-right' && { bottom: 8, right: 8 }),
                        ...(kit.logo_position === 'center' && { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }),
                      }}
                    />
                  )}
                  <span
                    style={{
                      fontFamily: kit.font_family,
                      fontSize: FONT_SIZES.find((s) => s.value === kit.font_size)?.px || 42,
                      color: kit.text_color,
                      fontWeight: 700,
                      textShadow: '2px 2px 4px rgba(0,0,0,0.3)',
                    }}
                  >
                    Sample
                  </span>
                  {kit.watermark_url && (
                    <RemoteImage
                      src={kit.watermark_url}
                      alt="Watermark"
                      className="absolute inset-0 m-auto h-12 w-12 object-contain"
                      style={{ opacity: kit.watermark_opacity / 100 }}
                    />
                  )}
                  {kit.is_default && (
                    <div className="absolute left-2 top-2">
                      <Badge className="bg-primary text-primary-foreground">
                        <Star className="mr-1 h-3 w-3 fill-current" /> Default
                      </Badge>
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="min-w-0 flex-1 truncate font-display text-base font-semibold">{kit.name}</h3>
                    <Badge variant="secondary" className="capitalize">{kit.style_preset}</Badge>
                  </div>

                  {/* Color swatches */}
                  <div className="mb-3 flex flex-wrap items-center gap-1.5">
                    <Droplet className="h-3.5 w-3.5 text-muted-foreground" />
                    {[
                      kit.primary_color,
                      kit.secondary_color,
                      kit.accent_color,
                      kit.background_color,
                      kit.text_color,
                    ].map((color, idx) => (
                      <div
                        key={idx}
                        className="h-5 w-5 rounded-full border border-border"
                        style={{ background: color }}
                        title={color}
                      />
                    ))}
                  </div>

                  <p className="mb-3 text-xs text-muted-foreground">
                    Font: {kit.font_family.split(',')[0]} · Size: {kit.font_size} · Logo: {kit.logo_position}
                  </p>

                  {/* Actions */}
                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => setPreviewKit(kit)}>
                      <Eye className="mr-1 h-3.5 w-3.5" /> Pratinjau
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => handleApplyToEditor(kit)}>
                      <Wand2 className="mr-1 h-3.5 w-3.5" /> Terapkan
                    </Button>
                    {!kit.is_default && (
                      <Button variant="outline" size="sm" onClick={() => handleSetDefault(kit.id)}>
                        <Star className="mr-1 h-3.5 w-3.5" /> Set Default
                      </Button>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Button variant="ghost" size="sm" onClick={() => handleEdit(kit)}>
                      <Edit3 className="mr-1 h-3.5 w-3.5" /> Ubah
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => handleDuplicate(kit)}>
                      <Copy className="mr-1 h-3.5 w-3.5" /> Duplikat
                    </Button>
                    {deleteConfirm === kit.id ? (
                      <>
                        <Button variant="destructive" size="sm" className="min-h-10 sm:min-h-9" onClick={() => handleDelete(kit.id)}>
                          <Check className="mr-1 h-3.5 w-3.5" /> Confirm
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setDeleteConfirm(null)}>
                          Batal
                        </Button>
                      </>
                    ) : (
                      <Button variant="ghost" size="sm" className="min-h-10 sm:min-h-9" onClick={() => setDeleteConfirm(kit.id)}>
                        <Trash2 className="mr-1 h-3.5 w-3.5" /> Hapus
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            </motion.div>
          ))}
        </div>
      )}

      {/* Preview modal */}
      <AnimatePresence>
        {previewKit && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            onClick={() => setPreviewKit(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto"
            >
              <Card className="bg-card border border-border shadow-xs p-4 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="min-w-0 flex-1 truncate font-display text-xl font-bold" title={previewKit.name}>{previewKit.name}</h2>
                  <Button variant="ghost" size="sm" className="min-h-10 min-w-10 shrink-0 sm:min-h-9 sm:min-w-9" onClick={() => setPreviewKit(null)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>

                {/* Large preview */}
                <div
                  className="relative mb-4 flex h-48 items-center justify-center overflow-hidden rounded-xl px-4 text-center"
                  style={{
                    background: `linear-gradient(135deg, ${previewKit.primary_color}, ${previewKit.secondary_color})`,
                  }}
                >
                  {previewKit.logo_url && (
                    <RemoteImage
                      src={previewKit.logo_url}
                      alt="Logo"
                      className="absolute h-14 w-14 object-contain"
                      style={{
                        ...(previewKit.logo_position === 'top-left' && { top: 12, left: 12 }),
                        ...(previewKit.logo_position === 'top-right' && { top: 12, right: 12 }),
                        ...(previewKit.logo_position === 'bottom-left' && { bottom: 12, left: 12 }),
                        ...(previewKit.logo_position === 'bottom-right' && { bottom: 12, right: 12 }),
                        ...(previewKit.logo_position === 'center' && { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }),
                      }}
                    />
                  )}
                  <span
                    style={{
                      fontFamily: previewKit.font_family,
                      fontSize: FONT_SIZES.find((s) => s.value === previewKit.font_size)?.px || 42,
                      color: previewKit.text_color,
                      fontWeight: 700,
                      textShadow: '2px 2px 4px rgba(0,0,0,0.3)',
                    }}
                  >
                    Your Title Here
                  </span>
                  {previewKit.watermark_url && (
                    <RemoteImage
                      src={previewKit.watermark_url}
                      alt="Watermark"
                      className="absolute inset-0 m-auto h-20 w-20 object-contain"
                      style={{ opacity: previewKit.watermark_opacity / 100 }}
                    />
                  )}
                </div>

                {/* Details */}
                <div className="grid grid-cols-1 gap-3 text-sm min-[480px]:grid-cols-2">
                  <div>
                    <Label className="text-xs text-muted-foreground">Preset Gaya</Label>
                    <p className="font-medium capitalize">{previewKit.style_preset}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Jenis Font</Label>
                    <p className="font-medium" style={{ fontFamily: previewKit.font_family }}>
                      {previewKit.font_family.split(',')[0]}
                    </p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Ukuran Font</Label>
                    <p className="font-medium capitalize">{previewKit.font_size}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Posisi Logo</Label>
                    <p className="font-medium">{LOGO_POSITIONS.find((p) => p.value === previewKit.logo_position)?.label}</p>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Opasitas Watermark</Label>
                    <p className="font-medium">{previewKit.watermark_opacity}%</p>
                  </div>
                </div>

                {/* Color palette */}
                <div className="mt-4">
                  <Label className="mb-2 block text-xs text-muted-foreground">Color Palette</Label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: 'Utama', color: previewKit.primary_color },
                      { label: 'Sekunder', color: previewKit.secondary_color },
                      { label: 'Aksen', color: previewKit.accent_color },
                      { label: 'Latar', color: previewKit.background_color },
                      { label: 'Teks', color: previewKit.text_color },
                    ].map((c) => (
                      <div key={c.label} className="flex items-center gap-2 rounded-lg bg-card border border-border shadow-xs p-2">
                        <div className="h-6 w-6 rounded-full border border-border" style={{ background: c.color }} />
                        <div>
                          <p className="text-xs font-medium">{c.label}</p>
                          <p className="text-xs font-mono text-muted-foreground">{c.color}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <Button variant="outline" className="min-h-10" onClick={() => setPreviewKit(null)}>
                    Tutup
                  </Button>
                  <Button
                    onClick={() => {
                      handleApplyToEditor(previewKit);
                    }}
                    className="h-auto min-h-10 whitespace-normal bg-primary text-primary-foreground"
                  >
                    <Wand2 className="mr-2 h-4 w-4" /> Apply to Editor
                  </Button>
                </div>
              </Card>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
