import * as THREE from 'three';
import type { ResourceManager } from './ResourceManager';

export interface TextureOptions {
  srgb?: boolean;
  repeat?: [number, number];
  anisotropy?: number;
  wrap?: THREE.Wrapping;
}

/**
 * Loads and caches textures with mobile-sensible defaults:
 *   - sRGB color space for color/albedo maps, linear for data maps.
 *   - Anisotropic filtering capped to the device maximum.
 *   - Repeat wrapping + mipmaps for tiling ground/scene textures.
 *
 * Also provides procedural texture generators so the technical test scene never
 * depends on an externally hosted image (no placeholder assets).
 */
export class TextureManager {
  private loader = new THREE.TextureLoader();
  private manager: ResourceManager;
  private maxAnisotropy: number;

  constructor(manager: ResourceManager, maxAnisotropy = 1) {
    this.manager = manager;
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
  }

  async load(url: string, opts: TextureOptions = {}): Promise<THREE.Texture> {
    const key = `tex:${url}`;
    return this.manager.load<THREE.Texture>(key, async () => {
      const tex = await this.loader.loadAsync(url);
      this.apply(tex, opts);
      return tex;
    }, (tex) => tex.dispose());
  }

  private apply(tex: THREE.Texture, opts: TextureOptions) {
    tex.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(this.maxAnisotropy, opts.anisotropy ?? this.maxAnisotropy);
    tex.wrapS = opts.wrap ?? THREE.RepeatWrapping;
    tex.wrapT = opts.wrap ?? THREE.RepeatWrapping;
    if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
  }

  /** Procedural tiled grid texture (used for the test-scene ground). */
  static makeGridTexture(opts: {
    size?: number;
    cells?: number;
    base?: string;
    line?: string;
    lineWidth?: number;
  } = {}): THREE.CanvasTexture {
    const size = opts.size ?? 512;
    const cells = opts.cells ?? 8;
    const base = opts.base ?? '#10182e';
    const line = opts.line ?? '#27406b';
    const lineWidth = opts.lineWidth ?? 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = line;
    ctx.lineWidth = lineWidth;
    const step = size / cells;
    for (let i = 0; i <= cells; i++) {
      const p = Math.round(i * step) + 0.5;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }
}
