'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bot } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { RecommendationToVideo } from '@/components/dashboard/recommendation-to-video';
import { supabase } from '@/lib/supabase-client';

/**
 * Hasil monitoring Agen Analitik CreatorOS (agen server): tahap 9
 * pipeline terakhir yang selesai + draft Analitik Channel terjadwal
 * terakhir. Data yang sama dengan menu Pipeline dan Approval.
 */
export function AgentMonitoringCard() {
  const [stage, setStage] = useState<{
    result_text: string;
    updated_at: string;
    pipeline_id: string;
  } | null>(null);
  const [draft, setDraft] = useState<{
    id: string;
    title: string;
    body: string;
    status: string;
    created_at: string;
  } | null>(null);
  const [routed, setRouted] = useState<
    {
      task: string;
      status: string;
      created_at: string;
      targetName: string;
      evidence: string;
      priority: string;
    }[]
  >([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: stages } = await supabase
        .from('video_pipeline_stages')
        .select('result_text,updated_at,pipeline_id')
        .eq('stage_no', 9)
        .eq('status', 'done')
        .not('result_text', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (alive && stages?.[0]) setStage(stages[0]);
      const { data: drafts } = await supabase
        .from('agent_approvals')
        .select('id,title,body,status,created_at')
        .eq('preset_key', 'analitik-channel')
        .order('created_at', { ascending: false })
        .limit(1);
      if (alive && drafts?.[0]) setDraft(drafts[0]);
      // Agenda tugas perbaikan arahan Agen Analitik (run agen tujuan).
      const { data: runs } = await supabase
        .from('agent_runs')
        .select('task,status,result,created_at')
        .order('created_at', { ascending: false })
        .limit(60);
      if (alive && runs) {
        setRouted(
          runs
            .filter(
              (r) =>
                (r.result as Record<string, unknown> | null)?.analytics_task,
            )
            .slice(0, 6)
            .map((r) => {
              const t = (r.result as Record<string, unknown>)
                .analytics_task as Record<string, unknown>;
              return {
                task: String(t.task ?? r.task ?? ''),
                status: r.status,
                created_at: r.created_at,
                targetName: String(t.targetName ?? t.target ?? 'Agen'),
                evidence: String(t.evidence ?? ''),
                priority: String(t.priority ?? ''),
              };
            }),
        );
      }
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!stage && !draft && routed.length === 0) return null;
  const when = (iso: string) =>
    new Date(iso).toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Bot className="h-5 w-5 text-teal-700" />
        <h2 className="font-semibold">Monitoring Agen Analitik</h2>
        <Badge variant="outline">agen server CreatorOS</Badge>
      </div>
      {stage && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            Tahap 9 pipeline terakhir · {when(stage.updated_at)} WIB ·{' '}
            <Link className="underline" href="/dashboard/automation/pipeline">
              buka Pipeline Video
            </Link>
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">
            {stage.result_text}
          </pre>
        </div>
      )}
      {draft && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            Agen Analitik Channel terjadwal (Senin 07.00 WIB) ·{' '}
            {when(draft.created_at)} WIB · status {draft.status} ·{' '}
            <Link className="underline" href="/dashboard/approval">
              buka Approval
            </Link>
          </p>
          <p className="text-sm font-medium">{draft.title}</p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-sm">
            {draft.body}
          </pre>
          <RecommendationToVideo
            className="pt-1"
            input={{
              sourceKey: `agent-approval:${draft.id}`,
              title: draft.title,
              body: draft.body,
              originLabel: 'Agen Analitik',
            }}
          />
        </div>
      )}
      {routed.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">
            Tugas perbaikan dari Agen Analitik{' '}
            <Link className="text-xs font-normal underline" href="/dashboard/approval">
              hasil agen tujuan masuk Approval
            </Link>
          </p>
          {routed.map((r, i) => (
            <div
              key={`${r.created_at}-${i}`}
              className="rounded-md border border-teal-700/30 bg-teal-700/5 p-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{r.targetName}</Badge>
                <Badge variant="secondary">{r.status}</Badge>
                {r.priority && <span className="text-xs">prioritas {r.priority}</span>}
                <span className="text-xs text-muted-foreground">{when(r.created_at)} WIB</span>
              </div>
              <p className="mt-1">{r.task}</p>
              {r.evidence && (
                <p className="mt-0.5 text-xs text-muted-foreground">Bukti: {r.evidence}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
