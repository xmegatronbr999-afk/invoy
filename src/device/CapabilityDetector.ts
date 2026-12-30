import type { Capabilities } from './types';
import { clamp } from '../utils/math';

/**
 * Inputs needed to classify a device's relative power. `detectCapabilities()`
 * fills this from the real browser/WebGL; unit tests pass hand-crafted specs.
 */
export interface DeviceSpec {
  hardwareConcurrency: number;
  deviceMemory?: number;
  gpuRenderer?: string;
  gpuVendor?: string;
  maxTextureSize: number;
  isMobile: boolean;
  webgl2: boolean;
  pixelRatio: number;
  touch: boolean;
}

const GPU_KEYWORDS: { test: RegExp; bonus: number; note: string }[] = [
  { test: /swiftshader|llvmpipe|software|microsoft basic/i, bonus: -60, note: 'software rasterizer' },
  { test: /apple\s*(gpu|m[1-9]|a1[0-9])/i, bonus: 18, note: 'Apple Silicon / GPU' },
  { test: /adreno\s*(?:\(tm\)\s*)?(?:7[5-9]0|8[0-9]0|9)/i, bonus: 14, note: 'high-end Adreno' },
  { test: /adreno/i, bonus: 8, note: 'Adreno' },
  { test: /mali-g7|mali-g6|mali-g[0-9]{2}/i, bonus: 9, note: 'Mali-G series' },
  { test: /mali-t|mali-4/i, bonus: 3, note: 'older Mali' },
  { test: /rtx|radeon|geforce|rx\s*[567]/i, bonus: 16, note: 'discrete desktop GPU' },
  { test: /intel.*(iris|arc)/i, bonus: 8, note: 'Intel Iris/Arc' },
  { test: /intel/i, bonus: 3, note: 'Intel integrated' },
  { test: /powervr|imagination/i, bonus: 6, note: 'PowerVR' },
];

/**
 * PURE: compute a 0..100 power score and a fully-populated Capabilities object
 * from a device spec. No DOM, no three.js — safe to unit test in Node.
 */
export function classifyDevice(spec: DeviceSpec): Capabilities {
  let score = 0;
  score += clamp(spec.hardwareConcurrency / 8, 0, 1) * 25; // up to 25
  if (typeof spec.deviceMemory === 'number') {
    score += clamp(spec.deviceMemory / 8, 0, 1) * 20; // up to 20
  }
  score += clamp(spec.maxTextureSize / 16384, 0, 1) * 10; // up to 10
  score += clamp(spec.pixelRatio / 3, 0, 1) * 5; // up to 5
  score += spec.isMobile ? -8 : 6; // mobile thermal limits vs desktop headroom

  const gpu = `${spec.gpuRenderer ?? ''} ${spec.gpuVendor ?? ''}`;
  let gpuNote = 'unknown GPU';
  for (const k of GPU_KEYWORDS) {
    if (k.test.test(gpu)) {
      score += k.bonus;
      gpuNote = k.note;
      break;
    }
  }

  // A WebGL2 context is a hard baseline for our PBR pipeline.
  if (!spec.webgl2) score = Math.min(score, 25);

  score = clamp(Math.round(score), 0, 100);

  const renderer = spec.gpuRenderer?.trim() || (spec.webgl2 ? 'WebGL2 (unidentified)' : 'WebGL1/fallback');
  const vendor = spec.gpuVendor?.trim() || 'unknown';

  return {
    webgl2: spec.webgl2,
    webgl1: true,
    webgpu: false, // filled by detectCapabilities()
    maxTextureSize: spec.maxTextureSize,
    maxAnisotropy: 1,
    renderer,
    vendor,
    deviceMemory: spec.deviceMemory,
    hardwareConcurrency: spec.hardwareConcurrency,
    pixelRatio: spec.pixelRatio,
    screenWidth: 0,
    screenHeight: 0,
    touch: spec.touch,
    isMobile: spec.isMobile,
    colorBufferFloat: false,
    floatBlend: false,
    maxFragmentUniformVectors: 0,
    score,
  };
}

