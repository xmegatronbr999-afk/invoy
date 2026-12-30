import { average, percentile } from '../utils/math';
import type { QualityTier } from '../device/types';

/** Snapshot of performance metrics surfaced to the HUD / diagnostics. */
export interface PerfMetrics {
  fps: number;
  frameTimeMs: number;
  p95: number; // ms
  p99: number; // ms
  minFps: number;
  maxFps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  jsHeapMB: number;
  gpuMs: number | null;
  resolutionScale: number;
  tier: QualityTier;
}

export interface RenderInfo {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
}

/** PURE: derive fps / percentiles from a buffer of per-frame millisecond times. */
export function analyzeFrameTimes(times: number[]): {
  fps: number;
  average: number;
  p50: number;
  p95: number;
  p99: number;
} {
  if (!times.length) return { fps: 0, average: 0, p50: 0, p95: 0, p99: 0 };
  const avg = average(times);
  return {
    fps: avg > 0 ? 1000 / avg : 0,
    average: avg,
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    p99: percentile(times, 0.99),
  };
}

/**
 * Lightweight, allocation-light performance monitor.
 *
 * Tracks frame time (rolling window), draws/triangles (from renderer.info),
 * JS heap (when the browser exposes it) and optional GPU time. Holds only
 * numbers — safe to unit test in Node without WebGL.
 */
export class PerformanceMonitor {
  private times: number[] = [];
  private capacity = 180; // ~3s @ 60fps

  private minFps = Infinity;
  private maxFps = 0;

  private lastInfo: RenderInfo = { calls: 0, triangles: 0, geometries: 0, textures: 0, programs: 0 };
  private gpuMs: number | null = null;
  private jsHeapMB = 0;

  private resolutionScale = 1;
  private tier: QualityTier = 'high';

  setResolutionScale(s: number): void {
    this.resolutionScale = s;
  }
  setTier(t: QualityTier): void {
    this.tier = t;
  }
  setGpuMs(ms: number | null): void {
    this.gpuMs = ms;
  }

  /** Record one rendered frame. Cheap; called every frame. */
  recordFrame(frameTimeMs: number, info?: RenderInfo): void {
    this.times.push(frameTimeMs);
    if (this.times.length > this.capacity) this.times.shift();
    if (info) this.lastInfo = info;

    const fps = frameTimeMs > 0 ? 1000 / frameTimeMs : 0;
    if (fps > 0) {
      this.minFps = Math.min(this.minFps, fps);
      this.maxFps = Math.max(this.maxFps, fps);
    }
  }

  /** Read JS heap if the environment exposes it (Chromium only). */
  sampleHeap(): void {
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    if (mem) this.jsHeapMB = mem.usedJSHeapSize / (1024 * 1024);
  }

  getMetrics(): PerfMetrics {
    const a = analyzeFrameTimes(this.times);
    return {
      fps: a.fps,
      frameTimeMs: a.average,
      p95: a.p95,
      p99: a.p99,
      minFps: this.minFps === Infinity ? 0 : this.minFps,
      maxFps: this.maxFps,
      drawCalls: this.lastInfo.calls,
      triangles: this.lastInfo.triangles,
      geometries: this.lastInfo.geometries,
      textures: this.lastInfo.textures,
      programs: this.lastInfo.programs,
      jsHeapMB: this.jsHeapMB,
      gpuMs: this.gpuMs,
      resolutionScale: this.resolutionScale,
      tier: this.tier,
    };
  }

  reset(): void {
    this.times = [];
    this.minFps = Infinity;
    this.maxFps = 0;
  }
}
