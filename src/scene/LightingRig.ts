import * as THREE from 'three';
import type { QualityProfile } from '../device/types';

/**
 * Three-point-ish lighting rig optimized for mobile PBR:
 *   - One shadow-casting directional "sun" (the only shadow pass — extra shadow
 *     lights blow the frame budget on phones, so we keep it to one).
 *   - A hemisphere light for cheap sky/ground fill (no shadow cost).
 *   - A low ambient to lift the deepest shadows (IBL already contributes fill).
 *
 * Soft shadows come from PCFSoftShadowMap (set on the renderer) plus a tuned
 * shadow.radius. A slow day-cycle rotates the sun for a "living world" feel.
 */
export class LightingRig {
  readonly group = new THREE.Group();
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private ambient: THREE.AmbientLight;
  private dayCycle = true;
  private azimuth = Math.PI * 0.25;

  constructor(profile: QualityProfile) {
    this.sun = new THREE.DirectionalLight(0xfff2e0, 3.1);
    this.sun.position.set(18, 26, 12);
    this.sun.castShadow = profile.shadowsEnabled;
    this.sun.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 4; // softness (PCFSoft)
    const cam = this.sun.shadow.camera;
    cam.near = 0.5;
    cam.far = 120;
    cam.left = -30;
    cam.right = 30;
    cam.top = 30;
    cam.bottom = -30;
    cam.updateProjectionMatrix();

    this.hemi = new THREE.HemisphereLight(0x9fc6ff, 0x2a2418, 0.9);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.18);

    this.group.add(this.sun, this.sun.target, this.hemi, this.ambient);
  }

  addTo(scene: THREE.Object3D): void {
    scene.add(this.group);
  }

  setShadowsEnabled(enabled: boolean): void {
    this.sun.castShadow = enabled;
    if (enabled) this.sun.shadow.needsUpdate = true;
  }

  setShadowMapSize(size: number): void {
    if (this.sun.shadow.mapSize.x === size) return;
    this.sun.shadow.mapSize.set(size, size);
    // The existing shadow render target must be released so it is reallocated
    // at the new resolution on the next shadow pass.
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    this.sun.shadow.needsUpdate = true;
  }

  setDayCycle(enabled: boolean): void {
    this.dayCycle = enabled;
  }

  update(dt: number): void {
    if (!this.dayCycle) return;
    this.azimuth += dt * 0.04;
    const r = 30;
    const y = 24 + Math.sin(this.azimuth) * 6;
    const x = Math.cos(this.azimuth) * r;
    const z = Math.sin(this.azimuth) * r;
    this.sun.position.set(x, Math.max(8, y), z);
    this.sun.target.position.set(0, 0, 0);
    this.sun.target.updateMatrixWorld();
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
