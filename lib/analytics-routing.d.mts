export const ANALYTICS_ROUTE_TARGETS: Record<string, string>;
export const ANALYTICS_ROUTE_MAX: number;
export const ANALYTICS_ROUTE_DEDUPE_DAYS: number;
export const ANALYTICS_ROUTING_INSTRUCTION: string;
export interface AnalyticsRoute {
  target: string;
  targetName: string;
  key: string;
  task: string;
  evidence: string;
  priority: string;
}
export function parseAnalyticsRoutes(
  resultText: string | null | undefined,
): AnalyticsRoute[];
export function analyticsRouteDedupeKey(
  userId: string,
  route: AnalyticsRoute,
): string;
export function analyticsOriginLabel(
  origin: Record<string, unknown> | null | undefined,
): string | null;
