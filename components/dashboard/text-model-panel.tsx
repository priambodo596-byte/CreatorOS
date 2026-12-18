"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, RefreshCw, ServerCog, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  deleteTextModelKey,
  fetchAgentWorkerStatus,
  saveTextModelKey,
  testTextModelKey,
  type AgentWorkerStatus,
  type TextKeyTest,
} from "@/lib/agent-worker";

/**
 * Bagian Model Teks di Pengaturan > Model AI: status worker agen
 * server (selalu nyala di VPS Rio) + tempel API key teks VPS Murah.
 * Job teks agen jalan di server begitu masuk antrean; Muse hanya
 * cadangan/pemantau bila provider gagal. API key tersimpan
 * terenkripsi server-side lewat Edge Function agent-worker; browser
 * hanya melihat status tersimpan/tidak.
 */

const WORKER_ACTIVE_MS = 2 * 60 * 1000;

function lastSeenText(iso: string | null, nowMs: number): string {
  if (!iso) return "belum pernah tercatat jalan";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "belum pernah tercatat jalan";
  const diffSec = Math.max(0, Math.round((nowMs - t) / 1000));
  const clock = new Date(t).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  });
  if (diffSec < 60) return `${diffSec} detik lalu (${clock} WIB)`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu (${clock} WIB)`;
  const diffHour = Math.round(diffMin / 60);
  return `${diffHour} jam lalu (${clock} WIB)`;
}

export function TextModelPanel() {
  const { toast } = useToast();
  const [status, setStatus] = useState<AgentWorkerStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [keyTest, setKeyTest] = useState<TextKeyTest | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setStatus(await fetchAgentWorkerStatus());
      setLoadError(null);
      setNowMs(Date.now());
    } catch (e) {
      setLoadError(
        e instanceof Error ? e.message : "Gagal memuat status worker agen.",
      );
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => clearInterval(timer);
  }, [load]);

  async function save() {
    setBusy("save");
    try {
      const next = await saveTextModelKey(apiKey.trim());
      setStatus(next);
      setKeyTest(next.keyTest ?? null);
      setApiKey("");
      setNowMs(Date.now());
      toast({
        title: "API key teks VPS Murah tersimpan",
        description:
          next.keyTest?.message ??
          "Agen server langsung memakai DeepSeek, dengan Gemini sebagai cadangan, untuk job teks berikutnya.",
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

  async function test() {
    setBusy("test");
    try {
      const next = await testTextModelKey();
      setStatus(next);
      setKeyTest(next.keyTest ?? null);
      setNowMs(Date.now());
      toast({
        title: next.keyTest?.ok ? "Koneksi key teks berhasil" : "Tes key teks gagal",
        description: next.keyTest?.message ?? "Tidak ada hasil tes.",
        variant: next.keyTest?.ok ? undefined : "destructive",
      });
    } catch (e) {
      toast({
        title: "Tes key teks gagal",
        description: e instanceof Error ? e.message : "Terjadi kesalahan.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("delete");
    try {
      setStatus(await deleteTextModelKey());
      setNowMs(Date.now());
      toast({
        title: "API key teks VPS Murah dihapus",
        description:
          "Agen server berhenti memanggil provider teks sampai key ditempel lagi. AIport tidak dipakai untuk teks, saldonya khusus video.",
      });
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

  const workerActive = Boolean(
    status?.workerLastSeen &&
      nowMs - Date.parse(status.workerLastSeen) < WORKER_ACTIVE_MS,
  );

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-medium">
            <ServerCog className="h-5 w-5 text-teal-700" /> Worker agen server
          </p>
          {status ? (
            workerActive ? (
              <Badge>Aktif di server</Badge>
            ) : (
              <Badge variant="secondary">Belum terlihat aktif</Badge>
            )
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          Agen jalan di servermu begitu job masuk, jadi Video baru dan
          pekerjaan teks lain tidak lagi menunggu antrean Muse. Muse hanya
          cadangan/pemantau: bila provider teks gagal, job kembali ke antrean
          Muse dengan alasan jujurnya, dan worker mencoba lagi paling cepat
          10 menit kemudian.
        </p>
        {status && (
          <ul className="space-y-1 text-sm">
            <li>
              Terakhir jalan:{" "}
              <strong>{lastSeenText(status.workerLastSeen, nowMs)}</strong>
            </li>
            <li>
              Job teks menunggu: <strong>{status.pendingTextJobs}</strong>
            </li>
            <li>
              API key teks VPS Murah:{" "}
              <strong>{status.textKeySaved ? "tersimpan" : "belum ditempel"}</strong>
              {status.textKeySaved && status.textKeyUpdatedAt
                ? ` (disimpan ${new Date(status.textKeyUpdatedAt).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })} WIB)`
                : ""}
            </li>
          </ul>
        )}
        {loadError && (
          <p className="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
            {loadError}
          </p>
        )}
        {!status && !loadError && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat status worker
            agen…
          </p>
        )}
        <Button
          variant="outline"
          className="h-11"
          onClick={() => void load()}
          disabled={busy !== null}
        >
          <RefreshCw className="mr-2 h-4 w-4" /> Perbarui status
        </Button>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">API key teks VPS Murah</p>
          {status?.textKeySaved ? (
            <Badge>Tersimpan · terenkripsi</Badge>
          ) : (
            <Badge variant="secondary">Belum ditempel</Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Routing teks semua agen, pipeline, dan AI Studio:{" "}
          <strong>DeepSeek (deepseek-v3) utama → Gemini (gemini-35) cadangan</strong>,
          lewat VPS Murah. AIport tidak dipakai untuk teks lagi, saldonya
          khusus video. Key tersimpan terenkripsi di server dan tidak pernah
          ditampilkan lagi.
        </p>
        {status && !status.textKeySaved && (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <p className="font-medium">
              Belum bisa jalan sendiri: API key teks VPS Murah belum ditempel.
            </p>
            <p>
              Key yang dulu kamu tempel ke Muse tersimpan di brankas Muse
              dan tidak bisa dibaca worker server, jadi panel ini memang
              masih kosong. Selama belum ditempel di sini, job teks kembali
              ke antrean Muse. Tempel sekali saja dari HP:
            </p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                Buka{" "}
                <a
                  className="font-medium underline"
                  href="https://my.vpsmurah.co.id/"
                  target="_blank"
                  rel="noreferrer"
                >
                  dashboard VPS Murah
                </a>{" "}
                dan masuk ke menu API Key AI.
              </li>
              <li>Salin API key teks yang sama dengan yang sudah kamu buat.</li>
              <li>Tempel di kolom besar di bawah ini, lalu ketuk Simpan key teks.</li>
            </ol>
            <p>Jangan kirim key lewat chat.</p>
          </div>
        )}
        {status?.textKeySaved && (
          <p className="text-sm text-muted-foreground">
            Status: siap. Worker server memanggil DeepSeek lebih dulu;
            Gemini hanya dipakai bila DeepSeek gagal.
          </p>
        )}
        {keyTest && (
          <p
            className={`rounded-lg border p-3 text-sm ${
              keyTest.ok
                ? "border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-100"
                : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
            }`}
          >
            {keyTest.message}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="text-model-key">
            API key VPS Murah
            {status?.textKeySaved ? " (sudah tersimpan, isi hanya bila mengganti)" : ""}
          </Label>
          <Input
            id="text-model-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Tempel API key VPS Murah di sini"
            className="h-12 text-base"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            className="h-11"
            onClick={() => void save()}
            disabled={busy !== null || !apiKey.trim()}
          >
            {busy === "save" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="mr-2 h-4 w-4" />
            )}
            Simpan key teks
          </Button>
          {status?.textKeySaved && (
            <Button
              variant="outline"
              className="h-11"
              onClick={() => void test()}
              disabled={busy !== null}
            >
              {busy === "test" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="mr-2 h-4 w-4" />
              )}
              Tes koneksi
            </Button>
          )}
          {status?.textKeySaved && (
            <Button
              variant="outline"
              className="h-11"
              onClick={() => void remove()}
              disabled={busy !== null}
            >
              <Trash2 className="mr-2 h-4 w-4" /> Hapus key
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
