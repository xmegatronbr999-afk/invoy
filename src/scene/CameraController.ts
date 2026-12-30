import * as THREE from 'three';
import { clamp, damp, degToRad, sphericalToCartesian } from '../utils/math';

/**
 * Orbit camera with damping, clamped pitch (never flips under the ground) and an
 * optional follow target. Touch/mouse drag rotates; pinch/wheel zooms. Designed
 * for landscape mobile: the camera targets a moving character but still allows
 * free orbit around it.
 */
export class CameraController {
  readonly camera: THREE.PerspectiveCamera;

  private target = new THREE.Vector3(0, 1, 0);
  private followGetter: (() => THREE.Vector3 | null) | null = null;

  // spherical state (desired vs current for damping)
  private desired = { radius: 8, phi: degToRad(55), theta: degToRad(35) };
  private current = { radius: 8, phi: degToRad(55), theta: degToRad(35) };

  private minRadius = 2.5;
  private maxRadius = 28;
  private readonly minPhi = degToRad(8);
  private readonly maxPhi = degToRad(85);

  private readonly lookSensitivity = 0.005;
  private readonly zoomSensitivity = 0.0016;
  private readonly dampingLambda = 9;

  private readonly _pos = { x: 0, y: 0, z: 0 };

  constructor(aspect: number, fov = 55) {
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 1000);
    this.camera.position.set(6, 5, 6);
    this.camera.lookAt(this.target);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** When set, the camera target tracks this world position every frame. */
  setFollow(getter: (() => THREE.Vector3 | null) | null): void {
    this.followGetter = getter;
  }

  setTarget(pos: THREE.Vector3): void {
    this.target.copy(pos);
  }

  /** Adjust zoom limits for close-up inspection without affecting other scenes. */
  setZoomLimits(minRadius: number, maxRadius: number): void {
    if (!Number.isFinite(minRadius) || !Number.isFinite(maxRadius) || minRadius <= 0 || maxRadius < minRadius) {
      throw new Error('Limites de zoom inválidos.');
    }
    this.minRadius = minRadius;
    this.maxRadius = maxRadius;
    this.desired.radius = clamp(this.desired.radius, minRadius, maxRadius);
    this.current.radius = clamp(this.current.radius, minRadius, maxRadius);
  }

  /** Set a damped orbit preset. Angles are radians, matching rotate/zoom. */
  setView(view: { radius?: number; phi?: number; theta?: number; target?: THREE.Vector3 }): void {
    if (view.radius !== undefined) this.desired.radius = clamp(view.radius, this.minRadius, this.maxRadius);
    if (view.phi !== undefined) this.desired.phi = clamp(view.phi, this.minPhi, this.maxPhi);
    if (view.theta !== undefined) this.desired.theta = view.theta;
    if (view.target) this.setTarget(view.target);
  }

  rotate(dx: number, dy: number): void {
    this.desired.theta -= dx * this.lookSensitivity;
    this.desired.phi = clamp(this.desired.phi - dy * this.lookSensitivity, this.minPhi, this.maxPhi);
  }

  zoom(delta: number): void {
    // delta in px of pinch distance change or wheel delta
    this.desired.radius = clamp(
      this.desired.radius * (1 + delta * this.zoomSensitivity),
      this.minRadius,
      this.maxRadius,
    );
  }

  update(dt: number): void {
    if (this.followGetter) {
      const t = this.followGetter();
      if (t) this.target.lerp(t, 1 - Math.exp(-12 * dt));
    }

    this.current.radius = damp(this.current.radius, this.desired.radius, this.dampingLambda, dt);
    this.current.phi = damp(this.current.phi, this.desired.phi, this.dampingLambda, dt);
    this.current.theta = damp(this.current.theta, this.desired.theta, this.dampingLambda, dt);

    sphericalToCartesian(this.current.radius, this.current.phi, this.current.theta, this._pos);
    this.camera.position.set(
      this.target.x + this._pos.x,
      this.target.y + this._pos.y,
      this.target.z + this._pos.z,
    );
    this.camera.lookAt(this.target);
  }

  dispose(): void {
    this.camera.removeFromParent();
  }
}
