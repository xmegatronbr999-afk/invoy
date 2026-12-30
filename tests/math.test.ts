import { describe, expect, it } from 'vitest';
import {
  average,
  clamp,
  damp,
  degToRad,
  lerp,
  normalize2,
  percentile,
  smoothstep,
  sphericalToCartesian,
} from '../src/utils/math';

describe('math helpers', () => {
  it('clamps into [min, max]', () => {
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.4, 0, 1)).toBe(0.4);
    expect(clamp(9, 0, 1)).toBe(1);
  });

  it('interpolates and damps towards the target', () => {
    expect(lerp(0, 10, 0.25)).toBe(2.5);
    expect(damp(0, 10, 20, 0.1)).toBeGreaterThan(8);
    expect(damp(0, 10, 20, 0)).toBe(0);
  });

  it('converts degrees to radians and clamps smoothstep', () => {
    expect(degToRad(180)).toBeCloseTo(Math.PI, 8);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 8);
    expect(smoothstep(0, 1, 2)).toBe(1);
  });

  it('maps spherical coordinates to Cartesian', () => {
    const v = sphericalToCartesian(2, Math.PI / 2, 0);
    expect(v.x).toBeCloseTo(0, 8);
    expect(v.y).toBeCloseTo(0, 8);
    expect(v.z).toBeCloseTo(2, 8);
  });

  it('normalizes 2D vectors with clamped magnitude', () => {
    expect(normalize2(0, 0)).toEqual({ x: 0, y: 0, magnitude: 0 });
    const v = normalize2(3, 4);
    expect(v.x).toBeCloseTo(0.6, 8);
    expect(v.y).toBeCloseTo(0.8, 8);
    expect(v.magnitude).toBe(1);
  });

  it('computes average and percentiles without mutating input', () => {
    const data = [50, 10, 30, 20, 40];
    expect(average(data)).toBe(30);
    expect(percentile(data, 0.5)).toBe(30);
    expect(percentile(data, 1)).toBe(50);
    expect(percentile(data, 0)).toBe(10);
    expect(data).toEqual([50, 10, 30, 20, 40]);
    expect(average([])).toBe(0);
    expect(percentile([], 0.95)).toBe(0);
  });
});
