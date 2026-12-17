export interface AgentRole {
  stage: number;
  key: string;
  agent: string;
  role: string;
  inputs: string[];
  outputs: string[];
}

export const AGENT_ROLES: AgentRole[];
export function agentRoleByStage(stage: number): AgentRole | null;
export const HANDOFF_INSTRUCTION: string;

export interface AgentHandoff {
  keputusan?: string;
  alasan?: string;
  untuk_berikutnya?: string[];
  risiko?: string[];
}

export function parseHandoff(text: string | null | undefined): AgentHandoff | null;
export function validateStageOutput(
  stageNo: number,
  text: string | null | undefined,
): { ok: boolean; handoff: AgentHandoff | null; problems: string[] };

export interface AiCapability {
  feature: string;
  menu: string;
  status: 'ai' | 'approval' | 'belum';
  how: string;
  limit: string;
}

export const AI_CAPABILITY_MAP: AiCapability[];
