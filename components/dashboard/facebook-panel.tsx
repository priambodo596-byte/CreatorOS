"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardPaste, Eye, EyeOff, Facebook, KeyRound, Loader2, Plug, Trash2, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  deleteFacebookAppSecret,
  disconnectFacebook,
  exchangeFacebookCode,
  facebookStatus,
  reportFacebookCallbackError,
  saveFacebookAppSecret,
  saveFacebookConfigId,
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
  const [secretInput, setSecretInput] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [savingSecret, setSavingSecret] = useState(false);
  const [configInput, setConfigInput] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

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
    const oauthError = params.get("error_description") || params.get("error_reason") || params.get("error");
    if (oauthError && state?.startsWith("fb_")) {
      // Meta menolak/membatalkan izin: tampilkan alasannya, jangan diam.
      setError(`Hubungkan Facebook belum selesai: ${oauthError}. Ketuk Hubungkan Facebook Page lagi dan setujui semua izin Page-nya.`);
      reportFacebookCallbackError(params.get("error") || "oauth_error", oauthError);
      const url = new URL(window.location.href);
      ["code", "state", "error", "error_reason", "error_description"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, "", url.toString());
      sessionStorage.removeItem("facebook_oauth_state");
      return;
    }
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
        setError(`Hubungkan Facebook gagal: ${e?.message ?? "Kesalahan tidak dikenal."} Ketuk Hubungkan Facebook Page lagi; bila pesan ini muncul lagi, kirim tangkapan layarnya ke Muse.`);
        toast({ title: "Hubungkan Facebook gagal", description: e?.message ?? "Kesalahan tidak dikenal.", variant: "destructive" });
        clean();
      } finally {
        setBusy(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveSecret = async () => {
    const value = secretInput.trim();
    if (!value) {
      toast({ title: "App Secret kosong", description: "Tempel dulu App Secret dari Meta.", variant: "destructive" });
      return;
    }
    setSavingSecret(true);
    try {
      await saveFacebookAppSecret(value);
      setSecretInput("");
      setShowSecret(false);
      toast({
        title: "App Secret tersimpan",
        description: "Tombol Hubungkan Facebook Page sekarang aktif. Nilai secret tidak ditampilkan lagi.",
      });
      await refresh();
    } catch (e: any) {
      toast({ title: "Gagal menyimpan App Secret", description: e?.message, variant: "destructive" });
    } finally {
      setSavingSecret(false);
    }
  };

  const pasteSecret = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setSecretInput(text.trim());
      else toast({ title: "Clipboard kosong", description: "Salin dulu App Secret dari Meta, lalu tempel di sini." });
    } catch {
      toast({
        title: "Tempel otomatis tidak diizinkan browser",
        description: "Tekan lama kolom di bawah lalu pilih Tempel.",
      });
      document.getElementById("facebook-app-secret")?.focus();
    }
  };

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
          ) : configured && status?.configIdConfigured ? (
            <Badge variant="secondary">Siap dihubungkan</Badge>
          ) : configured ? (
            <Badge variant="secondary" className="bg-warning/15 text-warning">Menunggu Configuration ID</Badge>
          ) : (
            <Badge variant="secondary" className="bg-warning/15 text-warning">Menunggu App Secret</Badge>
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
              <p className="flex items-center gap-2 font-medium">
                <KeyRound className="h-4 w-4 shrink-0 text-primary" />
                Tempel App Secret di sini (enak dari HP)
              </p>
              <p className="mt-2 text-muted-foreground">
                Aplikasi Meta <span className="font-medium text-foreground">CreatorOS Rio</span> sudah jadi dan
                App ID sudah terpasang di server. Tinggal App Secret-nya, tidak perlu membuka dashboard Supabase.
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>
                  Buka{" "}
                  <a className="text-primary underline" href="https://developers.facebook.com/apps/4881065285500320/settings/basic" target="_blank" rel="noreferrer">
                    Meta App settings &gt; Basic
                  </a>{" "}
                  (login Antonius Prio).
                </li>
                <li>Di baris <span className="font-medium text-foreground">App Secret</span>, ketuk <span className="font-medium text-foreground">Show</span>, masukkan kata sandi Facebook bila diminta, lalu salin nilainya.</li>
                <li>Kembali ke sini, tempel di kolom bawah, ketuk <span className="font-medium text-foreground">Simpan App Secret</span>.</li>
              </ol>
              {status?.canManageSecret ? (
                <div className="mt-4 space-y-3">
                  <label htmlFor="facebook-app-secret" className="block font-medium">
                    App Secret
                  </label>
                  <input
                    id="facebook-app-secret"
                    type={showSecret ? "text" : "password"}
                    value={secretInput}
                    onChange={(e) => setSecretInput(e.target.value)}
                    placeholder="Tempel App Secret di sini"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="h-14 w-full rounded-lg border border-border bg-background px-4 text-base text-foreground outline-none focus:border-primary"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" className="min-h-12 text-base" onClick={pasteSecret}>
                      <ClipboardPaste className="mr-2 h-5 w-5" /> Tempel
                    </Button>
                    <Button type="button" variant="outline" className="min-h-12 text-base" onClick={() => setShowSecret((v) => !v)}>
                      {showSecret ? <EyeOff className="mr-2 h-5 w-5" /> : <Eye className="mr-2 h-5 w-5" />}
                      {showSecret ? "Sembunyikan" : "Tampilkan"}
                    </Button>
                  </div>
                  <Button type="button" className="min-h-12 w-full text-base" disabled={savingSecret || !secretInput.trim()} onClick={saveSecret}>
                    {savingSecret ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <KeyRound className="mr-2 h-5 w-5" />}
                    Simpan App Secret
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Nilai hanya dikirim ke server CreatorOS dan disimpan di sana. Setelah tersimpan,
                    nilai tidak pernah ditampilkan lagi di browser mana pun, dan tombol
                    Hubungkan Facebook Page langsung aktif.
                  </p>
                </div>
              ) : (
                <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-muted-foreground">
                  Hanya akun Rio yang boleh menempel App Secret. Masuk dengan akun Rio untuk melanjutkan.
                </p>
              )}
            </div>
          )}

          {!loading && configured && status?.secretSource === "stored" && status?.canManageSecret && (
            <div className="rounded-lg border border-border/50 bg-background/30 p-4">
              <p className="flex items-center gap-2 font-medium">
                <KeyRound className="h-4 w-4 shrink-0 text-success" />
                App Secret tersimpan di server
              </p>
              <p className="mt-1 text-muted-foreground">
                Nilainya tidak ditampilkan. Untuk mengganti, tempel nilai baru lalu simpan;
                untuk menghapus, ketuk Hapus App Secret.
              </p>
              <div className="mt-3 space-y-3">
                <input
                  id="facebook-app-secret"
                  type={showSecret ? "text" : "password"}
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="Tempel App Secret baru untuk mengganti"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="h-14 w-full rounded-lg border border-border bg-background px-4 text-base text-foreground outline-none focus:border-primary"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" className="min-h-12 text-base" onClick={pasteSecret}>
                    <ClipboardPaste className="mr-2 h-5 w-5" /> Tempel
                  </Button>
                  <Button type="button" variant="outline" className="min-h-12 text-base" onClick={() => setShowSecret((v) => !v)}>
                    {showSecret ? <EyeOff className="mr-2 h-5 w-5" /> : <Eye className="mr-2 h-5 w-5" />}
                    {showSecret ? "Sembunyikan" : "Tampilkan"}
                  </Button>
                </div>
                <Button type="button" className="min-h-12 w-full text-base" disabled={savingSecret || !secretInput.trim()} onClick={saveSecret}>
                  {savingSecret ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <KeyRound className="mr-2 h-5 w-5" />}
                  Ganti App Secret
                </Button>
                <Button type="button" variant="ghost" className="min-h-11 w-full text-destructive" disabled={savingSecret} onClick={async () => {
                  if (!window.confirm("Hapus App Secret dari server? Koneksi Facebook Page tidak bisa dibuat sampai secret ditempel lagi.")) return;
                  setSavingSecret(true);
                  try {
                    await deleteFacebookAppSecret();
                    setSecretInput("");
                    toast({ title: "App Secret dihapus dari server" });
                    await refresh();
                  } catch (e: any) {
                    toast({ title: "Gagal menghapus App Secret", description: e?.message, variant: "destructive" });
                  } finally { setSavingSecret(false); }
                }}>
                  <Trash2 className="mr-2 h-4 w-4" /> Hapus App Secret
                </Button>
              </div>
            </div>
          )}

          {!loading && configured && !status?.configIdConfigured && !conn && (
            <div className="rounded-lg border border-border/50 bg-background/30 p-4">
              <p className="flex items-center gap-2 font-medium">
                <KeyRound className="h-4 w-4 shrink-0 text-warning" />
                Satu langkah lagi: Configuration ID
              </p>
              <p className="mt-2 text-muted-foreground">
                Aplikasi CreatorOS Rio bertipe Business, jadi Meta memakai Facebook Login for Business
                dan menolak izin bebas. Izin Page harus dibungkus dalam satu configuration di Meta,
                lalu ID-nya ditempel di sini. Tanpa itu Meta menampilkan halaman kesalahan generik.
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>
                  Buka{" "}
                  <a className="text-primary underline" href="https://developers.facebook.com/apps/4881065285500320/business-login/configurations" target="_blank" rel="noreferrer">
                    Facebook Login for Business &gt; Configurations
                  </a>{" "}
                  lalu ketuk Create configuration.
                </li>
                <li>Nama bebas, misalnya CreatorOS Page. Login variation General, access token User access token.</li>
                <li>Asset type pilih Pages. Permissions centang pages_show_list, pages_read_engagement, pages_manage_posts, pages_manage_metadata, dan read_insights (read_insights untuk analitik Page di Agen Analitik; setelah menambah izin, hubungkan ulang Facebook).</li>
                <li>Simpan, salin angka Configuration ID-nya, tempel di kolom bawah.</li>
              </ol>
              {status?.canManageSecret ? (
                <div className="mt-4 space-y-3">
                  <label htmlFor="facebook-config-id" className="block font-medium">
                    Configuration ID
                  </label>
                  <input
                    id="facebook-config-id"
                    inputMode="numeric"
                    value={configInput}
                    onChange={(e) => setConfigInput(e.target.value.replace(/[^\d]/g, ""))}
                    placeholder="Tempel Configuration ID di sini"
                    autoComplete="off"
                    className="h-14 w-full rounded-lg border border-border bg-background px-4 text-base text-foreground outline-none focus:border-primary"
                  />
                  <Button type="button" className="min-h-12 w-full text-base" disabled={savingConfig || !configInput.trim()} onClick={async () => {
                    setSavingConfig(true);
                    try {
                      await saveFacebookConfigId(configInput.trim());
                      setConfigInput("");
                      toast({ title: "Configuration ID tersimpan", description: "Tombol Hubungkan Facebook Page sekarang aktif." });
                      await refresh();
                    } catch (e: any) {
                      toast({ title: "Gagal menyimpan Configuration ID", description: e?.message, variant: "destructive" });
                    } finally { setSavingConfig(false); }
                  }}>
                    {savingConfig ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <KeyRound className="mr-2 h-5 w-5" />}
                    Simpan Configuration ID
                  </Button>
                </div>
              ) : (
                <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-muted-foreground">
                  Hanya akun Rio yang boleh menyimpan Configuration ID.
                </p>
              )}
            </div>
          )}

          {!loading && configured && status?.configIdConfigured && !conn && (
            <div className="space-y-2">
              <Button className="min-h-11" disabled={busy} onClick={async () => {
                setBusy(true);
                try { await startFacebookOAuth("system"); }
                catch (e: any) { toast({ title: "Gagal memulai OAuth", description: e?.message, variant: "destructive" }); setBusy(false); }
              }}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plug className="mr-2 h-4 w-4" />}
                Hubungkan Facebook Page
              </Button>
              <Button variant="outline" className="min-h-11" disabled={busy} onClick={async () => {
                setBusy(true);
                try { await startFacebookOAuth("user"); }
                catch (e: any) { toast({ title: "Gagal memulai OAuth", description: e?.message, variant: "destructive" }); setBusy(false); }
              }}>
                Jalur cadangan: token pengguna
              </Button>
              <p className="text-xs text-muted-foreground">
                Tombol utama memakai konfigurasi aset Page (token pengguna sistem). Bila dialog Meta
                berakhir di halaman kesalahan generik, pakai jalur cadangan token pengguna.
                {status?.lastAttempt ? ` Percobaan terakhir tercatat: ${status.lastAttempt.stage} (${new Date(status.lastAttempt.created_at).toLocaleString("id-ID")}).` : ""}
              </p>
            </div>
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
