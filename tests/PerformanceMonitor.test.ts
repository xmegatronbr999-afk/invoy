import { describe, expect, it } from 'vitest';
import { analyzeFrameTimes, PerformanceMonitor } from '../src/perf/PerformanceMonitor';
import { AdaptiveQuality } from '../src/perf/AdaptiveQuality';
import { getProfile } from '../src/device/QualitySettings';
import type { QualityProfile } from '../src/device/types';
import type { PerfMetrics } from '../src/perf/PerformanceMonitor';
import type { IRenderer } from '../src/renderer/IRenderer';
import type { LightingRig } from '../src/scene/LightingRig';

describe('analyzeFrameTimes / PerformanceMonitor', () => {
  it('derives fps and percentiles from frame times', () => {
    const a = analyzeFrameTimes([10, 20, 30, 40, 50]);
    expect(a.fps).toBeCloseTo(1000 / 30, 6);
    expect(a.p50).toBe(30);
    expect(a.p95).toBe(50);
    expect(analyzeFrameTimes([]).fps).toBe(0);
  });

  it('tracks rolling window, render info and heap', () => {
    const pm = new PerformanceMonitor();
    pm.recordFrame(16.6, { calls: 24, triangles: 12000, geometries: 8, textures: 3, programs: 4 });
    pm.setGpuMs(7.3);
    pm.setResolutionScale(0.85);
    pm.setTier('high');
    const m = pm.getMetrics();
    expect(m.fps).toBeCloseTo(1000 / 16.6, 2);
    expect(m.drawCalls).toBe(24);
    expect(m.triangles).toBe(12000);
    expect(m.gpuMs).toBe(7.3);
    expect(m.resolutionScale).toBe(0.85);
    expect(m.tier).toBe('high');
    expect(m.p95).toBeCloseTo(16.6, 4);
    pm.reset();
    expect(pm.getMetrics().fps).toBe(0);
  });
});

function makeMetrics(fps: number): PerfMetrics {
  return {
    fps,
    frameTimeMs: 1000 / fps,
    p95: 1000 / fps,
    p99: 1000 / fps,
    minFps: fps,
    maxFps: fps,
    drawCalls: 10,
    triangles: 1000,
    geometries: 5,
    textures: 2,
    programs: 3,
    jsHeapMB: 20,
    gpuMs: null,
    resolutionScale: 1,
    tier: 'high',
  };
}

describe('AdaptiveQuality', () => {
  const makeRenderer = () => {
    let scale = 1;
    const r = {
      setResolutionScale: (s: number) => { scale = s; },
      getResolutionScale: () => scale,
    } as unknown as IRenderer;
    return r;
  };

  const makeLighting = () => ({
    setShadowsEnabled: () => {},
    setShadowMapSize: () => {},
  }) as unknown as LightingRig;

  function evalForSeconds(aq: AdaptiveQuality, fps: number, seconds: number) {
    // 1 s evaluation interval; 1.1 s per call to cross the boundary safely.
    for (let i = 0; i < seconds; i++) aq.update(1.1, makeMetrics(fps));
  }

  it('reduces resolution scale under sustained low FPS', () => {
    const renderer = makeRenderer();
    const aq = new AdaptiveQuality(renderer, makeLighting(), getProfile('medium'));
    evalForSeconds(aq, 15, 2);
    expect(renderer.getResolutionScale()).toBeLessThan(1);
    expect(renderer.getResolutionScale()).toBeGreaterThanOrEqual(getProfile('medium').resolutionScaleMin);
  });

  it('steps the quality tier down after 3 seconds of critical FPS', () => {
    const changes: QualityProfile[] = [];
    const aq = new AdaptiveQuality(makeRenderer(), makeLighting(), getProfile('high'), (p) => changes.push(p));
    evalForSeconds(aq, 10, 4);
    expect(aq.getTier()).toBe('medium');
    expect(changes.length).toBeGreaterThan(0);
  });

  it('never steps below low or above ultra', () => {
    const low = new AdaptiveQuality(makeRenderer(), makeLighting(), getProfile('low'));
    evalForSeconds(low, 5, 8);
    expect(low.getTier()).toBe('low');
    const ultra = new AdaptiveQuality(makeRenderer(), makeLighting(), getProfile('ultra'));
    evalForSeconds(ultra, 300, 12);
    expect(ultra.getTier()).toBe('ultra');
  });
});
