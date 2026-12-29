'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Clapperboard, Loader2, PencilLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import {
  createVideoFromRecommendation,
  findPipelineForRecommendation,
  recommendationPrefill,
  type RecommendationInput,
} from '@/lib/recommendation-video';
import { NewVideoIdeaDialog } from '@/components/dashboard/new-video-idea-dialog';

/**
 * Tombol "Buat video dari rekomendasi ini" (Rio 30 Des 2026):
 * selesai riset/analisis, satu ketuk langsung pipeline Video baru
 * tercipta dan agen AI mulai bekerja, berhenti di gerbang script
 * Approval. "Edit dulu" membuka Video baru yang sudah terisi.
 * Rekomendasi yang sudah jadi video ditandai agar tidak dobel.
 */
export function RecommendationToVideo({
  input,
  className,
}: {
  input: RecommendationInput;
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let alive = true;
    findPipelineForRecommendation(input.sourceKey)
      .then((pipeline) => {
        if (alive && pipeline) setExistingId(pipeline.id);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [input.sourceKey]);

  async function start() {
    if (busy) return;
    if (existingId) {
      router.push(`/dashboard/automation/pipeline?id=${existingId}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { pipeline, alreadyExisted } =
        await createVideoFromRecommendation(input);
      setExistingId(pipeline.id);
      toast({
        title: alreadyExisted
          ? 'Rekomendasi ini sudah jadi video'
          : 'Agen mulai membuat video',
        description: alreadyExisted
          ? 'Membuka pipeline yang sudah ada, tidak dibuat dobel.'
          : 'Pipeline dari rekomendasi berjalan otomatis. Review script dan hasil akhir di menu Approval.',
      });
      router.push(`/dashboard/automation/pipeline?id=${pipeline.id}`);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Gagal membuat video dari rekomendasi.',
      );
      setBusy(false);
    }
  }

  if (existingId) {
    return (
      <div className={className}>
        <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-success">
          <CheckCircle2 className="h-4 w-4" /> Sudah jadi video.{' '}
          <Link
            href={`/dashboard/automation/pipeline?id=${existingId}`}
            className="underline"
          >
            Buka pipeline videonya
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        <Button className="h-11" disabled={busy} onClick={() => void start()}>
          {busy ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <Clapperboard className="mr-1.5 h-4 w-4" />
          )}
          {busy ? 'Menugaskan agen…' : 'Buat video dari rekomendasi ini'}
        </Button>
        <Button
          variant="outline"
          className="h-11"
          disabled={busy}
          onClick={() => setEditing(true)}
        >
          <PencilLine className="mr-1.5 h-4 w-4" /> Edit dulu
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          Gagal: {error}
        </p>
      )}
      {editing && (
        <NewVideoIdeaDialog
          onClose={() => setEditing(false)}
          initial={recommendationPrefill(input)}
        />
      )}
    </div>
  );
}
