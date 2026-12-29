"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Clapperboard, ImagePlus, Link2, Loader2, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { createPipeline } from "@/lib/video-pipeline";
import { insertAsset, uploadAssetFile } from "@/lib/automation";
import { PipelinePlatformPicker } from "@/components/dashboard/pipeline-platform-picker";
import { fetchProductFromLink, importProductImages } from "@/lib/product-link";
import { VIDEO_FORMATS, VIDEO_STYLES, VOICE_CHOICES } from "@/lib/video-standard.mjs";

const FORMATS = VIDEO_FORMATS;

/**
 * Tombol "Video baru" di header: Rio cukup memasukkan ide.
 * Agen pipeline mengerjakan tahap demi tahap; Rio hanya mereview
 * script dan hasil akhir (dengan file MP4) di menu Approval.
 */
export function NewVideoIdeaDialog({
  onClose,
  initial,
}: {
  onClose: () => void;
  /** Isian awal dari rekomendasi riset/analitik (Rio edit dulu). */
  initial?: { idea: string; notes: string; format: string; platforms: string[] };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [idea, setIdea] = useState(initial?.idea ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [format, setFormat] = useState(
    initial && FORMATS.includes(initial.format) ? initial.format : FORMATS[0],
  );
  const [style, setStyle] = useState(VIDEO_STYLES[0].id);
  const [platforms, setPlatforms] = useState<string[]>(
    initial?.platforms?.length
      ? initial.platforms
      : ["youtube", "facebook", "instagram"],
  );
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [refFiles, setRefFiles] = useState<File[]>([]);
  // Formulir preset Iklan Produk.
  const [adName, setAdName] = useState("");
  const [adPrice, setAdPrice] = useState("");
  const [adBenefits, setAdBenefits] = useState("");
  const [adTarget, setAdTarget] = useState("");
  const [adCta, setAdCta] = useState("");
  const [voiceChoice, setVoiceChoice] = useState("campuran");
  // Ambil data langsung dari link produk marketplace.
  const [adLink, setAdLink] = useState("");
  const [fetchingLink, setFetchingLink] = useState(false);
  const [linkImages, setLinkImages] = useState<string[]>([]);
  const [linkMessage, setLinkMessage] = useState<string | null>(null);
  const isProductAd = style === "iklan-produk";
  const adBenefitsList = adBenefits.split("\n").map((b) => b.trim()).filter(Boolean).slice(0, 5);
  // Yang masih kurang, ditampilkan di dekat tombol Mulai. Tombol tidak
  // lagi dimatikan diam-diam: klik selalu memberi reaksi (pesan jelas
  // atau pipeline jalan), tidak pernah "tidak ada reaksi apa pun".
  const missing: string[] = [
    ...(isProductAd
      ? [
          ...(!adName.trim() ? ["nama produk"] : []),
          ...(!adBenefitsList.length ? ["keunggulan produk"] : []),
          ...(!adCta.trim() ? ["CTA"] : []),
        ]
      : !idea.trim()
        ? ["ide video"]
        : []),
    ...(!platforms.length ? ["platform tujuan (pilih minimal satu)"] : []),
  ];

  async function fetchFromLink() {
    if (fetchingLink || busy) return;
    if (!adLink.trim()) {
      setLinkMessage("Tempel dulu link produknya (Tokopedia/Shopee/Lazada/Blibli/Bukalapak/TikTok Shop).");
      return;
    }
    setFetchingLink(true);
    setLinkMessage(null);
    try {
      const product = await fetchProductFromLink(adLink);
      if (product.name) setAdName(product.name);
      if (product.pricePromo) setAdPrice(product.pricePromo);
      if (product.benefits.length) setAdBenefits(product.benefits.join("\n"));
      if (!adCta.trim()) setAdCta("Klik link produk untuk pesan sekarang");
      setLinkImages(product.imageUrls);
      const found = [
        product.name ? "nama" : null,
        product.pricePromo ? `harga ${product.pricePromo}` : "harga tidak tampil di link (isi manual bila mau)",
        product.benefits.length ? `${product.benefits.length} keunggulan` : null,
        product.imageUrls.length ? `${product.imageUrls.length} foto produk` : "foto tidak ketemu",
      ].filter(Boolean).join(", ");
      setLinkMessage(`Data terambil: ${found}. Periksa dan edit dulu sebelum Mulai.`);
    } catch (e) {
      setLinkMessage(e instanceof Error ? e.message : "Gagal mengambil data dari link.");
    } finally {
      setFetchingLink(false);
    }
  }

  async function start() {
    if (busy) return;
    if (missing.length) {
      setFormError(`Belum bisa mulai: isi dulu ${missing.join(", ")}.`);
      return;
    }
    setFormError(null);
    setBusy(true);
    try {
      // Gambar referensi Rio (mis. buatan GPT): unggah ke Asset Library
      // dulu, lalu tautkan ke pipeline supaya agen/renderer memakainya
      // sebagai dasar visual adegan.
      const referenceImages = [];
      for (const file of refFiles.slice(0, 6)) {
        const uploaded = await uploadAssetFile(file, "reference-images");
        const asset = await insertAsset({
          name: file.name,
          type: "image",
          url: uploaded.url,
          size_bytes: file.size,
          category: "reference-images",
          storage_path: uploaded.path,
          thumbnail_url: uploaded.url,
          metadata: { source: "pipeline-reference-image", role: isProductAd ? "foto-produk" : "gambar-referensi" },
        });
        referenceImages.push({ url: uploaded.url, name: file.name, assetId: asset.id });
      }
      // Foto dari link produk: impor ke bucket sendiri supaya tidak
      // bergantung URL CDN marketplace, lalu tautkan seperti foto manual.
      if (isProductAd && linkImages.length && referenceImages.length < 6) {
        const imported = await importProductImages(
          linkImages.slice(0, 6 - referenceImages.length),
        );
        for (const img of imported) {
          const asset = await insertAsset({
            name: img.name,
            type: "image",
            url: img.url,
            size_bytes: img.size,
            category: "reference-images",
            storage_path: img.path,
            thumbnail_url: img.url,
            metadata: { source: "product-link", role: "foto-produk", product_url: adLink.trim() },
          });
          referenceImages.push({ url: img.url, name: img.name, assetId: asset.id });
        }
      }
      const created = await createPipeline({
        idea: idea.trim(),
        productAd: isProductAd
          ? {
              name: adName.trim(),
              pricePromo: adPrice.trim() || undefined,
              benefits: adBenefitsList,
              targetAudience: adTarget.trim() || undefined,
              cta: adCta.trim(),
              presenterVoice: voiceChoice === "wanita" || voiceChoice === "wanita-ceria" ? "wanita" : "pria",
              sourceUrl: adLink.trim() || undefined,
            }
          : undefined,
        notes: notes.trim() || undefined,
        format,
        style,
        platforms,
        voiceChoice,
        referenceImages,
      });
      toast({
        title: "Agen mulai bekerja",
        description:
          "Pipeline berjalan otomatis tahap demi tahap. Hasil review script dan video akhir akan muncul di menu Approval.",
      });
      onClose();
      router.push(`/dashboard/automation/pipeline?id=${created.id}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Terjadi kesalahan.";
      // Error tampil inline di dialog (terlihat di HP), bukan hanya toast.
      setFormError(`Gagal memulai: ${message}`);
      toast({
        title: "Gagal memulai",
        description: message,
        variant: "destructive",
      });
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Video baru"
    >
      <Card className="max-h-[92dvh] w-full max-w-lg space-y-4 overflow-y-auto border border-border bg-card p-4 shadow-xl md:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
              <Clapperboard className="h-5 w-5 text-teal-700" /> Video baru
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Tulis idenya saja. Agen mengerjakan riset, strategi, script, aset,
              produksi video, QC, dan optimasi. Kamu tinggal mereview script dan
              hasil akhir di menu <strong>Approval</strong>.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0"
            aria-label="Tutup"
            onClick={onClose}
            disabled={busy}
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="space-y-2">
          <Label>Gaya video</Label>
          <Select value={style} onValueChange={(v) => { setStyle(v); setVoiceChoice(v === "iklan-produk" ? "pria" : "campuran"); }}>
            <SelectTrigger className="h-12 text-base">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VIDEO_STYLES.map((st) => (
                <SelectItem key={st.id} value={st.id}>
                  {st.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {style === "vegetable-world" && (
            <p className="text-sm text-muted-foreground">
              Gaya ini memakai model video AI dari Pengaturan &gt; Model AI,
              formatnya otomatis horizontal 16:9. Pilot 30 detik (5 adegan x
              6 detik) sudah disiapkan lewat AIport QRIS dengan batas biaya
              dan persetujuanmu sebelum generate berbayar. Bila modelnya
              belum terhubung, agen berhenti jujur di tahap produksi;
              produksi harian tetap animasi 2D bergerak bawaan.
            </p>
          )}
          {isProductAd && (
            <p className="text-sm text-muted-foreground">
              Preset iklan gratis 2D/2.5D: hook 2–3 detik, harga/promo tampil
              di layar, CTA di akhir. Isi data produk di bawah; agen tidak
              boleh mengubah nama, harga, atau CTA-mu.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="new-video-idea">{isProductAd ? "Konsep iklan (opsional)" : "Ide video"}</Label>
          <Textarea
            id="new-video-idea"
            autoFocus
            rows={3}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder={isProductAd ? "Contoh: presenter menunjukkan produk di dapur, nada ceria" : "Contoh: Teknologi AI yang akan mengubah dunia pendidikan"}
            className="text-base"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="new-video-notes">Catatan (opsional)</Label>
          <Textarea
            id="new-video-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Sudut pandang, target penonton, hal yang harus dihindari…"
            className="text-base"
          />
        </div>

        {isProductAd && (
          <div className="space-y-3 rounded-lg border border-border p-3">
            <p className="text-sm font-medium">Data produk</p>
            <div className="space-y-2">
              <Label htmlFor="ad-link">Link produk (opsional, data diambil otomatis)</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="ad-link"
                  value={adLink}
                  onChange={(e) => setAdLink(e.target.value)}
                  placeholder="Tempel link Tokopedia/Shopee/dll"
                  inputMode="url"
                  className="h-12 flex-1 text-base"
                />
                <Button type="button" variant="outline" className="h-12 shrink-0" onClick={() => void fetchFromLink()} disabled={fetchingLink || busy}>
                  {fetchingLink ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Link2 className="mr-2 h-4 w-4" />}
                  {fetchingLink ? "Mengambil…" : "Ambil data"}
                </Button>
              </div>
              {linkMessage && <p className="text-sm text-muted-foreground">{linkMessage}</p>}
              {linkImages.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {linkImages.map((url) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={url} src={url} alt="Foto produk dari link" className="h-16 w-16 rounded-lg object-cover" />
                  ))}
                </div>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="ad-name">Nama produk *</Label>
                <Input id="ad-name" value={adName} onChange={(e) => setAdName(e.target.value)} placeholder="Contoh: Kopi Robusta Lampung 200g" className="h-12 text-base" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ad-price">Harga / promo</Label>
                <Input id="ad-price" value={adPrice} onChange={(e) => setAdPrice(e.target.value)} placeholder="Contoh: Rp49.000, gratis ongkir" className="h-12 text-base" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ad-benefits">Keunggulan * (satu poin per baris, maks 5)</Label>
              <Textarea id="ad-benefits" rows={3} value={adBenefits} onChange={(e) => setAdBenefits(e.target.value)} placeholder={"Biji pilihan sangrai segar\nKemasan zip rapat\nSiap seduh tubruk/espresso"} className="text-base" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="ad-target">Target penonton</Label>
                <Input id="ad-target" value={adTarget} onChange={(e) => setAdTarget(e.target.value)} placeholder="Contoh: pekerja yang ngopi di rumah" className="h-12 text-base" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ad-cta">CTA *</Label>
                <Input id="ad-cta" value={adCta} onChange={(e) => setAdCta(e.target.value)} placeholder="Contoh: Klik link di bio untuk pesan" className="h-12 text-base" />
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="new-video-reference">{isProductAd ? "Foto produk (wajib bila ada)" : "Gambar referensi (opsional)"}</Label>
          <p className="text-sm text-muted-foreground">
            {isProductAd
              ? "Unggah foto produk aslimu (maksimal 6) agar visual iklan memakai produk yang sama di semua adegan dengan gerak 2.5D parallax gratis. Tanpa foto, agen memakai karakter 2D bergerak. Tersimpan di Asset Library."
              : "Unggah gambar buatanmu (mis. dari GPT) sebagai patokan karakter dan latar. Agen memakai gambar itu sebagai dasar adegan dengan gerak 2.5D parallax, bukan menggambar ulang karakter generik. Maksimal 6 gambar, tersimpan di Asset Library."}
          </p>
          <label
            htmlFor="new-video-reference"
            className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 text-sm"
          >
            <ImagePlus className="h-5 w-5 shrink-0 text-teal-700" />
            {refFiles.length
              ? `${refFiles.length} ${isProductAd ? "foto produk" : "gambar referensi"} dipilih`
              : isProductAd ? "Pilih foto produk" : "Pilih gambar referensi"}
          </label>
          <input
            id="new-video-reference"
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            disabled={busy}
            onChange={(e) =>
              setRefFiles(Array.from(e.target.files ?? []).slice(0, 6))
            }
          />
          {refFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {refFiles.map((f) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={f.name + f.size}
                  src={URL.createObjectURL(f)}
                  alt={f.name}
                  className="h-16 w-16 rounded-lg object-cover"
                />
              ))}
            </div>
          )}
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
          <p className="text-sm text-muted-foreground">
            Berlaku untuk iklan dan film: suara manusia dewasa, bukan suara
            karakter kartun/anime. Campuran membagi pria/wanita per karakter.
          </p>
        </div>

        <div className="space-y-2">
          <Label>Format</Label>
          <Select value={format} onValueChange={setFormat}>
            <SelectTrigger className="h-12 text-base">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FORMATS.map((f) => (
                <SelectItem key={f} value={f}>
                  {f}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>Platform tujuan</Label>
          <PipelinePlatformPicker platforms={platforms} onChange={setPlatforms} disabled={busy} />
        </div>

        <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
          Setelah dimulai, kamu diarahkan ke halaman status pipeline. Badge menu
          Approval menunjukkan jumlah hasil yang menunggu review-mu. Tidak ada
          yang diterbitkan tanpa persetujuanmu.
        </p>

        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm font-medium text-destructive"
          >
            {formError}
          </p>
        ) : missing.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            Untuk mulai, isi dulu: {missing.join(", ")}.
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" className="h-12" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button className="h-12" onClick={() => void start()} disabled={busy}>
            {busy ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Play className="mr-2 h-4 w-4" />
            )}
            {busy ? "Memulai…" : "Mulai, agen yang kerjakan"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
