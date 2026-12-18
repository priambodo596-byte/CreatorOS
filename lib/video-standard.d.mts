export const VIDEO_STANDARD: string;
export const VIDEO_QC_STANDARD: string;
export const VIDEO_FORMATS: string[];
export function renderedVideoMeetsStandard(
  video: Record<string, unknown> | null | undefined,
): boolean;
