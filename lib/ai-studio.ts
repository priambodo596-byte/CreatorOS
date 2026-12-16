import { enqueueAIStudioJob, type AIStudioJob } from './ai-studio-jobs';

/**
 * AI Studio requests are queued, not generated inline.
 *
 * CreatorOS is personal-first: every "generate" action below inserts a
 * pending job into `ai_studio_jobs` and Muse (Rio's personal agent) works
 * the queue via scripts/ai-studio-jobs.mjs, writing the result back to the
 * job row. There is no AI provider behind this yet; at launch the worker
 * side can be swapped for Composio Platform without changing these calls.
 */

export type { AIStudioJob };

export interface ScriptGenerationRequest {
  keyword: string;
  audience: string;
  durationMinutes: number;
  language: string;
  tone?: string;
  modelPreference?: string;
}

export type CTAType = 'subscribe' | 'like' | 'comment' | 'link' | 'custom';

export async function queueScriptGeneration(
  req: ScriptGenerationRequest,
): Promise<AIStudioJob> {
  return enqueueAIStudioJob({
    kind: 'script',
    prompt: req.keyword,
    params: {
      audience: req.audience,
      durationMinutes: req.durationMinutes,
      language: req.language,
      tone: req.tone,
      modelPreference: req.modelPreference,
    },
  });
}

export async function queueStoryboard(
  script: string,
  modelPreference?: string,
): Promise<AIStudioJob> {
  return enqueueAIStudioJob({
    kind: 'storyboard',
    prompt: script,
    params: { modelPreference },
  });
}

export async function queueHooks(
  topic: string,
  count: number,
  modelPreference?: string,
): Promise<AIStudioJob> {
  return enqueueAIStudioJob({
    kind: 'hook',
    prompt: topic,
    params: { count, modelPreference },
  });
}

export async function queueCTAs(
  topic: string,
  ctaType: CTAType,
  customText?: string,
  modelPreference?: string,
): Promise<AIStudioJob> {
  return enqueueAIStudioJob({
    kind: 'cta',
    prompt: topic,
    params: { ctaType, customText, modelPreference },
  });
}

export async function queueRewrite(
  originalScript: string,
  tone: string,
  style: string,
  modelPreference?: string,
): Promise<AIStudioJob> {
  return enqueueAIStudioJob({
    kind: 'rewrite',
    prompt: originalScript,
    params: { tone, style, modelPreference },
  });
}

export async function queueTranslation(
  script: string,
  targetLanguage: string,
  modelPreference?: string,
): Promise<AIStudioJob> {
  return enqueueAIStudioJob({
    kind: 'translate',
    prompt: script,
    params: { targetLanguage, modelPreference },
  });
}

// ─── Utility: Copy to Clipboard ──────────────────────────────────────────────

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
