import * as THREE from 'three';
import type { EngineContext, GameScene } from './types';
import type { FrameInput } from '../core/events';
import { MaterialFactory } from '../graphics/MaterialFactory';
import { TextureManager } from '../resources/TextureManager';
import { logger } from '../core/Logger';
import { clamp } from '../utils/math';

/**
 * Technical test scene — exercises the entire graphics + input + resource
 * pipeline in one place so the foundation can be validated end-to-end:
 *   - PBR materials (metal / rough plastic / clearcoat / standard) under IBL + sun
 *   - One shadow-casting directional light + soft shadows
 *   - Real GLB/glTF loading (a procedurally generated specimen model)
 *   - A procedurally built avatar driven by the touch joystick / keyboard
 *   - GPU instancing (a ring of instanced crystals — 1 draw call)
 *   - Level of Detail (THREE.LOD swapping by camera distance)
 *   - Fog + frustum culling (default on every mesh)
 */
export class TechnicalTestScene implements GameScene {
  readonly name = 'TechnicalTestScene';

  private root = new THREE.Group();
  private specimenMeshes: THREE.Object3D[] = [];
  private character = new THREE.Group();
  private characterHeading = 0;
  private instanced: THREE.InstancedMesh | null = null;
  private lodObjects: THREE.LOD[] = [];
  private elapsed = 0;
  private disposables: { dispose(): void }[] = [];

  async build(ctx: EngineContext): Promise<void> {
    ctx.scene.add(this.root);

    this.buildGround(ctx);
    this.buildSpecimens(ctx);
    await this.buildGLBSpecimen(ctx);
    this.buildCharacter(ctx);
    this.buildInstancedRing(ctx);
    this.buildLODField(ctx);
  }

  private track<T extends THREE.BufferGeometry | THREE.Material>(o: T): T {
    this.disposables.push(o);
    return o;
  }

