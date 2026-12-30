/** Small, dependency-free math helpers shared across the engine. */

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Frame-rate independent exponential damping (Freya Holmer style). */
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));

export const degToRad = (d: number): number => (d * Math.PI) / 180;
export const radToDeg = (r: number): number => (r * 180) / Math.PI;

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Convert spherical coords (radius, phi from +Y, theta around Y) to Cartesian. */
export function sphericalToCartesian(
  radius: number,
  phi: number,
  theta: number,
  out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
): { x: number; y: number; z: number } {
  const sinPhi = Math.sin(phi);
  out.x = radius * sinPhi * Math.sin(theta);
  out.y = radius * Math.cos(phi);
  out.z = radius * sinPhi * Math.cos(theta);
  return out;
}

/** Normalize a 2D vector, returning components and length in [0, 1] (clamped). */
export function normalize2(
  x: number,
  y: number,
): { x: number; y: number; magnitude: number } {
  const len = Math.hypot(x, y);
  if (len < 1e-6) return { x: 0, y: 0, magnitude: 0 };
  const m = Math.min(len, 1);
  return { x: (x / len) * m, y: (y / len) * m, magnitude: m };
}

export const formatBytes = (bytes: number): string => {
  if (!bytes || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

export const formatNumber = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;

/** Simple rolling average over a numeric array. */
export const average = (arr: number[]): number =>
  arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;

/** Nearest-rank percentile (0..1) over an array of numbers (non-mutating copy). */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp(Math.ceil(p * sorted.length) - 1, 0, sorted.length - 1);
  return sorted[idx];
}