function readGLContext(canvas: HTMLCanvasElement): {
  gl: WebGL2RenderingContext | WebGLRenderingContext | null;
  isWebGL2: boolean;
  maxTextureSize: number;
  maxAnisotropy: number;
  renderer: string;
  vendor: string;
  colorBufferFloat: boolean;
  floatBlend: boolean;
  maxFragmentUniformVectors: number;
} {
  const gl2 = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
  const gl = (gl2 as WebGL2RenderingContext | null) || (canvas.getContext('webgl') as WebGLRenderingContext | null);
  const isWebGL2 = !!gl2;

  if (!gl) {
    return {
      gl: null,
      isWebGL2: false,
      maxTextureSize: 2048,
      maxAnisotropy: 1,
      renderer: '',
      vendor: '',
      colorBufferFloat: false,
      floatBlend: false,
      maxFragmentUniformVectors: 0,
    };
  }

  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const maxFragmentUniformVectors = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number;

  let renderer = '';
  let vendor = '';
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  if (dbg) {
    renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
    vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL));
  } else {
    vendor = String(gl.getParameter(gl.VENDOR));
    renderer = String(gl.getParameter(gl.RENDERER));
  }

  let maxAnisotropy = 1;
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('MOZ_EXT_texture_filter_anisotropic');
  if (aniso) {
    maxAnisotropy = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number;
  }

  const colorBufferFloat = !!gl.getExtension('EXT_color_buffer_float');
  const floatBlend = !!gl.getExtension('EXT_float_blend');

  return {
    gl,
    isWebGL2,
    maxTextureSize,
    maxAnisotropy,
    renderer,
    vendor,
    colorBufferFloat,
    floatBlend,
    maxFragmentUniformVectors,
  };
}

/**
 * ASYNC + BROWSER: probe the real device. Tolerates missing APIs (SSR, headless,
 * locked-down browsers) and always resolves with a best-effort Capabilities.
 */
export async function detectCapabilities(): Promise<Capabilities> {
  const hasDocument = typeof document !== 'undefined';
  const nav = typeof navigator !== 'undefined' ? navigator : ({} as Navigator);

  const ua = nav.userAgent || '';
  const isMobileUA = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  const touch = (nav.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in (globalThis as Record<string, unknown>);
  const isMobile = isMobileUA || (touch && Math.min(screen.width, screen.height) < 820);

  const pixelRatio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const hardwareConcurrency = (nav.hardwareConcurrency as number) || 4;
  const deviceMemory = (nav as unknown as { deviceMemory?: number }).deviceMemory;

  let spec: DeviceSpec = {
    hardwareConcurrency,
    deviceMemory,
    maxTextureSize: 4096,
    isMobile,
    webgl2: false,
    pixelRatio,
    touch,
  };

  let glInfo: ReturnType<typeof readGLContext> | null = null;
  if (hasDocument) {
    const canvas = document.createElement('canvas');
    glInfo = readGLContext(canvas);
    spec = {
      ...spec,
      webgl2: glInfo.isWebGL2,
      gpuRenderer: glInfo.renderer,
      gpuVendor: glInfo.vendor,
      maxTextureSize: glInfo.maxTextureSize,
    };
  }

  const caps = classifyDevice(spec);
  // Refine the capabilities object with the finer GL details the classifier
  // (which only sees the spec) could not know.
  if (glInfo) {
    caps.maxAnisotropy = glInfo.maxAnisotropy;
    caps.colorBufferFloat = glInfo.colorBufferFloat;
    caps.floatBlend = glInfo.floatBlend;
    caps.maxFragmentUniformVectors = glInfo.maxFragmentUniformVectors;
  }

  // WebGPU availability — must be a *successful adapter request*, not just the
  // presence of navigator.gpu (a known footgun: the object exists but yields none).
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const adapter = await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter();
      caps.webgpu = !!adapter;
    } catch {
      caps.webgpu = false;
    }
  }

  if (typeof window !== 'undefined' && typeof screen !== 'undefined') {
    caps.screenWidth = screen.width;
    caps.screenHeight = screen.height;
  }

  return caps;
}
