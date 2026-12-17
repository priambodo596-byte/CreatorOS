import { supabase } from './supabase-client';
import { AGENT_PRESETS, presetAgentRow, presetByKey, type AgentPreset } from './agent-presets-data.mjs';
import type { AIAgentRow } from './automation';

export { AGENT_PRESETS, presetByKey, type AgentPreset };

/** preset_key yang sudah terpasang dari daftar agen user saat ini. */
export function installedPresetKeys(agents: AIAgentRow[]): Set<string> {
  const keys = new Set<string>();
  for (const agent of agents) {
    const key = (agent.config as Record<string, unknown> | null)?.preset_key;
    if (typeof key === 'string' && key) keys.add(key);
  }
  return keys;
}

/**
 * Pasang preset agen siap pakai yang belum ada untuk user login
 * (dedupe lewat config.preset_key, jadi klik berulang aman).
 * Mengembalikan agen yang baru dipasang.
 */
export async function installAgentPresets(existingAgents: AIAgentRow[]): Promise<AIAgentRow[]> {
  const { data: userRes, error: userError } = await supabase.auth.getUser();
  if (userError || !userRes.user) {
    throw new Error('Kamu harus login dulu untuk memasang agen siap pakai.');
  }
  const installed = installedPresetKeys(existingAgents);
  const missing = AGENT_PRESETS.filter((preset) => !installed.has(preset.preset_key));
  if (missing.length === 0) return [];

  const rows = missing.map((preset) => presetAgentRow(preset, userRes.user.id));
  const { data, error } = await supabase.from('ai_agents').insert(rows).select('*');
  if (error) throw new Error(`Gagal memasang agen siap pakai: ${error.message}`);
  return (data ?? []) as AIAgentRow[];
}
