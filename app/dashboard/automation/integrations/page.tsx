"use client";
import { RemoteImage } from '@/components/ui/remote-image';

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Clock,
  Code2,
  Globe,
  HardDrive,
  Loader2,
  Plug,
  RefreshCw,
  Youtube,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/dashboard/shared";

import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/lib/supabase-client";
import { ConnectionsPanel } from "@/components/dashboard/connections-panel";
import { FacebookPanel } from "@/components/dashboard/facebook-panel";
import { TikTokPanel } from "@/components/dashboard/tiktok-panel";
import { IntegrationStatusGrid } from "@/components/dashboard/integration-status-grid";
import { VideoModelsPanel } from "@/components/dashboard/video-models-panel";
import { TextModelPanel } from "@/components/dashboard/text-model-panel";
import {
  fetchGoogleConnections,
  fetchSocialConnections,
  fetchAutomationConnections,
  fetchNotificationChannels,
} from "@/lib/integrations";
import {
  disconnectYouTube,
  startYouTubeOAuth,
  hasMonetaryScope,
  getConnection,
  getSyncLogs,
  getSyncedChannel,
  getSyncedShorts,
  getSyncedVideos,
  triggerFullSync,
  exchangeCode,
} from "@/lib/youtube";

type IntegrationTab =
  | "youtube"
  | "facebook"
  | "tiktok"
  | "google"
  | "ai"
  | "storage"
  | "social"
  | "automation"
  | "notifications"
  | "developer"
  | "webhooks";

