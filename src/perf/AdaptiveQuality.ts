import type { IRenderer } from '../renderer/IRenderer';
import type { LightingRig } from '../scene/LightingRig';
import type { QualityProfile, QualityTier } from '../device/types';
import { getProfile, stepDown, stepUp } from '../device/QualitySettings';
import { clamp } from '../utils/math';
import type { PerfMetrics } from './PerformanceMonitor';
import { logger } from '../core/Logger';

export type TierChangeHandler = (profile: QualityProfile) => void;

/**
 * Adaptive quality controller.
 *
 * Two levers, cheapest first:
 *   1. Dynamic Resolution Scaling — scales the internal render resolution in
 *      [profile.resolutionScaleMin, 1] when FPS drops below ~90% of target, and
 *      recovers slowly when there is headroom. Always safe (no reallocation).
 *   2. Tier stepping — after sustained critical underperformance (3 s), steps
 *      down one tier (e.g. shadows off, lower cap). After 8 s of large headroom
 *      at full resolution, steps back up.
 *
 * MSAA (antialias) is fixed when the WebGL context is created (a browser
 * limitation), so a tier switch that crosses the MSAA boundary keeps the
 * creation-time setting; this is logged and documented in PERFORMANCE.md.
 */
export class AdaptiveQuality {
  private renderer: IRenderer;
  private lighting: LightingRig;
  private profile: QualityProfile;
  private onTierChange?: TierChangeHandler;

  private resolutionScale = 1;
  private tier: QualityTier;
  private readonly evaluationInterval = 1.0; // seconds
  private evalAccumulator = 0;
  private lowStreak = 0;
  private highStreak = 0;

  constructor(
    renderer: IRenderer,
    lighting: LightingRig,
    profile: QualityProfile,
    onTierChange?: TierChangeHandler,
  ) {
    this.renderer = renderer;
    this.lighting = lighting;
    this.profile = profile;
    this.tier = profile.tier;
    this.onTierChange = onTierChange;
    this.renderer.setResolutionScale(this.resolutionScale);
  }

  setProfile(profile: QualityProfile): void {
    this.profile = profile;
    this.tier = profile.tier;
    this.lowStreak = 0;
    this.highStreak = 0;
  }

  getTier(): QualityTier {
    return this.tier;
  }

  getResolutionScale(): number {
    return this.resolutionScale;
  }

  private applyResolutionScale(): void {
    const min = this.profile.resolutionScaleMin;
    this.resolutionScale = clamp(this.resolutionScale, min, 1);
    this.renderer.setResolutionScale(this.resolutionScale);
  }

  private changeTier(next: QualityTier): void {
    if (next === this.tier) return;
    const prev = this.tier;
    const profile = getProfile(next);
    // Preserve dynamic-resolution bounds from the active auto selection.
    profile.resolutionScaleMin = this.profile.resolutionScaleMin;
    profile.resolutionScaleMax = this.profile.resolutionScaleMax;
    profile.targetFps = this.profile.targetFps;
    profile.maxAnisotropy = Math.min(profile.maxAnisotropy, this.profile.maxAnisotropy);

    const aaDiffers = profile.antialias !== this.profile.antialias;
    this.tier = next;
    this.profile = profile;

    this.lighting.setShadowsEnabled(profile.shadowsEnabled);
    this.lighting.setShadowMapSize(profile.shadowMapSize);
    this.applyResolutionScale();

    logger.info(
      'adaptive',
      `tier ${prev} → ${next} (res=${this.resolutionScale.toFixed(2)}${aaDiffers ? ', MSAA mantido da criação do contexto' : ''})`,
    );
    this.onTierChange?.(profile);
  }

  update(dt: number, metrics: PerfMetrics): void {
    this.evalAccumulator += dt;
    if (this.evalAccumulator < this.evaluationInterval) return;
    this.evalAccumulator = 0;

    const target = this.profile.targetFps;
    const fps = metrics.fps;

    // --- Dynamic resolution scaling ---
    if (fps > 0 && fps < target * 0.9) {
      this.resolutionScale *= 0.92;
      this.applyResolutionScale();
    } else if (fps > target * 1.12 && this.resolutionScale < 1) {
      this.resolutionScale = Math.min(1, this.resolutionScale + 0.04);
      this.applyResolutionScale();
    }

    // --- Tiered fallback / upgrade ---
    if (fps > 0 && fps < target * 0.55) {
      this.lowStreak += 1;
      this.highStreak = 0;
      if (this.lowStreak >= 3) {
        this.changeTier(stepDown(this.tier));
        this.lowStreak = 0;
      }
    } else if (fps > target * 1.3 && this.resolutionScale >= 1) {
      this.highStreak += 1;
      this.lowStreak = 0;
      if (this.highStreak >= 8) {
        this.changeTier(stepUp(this.tier));
        this.highStreak = 0;
      }
    } else {
      this.lowStreak = 0;
      this.highStreak = 0;
    }
  }
}
