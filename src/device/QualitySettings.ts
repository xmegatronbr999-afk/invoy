import type { Capabilities, QualityProfile, QualityTier } from './types';

/**
 * Preset quality profiles. The four tiers (low / medium / high / ultra) map to
 * concrete engine parameters. They are intentionally conservative on mobile:
 * pixel ratio is capped, shadow maps are bounded, and antialiasing is off on the
 * lowest tier because it is the single most expensive fill-rate cost on phones.
 */
export const PRESETS: Record<QualityTier, QualityProfile> = {
  low: {
    tier: 'low',
    pixelRatioCap: 1.0,
    shadowMapSize: 1024,
    shadowsEnabled: false,
    antialias: false,
    environmentIntensity: 0.7,
    maxAnisotropy: 1,
    textureSizeCap: 1024,
    lodBias: 1.5,
    instancingEnabled: true,
    targetFps: 30,
    resolutionScaleMin: 0.6,
    resolutionScaleMax: 1.0,
  },
  medium: {
    tier: 'medium',
    pixelRatioCap: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    antialias: true,
    environmentIntensity: 0.85,
    maxAnisotropy: 4,
    textureSizeCap: 2048,
    lodBias: 1.0,
    instancingEnabled: true,
    targetFps: 30,
    resolutionScaleMin: 0.6,
    resolutionScaleMax: 1.0,
  },
  high: {
    tier: 'high',
    pixelRatioCap: 2.0,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    antialias: true,
    environmentIntensity: 1.0,
    maxAnisotropy: 8,
    textureSizeCap: 4096,
    lodBias: 0.5,
    instancingEnabled: true,
    targetFps: 60,
    resolutionScaleMin: 0.7,
    resolutionScaleMax: 1.0,
  },
  ultra: {
    tier: 'ultra',
    pixelRatioCap: 2.0,
    shadowMapSize: 4096,
    shadowsEnabled: true,
    antialias: true,
    environmentIntensity: 1.0,
    maxAnisotropy: 16,
    textureSizeCap: 8192,
    lodBias: 0.0,
    instancingEnabled: true,
    targetFps: 60,
    resolutionScaleMin: 0.8,
    resolutionScaleMax: 1.0,
  },
};

const TIER_ORDER: QualityTier[] = ['low', 'medium', 'high', 'ultra'];

/** Deep clone so callers can freely mutate the returned profile. */
export function getProfile(tier: QualityTier): QualityProfile {
  return structuredClone(PRESETS[tier]);
}

/** Convert a 0..100 score into a tier. */
export function scoreToTier(score: number): QualityTier {
  if (score >= 82) return 'ultra';
  if (score >= 60) return 'high';
  if (score >= 38) return 'medium';
  return 'low';
}

/**
 * Choose the best quality tier automatically from detected capabilities,
 * applying hard safety constraints that cannot be overridden by score alone:
 *   - No WebGL2  -> shadows are disabled (software/fallback path).
 *   - <=2 GB RAM -> capped at "medium" (memory pressure on low-end phones).
 *   - >16k max texture size is uncommon; large caps still honored.
 */
export function selectAutomatic(caps: Capabilities): {
  tier: QualityTier;
  profile: QualityProfile;
  auto: true;
  score: number;
} {
  let tier = scoreToTier(caps.score);

  if (!caps.webgl2) {
    // Fallback renderer: keep it light.
    if (TIER_ORDER.indexOf(tier) > TIER_ORDER.indexOf('low')) tier = 'low';
  }
  if (typeof caps.deviceMemory === 'number' && caps.deviceMemory <= 2) {
    const cap = 'medium' as QualityTier;
    if (TIER_ORDER.indexOf(tier) > TIER_ORDER.indexOf(cap)) tier = cap;
  }

  const profile = getProfile(tier);
  // Constraints that always win over the preset:
  if (!caps.webgl2) profile.shadowsEnabled = false;

  return { tier, profile, auto: true, score: caps.score };
}

/** Move one step down the tier ladder (used by adaptive quality). */
export function stepDown(tier: QualityTier): QualityTier {
  const i = TIER_ORDER.indexOf(tier);
  return TIER_ORDER[Math.max(0, i - 1)];
}

/** Move one step up the tier ladder. */
export function stepUp(tier: QualityTier): QualityTier {
  const i = TIER_ORDER.indexOf(tier);
  return TIER_ORDER[Math.min(TIER_ORDER.length - 1, i + 1)];
}