  private buildGround(ctx: EngineContext): void {
    const grid = TextureManager.makeGridTexture({ cells: 16, base: '#0c1326', line: '#223a63' });
    grid.repeat.set(40, 40);
    grid.anisotropy = ctx.maxAnisotropy;
    this.disposables.push(grid);
    const mat = MaterialFactory.ground('#0e1426');
    mat.map = grid;
    this.track(mat);
    const geo = this.track(new THREE.PlaneGeometry(120, 120));
    const ground = new THREE.Mesh(geo, mat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.root.add(ground);
  }

  private buildSpecimens(ctx: EngineContext): void {
    const positions: [number, number][] = [
      [-6, -2],
      [0, -3],
      [6, -2],
      [-3, 3],
      [3, 3],
    ];
    const builders: (() => THREE.Mesh)[] = [
      () => {
        const m = MaterialFactory.standard({ color: 0xc8d2dc, metalness: 1.0, roughness: 0.18 });
        this.track(m);
        const mesh = new THREE.Mesh(this.track(new THREE.IcosahedronGeometry(0.9, 0)), m);
        return mesh;
      },
      () => {
        const m = MaterialFactory.standard({ color: 0xe0563b, metalness: 0.0, roughness: 0.9 });
        this.track(m);
        return new THREE.Mesh(this.track(new THREE.SphereGeometry(0.9, 32, 24)), m);
      },
      () => {
        const m = MaterialFactory.physical({ color: 0x3f7bff, roughness: 0.25, clearcoat: 1.0, clearcoatRoughness: 0.1 });
        this.track(m);
        return new THREE.Mesh(this.track(new THREE.TorusKnotGeometry(0.6, 0.22, 160, 24)), m);
      },
      () => {
        const m = MaterialFactory.standard({ color: 0xf2c14e, metalness: 0.1, roughness: 0.5 });
        this.track(m);
        return new THREE.Mesh(this.track(new THREE.BoxGeometry(1.2, 1.2, 1.2)), m);
      },
      () => {
        const m = MaterialFactory.physical({ color: 0x9bf6ff, roughness: 0.05, transmission: 0.0, clearcoat: 0.6 });
        this.track(m);
        return new THREE.Mesh(this.track(new THREE.DodecahedronGeometry(0.85, 0)), m);
      },
    ];

    positions.forEach(([x, z], i) => {
      const pedGeo = this.track(new THREE.CylinderGeometry(0.95, 1.1, 0.4, 24));
      const pedMat = MaterialFactory.standard({ color: 0x1a2238, roughness: 0.8, metalness: 0.1 });
      this.track(pedMat);
      const pedestal = new THREE.Mesh(pedGeo, pedMat);
      pedestal.position.set(x, 0.2, z);
      pedestal.receiveShadow = true;
      pedestal.castShadow = true;
      this.root.add(pedestal);

      const mesh = builders[i]();
      mesh.position.set(x, 1.5, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      this.specimenMeshes.push(mesh);
    });
  }

  private async buildGLBSpecimen(ctx: EngineContext): Promise<void> {
    const url = `${import.meta.env.BASE_URL}assets/models/test_cube.glb`;
    try {
      const gltf = await ctx.gltf.load(url);
      const model = gltf.scene;
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      model.position.set(0, 1.5, 4.5);
      model.scale.setScalar(1.4);
      this.root.add(model);
      this.specimenMeshes.push(model);
      logger.info('scene', `GLB carregado: ${url}`);
    } catch (err) {
      logger.warn('scene', `Falha ao carregar GLB (${url}) — usando fallback`, err);
      const m = MaterialFactory.standard({ color: 0x18b89c, metalness: 0.2, roughness: 0.4 });
      this.track(m);
      const fallback = new THREE.Mesh(this.track(new THREE.BoxGeometry(1, 1, 1)), m);
      fallback.position.set(0, 1.5, 4.5);
      fallback.castShadow = true;
      this.root.add(fallback);
      this.specimenMeshes.push(fallback);
    }
  }

  private buildCharacter(ctx: EngineContext): void {
    const bodyMat = MaterialFactory.standard({ color: 0x2bd1c4, metalness: 0.3, roughness: 0.35 });
    const headMat = MaterialFactory.standard({ color: 0xeaf6ff, metalness: 0.1, roughness: 0.5 });
    const eyeMat = MaterialFactory.standard({ color: 0x0a0f1a, emissive: 0x5ad1c4, emissiveIntensity: 1.4, roughness: 0.3 });
    this.track(bodyMat);
    this.track(headMat);
    this.track(eyeMat);

    const body = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(0.45, 0.9, 8, 16)), bodyMat);
    body.position.y = 1.0;
    body.castShadow = true;
    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.42, 24, 18)), headMat);
    head.position.y = 1.9;
    head.castShadow = true;
    const eyeL = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.08, 12, 10)), eyeMat);
    eyeL.position.set(-0.16, 1.95, 0.36);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.16;

    const armGeo = this.track(new THREE.CapsuleGeometry(0.13, 0.55, 6, 10));
    const armL = new THREE.Mesh(armGeo, bodyMat);
    armL.position.set(-0.55, 1.0, 0);
    armL.rotation.z = 0.3;
    const armR = armL.clone();
    armR.position.x = 0.55;
    armR.rotation.z = -0.3;

    this.character.add(body, head, eyeL, eyeR, armL, armR);
    this.character.position.set(0, 0, 0);
    this.root.add(this.character);
    // not part of specimenMeshes (animated separately)
  }

  private buildInstancedRing(ctx: EngineContext): void {
    const count = ctx.capabilities.isMobile ? 120 : 180;
    const geo = this.track(new THREE.OctahedronGeometry(0.35, 0));
    const mat = MaterialFactory.standard({
      color: 0x123, // overridden by emissive
      emissive: 0x2bd1c4,
      emissiveIntensity: 0.6,
      metalness: 0.2,
      roughness: 0.4,
    });
    this.track(mat);
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const r = 14 + (i % 5) * 1.2;
      dummy.position.set(Math.cos(a) * r, 0.5 + (i % 3) * 0.4, Math.sin(a) * r);
      dummy.rotation.set(a, a * 1.3, 0);
      const s = 0.7 + (i % 4) * 0.18;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.root.add(mesh);
    this.instanced = mesh;
  }

  private buildLODField(ctx: EngineContext): void {
    const mat = MaterialFactory.standard({ color: 0x8b6cff, metalness: 0.2, roughness: 0.6 });
    this.track(mat);
    const spots: [number, number][] = [
      [-10, 8],
      [10, 8],
      [-12, -8],
      [12, -8],
      [0, -12],
    ];
    for (const [x, z] of spots) {
      const lod = new THREE.LOD();
      const hi = new THREE.Mesh(this.track(new THREE.IcosahedronGeometry(1.0, 4)), mat);
      const mid = new THREE.Mesh(this.track(new THREE.IcosahedronGeometry(1.0, 2)), mat);
      const lo = new THREE.Mesh(this.track(new THREE.IcosahedronGeometry(1.0, 0)), mat);
      hi.castShadow = mid.castShadow = lo.castShadow = true;
      lod.addLevel(hi, 0);
      lod.addLevel(mid, 12);
      lod.addLevel(lo, 24);
      lod.position.set(x, 1.6, z);
      this.root.add(lod);
      this.lodObjects.push(lod);
    }
  }

  getPlayerPosition(): THREE.Vector3 | null {
    return this.character.position;
  }

  update(dt: number, input: FrameInput, ctx: EngineContext): void {
    this.elapsed += dt;

    // --- Character movement relative to camera orientation ---
    const cam = ctx.camera.camera;
    const forward = new THREE.Vector3();
    cam.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    const speed = 7;
    const move = new THREE.Vector3()
      .addScaledVector(forward, input.move.y)
      .addScaledVector(right, input.move.x);
    if (move.lengthSq() > 1) move.normalize();

    const pos = this.character.position;
    pos.x = clamp(pos.x + move.x * speed * dt, -38, 38);
    pos.z = clamp(pos.z + move.z * speed * dt, -38, 38);

    if (input.move.magnitude > 0.05) {
      this.characterHeading = Math.atan2(move.x, move.z);
    }
    // smooth heading
    const cur = this.character.rotation.y;
    let diff = this.characterHeading - cur;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.character.rotation.y = cur + diff * Math.min(1, dt * 10);

    // idle bob
    const bob = Math.sin(this.elapsed * 2.2) * 0.04;
    this.character.children[1] && (this.character.children[1].position.y = 1.9 + bob);

    // --- Animate specimens ---
    for (const m of this.specimenMeshes) {
      m.rotation.y += dt * 0.6;
    }

    // --- Instanced ring slow spin ---
    if (this.instanced) this.instanced.rotation.y += dt * 0.15;

    // --- LOD distance update (renderer does this automatically; we just keep refs) ---
    for (const lod of this.lodObjects) {
      lod.rotation.y += dt * 0.3;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.specimenMeshes = [];
    this.lodObjects = [];
    this.instanced = null;
  }
}
