/** Type declarations for lib/agent-presets-data.mjs. Keep in sync. */

export interface AgentPreset {
  preset_key: string;
  name: string;
  type: string;
  tier: 'murah' | 'kualitas' | 'premium';
  schedule: string;
  description: string;
  tags: string[];
  prompt: string;
}

export const AGENT_PRESETS: AgentPreset[];

export function presetAgentRow(
  preset: AgentPreset,
  userId: string,
  from?: Date,
): Record<string, unknown>;

export function presetByKey(presetKey: string | null | undefined): AgentPreset | null;
