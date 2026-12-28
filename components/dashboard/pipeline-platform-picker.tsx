"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { PIPELINE_PLATFORMS } from "@/lib/video-pipeline-engine.mjs";
import { tiktokStatus, type TikTokStatus } from "@/lib/tiktok";

/**
 * Pilihan platform tujuan Pipeline Video (Video baru + halaman Pipeline
 * memakai komponen yang sama). TikTok bisa dipilih walau belum
 * terhubung: pilihan tersimpan di pipeline, agen menyiapkan caption
 * TikTok, dan draft final siap dikirim dari Pusat Upload setelah
 * akun TikTok dihubungkan. Tidak ada publish otomatis.
 */
export function PipelinePlatformPicker({
  platforms,
  onChange,
  disabled,
}: {
  platforms: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const [tiktok, setTiktok] = useState<TikTokStatus | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let alive = true;
    tiktokStatus()
      .then((s) => alive && setTiktok(s))
      .catch(() => alive && setTiktok(null))
      .finally(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
  }, []);

  const conn = tiktok?.connection ?? null;
  const tiktokSelected = platforms.includes("tiktok");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {PIPELINE_PLATFORMS.map((p) => (
          <label key={p.key} className="flex min-h-11 items-center gap-2 text-sm">
            <Checkbox
              checked={platforms.includes(p.key)}
              disabled={disabled}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? [...platforms, p.key]
                    : platforms.filter((k) => k !== p.key),
                )
              }
            />
            {p.label}
            {p.key === "tiktok" &&
              (checking ? (
                <Badge variant="outline">memeriksa koneksi…</Badge>
              ) : conn ? (
                <Badge variant="secondary" className="bg-success/10 text-success">
                  terhubung{conn.display_name ? ` (${conn.display_name})` : ""}
                </Badge>
              ) : (
                <Badge variant="outline">belum terhubung</Badge>
              ))}
          </label>
        ))}
      </div>
      {tiktokSelected && !checking && !conn && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground">
          TikTok belum terhubung, tapi tetap bisa dipilih: agen menyiapkan
          caption + hashtag TikTok dan draft finalnya siap di Pusat Upload.
          Mengirim ke TikTok (draft inbox/direct post) baru bisa setelah akun
          dihubungkan di{" "}
          <Link
            className="font-medium text-primary underline"
            href="/dashboard/automation/integrations?tab=tiktok"
          >
            Pusat Integrasi &gt; TikTok
          </Link>
          . Tidak ada yang terbit otomatis.
        </p>
      )}
      {tiktokSelected && conn && (
        <p className="text-sm text-muted-foreground">
          Setelah MP4 final kamu setujui di Approval, draft-nya siap dikirim
          ke TikTok dari Pusat Upload (draft inbox/direct post, hanya setelah
          kamu tekan dan konfirmasi).
        </p>
      )}
    </div>
  );
}
