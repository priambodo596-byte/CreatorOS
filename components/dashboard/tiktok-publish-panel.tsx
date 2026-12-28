"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Music2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  tiktokStatus,
  tiktokUploadStatus,
  uploadToTikTok,
  type TikTokStatus,
} from "@/lib/tiktok";

const PRIVACY_OPTIONS = [
  { value: "SELF_ONLY", label: "Privat (hanya saya) — wajib sebelum app lulus audit TikTok" },
  { value: "PUBLIC_TO_EVERYONE", label: "Publik (semua orang) — setelah audit TikTok lulus" },
  { value: "MUTUAL_FOLLOW_FRIENDS", label: "Teman yang saling follow" },
  { value: "FOLLOWER_OF_CREATOR", label: "Follower" },
];

export function TikTokPublishPanel({ draft }: {
  draft: {
    title: string;
    description: string;
    hashtags: string[];
    video_url: string | null;
    metadata?: Record<string, any> | null;
  };
}) {
  const { toast } = useToast();
  const [status, setStatus] = useState<TikTokStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"draft" | "direct">("draft");
  const [privacy, setPrivacy] = useState("SELF_ONLY");
  const [caption, setCaption] = useState("");
  const [aiLabel, setAiLabel] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [publishId, setPublishId] = useState<string | null>(null);

  useEffect(() => {
    tiktokStatus()
      .then(setStatus)
      .catch(() => setStatus(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const tags = draft.hashtags?.length
      ? "\n\n" + draft.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")
      : "";
    const prepared = draft.metadata?.tiktok_caption;
    setCaption(
      typeof prepared === "string" && prepared.trim()
        ? prepared
        : [draft.title, draft.description].filter(Boolean).join("\n\n") + tags,
    );
    // Caption awal dari draft; sesudah itu milik Rio untuk diubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.title]);

  const conn = status?.connection ?? null;
  const ready = Boolean(conn && draft.video_url);

  return (
    <div className="mt-4 rounded-xl border border-border bg-muted/20 p-4 text-left">
      <div className="flex flex-wrap items-center gap-2">
        <Music2 className="h-4 w-4 shrink-0 text-primary" />
        <p className="text-sm font-medium">Tujuan tambahan: TikTok</p>
        {Array.isArray(draft.metadata?.platforms) &&
          draft.metadata.platforms.includes("tiktok") && (
            <Badge variant="secondary">Dipilih di Video baru</Badge>
          )}
        {loading ? (
          <Badge variant="secondary">Memeriksa…</Badge>
        ) : conn ? (
          <Badge variant="secondary" className="bg-success/10 text-success">
            Terhubung{conn.display_name ? ` (${conn.display_name})` : ""}
          </Badge>
        ) : (
          <Badge variant="secondary" className="bg-warning/15 text-warning">Belum terhubung</Badge>
        )}
      </div>

      {!loading && !conn && (
        <p className="mt-2 text-xs text-muted-foreground">
          TikTok belum terhubung ke CreatorOS.{" "}
          <Link className="text-primary underline" href="/dashboard/automation/integrations?tab=tiktok">
            Buka Pusat Integrasi &gt; TikTok
          </Link>{" "}
          untuk langkah menyambungkannya (buat app TikTok for Developers, tempel
          client key/secret, lalu hubungkan akun).
        </p>
      )}

      {!loading && conn && (
        <div className="mt-3 space-y-3">
          <div>
            <p className="text-xs text-muted-foreground">Cara kirim</p>
            <Select value={mode} onValueChange={(v) => setMode(v as "draft" | "direct")}>
              <SelectTrigger className="mt-1 min-h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft ke inbox TikTok (selesaikan di aplikasi TikTok)</SelectItem>
                <SelectItem value="direct">Direct post dari CreatorOS</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {mode === "direct" && (
            <div>
              <p className="text-xs text-muted-foreground">Privasi postingan</p>
              <Select value={privacy} onValueChange={setPrivacy}>
                <SelectTrigger className="mt-1 min-h-11 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIVACY_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">
                App yang belum lulus audit Content Posting API TikTok hanya boleh
                privat dan akun harus privat saat posting; pilihan lain akan ditolak TikTok.
              </p>
            </div>
          )}
          <div>
            <p className="text-xs text-muted-foreground">
              Caption TikTok{mode === "draft" ? " (catatan di CreatorOS; caption final ditulis di aplikasi TikTok)" : ""}
            </p>
            <Textarea
              className="mt-1 min-h-24"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 shrink-0"
              checked={aiLabel}
              onChange={(e) => setAiLabel(e.target.checked)}
            />
            <span>Disclosure AI di caption + label konten AI TikTok (direct post)</span>
          </label>
          {!draft.video_url && (
            <p className="text-xs text-warning">File video draft belum ada, jadi belum bisa dikirim ke TikTok.</p>
          )}
          <Button
            className="min-h-11 w-full"
            disabled={!ready || busy}
            onClick={async () => {
              const target = mode === "draft"
                ? "draft inbox TikTok"
                : `direct post TikTok (${privacy})`;
              if (!window.confirm(`Kirim video ini ke ${target} akun "${conn.display_name ?? "TikTok"}"?`)) return;
              setBusy(true);
              setResult(null);
              try {
                const r = await uploadToTikTok({
                  mode,
                  videoUrl: draft.video_url as string,
                  caption,
                  privacyLevel: privacy,
                  aiLabel,
                });
                setPublishId(r.publishId);
                setResult(`${r.note} Status: ${r.status}.`);
                toast({ title: "Video terkirim ke TikTok", description: r.note });
              } catch (e: any) {
                toast({ title: "Upload TikTok gagal", description: e?.message, variant: "destructive" });
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Music2 className="mr-2 h-4 w-4" />}
            {mode === "draft" ? "Kirim draft ke TikTok" : "Direct post ke TikTok"}
          </Button>
          {result && <p className="break-words text-xs">{result}</p>}
          {publishId && (
            <Button
              variant="outline"
              className="min-h-11 w-full"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await tiktokUploadStatus(publishId);
                  setResult(`Status TikTok: ${r.status}${r.failReason ? ` (${r.failReason})` : ""}.`);
                } catch (e: any) {
                  toast({ title: "Cek status gagal", description: e?.message, variant: "destructive" });
                } finally {
                  setBusy(false);
                }
              }}
            >
              Cek status upload TikTok
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