function formatDateTime(dateStr: string | null): string {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface ProviderFrameworkItem {
  name: string;
  description: string;
}

function ProviderFramework({
  title,
  icon: Icon,
  items,
  note,
}: {
  title: string;
  icon: typeof Globe;
  items: ProviderFrameworkItem[];
  note: string;
}) {
  return (
    <Card className="bg-card border border-border shadow-xs p-5">
      <div className="mb-1 flex items-center gap-2">
        <Icon className="h-5 w-5" />
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        <Badge variant="secondary">Belum terhubung</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{note}</p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <div
            key={item.name}
            className="rounded-lg border border-border/50 bg-background/30 p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium">{item.name}</p>
              <Badge variant="outline" className="text-xs">
                Backend belum ada
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {item.description}
            </p>
            <Button variant="outline" size="sm" className="mt-3" disabled>
              <Plug className="mr-2 h-4 w-4" />
              Hubungkan
            </Button>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        Tombol Connect aktif setelah service layer dan kredensial provider
        disiapkan di backend. Tidak ada data contoh yang ditampilkan di sini.
      </p>
    </Card>
  );
}

export default function IntegrationsCenterPage() {
  const { toast } = useToast();

  const [tab, setTab] = useState<IntegrationTab>("youtube");

  // Tautan langsung ?tab=facebook membuka tab itu (jalan pintas Dashboard),
  // dan callback OAuth Facebook (state fb_) juga mendarat di tab Facebook.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get("tab");
    const tabs: IntegrationTab[] = [
      "youtube", "facebook", "tiktok", "google", "ai", "storage",
      "social", "automation", "notifications", "developer", "webhooks",
    ];
    if (wanted && tabs.includes(wanted as IntegrationTab)) {
      setTab(wanted as IntegrationTab);
    } else if (params.get("state")?.startsWith("fb_")) {
      setTab("facebook");
    } else if (params.get("state")?.startsWith("tt_")) {
      setTab("tiktok");
    }
  }, []);

  const changeTab = (value: string) => {
    setTab(value as IntegrationTab);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", value);
    window.history.replaceState({}, "", url.toString());
  };

  // YouTube state
  const [ytLoading, setYtLoading] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytConnected, setYtConnected] = useState(false);
  const [ytConnection, setYtConnection] =
    useState<Awaited<ReturnType<typeof getConnection>>>(null);
  const [ytChannel, setYtChannel] =
    useState<Awaited<ReturnType<typeof getSyncedChannel>>>(null);
  const [ytVideos, setYtVideos] = useState<
    Awaited<ReturnType<typeof getSyncedVideos>>
  >([]);
  const [ytShorts, setYtShorts] = useState<
    Awaited<ReturnType<typeof getSyncedShorts>>
  >([]);
  const [ytLogs, setYtLogs] = useState<Awaited<ReturnType<typeof getSyncLogs>>>(
    []
  );

  const [syncing, setSyncing] = useState(false);
  const [syncComments, setSyncComments] = useState(true);
  const [syncAnalytics, setSyncAnalytics] = useState(true);
  const [analyticsStartDate, setAnalyticsStartDate] = useState<string>("");
  const [analyticsEndDate, setAnalyticsEndDate] = useState<string>("");

  const [authLoading, setAuthLoading] = useState(false);

  const refreshYouTube = async () => {
    setYtError(null);
    setYtLoading(true);
    try {
      const [connection, ch, videos, shorts, logs] = await Promise.all([
        getConnection(),
        getSyncedChannel(),
        getSyncedVideos(8, 0),
        getSyncedShorts(6),
        getSyncLogs(5),
      ]);
      setYtConnection(connection);
      setYtChannel(ch);
      setYtVideos(videos);
      setYtShorts(shorts);
      setYtLogs(logs);
      // Connected = OAuth connection row exists, even before first sync.
      setYtConnected(Boolean(connection));
    } catch (e: any) {
      setYtError(e?.message ?? "Failed to load YouTube integration status.");
      setYtConnected(false);
      setYtConnection(null);
      setYtChannel(null);
      setYtVideos([]);
      setYtShorts([]);
      setYtLogs([]);
    } finally {
      setYtLoading(false);
    }
  };

  useEffect(() => {
    // Load YouTube integration status on mount (no dummy data)
    refreshYouTube();
     
  }, []);

  // OAuth callback handling via query params (?code=&state= from Google,
  // redirected here when YOUTUBE_REDIRECT_URI points at this page)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const oauthError = params.get("error");

    const cleanUrl = () => {
      const url = new URL(window.location.href);
      ["callback", "code", "state", "error", "scope"].forEach((k) =>
        url.searchParams.delete(k)
      );
      window.history.replaceState({}, "", url.toString());
    };

    if (oauthError && !state?.startsWith("fb_") && !state?.startsWith("tt_")) {
      toast({
        title: "YouTube connect cancelled",
        description: oauthError,
        variant: "destructive",
      });
      cleanUrl();
      return;
    }

    if (!code || state?.startsWith("fb_") || state?.startsWith("tt_")) return; // callback Facebook/TikTok ditangani panel masing-masing

    const storedState = sessionStorage.getItem("youtube_oauth_state");
    if (storedState && state && storedState !== state) {
      toast({
        title: "YouTube connect failed",
        description: "OAuth state mismatch. Please try connecting again.",
        variant: "destructive",
      });
      sessionStorage.removeItem("youtube_oauth_state");
      cleanUrl();
      return;
    }

    (async () => {
      setAuthLoading(true);
      try {
        const { data } = await supabase.auth.getSession();
        const userId = data.session?.user?.id;
        if (!userId) {
          throw new Error("No active session. Please sign in again.");
        }
        const result = await exchangeCode(code, userId);
        sessionStorage.removeItem("youtube_oauth_state");
        toast({
          title: "YouTube connected",
          description: result.hasMonetaryScope
            ? "Izin pendapatan aktif. Klik Sync Now agar Revenue (estimatedRevenue) terisi."
            : "Koneksi tersimpan, tapi izin pendapatan belum aktif. Reconnect dan setujui izin laporan pendapatan di Google agar Revenue terisi.",
        });
        cleanUrl();
        await refreshYouTube();
      } catch (e: any) {
        toast({
          title: "YouTube connect failed",
          description: e?.message ?? "Unknown error",
          variant: "destructive",
        });
      } finally {
        setAuthLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Connect dan reconnect memakai jalur yang sama: URL OAuth dari Edge
  // Function (termasuk izin pendapatan, prompt consent + access offline).
  // Koneksi lama tidak diputus dulu; ia hanya diganti setelah consent
  // baru di Google berhasil.
  const handleConnect = async () => {
    setAuthLoading(true);
    try {
      await startYouTubeOAuth();
    } catch (e: any) {
      toast({
        title: "Connect failed",
        description: e?.message ?? "Unable to start Google OAuth.",
        variant: "destructive",
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDisconnect = async () => {
    if (
      !window.confirm(
        "Disconnect YouTube? Synced data stays, but sync and analytics will stop until you reconnect."
      )
    ) {
      return;
    }
    try {
      setYtLoading(true);
      await disconnectYouTube();
      toast({ title: "YouTube disconnected" });
      await refreshYouTube();
    } catch (e: any) {
      toast({
        title: "Disconnect failed",
        description: e?.message ?? "Unknown error",
        variant: "destructive",
      });
    } finally {
      setYtLoading(false);
    }
  };

  const handleSyncNow = async () => {
    if (syncing) return;
    try {
      setSyncing(true);
      setYtError(null);

      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user?.id;
      if (!userId) throw new Error("No active session.");

      const result = await triggerFullSync(userId, {
        syncComments,
        syncAnalytics,
        analyticsStartDate: analyticsStartDate || undefined,
        analyticsEndDate: analyticsEndDate || undefined,
      });

      toast({
        title: "Sync selesai",
        description:
          result.analyticsSync?.message ??
          "Sync selesai. Refreshing status…",
      });

      // Best-effort refresh
      await refreshYouTube();
    } catch (e: any) {
      toast({
        title: "Sync failed",
        description: e?.message ?? "Unknown error",
        variant: "destructive",
      });
      setYtError(e?.message ?? "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const ytHealth = useMemo(() => {
    if (ytLoading) return { label: "Checking…", tone: "bg-muted" };
    if (ytError)
      return { label: "Error", tone: "bg-destructive/10 text-destructive" };
    if (!ytConnected) return { label: "Disconnected", tone: "bg-muted/30" };
    return { label: "Connected", tone: "bg-success/10 text-success" };
  }, [ytConnected, ytError, ytLoading]);

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Pusat Integrasi"
        description="Hubungkan dan pantau layanan pihak ketiga yang dipakai CreatorOS. Status di halaman ini dibaca dari koneksi nyata; layanan yang belum terhubung ditandai apa adanya."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={refreshYouTube}
              disabled={ytLoading}
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Muat Ulang YouTube
            </Button>
          </div>
        }
      />

      <Card className="bg-card border border-border shadow-xs p-4 sm:p-5">
        <h2 className="mb-1 font-display text-lg font-semibold">Status semua integrasi</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Ringkasan ini sumbernya sama persis dengan Pengaturan &gt; Integrasi:
          YouTube, Facebook, TikTok, model AI, email, dan logo dibaca dari data yang
          sama, jadi statusnya tidak pernah berbeda antarmenu.
        </p>
        <IntegrationStatusGrid />
      </Card>

      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList className="bg-muted border border-border flex flex-wrap gap-2 h-auto p-2">
          <TabsTrigger value="youtube" className="min-h-11 px-4">YouTube</TabsTrigger>
          <TabsTrigger value="facebook" className="min-h-11 px-4">Facebook</TabsTrigger>
          <TabsTrigger value="tiktok" className="min-h-11 px-4">TikTok</TabsTrigger>
          <TabsTrigger value="google">Akun Google</TabsTrigger>
          <TabsTrigger value="ai">Provider AI</TabsTrigger>
          <TabsTrigger value="storage">Penyimpanan</TabsTrigger>
          <TabsTrigger value="social">Media Sosial</TabsTrigger>
          <TabsTrigger value="automation">Otomasi</TabsTrigger>
          <TabsTrigger value="notifications">Notifikasi</TabsTrigger>
          <TabsTrigger value="developer">Developer API</TabsTrigger>
          <TabsTrigger value="webhooks">Webhook</TabsTrigger>
        </TabsList>

        {/* YouTube */}
        {tab === "youtube" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.1fr_0.9fr]">
              <Card className="bg-card border border-border shadow-xs p-5">
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Youtube className="h-5 w-5 shrink-0 text-destructive" />
                      <h2 className="font-display text-lg font-semibold">
                        YouTube
                      </h2>
                      <Badge variant="secondary" className={ytHealth.tone}>
                        {ytHealth.label}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Manage YouTube connection & run data sync using real
                      backend edge functions.
                    </p>
                  </div>
                </div>

                {ytLoading && (
                  <LoadingState message="Loading YouTube integration…" />
                )}
                {!ytLoading && ytError && (
                  <ErrorState message={ytError} onRetry={refreshYouTube} />
                )}

                {!ytLoading && !ytError && !ytConnected && (
                  <EmptyState
                    icon={Globe}
                    title="YouTube belum terhubung"
                    description="Hubungkan akun YouTube-mu untuk sinkronisasi channel, upload, analitik, dan laporan. Persetujuan Google termasuk izin laporan pendapatan agar Revenue bisa ditampilkan."
                    action={
                      <Button onClick={handleConnect} disabled={authLoading}>
                        <Youtube className="mr-2 h-4 w-4" />
                        {authLoading ? (
                          <span className="inline-flex items-center">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />{" "}
                            Starting OAuth…
                          </span>
                        ) : (
                          "Connect Channel"
                        )}
                      </Button>
                    }
                  />
                )}

                {!ytLoading && !ytError && ytConnected && (
                  <div className="space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      {ytChannel?.thumbnail_url || ytConnection?.channel_thumbnail ? (
                         
                        <RemoteImage
                          src={
                            ytChannel?.thumbnail_url ||
                            ytConnection?.channel_thumbnail
                          }
                          alt={ytChannel?.title || ytConnection?.channel_title || "YouTube Channel"}
                          className="h-12 w-12 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <Youtube className="h-6 w-6" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-sm font-semibold">
                          {ytChannel?.title ||
                            ytConnection?.channel_title ||
                            "Unknown Channel"}
                        </p>
                        <p className="break-words text-xs text-muted-foreground">
                          {ytChannel
                            ? `Last sync: ${formatDateTime(ytChannel.synced_at)}`
                            : `Connected ${formatDateTime(
                                ytConnection?.connected_at ?? null
                              )} — run Sync Now to load channel data.`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleSyncNow}
                          disabled={syncing}
                        >
                          {syncing ? (
                            <span className="inline-flex items-center">
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />{" "}
                              Syncing…
                            </span>
                          ) : (
                            <span className="inline-flex items-center">
                              <Activity className="mr-2 h-4 w-4" /> Sinkronisasi Sekarang
                            </span>
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDisconnect}
                          disabled={ytLoading}
                        >
                          Putuskan
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-lg border border-border/50 bg-background/30 p-3">
                        <p className="text-xs text-muted-foreground">
                          Subscriber
                        </p>
                        <p className="mt-1 font-display text-lg font-semibold">
                          {ytChannel?.subscriber_count?.toLocaleString?.() ??
                            "—"}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border/50 bg-background/30 p-3">
                        <p className="text-xs text-muted-foreground">Penayangan</p>
                        <p className="mt-1 font-display text-lg font-semibold">
                          {ytChannel?.view_count?.toLocaleString?.() ?? "—"}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-lg border border-border/50 bg-background/30 p-3">
                      {hasMonetaryScope(ytConnection?.scope) ? (
                        <p className="text-xs text-muted-foreground">
                          <span className="font-medium text-success">
                            Izin pendapatan aktif.
                          </span>{" "}
                          Revenue (estimatedRevenue) diambil saat sync.
                          Bila tetap $0, channel kemungkinan belum
                          monetisasi/YPP atau belum ada pendapatan pada
                          rentang data.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                            <span className="font-medium text-warning">
                              Izin pendapatan belum aktif
                            </span>{" "}
                            — karena itu Revenue masih kosong. Reconnect
                            akan mengarahkanmu ke Google untuk menyetujui
                            izin laporan pendapatan; koneksi lama tetap
                            utuh sampai persetujuan baru berhasil. Setelah
                            reconnect, klik Sync Now agar Revenue terisi.
                          </p>
                          <Button
                            size="sm"
                            className="h-auto min-h-11 max-w-full whitespace-normal text-left"
                            onClick={handleConnect}
                            disabled={authLoading}
                          >
                            {authLoading ? (
                              <span className="inline-flex flex-wrap items-center">
                                <Loader2 className="mr-2 h-4 w-4 shrink-0 animate-spin" />{" "}
                                Mengarahkan ke Google…
                              </span>
                            ) : (
                              <span className="inline-flex flex-wrap items-center">
                                <Youtube className="mr-2 h-4 w-4 shrink-0" />{" "}
                                Reconnect YouTube (izin pendapatan)
                              </span>
                            )}
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-border/50 bg-background/30 p-3">
                      <p className="text-xs font-medium text-muted-foreground">
                        Opsi Sinkronisasi
                      </p>
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <p className="text-xs text-muted-foreground">
                            Sinkronkan Analitik
                          </p>
                          <Select
                            value={syncAnalytics ? "yes" : "no"}
                            onValueChange={(v) => setSyncAnalytics(v === "yes")}
                          >
                            <SelectTrigger className="mt-1 max-w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="yes">Yes</SelectItem>
                              <SelectItem value="no">No</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">
                            Sinkronkan Komentar
                          </p>
                          <Select
                            value={syncComments ? "yes" : "no"}
                            onValueChange={(v) => setSyncComments(v === "yes")}
                          >
                            <SelectTrigger className="mt-1 max-w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="yes">Yes</SelectItem>
                              <SelectItem value="no">No</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-2">
                          <p className="text-xs text-muted-foreground">
                            Tanggal Mulai Analitik
                          </p>
                          <Input
                            type="date"
                            value={analyticsStartDate}
                            onChange={(e) =>
                              setAnalyticsStartDate(e.target.value)
                            }
                            disabled={!syncAnalytics}
                          />
                        </div>
                        <div className="space-y-2">
                          <p className="text-xs text-muted-foreground">
                            Tanggal Akhir Analitik
                          </p>
                          <Input
                            type="date"
                            value={analyticsEndDate}
                            onChange={(e) =>
                              setAnalyticsEndDate(e.target.value)
                            }
                            disabled={!syncAnalytics}
                          />
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button onClick={handleSyncNow} disabled={syncing}>
                          <RefreshCw className="mr-2 h-4 w-4" />
                          {syncing ? "Syncing…" : "Sync Now"}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </Card>

              <Card className="bg-card border border-border shadow-xs p-5">
                <h3 className="font-display text-sm font-semibold">
                  Log Sinkronisasi Terakhir
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Shows last YouTube sync runs persisted in database.
                </p>

                {ytLoading && <LoadingState message="Loading logs…" />}
                {!ytLoading && ytError && (
                  <ErrorState message={ytError} onRetry={refreshYouTube} />
                )}

                {!ytLoading && !ytError && ytLogs.length === 0 && (
                  <EmptyState
                    icon={Clock}
                    title="Belum ada log sinkronisasi"
                    description="Mulai sinkronisasi untuk menghasilkan log."
                  />
                )}

                {!ytLoading && !ytError && ytLogs.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {ytLogs.map((l) => (
                      <div
                        key={l.id}
                        className="rounded-lg border border-border/50 bg-background/30 p-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {l.sync_type}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Started: {formatDateTime(l.started_at)}
                            </p>
                          </div>
                          <Badge
                            variant={
                              l.status === "completed" ? "default" : "secondary"
                            }
                            className={
                              l.status === "completed"
                                ? "bg-success/15 text-success"
                                : l.status === "failed"
                                ? "bg-destructive/15 text-destructive"
                                : "bg-warning/15 text-warning"
                            }
                          >
                            {l.status}
                          </Badge>
                        </div>

                        <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                          <div>
                            <span className="font-medium text-foreground">
                              Videos:
                            </span>{" "}
                            {l.videos_synced ?? "—"}
                          </div>
                          <div>
                            <span className="font-medium text-foreground">
                              Playlists:
                            </span>{" "}
                            {l.playlists_synced ?? "—"}
                          </div>
                          <div>
                            <span className="font-medium text-foreground">
                              Comments:
                            </span>{" "}
                            {l.comments_synced ?? "—"}
                          </div>
                          <div>
                            <span className="font-medium text-foreground">
                              Completed:
                            </span>{" "}
                            {formatDateTime(l.completed_at)}
                          </div>
                        </div>

                        {l.error_message && (
                          <div className="mt-2 break-words text-xs text-destructive">
                            {l.error_message}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="bg-card border border-border shadow-xs p-5">
                <h3 className="font-display text-sm font-semibold">
                  Video Tersinkron
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Latest synced items from database.
                </p>

                {!ytLoading && ytConnected && ytVideos.length === 0 && (
                  <EmptyState
                    icon={Youtube}
                    title="Belum ada video tersinkron"
                    description="Jalankan Sinkronisasi Sekarang untuk mengisi tabel youtube_videos."
                  />
                )}

                {!ytLoading && ytConnected && ytVideos.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {ytVideos.map((v) => (
                      <div
                        key={v.video_id}
                        className="flex items-center gap-3 rounded-lg border border-border/50 bg-background/30 p-3"
                      >
                        {v.thumbnail_url ? (
                          <RemoteImage
                            src={v.thumbnail_url}
                            alt={v.title}
                            className="h-10 w-14 rounded object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-14 items-center justify-center rounded bg-muted/30 text-muted-foreground">
                            <Youtube className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {v.title}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Views: {v.view_count?.toLocaleString?.() ?? "—"}
                          </p>
                        </div>
                        <Badge variant="secondary" className="text-xs">
                          {v.privacy_status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="bg-card border border-border shadow-xs p-5">
                <h3 className="font-display text-sm font-semibold">
                  Shorts Tersinkron
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Short-form videos (is_short=true).
                </p>

                {!ytLoading && ytConnected && ytShorts.length === 0 && (
                  <EmptyState
                    icon={Plug}
                    title="Belum ada Shorts tersinkron"
                    description="Jalankan Sinkronisasi Sekarang untuk mengisi Shorts dari youtube_videos."
                  />
                )}

                {!ytLoading && ytConnected && ytShorts.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {ytShorts.map((v) => (
                      <div
                        key={v.video_id}
                        className="flex items-center gap-3 rounded-lg border border-border/50 bg-background/30 p-3"
                      >
                        <div className="h-10 w-14">
                          {v.thumbnail_url ? (
                            <RemoteImage
                              src={v.thumbnail_url}
                              alt={v.title}
                              className="h-full w-full rounded object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center rounded bg-muted/30 text-muted-foreground">
                              <Youtube className="h-5 w-5" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {v.title}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {v.view_count?.toLocaleString?.() ?? "—"} views
                          </p>
                        </div>
                        <Badge variant="outline" className="text-xs">
                          {v.live_status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {tab === "facebook" && <FacebookPanel />}

        {tab === "tiktok" && <TikTokPanel />}

        {/* Google */}
        {tab === "google" && (
          <ConnectionsPanel
            title="Akun Google"
            description="Catatan akun Google yang kamu kelola manual. Ini bukan OAuth: layanan Google selain YouTube belum punya backend."
            emptyTitle="Belum ada catatan akun Google"
            emptyDescription="Tambahkan catatan akun untuk mulai."
            table="google_connections"
            fetchRows={fetchGoogleConnections}
            createFields={[{ key: "account_email", label: "Account Email", required: true, placeholder: "you@example.com" }, { key: "provider", label: "Provider", placeholder: "google" }]}
            initialValues={{provider: "google", status: "manual"}}
            columns={[{ key: "account_email", label: "Email" }, { key: "provider", label: "Provider" }]}
          />
        )}

        {/* AI Providers: panel yang sama dengan Pengaturan > Model AI */}
        {tab === "ai" && (
          <Card className="bg-card border border-border shadow-xs space-y-6 p-4 sm:p-5">
            <div>
              <h2 className="mb-1 font-display text-lg font-semibold">Provider AI</h2>
              <p className="text-sm text-muted-foreground">
                Model teks dan video AI di bawah ini panel yang sama persis
                dengan Pengaturan &gt; Model AI: menyimpan atau memutus key
                di sini langsung terbaca di Pengaturan, dan sebaliknya.
              </p>
              <Button variant="outline" size="sm" className="mt-3 min-h-11" asChild>
                <Link href="/dashboard/settings?tab=models">
                  Buka Pengaturan &gt; Model AI
                </Link>
              </Button>
            </div>
            <TextModelPanel />
            <VideoModelsPanel />
          </Card>
        )}

        {/* Storage */}
        {tab === "storage" && (
          <ProviderFramework
            title="Penyimpanan"
            icon={HardDrive}
            note="Supabase Storage bawaan sudah aktif untuk video dan aset. Provider di bawah ini tambahan yang belum terhubung."
            items={[
              { name: "Cloudflare R2", description: "Object storage untuk file besar." },
              { name: "Amazon S3", description: "Object storage AWS." },
            ]}
          />
        )}

        {/* Social */}
        {tab === "social" && (
          <ConnectionsPanel
            title="Media Sosial"
            description="Catatan akun sosial untuk cross-posting. Ini bukan koneksi OAuth dan belum bisa publish otomatis."
            emptyTitle="Belum ada catatan akun sosial"
            emptyDescription="Catat akun Instagram, TikTok, X, atau platform lain."
            table="social_connections"
            fetchRows={fetchSocialConnections}
            createFields={[{ key: "platform", label: "Platform", required: true, placeholder: "instagram" }, { key: "account_name", label: "Account Name", placeholder: "@mychannel" }]}
            initialValues={{status: "manual"}}
            columns={[{ key: "account_name", label: "Account" }, { key: "platform", label: "Platform" }]}
          />
        )}

        {/* Automation */}
        {tab === "automation" && (
          <ConnectionsPanel
            title="Layanan Otomasi"
            description="Catatan layanan otomasi eksternal. Workflow CreatorOS sendiri berjalan di menu Pembuat Workflow dan Agen AI."
            emptyTitle="Belum ada catatan layanan otomasi"
            emptyDescription="Catat Zapier, Make, n8n, atau layanan lain."
            table="automation_connections"
            fetchRows={fetchAutomationConnections}
            createFields={[{ key: "name", label: "Connection Name", required: true, placeholder: "My Zapier" }, { key: "provider", label: "Provider", required: true, placeholder: "zapier" }]}
            initialValues={{status: "manual", health_status: "unknown"}}
            columns={[{ key: "name", label: "Name" }, { key: "provider", label: "Provider" }]}
          />
        )}

        {/* Notifications */}
        {tab === "notifications" && (
          <ConnectionsPanel
            title="Kanal Notifikasi"
            description="Catatan tujuan notifikasi eksternal. Pemberitahuan pemilik dan email otomatis diatur di Kotak Email > Otomatisasi."
            emptyTitle="Belum ada catatan kanal notifikasi"
            emptyDescription="Catat email, Slack, Discord, atau webhook."
            table="notification_channels"
            fetchRows={fetchNotificationChannels}
            createFields={[{ key: "name", label: "Channel Name", required: true, placeholder: "Team Slack" }, { key: "type", label: "Type", required: true, placeholder: "slack" }, { key: "target", label: "Target", placeholder: "#alerts or email" }]}
            initialValues={{is_active: true}}
            columns={[{ key: "name", label: "Name" }, { key: "type", label: "Type" }, { key: "target", label: "Target" }]}
          />
        )}

        {/* Developer API */}
        {tab === "developer" && (
          <ProviderFramework
            title="Developer API"
            icon={Code2}
            note="Akses programatik ke data CreatorOS untuk integrasi buatan sendiri."
            items={[
              { name: "API Keys", description: "Kelola kunci akses API." },
              { name: "REST API", description: "Endpoint data channel dan konten." },
            ]}
          />
        )}

        {/* Webhooks */}
        {tab === "webhooks" && (
          <ProviderFramework
            title="Webhook"
            icon={Plug}
            note="Terima event dari layanan lain, misalnya video selesai diproses."
            items={[
              { name: "Incoming Webhooks", description: "Endpoint penerima event." },
              { name: "Outgoing Webhooks", description: "Kirim event publish dan sync." },
            ]}
          />
        )}
      </Tabs>
    </div>
  );
}
