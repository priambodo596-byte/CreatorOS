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
  pricePerSecondIdr?: number;
  maxClip: string;
}
export const VIDEO_MODEL_PROVIDERS: VideoModelProvider[];
export const VIDEO_MODELS: VideoModel[];
export const DEFAULT_VIDEO_MODEL_ID: string;
export function videoModelById(id: string): VideoModel | null;
export function videoProviderById(id: string): VideoModelProvider | null;
export interface VegetableWorldPilotScene {
  no: number;
  seconds: number;
  title: string;
  prompt: string;
}
export interface VegetableWorldPilot {
  id: string;
  label: string;
  style: string;
  provider: string;
  model: string;
  format: string;
  aspect: string;
  totalSeconds: number;
  scenes: VegetableWorldPilotScene[];
  audio: string;
  costCapNote: string;
  approvalGate: string;
}
export const VEGETABLE_WORLD_PILOT: VegetableWorldPilot;
export function vegetableWorldPilotText(): string;
export const VIDEO_AI_MONTHLY_LIMIT_IDR: number;
export const VIDEO_AI_BUDGET_RULE: string;
export function formatIdr(n: number): string;
