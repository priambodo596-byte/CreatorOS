'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { PageHeader } from '@/components/dashboard/shared';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import {
  APP_LOGO_ACCEPT,
  DEFAULT_LANDING_CONTENT,
  deleteAppLogoByUrl,
  setAppLogoCache,
  uploadAppLogo,
  LANDING_FEATURE_ICONS,
  fetchIsLandingEditor,
  fetchLandingContent,
  saveLandingContent,
  type LandingButton,
  type LandingContent,
} from '@/lib/landing-content';

function validate(content: LandingContent): string | null {
  if (!content.title.trim()) return 'Judul utama tidak boleh kosong.';
  if (!content.subtitle.trim()) return 'Subjudul tidak boleh kosong.';
  const buttons: [string, LandingButton][] = [
    ['Tombol utama', content.primaryButton],
    ['Tombol kedua', content.secondaryButton],
    ['Tombol utama bagian bawah', content.ctaPrimaryButton],
    ['Tombol kedua bagian bawah', content.ctaSecondaryButton],
  ];
  for (const [name, button] of buttons) {
    if (!button.label.trim()) return `${name}: teks tombol tidak boleh kosong.`;
    const href = button.href.trim();
    if (!href.startsWith('/') && !href.startsWith('https://')) {
      return `${name}: link harus diawali "/" (halaman CreatorOS) atau "https://".`;
    }
  }
  if (content.features.length === 0) {
    return 'Daftar fitur tidak boleh kosong, minimal satu fitur.';
  }
  for (const [index, feature] of content.features.entries()) {
    if (!feature.title.trim()) return `Fitur ${index + 1}: judul tidak boleh kosong.`;
    if (!feature.description.trim()) {
      return `Fitur ${index + 1}: deskripsi tidak boleh kosong.`;
    }
  }
  return null;
}

