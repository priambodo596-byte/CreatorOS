export interface PipelineStageDef {
  no: number;
  key: string;
  title: string;
  tier: 'murah' | 'kualitas' | 'premium' | null;
  gate: boolean;
  output: 'teks' | 'paket-teks' | 'file-video' | 'publikasi';
  desc: string;
}

export const PIPELINE_STAGES: PipelineStageDef[];
export const PIPELINE_PLATFORMS: Array<{ key: string; label: string; connected: boolean }>;
export function stageByNo(no: number): PipelineStageDef | null;
export function buildStagePrompt(
  stageNo: number,
  ctx?: {
    idea?: string;
    notes?: string;
    format?: string;
    style?: string;
    videoModel?: string;
    platforms?: string[];
    previous?: Array<{
      no: number;
      title: string;
      result?: string | null;
      handoff?: Record<string, unknown> | null;
    }>;
    revisionNote?: string;
    analyticsContext?: string;
    videoEvidence?: string;
  },
): string;
