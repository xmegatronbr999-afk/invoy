/** Shared type definitions describing the device, quality tiers and profiles. */

export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';

/**
 * Everything the engine learned about the running device. `score` is a 0..100
 * heuristic; the rest are concrete, probe-derived facts used for tuning.
 */
export interface Capabilities {
  webgl2: boolean;
  webgl1: boolean;
  webgpu: boolean;
  maxTextureSize: number;
  maxAnisotropy: number;
  renderer: string;
  vendor: string;
  deviceMemory?: number; // GB (navigator.deviceMemory, coarse)
  hardwareConcurrency: number;
  pixelRatio: number;
  screenWidth: number;
  screenHeight: number;
  touch: boolean;
  isMobile: boolean;
  colorBufferFloat: boolean;
  floatBlend: boolean;
  maxFragmentUniformVectors: number;
  /** 0..100 heuristic device power score. */
  score: number;
}

/**
 * A concrete set of rendering parameters for a given tier. Instances are deep
 * clones so the engine can mutate (e.g. dynamic-resolution) without side effects.
 */
export interface QualityProfile {
  tier: QualityTier;
  /** Upper bound for devicePixelRatio (mobile: cap at 2 to avoid 3x fill cost). */
  pixelRatioCap: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  antialias: boolean;
  /** IBL / environment reflection intensity. */
  environmentIntensity: number;
  maxAnisotropy: number;
  /** Max texture dimension the engine is allowed to load/use. */
  textureSizeCap: number;
  /** LOD bias (higher = switch to lower detail sooner). */
  lodBias: number;
  instancingEnabled: boolean;
  /** Frame-rate target this tier is tuned for. */
  targetFps: number;
  /** Dynamic resolution scaling bounds. */
  resolutionScaleMin: number;
  resolutionScaleMax: number;
}