function TextField({
  id,
  label,
  value,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11"
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function AreaField({
  id,
  label,
  value,
  onChange,
  rows = 3,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={value}
        rows={rows}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function ButtonFields({
  idPrefix,
  label,
  value,
  onChange,
}: {
  idPrefix: string;
  label: string;
  value: LandingButton;
  onChange: (value: LandingButton) => void;
}) {
  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-medium text-foreground">
        {label}
      </legend>
      <TextField
        id={`${idPrefix}-label`}
        label="Teks tombol"
        value={value.label}
        onChange={(label) => onChange({ ...value, label })}
      />
      <TextField
        id={`${idPrefix}-href`}
        label="Link tujuan"
        value={value.href}
        onChange={(href) => onChange({ ...value, href })}
        hint='Contoh: /auth/sign-in atau https://…'
      />
    </fieldset>
  );
}

export default function LandingEditorPage() {
  const { user } = useAuth();
  const [content, setContent] = useState<LandingContent | null>(null);
  const [isEditor, setIsEditor] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchLandingContent().then((fetched) => {
      if (!cancelled) setContent(fetched);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchIsLandingEditor(user?.email).then((allowed) => {
      if (!cancelled) setIsEditor(allowed);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  const update = useCallback((patch: Partial<LandingContent>) => {
    setContent((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  }, []);

  const persist = useCallback(
    async (next: LandingContent, successTitle: string) => {
      const problem = validate(next);
      if (problem) {
        toast.error('Belum bisa disimpan', { description: problem });
        return false;
      }
      setSaving(true);
      const { error } = await saveLandingContent(next, user?.email ?? null);
      setSaving(false);
      if (error) {
        toast.error('Gagal menyimpan', { description: error });
        return false;
      }
      setContent(next);
      setDirty(false);
      toast.success(successTitle, {
        description:
          'Halaman utama sudah memakai konten terbaru. Buka halaman utama dalam keadaan logout untuk melihatnya.',
      });
      return true;
    },
    [user?.email],
  );

  if (!content || isEditor === null) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Memuat konten halaman utama…
      </div>
    );
  }

  if (!isEditor) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Halaman Utama"
          description="Ubah isi halaman awal CreatorOS dari sini."
        />
        <Card className="flex min-w-0 gap-4 p-5 sm:p-6">
          <ShieldAlert
            className="h-6 w-6 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="font-semibold text-foreground">
              Akun ini tidak punya izin mengubah halaman utama
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Halaman utama hanya bisa diubah akun pemilik workspace
              (rio@creatoros.local). Kamu masuk sebagai{' '}
              {user?.email ?? 'akun lain'}, jadi editor tidak ditampilkan
              supaya tidak ada perubahan yang gagal di tengah jalan.
            </p>
          </div>
        </Card>
      </div>
    );
  }


  // Logo langsung tersimpan begitu diunggah/dihapus (tidak menunggu
  // tombol Simpan perubahan) supaya pratinjau dan favicon langsung
  // mengikuti. Penyimpanan memakai state konten saat ini, jadi
  // perubahan teks yang belum disimpan ikut tersimpan sekalian.
  const applyLogo = async (logoUrl: string | null) => {
    const previous = content.logoUrl;
    const next = { ...content, logoUrl };
    setLogoBusy(true);
    const { error } = await saveLandingContent(next, user?.email ?? null);
    setLogoBusy(false);
    if (error) {
      toast.error('Gagal menyimpan logo', { description: error });
      return;
    }
    setContent(next);
    setDirty(false);
    setAppLogoCache(logoUrl);
    if (previous && previous !== logoUrl) {
      void deleteAppLogoByUrl(previous);
    }
    toast.success(
      logoUrl ? 'Logo aplikasi terpasang' : 'Logo kembali ke bawaan',
      {
        description:
          'Logo tampil di halaman utama, sidebar dashboard, halaman masuk, dan favicon tab browser.',
      },
    );
  };

  const onLogoFile = async (file: File | undefined) => {
    if (!file || !user?.id) return;
    setLogoBusy(true);
    const { url, error } = await uploadAppLogo(file, user.id);
    setLogoBusy(false);
    if (error || !url) {
      toast.error('Gagal mengunggah logo', {
        description: error ?? 'Coba lagi dengan file PNG, JPG, SVG, atau WebP maksimal 2 MB.',
      });
      return;
    }
    await applyLogo(url);
  };

  const moveFeature = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= content.features.length) return;
    const features = [...content.features];
    [features[index], features[target]] = [features[target], features[index]];
    update({ features });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Halaman Utama"
        description="Ubah judul, tombol, dan daftar fitur halaman awal. Tersimpan di Supabase dan langsung tampil di halaman utama tanpa deploy ulang."
        actions={
          <>
            <Button asChild variant="outline" className="min-h-11">
              <a href="/" target="_blank" rel="noreferrer">
                <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
                Lihat halaman utama
              </a>
            </Button>
            <Button
              className="min-h-11"
              disabled={saving || !dirty}
              onClick={() => persist(content, 'Halaman utama diperbarui')}
            >
              {saving ? (
                <Loader2
                  className="mr-2 h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Save className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              Simpan perubahan
            </Button>
          </>
        }
      />

      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card className="space-y-5 p-5 sm:p-6">
            <div>
              <h2 className="font-semibold text-foreground">Logo aplikasi</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Logo ini tampil di halaman utama, sidebar dashboard,
                halaman masuk, dan favicon tab browser. Format PNG, JPG,
                SVG, atau WebP, maksimal 2 MB. Bentuk persegi dengan latar
                transparan hasilnya paling rapi.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg border border-border bg-background p-2">
                {content.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={content.logoUrl}
                    alt="Pratinjau logo aplikasi"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src="/logo-creatoros.svg"
                    alt="Pratinjau logo bawaan CreatorOS"
                    className="max-h-full max-w-full object-contain"
                  />
                )}
              </div>
              <div className="flex min-w-0 flex-wrap gap-2">
                <Button asChild variant="outline" className="min-h-11">
                  <label className="cursor-pointer">
                    {logoBusy ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Upload className="mr-2 h-4 w-4" aria-hidden="true" />
                    )}
                    {content.logoUrl ? 'Ganti logo' : 'Unggah logo'}
                    <input
                      type="file"
                      accept={APP_LOGO_ACCEPT}
                      className="sr-only"
                      disabled={logoBusy}
                      onChange={(event) => {
                        void onLogoFile(event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                  </label>
                </Button>
                {content.logoUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 text-destructive hover:text-destructive"
                    disabled={logoBusy}
                    onClick={() => void applyLogo(null)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                    Hapus, kembali ke bawaan
                  </Button>
                )}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {content.logoUrl
                ? 'Logo unggahanmu sedang terpasang dan langsung tersimpan begitu diganti.'
                : 'Belum ada logo unggahan, aplikasi memakai logo bawaan CreatorOS di atas.'}
            </p>
          </Card>

          <Card className="space-y-5 p-5 sm:p-6">
            <div>
              <h2 className="font-semibold text-foreground">Bagian atas</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Teks pertama yang dilihat pengunjung halaman utama.
              </p>
            </div>
            <TextField
              id="eyebrow"
              label="Label kecil di atas judul"
              value={content.eyebrow}
              onChange={(eyebrow) => update({ eyebrow })}
            />
            <AreaField
              id="title"
              label="Judul utama"
              value={content.title}
              rows={2}
              onChange={(title) => update({ title })}
            />
            <AreaField
              id="subtitle"
              label="Subjudul"
              value={content.subtitle}
              onChange={(subtitle) => update({ subtitle })}
            />
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <ButtonFields
                idPrefix="primary"
                label="Tombol utama"
                value={content.primaryButton}
                onChange={(primaryButton) => update({ primaryButton })}
              />
              <ButtonFields
                idPrefix="secondary"
                label="Tombol kedua"
                value={content.secondaryButton}
                onChange={(secondaryButton) => update({ secondaryButton })}
              />
            </div>
            <AreaField
              id="note"
              label="Catatan kecil di bawah tombol"
              value={content.note}
              rows={2}
              onChange={(note) => update({ note })}
            />
          </Card>

          <Card className="space-y-5 p-5 sm:p-6">
            <div>
              <h2 className="font-semibold text-foreground">Daftar fitur</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Tambah, ubah, hapus, dan urutkan fitur yang tampil. Tulis
                hanya fitur yang benar-benar ada.
              </p>
            </div>
            <TextField
              id="features-title"
              label="Judul bagian fitur"
              value={content.featuresTitle}
              onChange={(featuresTitle) => update({ featuresTitle })}
            />
            <AreaField
              id="features-intro"
              label="Pengantar bagian fitur"
              value={content.featuresIntro}
              onChange={(featuresIntro) => update({ featuresIntro })}
            />
            <div className="space-y-4">
              {content.features.map((feature, index) => (
                <fieldset
                  key={index}
                  className="min-w-0 space-y-3 rounded-lg border border-border p-4"
                >
                  <legend className="px-1 text-sm font-medium text-foreground">
                    Fitur {index + 1}
                  </legend>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-0 flex-1 space-y-2">
                      <Label htmlFor={`feature-${index}-title`}>
                        Judul fitur
                      </Label>
                      <Input
                        id={`feature-${index}-title`}
                        value={feature.title}
                        className="min-h-11"
                        onChange={(event) => {
                          const features = [...content.features];
                          features[index] = {
                            ...feature,
                            title: event.target.value,
                          };
                          update({ features });
                        }}
                      />
                    </div>
                    <div className="w-44 shrink-0 space-y-2">
                      <Label htmlFor={`feature-${index}-icon`}>Ikon</Label>
                      <Select
                        value={feature.icon}
                        onValueChange={(icon) => {
                          const features = [...content.features];
                          features[index] = { ...feature, icon };
                          update({ features });
                        }}
                      >
                        <SelectTrigger
                          id={`feature-${index}-icon`}
                          className="min-h-11"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {LANDING_FEATURE_ICONS.map((icon) => (
                            <SelectItem key={icon} value={icon}>
                              {icon}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <AreaField
                    id={`feature-${index}-description`}
                    label="Deskripsi fitur"
                    value={feature.description}
                    rows={2}
                    onChange={(description) => {
                      const features = [...content.features];
                      features[index] = { ...feature, description };
                      update({ features });
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-11"
                      disabled={index === 0}
                      onClick={() => moveFeature(index, -1)}
                    >
                      <ArrowUp className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      Naik
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-11"
                      disabled={index === content.features.length - 1}
                      onClick={() => moveFeature(index, 1)}
                    >
                      <ArrowDown
                        className="mr-1.5 h-4 w-4"
                        aria-hidden="true"
                      />
                      Turun
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-11 text-destructive hover:text-destructive"
                      disabled={content.features.length <= 1}
                      onClick={() =>
                        update({
                          features: content.features.filter(
                            (_, i) => i !== index,
                          ),
                        })
                      }
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      Hapus fitur
                    </Button>
                  </div>
                </fieldset>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() =>
                update({
                  features: [
                    ...content.features,
                    { icon: 'Sparkles', title: '', description: '' },
                  ],
                })
              }
            >
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
              Tambah fitur
            </Button>
          </Card>

          <Card className="space-y-5 p-5 sm:p-6">
            <div>
              <h2 className="font-semibold text-foreground">Bagian bawah</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ajakan terakhir sebelum footer halaman utama.
              </p>
            </div>
            <TextField
              id="cta-title"
              label="Judul bagian bawah"
              value={content.ctaTitle}
              onChange={(ctaTitle) => update({ ctaTitle })}
            />
            <AreaField
              id="cta-description"
              label="Deskripsi bagian bawah"
              value={content.ctaDescription}
              rows={2}
              onChange={(ctaDescription) => update({ ctaDescription })}
            />
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <ButtonFields
                idPrefix="cta-primary"
                label="Tombol utama bawah"
                value={content.ctaPrimaryButton}
                onChange={(ctaPrimaryButton) => update({ ctaPrimaryButton })}
              />
              <ButtonFields
                idPrefix="cta-secondary"
                label="Tombol kedua bawah"
                value={content.ctaSecondaryButton}
                onChange={(ctaSecondaryButton) =>
                  update({ ctaSecondaryButton })
                }
              />
            </div>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              className="min-h-11"
              disabled={saving || !dirty}
              onClick={() => persist(content, 'Halaman utama diperbarui')}
            >
              {saving ? (
                <Loader2
                  className="mr-2 h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Save className="mr-2 h-4 w-4" aria-hidden="true" />
              )}
              Simpan perubahan
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={saving}
                >
                  <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
                  Reset ke bawaan
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Reset halaman utama?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Semua teks dan daftar fitur kembali ke konten bawaan
                    CreatorOS dan langsung tampil di halaman utama.
                    Perubahan yang belum disimpan juga hilang.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Batal</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() =>
                      persist(
                        DEFAULT_LANDING_CONTENT,
                        'Halaman utama direset ke bawaan',
                      )
                    }
                  >
                    Ya, reset
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            {dirty && (
              <p className="text-sm text-muted-foreground">
                Ada perubahan yang belum disimpan.
              </p>
            )}
          </div>
        </div>

        <div className="min-w-0">
          <Card className="space-y-4 p-5 sm:p-6 xl:sticky xl:top-6">
            <div>
              <h2 className="font-semibold text-foreground">Pratinjau</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ringkasan tampilan sebelum disimpan. Hasil akhir sama
                persis setelah kamu menekan Simpan.
              </p>
            </div>
            <div className="min-w-0 rounded-lg border border-border bg-background p-5">
              <p className="text-sm font-medium text-primary">
                {content.eyebrow || '—'}
              </p>
              <p className="mt-2 break-words text-2xl font-semibold leading-tight tracking-tight text-foreground">
                {content.title || 'Judul utama'}
              </p>
              <p className="mt-3 break-words text-sm leading-relaxed text-muted-foreground">
                {content.subtitle || 'Subjudul'}
              </p>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <span className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
                  {content.primaryButton.label || 'Tombol utama'}
                </span>
                <span className="inline-flex min-h-11 items-center justify-center rounded-md border border-border px-4 text-sm font-medium text-foreground">
                  {content.secondaryButton.label || 'Tombol kedua'}
                </span>
              </div>
              <p className="mt-4 break-words text-xs text-muted-foreground">
                {content.note}
              </p>
              <div className="mt-6 border-t border-border pt-5">
                <p className="break-words text-lg font-semibold text-foreground">
                  {content.featuresTitle || 'Judul fitur'}
                </p>
                <ul className="mt-3 space-y-3">
                  {content.features.map((feature, index) => (
                    <li key={index} className="min-w-0">
                      <p className="break-words text-sm font-medium text-foreground">
                        {feature.title || `Fitur ${index + 1}`}
                      </p>
                      <p className="break-words text-sm text-muted-foreground">
                        {feature.description}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-6 border-t border-border pt-5 text-center">
                <p className="break-words font-semibold text-foreground">
                  {content.ctaTitle}
                </p>
                <p className="mt-1 break-words text-sm text-muted-foreground">
                  {content.ctaDescription}
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
