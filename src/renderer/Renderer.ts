import * as THREE from 'three';
import type { QualityProfile } from '../device/types';
import { clamp } from '../utils/math';
import type { IRenderer } from './IRenderer';

/**
 * WebGL2 renderer implementation.
 *
 * Encodes the project's graphics baseline:
 *   - ACES Filmic tone mapping + sRGB output (HDR-ready pipeline).
 *   - PBR materials via MeshStandard/Physical (lit by IBL + lights).
 *   - Soft shadows (PCF Soft) when the quality tier enables them.
 *   - Pixel-ratio cap (critical on 3x phones — 9x the fill cost of 1x).
 *   - Dynamic resolution scaling to defend the frame budget under load.
 */
export class Renderer implements IRenderer {
  readonly three: THREE.WebGLRenderer;
  readonly domElement: HTMLCanvasElement;
  readonly isWebGL2: boolean;
  readonly maxAnisotropy: number;

  private pixelRatioCap: number;
  private resolutionScale: number;
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, profile: QualityProfile) {
    this.domElement = canvas;
    this.three = new THREE.WebGLRenderer({
      canvas,
      antialias: profile.antialias,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false,
    });

    this.three.outputColorSpace = THREE.SRGBColorSpace;
    this.three.toneMapping = THREE.ACESFilmicToneMapping;
    this.three.toneMappingExposure = 1.0;
    this.three.shadowMap.enabled = profile.shadowsEnabled;
    this.three.shadowMap.type = THREE.PCFSoftShadowMap;

    this.isWebGL2 = this.three.capabilities.isWebGL2;
    this.maxAnisotropy = this.three.capabilities.getMaxAnisotropy();
    this.pixelRatioCap = profile.pixelRatioCap;
    this.resolutionScale = 1;

    this.applyPixelRatio();
  }

  private effectivePixelRatio(): number {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return clamp(dpr, 0.5, this.pixelRatioCap) * this.resolutionScale;
  }

  private applyPixelRatio() {
    this.three.setPixelRatio(this.effectivePixelRatio());
    if (this.width > 1) this.three.setSize(this.width, this.height, false);
  }

  setSize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.three.setSize(this.width, this.height, false);
  }

  setQuality(profile: QualityProfile): void {
    this.three.shadowMap.enabled = profile.shadowsEnabled;
    this.three.shadowMap.needsUpdate = true;
    this.pixelRatioCap = profile.pixelRatioCap;
    this.applyPixelRatio();
    // antialias cannot change after context creation; a tier switch that alters
    // it keeps the creation-time setting (documented in PERFORMANCE.md).
  }

  setResolutionScale(scale: number): void {
    this.resolutionScale = clamp(scale, 0.5, 1);
    this.applyPixelRatio();
  }

  getResolutionScale(): number {
    return this.resolutionScale;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.three.render(scene, camera);
  }

  getInfo() {
    const info = this.three.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs ? info.programs.length : 0,
    };
  }

  dispose(): void {
    this.three.dispose();
    this.three.forceContextLoss();
  }
}
