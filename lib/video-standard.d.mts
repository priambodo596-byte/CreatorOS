export const VIDEO_STANDARD: string;
export const VIDEO_QC_STANDARD: string;
export const VIDEO_FORMATS: string[];
export interface VideoStyle {
  id: string;
  label: string;
  requiresVideoModel: boolean;
  format: string | null;
}
export const VIDEO_STYLES: VideoStyle[];
export const DEFAULT_VIDEO_STYLE_ID: string;
export function videoStyleById(id?: string | null): VideoStyle;
export const VEGETABLE_WORLD_STANDARD: string;
export const VEGETABLE_WORLD_QC_STANDARD: string;
export const PRODUCT_AD_STANDARD: string;
export const PRODUCT_AD_QC_STANDARD: string;
export const KIDS_SONG_CHARACTERS: string;
export const KIDS_SONG_STANDARD: string;
export const KIDS_SONG_QC_STANDARD: string;
export const INTERNAL_FRAME_TEXT_PATTERNS: RegExp[];
export function isInternalFrameText(text?: unknown): boolean;
export function cleanPublicTitle(idea?: unknown): string;
export function styleStandard(styleId?: string | null): string;
export function styleQcStandard(styleId?: string | null): string;
export function renderedVideoMeetsStandard(
  video: Record<string, unknown> | null | undefined,
  styleId?: string | null,
): boolean;
export interface VoiceChoice { id: string; label: string }
export const VOICE_CHOICES: VoiceChoice[];
export function voiceChoiceById(id?: string | null): VoiceChoice;
