/**
 * Type declarations for lib/automation-engine.mjs — the pure step logic
 * shared by the browser executor adapter and scripts/automation-worker.mjs.
 * Keep in sync with the .mjs implementation.
 */

export const AUTOMATION_FEATURE: string;
export const MAX_DELAY_MS: number;
export const AUTOMATION_LIMITS_NOTE: string;
export const SUPPORTED_NODE_KINDS: Record<string, string>;
export const UNSUPPORTED_NODE_REASONS: Record<string, string>;
export const SUPPORTED_AGENT_KINDS: Record<string, string>;
export const UNSUPPORTED_AGENT_REASONS: Record<string, string>;
export const RESEARCH_GUARDRAILS: string;

export interface AutomationNodeLike {
  id?: string;
  type?: string;
  label?: string;
  config?: Record<string, unknown>;
}

export interface AutomationStepContext {
  workflowId?: string | null;
  workflowName?: string;
  executionId?: string | null;
  previousResults?: Array<{
    label?: string | null;
    node_type?: string | null;
    result_text?: string | null;
  }>;
}

export function classifyNode(node: AutomationNodeLike): {
  supported: boolean;
  kind: string;
  type: string;
  reason?: string;
};

export type AiStepBuild =
  | { ok: true; kind: string; prompt: string; params: Record<string, unknown> }
  | { ok: false; error: string };

export function buildAiStep(
  node: AutomationNodeLike,
  context?: AutomationStepContext,
): AiStepBuild;

export type AgentAiBuild =
  | {
      ok: true;
      kind: string;
      prompt: string;
      params: Record<string, unknown>;
      taskSummary: string;
    }
  | { ok: false; error: string };

export function buildAgentAi(
  agent: {
    name?: string;
    type?: string;
    description?: string | null;
    config?: Record<string, unknown> | null;
  },
  options?: {
    analyticsContext?: string;
    revisionNote?: string;
    previousDraft?: string;
    inputDraft?: string;
    inputNote?: string;
    analyticsTask?: {
      task: string;
      evidence?: string;
      key?: string;
    } | null;
  },
): AgentAiBuild;

export function parseDelayMs(
  node: AutomationNodeLike,
): { ok: true; ms: number } | { ok: false; error: string };

export function nextRunAt(schedule: string | null | undefined, from?: Date): string | null;

export function isPrivateIp(ip: string): boolean;
export function validateWebhookUrl(rawUrl: string): string | null;

export type WebhookStepBuild =
  | {
      ok: true;
      url: string | null;
      webhookId: string | null;
      method: string;
      event: string;
      payload: unknown;
    }
  | { ok: false; error: string };

export function buildWebhookStep(
  node: AutomationNodeLike,
  context?: AutomationStepContext,
): WebhookStepBuild;

export function buildNotifyMessage(
  node: AutomationNodeLike,
  context?: AutomationStepContext,
): string;

export function summarizeNodeResults(nodeResults: unknown): string;

export type ResearchStepBuild =
  | {
      ok: true;
      keyword: string;
      region: string;
      category: string | null;
      limit: number;
      language: string;
      source: string;
    }
  | { ok: false; error: string };

export function buildResearchStep(node: AutomationNodeLike): ResearchStepBuild;

export interface ResearchVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string | null;
  viewCount: number | null;
  likeCount: number | null;
  commentCount: number | null;
  duration: string;
  categoryId: string | null;
  country: string | null;
  description: string;
  cachedAt: string | null;
}

export function normalizeResearchVideo(raw: unknown): ResearchVideo | null;
export function filterRelevantVideos(
  videos: ResearchVideo[],
  keyword: string,
): ResearchVideo[];
export function viewsPerDay(video: ResearchVideo, now?: Date): number | null;
export function formatResearchResult(input: {
  videos?: ResearchVideo[];
  suggestions?: Array<Record<string, unknown>>;
  keyword?: string;
  region?: string;
  category?: string | null;
  source?: string;
  fetchedAt?: string;
  coverageNote?: string;
  now?: Date;
}): string;
export function researchEmptyError(
  built: { region: string; category: string | null; keyword: string },
  detail?: string,
): string;
export function extractContentIdeas(
  result: unknown,
  resultText: string | null | undefined,
): {
  ideas: Array<{ title: string; description: string; tags?: string[] }>;
  savedContentIds: string[];
};
export function contentIdeaRows(
  ideas: Array<{ title: string; description: string; tags?: string[] }>,
  marker: string,
): Array<Record<string, unknown>>;

export const APPROVAL_FORMAT_INSTRUCTION: string;
export const TEXT_PROVIDER_ID: string;
export const TEXT_TIER_MODELS: Record<string, string[]>;
export const NON_TEXT_FEATURES: Set<string>;

export function nextWibTimeIso(
  hour: number | string,
  minute: number | string,
  from?: Date,
): string | null;
export function rollSuggestedPublishAt(iso: string | null | undefined, from?: Date): string | null;
export function parseApprovalDraft(
  resultText: string | null | undefined,
  fallbackTitle?: string,
  from?: Date,
): {
  title: string;
  body: string;
  suggested_time: string | null;
  suggested_publish_at: string | null;
};
export function buildApprovalRow(input: {
  agent: { id?: string; name?: string; config?: Record<string, unknown> | null };
  runId: string;
  userId: string;
  resultText: string | null | undefined;
  provider?: Record<string, unknown> | null;
  from?: Date;
}): Record<string, unknown> | null;
export function scheduleLabel(schedule: string | null | undefined): string;
export function textRoutingForJob(
  kind: string,
  params?: Record<string, unknown>,
): { provider: string; tier: string; model_chain: string[]; max_tokens: number } | null;
export function withTextProviderParams(
  kind: string,
  params?: Record<string, unknown>,
): Record<string, unknown>;
