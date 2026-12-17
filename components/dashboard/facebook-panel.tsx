"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Facebook, Loader2, Plug, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  disconnectFacebook,
  exchangeFacebookCode,
  facebookStatus,
  selectFacebookPage,
  startFacebookOAuth,
  type FacebookStatus,
} from "@/lib/facebook";

const REDIRECT_URI =
  "https://creatoros-rio-baru.netlify.app/dashboard/automation/integrations";

export function FacebookPanel() {
  const { toast } = useToast();
  const [status, setStatus] = useState<FacebookStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStatus(await facebookStatus());
    } catch (e: any) {
      setError(e?.message ?? "Status Facebook gagal dibaca.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Callback OAuth Meta (?code=&state=fb_...). State berawalan fb_ membedakan
  // dari callback YouTube di halaman yang sama.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    if (!code || !state?.startsWith("fb_")) return;
    const stored = sessionStorage.getItem("facebook_oauth_state");
    const clean = () => {
      const url = new URL(window.location.href);
      ["code", "state", "error"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, "", url.toString());
      sessionStorage.removeItem("facebook_oauth_state");
    };
    if (stored && stored !== state) {
      toast({ title: "Hubungkan Facebook gagal", description: "State OAuth tidak cocok. Coba lagi.", variant: "destructive" });
      clean();
      return;
    }
    (async () => {
      setBusy(true);
      try {
        const r = await exchangeFacebookCode(code);
        toast({
          title: "Facebook Page terhubung",
          description: r.pages?.length
            ? `${r.pages.length} Page ditemukan. Pilih Page tujuan di bawah.`
            : "Login berhasil, tapi tidak ada Page yang kamu kelola.",
        });
        clean();
        await refresh();
      } catch (e: any) {
        toast({ title: "Hubungkan Facebook gagal", description: e?.message ?? "Kesalahan tidak dikenal.", variant: "destructive" });
        clean();
      } finally {
        setBusy(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const conn = status?.connection ?? null;
  const configured = status?.configured ?? false;

  return (
    <div className="space-y-4">
      <Card className="bg-card border border-border shadow-xs p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Facebook className="h-5 w-5 shrink-0 text-primary" />
          <h2 className="font-display text-lg font-semibold">Facebook</h2>
          {loading ? (
            <Badge variant="secondary">Memeriksa…</Badge>
          ) : conn ? (
            <Badge variant="secondary" className="bg-success/10 text-success">Page terhubung</Badge>
          ) : configured ? (
            <Badge variant="secondary">Siap dihubungkan</Badge>
          ) : (
            <Badge variant="secondary" className="bg-warning/15 text-warning">Menunggu aplikasi Meta</Badge>
          )}
        </div>

        <div className="mt-4 space-y-3 text-sm">
          <div className="rounded-lg border border-border/50 bg-background/30 p-3">
            <p className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                <span className="font-medium">Profil pribadi Antonius Prio terhubung lewat Muse</span>{" "}
                (diperiksa 17 Des 2026). Muse bisa publish ke profilmu setelah kamu menyetujui.
                Ini jalur yang selama ini dipakai.
              </span>
            </p>
            <p className="mt-2 flex items-start gap-2">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>
                API resmi Meta (Graph API) <span className="font-medium">tidak bisa publish ke profil pribadi</span>,
                hanya ke <span className="font-medium">Facebook Page</span> yang kamu kelola.
                Koneksi di bawah ini untuk Page, supaya CreatorOS sendiri bisa publish/jadwal ke Page
                setelah approval-mu di Publishing.
              </span>
            </p>
          </div>

          {error && <p className="text-destructive">{error}</p>}

          {!loading && !configured && (
            <div className="rounded-lg border border-border/50 bg-background/30 p-4">
              <p className="font-medium">Langkahmu berikutnya (sekali saja, ±10 menit)</p>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-muted-foreground">
                <li>
                  Buka{" "}
                  <a className="text-primary underline" href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">
                    developers.facebook.com/apps
                  </a>{" "}
                  dan login dengan akun Facebook Antonius Prio.
                </li>
                <li>Klik <span className="font-medium text-foreground">Create App</span>, pilih tipe <span className="font-medium text-foreground">Other</span> lalu <span className="font-medium text-foreground">Business</span>, beri nama misalnya <span className="font-medium text-foreground">CreatorOS Rio</span>.</li>
                <li>Di dashboard aplikasi, tambah produk <span className="font-medium text-foreground">Facebook Login</span>, lalu buka Facebook Login &gt; Settings.</li>
                <li>
                  Isi <span className="font-medium text-foreground">Valid OAuth Redirect URIs</span> persis dengan:
                  <span className="mt-1 block break-all rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">{status?.redirectUri || REDIRECT_URI}</span>
                </li>
                <li>
                  Izin yang akan diminta CreatorOS:{" "}
                  <span className="font-mono text-xs">pages_show_list</span>,{" "}
                  <span className="font-mono text-xs">pages_read_engagement</span>,{" "}
                  <span className="font-mono text-xs">pages_manage_posts</span>.
                  Untuk Page milikmu sendiri sebagai admin aplikasi, mode Development sudah cukup;
                  App Review hanya perlu bila aplikasi dipakai orang lain.
                </li>
                <li>
                  Di <span className="font-medium text-foreground">App settings &gt; Basic</span>, salin <span className="font-medium text-foreground">App ID</span> dan <span className="font-medium text-foreground">App Secret</span>,
                  lalu berikan ke Muse lewat <span className="font-medium text-foreground">kartu entri aman</span> yang Muse kirim —
                  jangan kirim lewat chat. Muse memasangnya sebagai secret server, tidak pernah tampil di browser.
                </li>
                <li>Setelah itu tombol <span className="font-medium text-foreground">Hubungkan Facebook Page</span> di sini aktif: kamu login, setujui izin, lalu pilih Page tujuan.</li>
              </ol>
              <p className="mt-3 text-xs text-muted-foreground">
                Catatan: Page ancelcius dan Music DJ sudah kamu hapus 15 Des 2026. Pemeriksaan 17 Des 2026
                menunjukkan satu Page yang masih kamu kelola, Gaming SQUAT (penghapusannya waktu itu belum tuntas).
                CreatorOS tidak membuat Page baru dan tidak mengubah pengaturan akunmu.
              </p>
            </div>
          )}

          {!loading && configured && !conn && (
            <Button className="min-h-11" disabled={busy} onClick={async () => {
              setBusy(true);
              try { await startFacebookOAuth(); }
              catch (e: any) { toast({ title: "Gagal memulai OAuth", description: e?.message, variant: "destructive" }); setBusy(false); }
            }}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plug className="mr-2 h-4 w-4" />}
              Hubungkan Facebook Page
            </Button>
          )}

          {!loading && conn && (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Terhubung sebagai <span className="font-medium text-foreground">{conn.fb_user_name}</span>.
                {conn.pages.length === 0
                  ? " Tidak ada Page yang kamu kelola, jadi belum ada tujuan publish."
                  : " Pilih Page tujuan publish:"}
              </p>
              {conn.pages.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={conn.selected_page_id ?? undefined}
                    onValueChange={async (pageId) => {
                      setBusy(true);
                      try {
                        await selectFacebookPage(pageId);
                        toast({ title: "Page tujuan disimpan" });
                        await refresh();
                      } catch (e: any) {
                        toast({ title: "Gagal menyimpan Page", description: e?.message, variant: "destructive" });
                      } finally { setBusy(false); }
                    }}
                  >
                    <SelectTrigger className="min-h-11 w-full max-w-sm">
                      <SelectValue placeholder="Pilih Page" />
                    </SelectTrigger>
                    <SelectContent>
                      {conn.pages.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="ghost" className="min-h-11" disabled={busy} onClick={async () => {
                    if (!window.confirm("Putuskan koneksi Facebook Page dari CreatorOS?")) return;
                    setBusy(true);
                    try { await disconnectFacebook(); toast({ title: "Facebook Page diputuskan" }); await refresh(); }
                    catch (e: any) { toast({ title: "Gagal memutuskan", description: e?.message, variant: "destructive" }); }
                    finally { setBusy(false); }
                  }}>
                    Putuskan
                  </Button>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Publish ke Page dilakukan dari menu Publishing, langkah Publikasikan, dan hanya setelah
                kamu menekan tombolnya. Label AI native Facebook tidak bisa dipasang lewat API;
                disclosure AI ditulis di caption.
              </p>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
