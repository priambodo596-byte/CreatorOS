'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bot } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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
    title: string;
    body: string;
    status: string;
    created_at: string;
  } | null>(null);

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
        .select('title,body,status,created_at')
        .eq('preset_key', 'analitik-channel')
        .order('created_at', { ascending: false })
        .limit(1);
      if (alive && drafts?.[0]) setDraft(drafts[0]);
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!stage && !draft) return null;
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
        </div>
      )}
    </Card>
  );
}
