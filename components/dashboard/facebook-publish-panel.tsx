"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Facebook, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  facebookStatus,
  publishToFacebookPage,
  type FacebookStatus,
} from "@/lib/facebook";

export function FacebookPublishPanel({ draft }: {
  draft: {
    title: string;
    description: string;
    hashtags: string[];
    video_url: string | null;
  };
}) {
  const { toast } = useToast();
  const [status, setStatus] = useState<FacebookStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageId, setPageId] = useState<string>("");
  const [caption, setCaption] = useState("");
  const [schedule, setSchedule] = useState("");
  const [aiLabel, setAiLabel] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    facebookStatus()
      .then((s) => {
        setStatus(s);
        setPageId(s.connection?.selected_page_id ?? s.connection?.pages[0]?.id ?? "");
      })
      .catch(() => setStatus(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const tags = draft.hashtags?.length
      ? "\n\n" + draft.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")
      : "";
    setCaption([draft.title, draft.description].filter(Boolean).join("\n\n") + tags);
    // Caption awal dari draft; sesudah itu milik Rio untuk diubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.title]);

  const conn = status?.connection ?? null;
  const ready = Boolean(conn && pageId && draft.video_url);

  return (
    <div className="mt-4 rounded-xl border border-border bg-muted/20 p-4 text-left">
      <div className="flex flex-wrap items-center gap-2">
        <Facebook className="h-4 w-4 shrink-0 text-primary" />
        <p className="text-sm font-medium">Tujuan tambahan: Facebook Page</p>
        {loading ? (
          <Badge variant="secondary">Memeriksa…</Badge>
        ) : conn ? (
          <Badge variant="secondary" className="bg-success/10 text-success">Page terhubung</Badge>
        ) : (
          <Badge variant="secondary" className="bg-warning/15 text-warning">Belum terhubung</Badge>
        )}
      </div>

      {!loading && !conn && (
        <p className="mt-2 text-xs text-muted-foreground">
          Facebook Page belum terhubung ke CreatorOS. Profil pribadi Antonius Prio tetap bisa
          dipublish lewat Muse dengan approval-mu; API resmi Meta hanya untuk Page.{" "}
          <Link className="text-primary underline" href="/dashboard/automation/integrations?tab=facebook">
            Buka Pusat Integrasi &gt; Facebook
          </Link>{" "}
          untuk langkah menyambungkannya.
        </p>
      )}

      {!loading && conn && (
        <div className="mt-3 space-y-3">
          <div>
            <p className="text-xs text-muted-foreground">Page tujuan</p>
            <Select value={pageId || undefined} onValueChange={setPageId}>
              <SelectTrigger className="mt-1 min-h-11 w-full">
                <SelectValue placeholder="Pilih Page" />
              </SelectTrigger>
              <SelectContent>
                {conn.pages.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Caption Facebook</p>
            <Textarea
              className="mt-1 min-h-24"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Jadwal (kosongkan = terbit sekarang)</p>
              <Input
                type="datetime-local"
                className="mt-1 min-h-11"
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
              />
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0"
                checked={aiLabel}
                onChange={(e) => setAiLabel(e.target.checked)}
              />
              <span>Disclosure AI di caption</span>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            Label AI native Facebook tidak bisa dipasang lewat API resmi; disclosure AI ditulis
            di caption. Video hanya terkirim setelah kamu menekan tombol di bawah dan menyetujuinya.
          </p>
          {!draft.video_url && (
            <p className="text-xs text-warning">File video draft belum ada, jadi belum bisa dikirim ke Facebook.</p>
          )}
          <Button
            className="min-h-11 w-full"
            disabled={!ready || busy}
            onClick={async () => {
              const pageName = conn.pages.find((p) => p.id === pageId)?.name ?? "Page";
              const when = schedule
                ? `dijadwalkan ${new Date(schedule).toLocaleString("id-ID")}`
                : "terbit sekarang";
              if (!window.confirm(`Kirim video ini ke Facebook Page "${pageName}", ${when}?`)) return;
              setBusy(true);
              setResult(null);
              try {
                const r = await publishToFacebookPage({
                  pageId,
                  videoUrl: draft.video_url as string,
                  title: draft.title,
                  caption,
                  scheduledAt: schedule ? new Date(schedule).toISOString() : null,
                  aiLabel,
                });
                setResult(r.url);
                toast({
                  title: r.scheduled ? "Terjadwal di Facebook Page" : "Terbit di Facebook Page",
                  description: r.url,
                });
              } catch (e: any) {
                toast({ title: "Publish Facebook gagal", description: e?.message, variant: "destructive" });
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Facebook className="mr-2 h-4 w-4" />}
            {schedule ? "Jadwalkan ke Facebook Page" : "Publikasikan ke Facebook Page"}
          </Button>
          {result && (
            <p className="break-all text-xs">
              Hasil:{" "}
              <a className="text-primary underline" href={result} target="_blank" rel="noreferrer">{result}</a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
