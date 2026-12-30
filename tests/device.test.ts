import { describe, expect, it } from 'vitest';
import { classifyDevice, type DeviceSpec } from '../src/device/CapabilityDetector';
import { getProfile, PRESETS, scoreToTier, selectAutomatic, stepDown, stepUp } from '../src/device/QualitySettings';

const midPhone: DeviceSpec = {
  hardwareConcurrency: 8,
  deviceMemory: 4,
  gpuRenderer: 'Adreno (TM) 640',
  maxTextureSize: 8192,
  isMobile: true,
  webgl2: true,
  pixelRatio: 2.75,
  touch: true,
};

const software: DeviceSpec = {
  hardwareConcurrency: 2,
  deviceMemory: 2,
  gpuRenderer: 'SwiftShader',
  maxTextureSize: 4096,
  isMobile: false,
  webgl2: false,
  pixelRatio: 1,
  touch: false,
};

describe('capability classification', () => {
  it('scores a mid-range phone above a software rasterizer', () => {
    const good = classifyDevice(midPhone);
    const bad = classifyDevice(software);
    expect(good.score).toBeGreaterThan(bad.score);
    expect(good.webgl2).toBe(true);
    expect(bad.webgl2).toBe(false);
    expect(bad.score).toBeLessThanOrEqual(25);
    expect(good.isMobile).toBe(true);
    expect(good.touch).toBe(true);
  });

  it('recognizes Apple Silicon and high-end Adreno', () => {
    const apple = classifyDevice({ ...midPhone, isMobile: false, gpuRenderer: 'Apple M3 GPU' });
    const adreno8 = classifyDevice({ ...midPhone, gpuRenderer: 'Adreno (TM) 830' });
    expect(apple.score).toBeGreaterThan(classifyDevice({ ...midPhone, gpuRenderer: 'Unknown GPU' }).score);
    expect(adreno8.score).toBeGreaterThan(classifyDevice(midPhone).score);
  });

  it('always returns score within 0..100', () => {
    for (const spec of [midPhone, software, { ...midPhone, hardwareConcurrency: 64, deviceMemory: 128 }]) {
      const s = classifyDevice(spec).score;
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(100);
    }
  });
});

describe('quality presets and automatic selection', () => {
  it('defines the four required tiers with monotonic shadow/pixel budgets', () => {
    expect(Object.keys(PRESETS).sort()).toEqual(['high', 'low', 'medium', 'ultra']);
    expect(PRESETS.low.pixelRatioCap).toBeLessThanOrEqual(PRESETS.medium.pixelRatioCap);
    expect(PRESETS.medium.pixelRatioCap).toBeLessThanOrEqual(PRESETS.high.pixelRatioCap);
    expect(PRESETS.high.shadowMapSize).toBeLessThanOrEqual(PRESETS.ultra.shadowMapSize);
    expect(PRESETS.low.shadowsEnabled).toBe(false);
    expect(['low', 'medium', 'high', 'ultra'].every((t) => PRESETS[t as keyof typeof PRESETS].targetFps === 30 || PRESETS[t as keyof typeof PRESETS].targetFps === 60)).toBe(true);
  });

  it('returns deep-cloned profiles so callers cannot mutate the presets', () => {
    const p = getProfile('high');
    p.shadowMapSize = 64;
    expect(PRESETS.high.shadowMapSize).toBe(2048);
  });

  it('maps scores to tiers and steps within bounds', () => {
    expect(scoreToTier(10)).toBe('low');
    expect(scoreToTier(45)).toBe('medium');
    expect(scoreToTier(70)).toBe('high');
    expect(scoreToTier(95)).toBe('ultra');
    expect(stepDown('low')).toBe('low');
    expect(stepDown('high')).toBe('medium');
    expect(stepUp('ultra')).toBe('ultra');
    expect(stepUp('medium')).toBe('high');
  });

  it('forces low tier + no shadows when WebGL2 is absent', () => {
    const r = selectAutomatic(classifyDevice(software));
    expect(r.tier).toBe('low');
    expect(r.profile.shadowsEnabled).toBe(false);
    expect(r.auto).toBe(true);
  });

  it('caps memory-constrained devices at medium', () => {
    const caps = classifyDevice({ ...midPhone, deviceMemory: 2, gpuRenderer: 'Apple M3 GPU', isMobile: false });
    const r = selectAutomatic(caps);
    expect(r.tier === 'low' || r.tier === 'medium').toBe(true);
  });
});
