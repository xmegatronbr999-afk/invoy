import * as THREE from 'three';

export type Updatable = (dt: number, elapsed: number) => void;

/**
 * Owns the THREE.Scene graph and the high-level scene state: background, fog and
 * image-based lighting (IBL) environment. Subsystems register per-frame update
 * callbacks through `onUpdate`.
 */
export class SceneManager {
  readonly scene: THREE.Scene;
  private readonly updatables = new Set<Updatable>();
  private elapsed = 0;
  private envIntensity = 1;

  constructor(backgroundColor = 0x0b1020, fogColor = 0x0b1020, fogDensity = 0.012) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(backgroundColor);
    this.scene.fog = new THREE.FogExp2(fogColor, fogDensity);
  }

  add(object: THREE.Object3D): void {
    this.scene.add(object);
  }

  remove(object: THREE.Object3D): void {
    this.scene.remove(object);
  }

  /** Register a per-frame callback. Returns an unregister function. */
  onUpdate(fn: Updatable): () => void {
    this.updatables.add(fn);
    return () => this.updatables.delete(fn);
  }

  /**
   * Apply an IBL environment map. Uses scene.environmentIntensity (three r163+)
   * and also bakes the intensity into each PBR material's envMapIntensity so the
   * effect is predictable across three versions.
   */
  setEnvironment(envMap: THREE.Texture | null, intensity = 1): void {
    this.envIntensity = intensity;
    this.scene.environment = envMap;
    if ('environmentIntensity' in this.scene) {
      (this.scene as unknown as { environmentIntensity: number }).environmentIntensity = intensity;
    }
    this.scene.traverse((obj) => {
      const mat = (obj as THREE.Mesh).material;
      if (mat && 'envMapIntensity' in mat) {
        (mat as THREE.MeshStandardMaterial).envMapIntensity = intensity;
      }
    });
  }

  getEnvironmentIntensity(): number {
    return this.envIntensity;
  }

  update(dt: number): void {
    this.elapsed += dt;
    for (const fn of this.updatables) fn(dt, this.elapsed);
  }

  dispose(): void {
    this.updatables.clear();
    this.scene.clear();
  }
}
