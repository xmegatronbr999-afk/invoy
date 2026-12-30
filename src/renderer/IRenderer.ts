import type * as THREE from 'three';
import type { QualityProfile } from '../device/types';

/**
 * Backend-agnostic renderer contract. The engine depends only on this interface,
 * so a future WebGPU backend (`three/webgpu`) can be dropped in behind the same
 * surface without touching scene/input/UI code.
 */
export interface IRenderer {
  readonly three: THREE.WebGLRenderer;
  readonly domElement: HTMLCanvasElement;
  readonly isWebGL2: boolean;
  readonly maxAnisotropy: number;
  setSize(width: number, height: number): void;
  setQuality(profile: QualityProfile): void;
  /** Dynamic resolution scaling: factor in [profile.resolutionScaleMin, 1]. */
  setResolutionScale(scale: number): void;
  getResolutionScale(): number;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  getInfo(): {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
    programs: number;
  };
  dispose(): void;
}
