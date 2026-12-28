"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Music2,
  Plug,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  deleteTikTokCredentials,
  disconnectTikTok,
  exchangeTikTokCode,
  saveTikTokCredentials,
  startTikTokOAuth,
  tiktokStatus,
  tiktokUploadStatus,
  type TikTokAppMode,
  type TikTokStatus,
} from "@/lib/tiktok";

const STATUS_LABEL: Record<string, string> = {
  PUBLISH_COMPLETE: "Selesai terbit",
  SEND_TO_USER_INBOX: "Terkirim ke inbox TikTok (draft)",
  PROCESSING_UPLOAD: "Sedang diunggah",
  PROCESSING_DOWNLOAD: "TikTok sedang memproses",
  FAILED: "Gagal",
};

export function TikTokPanel() {
  const { toast } = useToast();
  const [status, setStatus] = useState<TikTokStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientKey, setClientKey] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [appMode, setAppMode] = useState<TikTokAppMode>("sandbox");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await tiktokStatus();
      setStatus(s);
      if (s.clientKey) setClientKey(s.clientKey);
      if (s.mode) setAppMode(s.mode);
    } catch (e: any) {
      setError(e?.message ?? "Status TikTok gagal dibaca.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Callback Login Kit (?code=&state=tt_...). State berawalan tt_
  // membedakan dari callback YouTube/Facebook di halaman yang sama.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const oauthError = params.get("error_description") || params.get("error");
    if (!state?.startsWith("tt_")) return;
    const clean = () => {
      const url = new URL(window.location.href);
      ["code", "state", "error", "error_description", "scopes"].forEach((k) =>
        url.searchParams.delete(k),
      );
      window.history.replaceState({}, "", url.toString());
      sessionStorage.removeItem("tiktok_oauth_state");
    };
    if (oauthError) {
      setError(`Hubungkan TikTok belum selesai: ${oauthError}. Ketuk Hubungkan TikTok lagi dan setujui izinnya.`);
      clean();
      return;
    }
    if (!code) return;
    const stored = sessionStorage.getItem("tiktok_oauth_state");
    if (stored && stored !== state) {
      toast({ title: "Hubungkan TikTok gagal", description: "State OAuth tidak cocok. Coba lagi.", variant: "destructive" });
      clean();
      return;
    }
    (async () => {
      setBusy(true);
      try {
        const r = await exchangeTikTokCode(code);
        toast({
          title: "TikTok terhubung",
          description: r.displayName
            ? `Akun ${r.displayName} terhubung. Upload dari Pusat Upload.`
            : "Akun TikTok terhubung. Upload dari Pusat Upload.",
        });
        clean();
        await refresh();
      } catch (e: any) {
        setError(`Hubungkan TikTok gagal: ${e?.message ?? "Kesalahan tidak dikenal."}`);
        toast({ title: "Hubungkan TikTok gagal", description: e?.message, variant: "destructive" });
        clean();
      } finally {
        setBusy(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pasteInto = async (setter: (v: string) => void, label: string) => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setter(text.trim());
      else toast({ title: "Clipboard kosong", description: `Salin dulu ${label} dari TikTok for Developers.` });
    } catch {
      toast({ title: "Tempel otomatis tidak diizinkan browser", description: "Tekan lama kolomnya lalu pilih Tempel." });
    }
  };

  const save = async () => {
    if (!clientKey.trim() || !clientSecret.trim()) {
      toast({ title: "Client key/secret kosong", description: "Isi keduanya dari app TikTok for Developers.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const r = await saveTikTokCredentials(clientKey.trim(), clientSecret.trim(), appMode);
      setClientSecret("");
      setShowSecret(false);
      toast({
        title: `Client key/secret TikTok ${appMode === "production" ? "Production" : "Sandbox"} tersimpan`,
        description: r.connectionReset
          ? "Key/mode berubah, koneksi TikTok lama diputus. Ketuk Hubungkan TikTok untuk menghubungkan ulang dengan pasangan baru."
          : "Tombol Hubungkan TikTok sekarang aktif. Secret tidak ditampilkan lagi.",
      });
      await refresh();
    } catch (e: any) {
      toast({ title: "Gagal menyimpan kredensial TikTok", description: e?.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const conn = status?.connection ?? null;
  const configured = status?.configured ?? false;
  const redirectUri =
    status?.redirectUri ??
    "https://creatoros.biz.id/dashboard/automation/integrations";

  return (
    <div className="space-y-4">
      <Card className="bg-card border border-border shadow-xs p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Music2 className="h-5 w-5 shrink-0 text-primary" />
          <h2 className="font-display text-lg font-semibold">TikTok</h2>
          {loading ? (
            <Badge variant="secondary">Memeriksa…</Badge>
          ) : conn ? (
            <Badge variant="secondary" className="bg-success/10 text-success">Terhubung</Badge>
          ) : configured ? (
            <Badge variant="secondary">Siap dihubungkan</Badge>
          ) : (
            <Badge variant="secondary" className="bg-warning/15 text-warning">Belum terhubung</Badge>
          )}
          {!loading && configured && status?.mode === "production" && (
            <Badge variant="secondary" className="bg-success/10 text-success">Production disetujui</Badge>
          )}
          {!loading && configured && status?.mode === "sandbox" && (
            <Badge variant="secondary">Sandbox</Badge>
          )}
        </div>

        <div className="mt-4 space-y-3 text-sm">
          <p className="text-muted-foreground">
            Sambungan resmi TikTok (Login Kit + Content Posting API): upload
            video sebagai <span className="font-medium text-foreground">draft ke inbox TikTok</span> atau{" "}
            <span className="font-medium text-foreground">direct post</span> dari Pusat Upload,
            hanya setelah kamu menekan tombolnya. Tidak ada yang terbit otomatis.
          </p>
          <p className="flex items-start gap-2 rounded-lg border border-border/50 bg-background/30 p-3">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span className="text-muted-foreground">
              Aturan TikTok: app yang belum lulus audit Content Posting API hanya
              boleh direct post <span className="font-medium text-foreground">privat (SELF_ONLY)</span> dan
              akun harus privat saat posting. Draft ke inbox tidak kena batas itu:
              kamu selesaikan postingnya di aplikasi TikTok. Setelah app lulus
              audit, direct post bisa publik.
            </span>
          </p>

          {error && <p className="text-destructive">{error}</p>}

          {!loading && !configured && (
            <div className="rounded-lg border border-border/50 bg-background/30 p-4">
              <p className="flex items-center gap-2 font-medium">
                <KeyRound className="h-4 w-4 shrink-0 text-primary" />
                Langkah 1: buat app TikTok (sekali saja)
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>
                  Buka{" "}
                  <a className="text-primary underline" href="https://developers.tiktok.com" target="_blank" rel="noreferrer">
                    TikTok for Developers
                  </a>
                  , login dengan akun TikTok-mu, lalu Manage apps &gt; Connect an app / Create app.
                </li>
                <li>Isi nama app (mis. CreatorOS Rio), kategori, deskripsi, Terms of Service URL <span className="font-medium text-foreground">https://creatoros.biz.id/terms</span> dan Privacy Policy URL <span className="font-medium text-foreground">https://creatoros.biz.id/privacy</span>. Web/Desktop URL isi domain saja: <span className="font-medium text-foreground">https://creatoros.biz.id</span></li>
                <li>Tambahkan produk <span className="font-medium text-foreground">Login Kit</span> dan <span className="font-medium text-foreground">Content Posting API</span>. Di Content Posting API nyalakan <span className="font-medium text-foreground">Direct Post</span>.</li>
                <li>
                  Di Login Kit, daftarkan Redirect URI persis ini:
                  <span className="mt-1 block break-all rounded bg-muted px-2 py-1 font-mono text-xs text-foreground">{redirectUri}</span>
                </li>
                <li>Minta scope <span className="font-medium text-foreground">user.info.basic</span>, <span className="font-medium text-foreground">video.upload</span> (draft), dan <span className="font-medium text-foreground">video.publish</span> (direct post), lalu submit app untuk review TikTok. Untuk analitik (follower, views per video) tambahkan juga produk <span className="font-medium text-foreground">Display API</span> + scope <span className="font-medium text-foreground">user.info.stats</span> dan <span className="font-medium text-foreground">video.list</span>, submit review lagi, lalu hubungkan ulang dengan tombol Hubungkan + Analitik.</li>
                <li>Sebelum review lulus, buat <span className="font-medium text-foreground">Sandbox</span> di app itu: produk, scope, dan Redirect URI yang sama, tambahkan akun TikTok-mu sebagai <span className="font-medium text-foreground">Target user</span>, lalu Apply changes.</li>
                <li>Salin pasangan <span className="font-medium text-foreground">Client key + Client secret Sandbox</span> (client key sandbox diawali <span className="font-medium text-foreground">sb</span>), tempel di bawah. Key production app utama baru dipakai setelah review lulus; memakainya sebelum itu ditolak TikTok dengan error client_key. Jangan kirim lewat chat.</li>
              </ol>
            </div>
          )}

          {!loading && status?.canManageCredentials && (
            <div className="rounded-lg border border-border/50 bg-background/30 p-4">
              <p className="flex items-center gap-2 font-medium">
                <KeyRound className={`h-4 w-4 shrink-0 ${configured ? "text-success" : "text-primary"}`} />
                {configured ? "Client key/secret tersimpan di server" : "Langkah 2: tempel client key & secret"}
              </p>
              <p className="mt-1 text-muted-foreground">
                {configured
                  ? "Secret tersimpan terenkripsi dan tidak ditampilkan. Untuk mengganti, tempel pasangan baru lalu simpan."
                  : "Keduanya disimpan terenkripsi di server CreatorOS. Secret tidak pernah ditampilkan lagi setelah disimpan."}
              </p>
              {configured && status?.clientKey && status.mode === "sandbox" && !status.clientKey.startsWith("sb") && (
                <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-300">
                  Mode Sandbox, tapi client key tersimpan key Production (diawali aw). Pakai pasangan
                  Client key + secret dari tab Sandbox, atau ganti mode ke Production bila app sudah lulus review.
                </p>
              )}
              {configured && status?.clientKey && status.mode === "production" && status.clientKey.startsWith("sb") && (
                <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-300">
                  Mode Production, tapi client key tersimpan key Sandbox (diawali sb). Pakai pasangan
                  Client key + secret Production, atau ganti mode ke Sandbox.
                </p>
              )}
              <div className="mt-3 space-y-3">
                <div>
                  <p className="font-medium">Mode app TikTok</p>
                  <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Mode app TikTok">
                    {([
                      ["sandbox", "Sandbox", "Sebelum app lulus review, key diawali sb"],
                      ["production", "Production", "App sudah lulus review, key diawali aw"],
                    ] as const).map(([value, label, hint]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={appMode === value}
                        onClick={() => setAppMode(value)}
                        className={`min-h-14 rounded-lg border px-3 py-2 text-left ${
                          appMode === value
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        <span className="block font-medium">{label}</span>
                        <span className="block text-xs">{hint}</span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Mengganti mode atau client key memutus koneksi TikTok lama; hubungkan ulang setelah menyimpan.
                  </p>
                </div>
                <div>
                  <label htmlFor="tiktok-client-key" className="block font-medium">Client key</label>
                  <input
                    id="tiktok-client-key"
                    value={clientKey}
                    onChange={(e) => setClientKey(e.target.value)}
                    placeholder="Tempel client key di sini"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="mt-1 h-14 w-full rounded-lg border border-border bg-background px-4 text-base text-foreground outline-none focus:border-primary"
                  />
                  <Button type="button" variant="outline" className="mt-2 min-h-11" onClick={() => pasteInto(setClientKey, "client key")}>
                    <ClipboardPaste className="mr-2 h-4 w-4" /> Tempel client key
                  </Button>
                  {clientKey.trim() && appMode === "sandbox" && clientKey.trim().startsWith("aw") && (
                    <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
                      Mode Sandbox dipilih, tapi key ini key Production (diawali aw). Pakai key Sandbox
                      diawali sb, atau ganti mode ke Production bila app sudah lulus review.
                    </p>
                  )}
                  {clientKey.trim() && appMode === "production" && clientKey.trim().startsWith("sb") && (
                    <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
                      Mode Production dipilih, tapi key ini key Sandbox (diawali sb). Pakai key Production
                      diawali aw, atau ganti mode ke Sandbox.
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="tiktok-client-secret" className="block font-medium">Client secret</label>
                  <input
                    id="tiktok-client-secret"
                    type={showSecret ? "text" : "password"}
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                    placeholder={configured ? "Tempel client secret baru untuk mengganti" : "Tempel client secret di sini"}
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="mt-1 h-14 w-full rounded-lg border border-border bg-background px-4 text-base text-foreground outline-none focus:border-primary"
                  />
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => pasteInto(setClientSecret, "client secret")}>
                      <ClipboardPaste className="mr-2 h-4 w-4" /> Tempel
                    </Button>
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => setShowSecret((v) => !v)}>
                      {showSecret ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                      {showSecret ? "Sembunyikan" : "Tampilkan"}
                    </Button>
                  </div>
                </div>
                <Button type="button" className="min-h-12 w-full text-base" disabled={saving || !clientKey.trim() || !clientSecret.trim()} onClick={save}>
                  {saving ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <KeyRound className="mr-2 h-5 w-5" />}
                  {configured ? "Ganti client key/secret" : "Simpan client key/secret"}
                </Button>
                {configured && (
                  <Button type="button" variant="ghost" className="min-h-11 w-full text-destructive" disabled={saving} onClick={async () => {
                    if (!window.confirm("Hapus client key/secret TikTok dari server? Koneksi TikTok tidak bisa dibuat sampai ditempel lagi.")) return;
                    setSaving(true);
                    try {
                      await deleteTikTokCredentials();
                      setClientKey("");
                      setClientSecret("");
                      toast({ title: "Kredensial TikTok dihapus dari server" });
                      await refresh();
                    } catch (e: any) {
                      toast({ title: "Gagal menghapus kredensial", description: e?.message, variant: "destructive" });
                    } finally { setSaving(false); }
                  }}>
                    <Trash2 className="mr-2 h-4 w-4" /> Hapus client key/secret
                  </Button>
                )}
                <p className="break-all text-xs text-muted-foreground">
                  Redirect URI yang harus terdaftar di Login Kit: {redirectUri}
                </p>
              </div>
            </div>
          )}

          {!loading && !status?.canManageCredentials && !configured && (
            <p className="rounded-lg bg-muted px-3 py-2 text-muted-foreground">
              Hanya akun pemilik yang boleh menempel client key/secret TikTok.
            </p>
          )}

          {!loading && configured && !conn && (
            <div className="space-y-2">
              <p className="font-medium">Langkah 3: hubungkan akun TikTok</p>
              <div className="flex flex-wrap gap-2">
                <Button className="min-h-11" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await startTikTokOAuth("direct"); }
                  catch (e: any) { toast({ title: "Gagal memulai login TikTok", description: e?.message, variant: "destructive" }); setBusy(false); }
                }}>
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plug className="mr-2 h-4 w-4" />}
                  Hubungkan TikTok (draft + direct post)
                </Button>
                <Button variant="outline" className="min-h-11" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await startTikTokOAuth("analytics"); }
                  catch (e: any) { toast({ title: "Gagal memulai login TikTok", description: e?.message, variant: "destructive" }); setBusy(false); }
                }}>
                  Hubungkan + Analitik
                </Button>
                <Button variant="outline" className="min-h-11" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await startTikTokOAuth("draft"); }
                  catch (e: any) { toast({ title: "Gagal memulai login TikTok", description: e?.message, variant: "destructive" }); setBusy(false); }
                }}>
                  Hubungkan untuk draft saja
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Tombol pertama meminta izin video.upload + video.publish; pakai
                draft saja bila scope video.publish belum disetujui TikTok untuk app-mu.
                Hubungkan + Analitik juga meminta user.info.stats + video.list
                (Display API) supaya Agen Analitik bisa membaca follower dan
                views per video; scope itu harus sudah ditambah + lulus review
                di app TikTok, kalau belum login akan ditolak TikTok.
              </p>
            </div>
          )}

          {!loading && conn && (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                Terhubung sebagai{" "}
                <span className="font-medium text-foreground">{conn.display_name ?? "akun TikTok"}</span>
                {conn.scopes ? <> · izin: {conn.scopes}</> : null}. Upload video dari
                Pusat Upload, panel TikTok, setelah kamu menekan tombolnya.
              </p>
              {status?.analyticsReady ? (
                <p className="rounded-lg border border-teal-700/30 bg-teal-700/5 px-3 py-2 text-sm">
                  Analitik TikTok terkonfigurasi (user.info.stats + video.list):
                  Agen Analitik dan menu Analitik membaca follower, likes, dan
                  views per video dari API TikTok.
                </p>
              ) : (
                <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                  Analitik TikTok belum terkonfigurasi: izin sekarang hanya posting,
                  belum ada angka follower/views. Di TikTok for Developers tambahkan
                  produk Display API + scope user.info.stats dan video.list, submit
                  review, lalu ketuk Hubungkan + Analitik di bawah.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="min-h-11" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await startTikTokOAuth("direct"); }
                  catch (e: any) { toast({ title: "Gagal memulai login TikTok", description: e?.message, variant: "destructive" }); setBusy(false); }
                }}>
                  Hubungkan ulang (izin baru)
                </Button>
                <Button variant="outline" className="min-h-11" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await startTikTokOAuth("analytics"); }
                  catch (e: any) { toast({ title: "Gagal memulai login TikTok", description: e?.message, variant: "destructive" }); setBusy(false); }
                }}>
                  Hubungkan + Analitik
                </Button>
                <Button variant="ghost" className="min-h-11" disabled={busy} onClick={async () => {
                  if (!window.confirm("Putuskan koneksi TikTok dari CreatorOS?")) return;
                  setBusy(true);
                  try { await disconnectTikTok(); toast({ title: "TikTok diputuskan" }); await refresh(); }
                  catch (e: any) { toast({ title: "Gagal memutuskan", description: e?.message, variant: "destructive" }); }
                  finally { setBusy(false); }
                }}>
                  Putuskan
                </Button>
              </div>
            </div>
          )}

          {!loading && (status?.uploads?.length ?? 0) > 0 && (
            <div className="rounded-lg border border-border/50 bg-background/30 p-4">
              <p className="font-medium">Upload TikTok terakhir</p>
              <div className="mt-2 space-y-2">
                {status!.uploads.map((u) => (
                  <div key={u.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/50 bg-background/30 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {u.mode === "direct" ? "Direct post" : "Draft inbox"}
                        {u.title ? ` — ${u.title}` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(u.created_at).toLocaleString("id-ID")} · {STATUS_LABEL[u.status] ?? u.status}
                        {u.error_message ? ` · ${u.error_message}` : ""}
                      </p>
                      {(u.caption || u.title) && (
                        <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">
                          Caption tersimpan: {u.caption || u.title}
                        </p>
                      )}
                    </div>
                    {(u.caption || u.title) && (
                      <Button variant="outline" size="sm" className="min-h-11" onClick={async () => {
                        try {
                          await navigator.clipboard.writeText((u.caption || u.title) as string);
                          toast({ title: "Caption tersalin", description: "Tempel di aplikasi TikTok saat menyelesaikan draft-nya." });
                        } catch {
                          toast({ title: "Salin otomatis tidak diizinkan browser", description: "Buka Pusat Upload lalu salin caption dari sana.", variant: "destructive" });
                        }
                      }}>
                        <Copy className="mr-2 h-4 w-4" /> Salin caption
                      </Button>
                    )}
                    {u.publish_id && u.status !== "PUBLISH_COMPLETE" && u.status !== "FAILED" && (
                      <Button variant="outline" size="sm" className="min-h-11" disabled={busy} onClick={async () => {
                        setBusy(true);
                        try {
                          const r = await tiktokUploadStatus(u.publish_id as string);
                          toast({ title: "Status TikTok diperbarui", description: STATUS_LABEL[r.status] ?? r.status });
                          await refresh();
                        } catch (e: any) {
                          toast({ title: "Cek status gagal", description: e?.message, variant: "destructive" });
                        } finally { setBusy(false); }
                      }}>
                        <RefreshCw className="mr-2 h-4 w-4" /> Cek status
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
