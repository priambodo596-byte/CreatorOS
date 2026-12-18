export interface VideoModelProvider {
  id: string;
  name: string;
  note: string;
  keyHint: string;
}
export interface VideoModel {
  id: string;
  provider: string;
  name: string;
  use: string;
  priceNote: string;
  maxClip: string;
}
export const VIDEO_MODEL_PROVIDERS: VideoModelProvider[];
export const VIDEO_MODELS: VideoModel[];
export const DEFAULT_VIDEO_MODEL_ID: string;
export function videoModelById(id: string): VideoModel | null;
export function videoProviderById(id: string): VideoModelProvider | null;
