"use client";

import { useCallback, useEffect, useState } from "react";
import { Clapperboard, KeyRound, Loader2, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  VEGETABLE_WORLD_PILOT,
  VIDEO_MODELS,
  VIDEO_MODEL_PROVIDERS,
  formatIdr,
  videoModelById,
} from "@/lib/video-models.mjs";
import {
  deleteVideoModelKey,
  fetchVideoModelStatus,
  saveVideoAiBudget,
  saveVideoModelKey,
  type VideoModelStatus,
} from "@/lib/video-model-settings";

/**
 * Kategori Model Video AI di navtab Pengaturan > Model AI.
 * Registry model dari lib/video-models.mjs (sumber yang sama dengan
 * Agen Produksi). API key tersimpan terenkripsi server-side lewat
 * Edge Function video-model-settings; browser hanya melihat status.
 */
export function VideoModelsPanel() {
  const { toast } = useToast();
  const [status, setStatus] = useState<VideoModelStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [budgetInput, setBudgetInput] = useState<string>("");

  const load = useCallback(async () => {
    try {
      const s = await fetchVideoModelStatus();
      setStatus(s);
      setLoadError(null);
      setModels((prev) => {
        const next = { ...prev };
        for (const p of s.providers) {
          if (p.selectedModel) next[p.provider] = p.selectedModel;
        }
        return next;
      });
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Gagal memuat status model video.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(provider: string) {
    const providerModels = VIDEO_MODELS.filter((m) => m.provider === provider);
    const model = models[provider] || providerModels[0]?.id || "";
    setBusy(provider);
    try {
      const s = await saveVideoModelKey({
        provider,
        model,
        apiKey: keys[provider]?.trim() || undefined,
      });
      setStatus(s);
      setKeys((prev) => ({ ...prev, [provider]: "" }));
      toast({
        title: "Model video tersimpan",
        description: `${videoModelById(model)?.name ?? model} siap dipakai Agen Produksi. API key tersimpan terenkripsi dan tidak ditampilkan lagi.`,
      });
    } catch (e) {
      toast({
        title: "Gagal menyimpan",
        description: e instanceof Error ? e.message : "Terjadi kesalahan.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  }

  async function saveBudget() {
    const limit = Math.round(Number(budgetInput.replace(/[^\d]/g, "")));
    if (!Number.isFinite(limit) || limit < 0) {
      toast({ title: "Batas tidak valid", variant: "destructive" });
      return;
    }
    setBusy("budget");
    try {
      setStatus(await saveVideoAiBudget(limit));
      setBudgetInput("");
      toast({
        title: "Batas bulanan tersimpan",
        description: `Video AI berbayar maksimal ${formatIdr(limit)} per bulan. Agen berhenti sendiri bila sisa batas tidak cukup.`,
      });
    } catch (e) {
      toast({
        title: "Gagal menyimpan batas",
        description: e instanceof Error ? e.message : "Terjadi kesalahan.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  }

  async function remove(provider: string) {
    setBusy(provider);
    try {
      setStatus(await deleteVideoModelKey(provider));
      toast({ title: "Koneksi model video dihapus" });
    } catch (e) {
      toast({
        title: "Gagal menghapus",
        description: e instanceof Error ? e.message : "Terjadi kesalahan.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="flex items-center gap-2 font-display text-base font-semibold">
          <Clapperboard className="h-5 w-5 text-teal-700" /> Model Video AI
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Untuk gaya animasi premium seperti <strong>Vegetable World</strong> (karakter
          konsisten, bergerak alami, tanpa dialog/dubbing, musik + efek suara, 16:9).
          Agen Produksi memilih model dari daftar ini. Selama belum ada provider
          terhubung, pipeline gaya itu berhenti jujur di tahap produksi dan meminta
          menyambungkan model di sini — tidak diam-diam turun ke animasi vektor 2D.
        </p>
        {status && (
          <p className="mt-2 text-sm">
            Model aktif Agen Produksi:{" "}
            <strong>{videoModelById(status.activeModel)?.name ?? status.activeModel}</strong>{" "}
            {status.anyConnected ? (
              <Badge>Terhubung</Badge>
            ) : (
              <Badge variant="secondary">Belum terhubung</Badge>
            )}
          </p>
        )}
        {loadError && (
          <p className="mt-2 rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
            {loadError}
          </p>
        )}
        {!status && !loadError && (
          <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat status model video…
          </p>
        )}
      </div>

      {status?.budget && (
        <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
          <p className="font-medium">
            Batas keras video AI berbayar: {formatIdr(status.budget.monthlyLimitIdr)}/bulan
          </p>
          <p className="text-sm text-muted-foreground">
            Terpakai bulan ini {formatIdr(status.budget.usedIdr)} · sisa batas{" "}
            <strong>{formatIdr(status.budget.remainingIdr)}</strong>. Agen Produksi dan
            semua jalur generate berbayar memeriksa sisa ini sebelum generate; bila
            perkiraan biaya melewati sisa, generate dihentikan dan ditawarkan animasi
            2D bergerak gratis. Pilot Vegetable World 30 detik (±Rp28.500) tetap butuh
            persetujuanmu dan hanya jalan bila biayanya masuk sisa batas bulan itu.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-2">
              <Label htmlFor="video-ai-budget">Ubah batas bulanan (Rp)</Label>
              <Input
                id="video-ai-budget"
                inputMode="numeric"
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                placeholder={String(status.budget.monthlyLimitIdr)}
                className="h-12 w-44 text-base"
              />
            </div>
            <Button
              className="h-11"
              onClick={() => void saveBudget()}
              disabled={busy === "budget" || !budgetInput.trim()}
            >
              {busy === "budget" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Simpan batas
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-teal-700/30 bg-teal-700/5 p-4">
        <p className="font-medium">{VEGETABLE_WORLD_PILOT.label} — siap jalan</p>
        <p className="text-sm text-muted-foreground">
          Rencana pilot sudah disiapkan: {VEGETABLE_WORLD_PILOT.scenes.length} adegan
          ({VEGETABLE_WORLD_PILOT.scenes.map((sc) => sc.title).join(", ")}),{" "}
          {VEGETABLE_WORLD_PILOT.aspect}, tanpa dialog/dubbing, musik + efek suara.
          Model bawaan pilot MiniMax H3 Enhanced via AIport (QRIS).
        </p>
        <p className="text-sm text-muted-foreground">{VEGETABLE_WORLD_PILOT.costCapNote}</p>
        <p className="text-sm text-muted-foreground">
          {VEGETABLE_WORLD_PILOT.approvalGate} Selama API key AIport belum
          tersambung, belum ada yang di-generate dan produksi harian tetap
          animasi 2D bergerak bawaan.
        </p>
      </div>

      {VIDEO_MODEL_PROVIDERS.map((provider) => {
        const providerStatus = status?.providers.find(
          (p) => p.provider === provider.id,
        );
        const providerModels = VIDEO_MODELS.filter(
          (m) => m.provider === provider.id,
        );
        const selected = models[provider.id] || providerModels[0]?.id || "";
        const selectedModel = videoModelById(selected);
        return (
          <div
            key={provider.id}
            className="space-y-3 rounded-xl border border-border bg-muted/40 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{provider.name}</p>
              {providerStatus?.connected ? (
                <Badge>Terhubung · key tersimpan</Badge>
              ) : (
                <Badge variant="secondary">Belum terhubung</Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{provider.note}</p>

            <ul className="space-y-2">
              {providerModels.map((m) => (
                <li key={m.id} className="text-sm">
                  <span className="font-medium">{m.name}</span>
                  <span className="text-muted-foreground">
                    {" "}— {m.use} {m.priceNote} ({m.maxClip}).
                  </span>
                </li>
              ))}
            </ul>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Model yang dipakai Agen Produksi</Label>
                <Select
                  value={selected}
                  onValueChange={(v) =>
                    setModels((prev) => ({ ...prev, [provider.id]: v }))
                  }
                >
                  <SelectTrigger className="h-12 text-base">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {providerModels.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`video-key-${provider.id}`}>
                  API key {provider.name}
                  {providerStatus?.keySaved ? " (sudah tersimpan, isi hanya bila mengganti)" : ""}
                </Label>
                <Input
                  id={`video-key-${provider.id}`}
                  type="password"
                  autoComplete="off"
                  value={keys[provider.id] ?? ""}
                  onChange={(e) =>
                    setKeys((prev) => ({ ...prev, [provider.id]: e.target.value }))
                  }
                  placeholder={provider.keyHint}
                  className="h-12 text-base"
                />
              </div>
            </div>
            {selectedModel && (
              <p className="text-xs text-muted-foreground">
                Terpilih: {selectedModel.name}. {selectedModel.priceNote}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                className="h-11"
                onClick={() => void save(provider.id)}
                disabled={busy === provider.id}
              >
                {busy === provider.id ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound className="mr-2 h-4 w-4" />
                )}
                Simpan &amp; sambungkan
              </Button>
              {providerStatus?.connected && (
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => void remove(provider.id)}
                  disabled={busy === provider.id}
                >
                  <Trash2 className="mr-2 h-4 w-4" /> Putuskan
                </Button>
              )}
            </div>
          </div>
        );
      })}

      <p className="text-xs text-muted-foreground">
        Harga di atas perkiraan publik per detik yang dicek Desember 2026 dan berubah
        cepat — cek ulang di halaman provider sebelum top-up. AIport menerima
        QRIS/e-wallet/transfer rupiah (agregator pihak ketiga, top-up kecil saja
        untuk tes); provider lain umumnya kartu/USD. API key hanya bisa disimpan akun
        admin CreatorOS, tersimpan terenkripsi di server, dan tidak pernah
        dikembalikan ke browser.
      </p>
    </div>
  );
}
