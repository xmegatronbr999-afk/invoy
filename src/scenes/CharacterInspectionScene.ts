import * as THREE from 'three';

// Structural type for the exporter's exported-GLB audit entries. Kept separate
// from scene behavior so unit tests do not need a WebGL context.
export interface ExportedGlbAudit {
  name: string;
  sourceMap?: {
    sourceIdMismatches: number;
    maxPositionError: number;
    maxUvError: number;
    exactSourceIds: boolean;
    withinQuantizationTolerance: boolean;
  };
}
import type { EngineContext, GameScene } from './types';
import type { FrameInput } from '../core/events';
import { degToRad } from '../utils/math';

export type HumanVariant = 'male' | 'female';
export type InspectionLod = number | 'auto';
export type InspectionView = 'body' | 'face' | 'eyes';

export interface HumanSourceAudit {
  sourceVertices: number;
  sourceIdSubsetOfLod0: boolean;
  invalidSourceIds: number;
  invalidUvAssociations: number;
  topology: {
    boundaryEdges: number;
    nonManifoldEdges: number;
    duplicateFaces: number;
    degenerateFaces: number;
  };
}

export interface HumanLodReport {
  name: string;
  totalTriangles: number;
  bodyTriangles: number;
  sourceVertices: number;
  sourceAudit?: HumanSourceAudit;
}

export interface HumanVariantReport {
  variant: HumanVariant;
  label: string;
  model: string;
  bytes: number;
  lods: HumanLodReport[];
  validation: { errors: number; warnings: number };
  eyeAudit?: {
    source: string;
    sourceTopologyPreserved: boolean;
    topology: { boundaryEdges: number; nonManifoldEdges: number };
  };
  glbAudit?: ExportedGlbAudit[];
}

export interface HumanManifest {
  schema: number;
  units: string;
  coordinateSystem: string;
  vertexMap: string;
  eyePolicy: string;
  variants: HumanVariantReport[];
}

export interface InspectionSceneState {
  status: 'loading' | 'ready' | 'error';
  message: string;
  variant: HumanVariant;
  lod: InspectionLod;
  resolvedLod: number;
  wireframe: boolean;
  showEyes: boolean;
  autoRotate: boolean;
}

export interface CharacterInspectionSceneOptions {
  onManifest?: (manifest: HumanManifest) => void;
  onStateChange?: (state: InspectionSceneState) => void;
}

interface MeshRecord {
  mesh: THREE.Mesh;
  part: 'body' | 'eyes';
  lod: number;
}

interface VariantRecord {
  root: THREE.Object3D;
  meshes: MeshRecord[];
  bounds: THREE.Box3;
  eyeBounds: THREE.Box3;
}

const VARIANTS: HumanVariant[] = ['male', 'female'];
const LOD_COUNT = 4;

/**
 * Loads the two exported MakeHuman characters and exposes their original LOD
 * meshes to a small inspection UI. The exporter keeps body and eye nodes for
 * every LOD; this scene only changes visibility, never substitutes geometry.
 */
export class CharacterInspectionScene implements GameScene {
  readonly name = 'CharacterInspectionScene';

  private root = new THREE.Group();
  private variants = new Map<HumanVariant, VariantRecord>();
  private manifest: HumanManifest | null = null;
  private ctx: EngineContext | null = null;
  private options: CharacterInspectionSceneOptions;
  private currentVariant: HumanVariant = 'male';
  private currentLod: InspectionLod = 0;
  private resolvedLod = 0;
  private wireframe = false;
  private showEyes = true;
  private autoRotate = false;
  private ready = false;
  private focus = new THREE.Vector3(0, 1, 0);
  private state: InspectionSceneState = {
    status: 'loading',
    message: 'Preparando inspeção…',
    variant: 'male',
    lod: 0,
    resolvedLod: 0,
    wireframe: false,
    showEyes: true,
    autoRotate: false,
  };

  constructor(options: CharacterInspectionSceneOptions = {}) {
    this.options = options;
  }

  async build(ctx: EngineContext): Promise<void> {
    this.ctx = ctx;
    ctx.scene.add(this.root);
    this.setMessage('Carregando manifest dos personagens…');
    try {
      const base = import.meta.env.BASE_URL || './';
      const response = await fetch(`${base}assets/humans/manifest.json`);
      if (!response.ok) throw new Error(`manifest HTTP ${response.status}`);
      const manifest = await response.json() as HumanManifest;
      this.validateManifest(manifest);
      this.manifest = manifest;
      this.options.onManifest?.(manifest);
      this.setMessage('Carregando malla e texturas nativas…');

      const reports = new Map(manifest.variants.map((report) => [report.variant, report]));
      await Promise.all(VARIANTS.map(async (variant) => {
        const report = reports.get(variant);
        if (!report) throw new Error(`variante ausente no manifest: ${variant}`);
        const gltf = await ctx.gltf.load(`${base}${report.model}`);
        this.addVariant(variant, gltf.scene);
      }));

      this.ready = true;
      this.state.status = 'ready';
      this.state.message = 'Assets carregados · validação técnica concluída';
      this.selectVariant(this.currentVariant);
      this.setViewPreset('body');
      this.notify();
    } catch (error) {
      this.state.status = 'error';
      this.state.message = error instanceof Error ? error.message : String(error);
      this.notify();
      throw error;
    }
  }

  private validateManifest(manifest: HumanManifest): void {
    if (!Array.isArray(manifest.variants) || manifest.variants.length !== VARIANTS.length) {
      throw new Error('manifest de personagens inválido.');
    }
    for (const variant of VARIANTS) {
      const report = manifest.variants.find((item) => item.variant === variant);
      if (!report || !Array.isArray(report.lods) || report.lods.length !== LOD_COUNT) {
        throw new Error(`manifest incompleto para ${variant}.`);
      }
    }
  }

  private addVariant(variant: HumanVariant, root: THREE.Object3D): void {
    this.root.add(root);
    root.name = `inspection_${variant}`;
    const meshes: MeshRecord[] = [];
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      // GLTFLoader names the Mesh after the Node, while the Mesh itself keeps
      // the exporter's part name. Accept both forms and use userData when the
      // node is a body LOD (the variant name alone is not enough).
      const names = [mesh.name, mesh.parent?.name ?? ''].join(' ');
      const meshName = mesh.name;
      const eyeMatch = names.match(/(?:^|_)(eyes(?:_node)?|body)_LOD(\d+)(?:$|[_ ])/);
      const nodeMatch = names.match(/(?:^|_)(?:male|female)_LOD(\d+)(?:$|[_ ])/);
      const eyeNode = /eyes/i.test(names);
      const match = eyeMatch ?? (nodeMatch ? [null, eyeNode ? 'eyes' : 'body', nodeMatch[1]] : null);
      if (!match) throw new Error(`malha sem part/LOD reconhecível: ${meshName}; nós: ${names}`);
      const part = match[1] as 'body' | 'eyes';
      const lod = Number(match[2]);
      if (lod < 0 || lod >= LOD_COUNT) throw new Error(`LOD fora do intervalo: ${mesh.name}`);
      mesh.userData.inspectionPart = part;
      mesh.userData.inspectionLod = lod;
      mesh.castShadow = part === 'body';
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      meshes.push({ mesh, part, lod });
    });
    if (meshes.length !== LOD_COUNT * 2) {
      throw new Error(`esperava 8 malhas para ${variant}, recebeu ${meshes.length}`);
    }

    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    const eyeBounds = new THREE.Box3();
    for (const record of meshes) {
      if (record.lod !== 0) continue;
      record.mesh.updateWorldMatrix(true, false);
      (record.part === 'body' ? bounds : eyeBounds).expandByObject(record.mesh);
    }
    if (bounds.isEmpty() || eyeBounds.isEmpty()) throw new Error(`limites ausentes para ${variant}`);
    this.variants.set(variant, { root, meshes, bounds, eyeBounds });
  }

  private setMessage(message: string): void {
    this.state.message = message;
    this.notify();
  }

  private notify(): void {
    this.state.variant = this.currentVariant;
    this.state.lod = this.currentLod;
    this.state.resolvedLod = this.resolvedLod;
    this.state.wireframe = this.wireframe;
    this.state.showEyes = this.showEyes;
    this.state.autoRotate = this.autoRotate;
    this.options.onStateChange?.({ ...this.state });
  }

  getManifest(): HumanManifest | null {
    return this.manifest;
  }

  getState(): InspectionSceneState {
    return { ...this.state };
  }

  selectVariant(variant: HumanVariant): void {
    if (!VARIANTS.includes(variant) || !this.variants.has(variant)) return;
    this.currentVariant = variant;
    this.applyVisibility();
    this.notify();
  }

  setLod(lod: InspectionLod): void {
    if (lod !== 'auto' && (!Number.isInteger(lod) || lod < 0 || lod >= LOD_COUNT)) return;
    this.currentLod = lod;
    if (lod !== 'auto') this.resolvedLod = lod;
    this.applyVisibility();
    this.notify();
  }

  setWireframe(enabled: boolean): void {
    this.wireframe = enabled;
    this.applyVisibility();
    this.notify();
  }

  setShowEyes(enabled: boolean): void {
    this.showEyes = enabled;
    this.applyVisibility();
    this.notify();
  }

  setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    this.notify();
  }

  private applyVisibility(): void {
    for (const [variant, record] of this.variants) {
      const active = variant === this.currentVariant;
      record.root.visible = active;
      for (const item of record.meshes) {
        item.mesh.visible = active && item.lod === this.resolvedLod && (item.part === 'body' || this.showEyes);
        const materials = Array.isArray(item.mesh.material) ? item.mesh.material : [item.mesh.material];
        for (const material of materials) {
          if (material && 'wireframe' in material) (material as THREE.MeshStandardMaterial).wireframe = this.wireframe;
        }
      }
    }
  }

  setViewPreset(preset: InspectionView): void {
    const record = this.variants.get(this.currentVariant);
    if (!record || !this.ctx) return;
    this.autoRotate = false;
    const size = record.bounds.getSize(new THREE.Vector3());
    const center = record.bounds.getCenter(new THREE.Vector3());
    const target = center.clone();
    let radius = Math.max(2.4, size.y * 1.65);
    let phi = degToRad(82);
    let minRadius = 0.5;
    let maxRadius = 8;
    if (preset !== 'body') {
      record.eyeBounds.getCenter(target);
      if (preset === 'face') {
        target.y += size.y * 0.025;
        radius = Math.max(0.65, size.y * 0.42);
      } else {
        radius = Math.max(0.28, record.eyeBounds.getSize(new THREE.Vector3()).x * 2.8);
        minRadius = 0.18;
        maxRadius = 2;
      }
      phi = degToRad(86);
    }
    this.focus.copy(target);
    this.ctx.camera.setZoomLimits(minRadius, maxRadius);
    this.ctx.camera.setView({ target, radius, phi, theta: 0 });
    this.applyVisibility();
    this.notify();
  }

  getPlayerPosition(): THREE.Vector3 {
    return this.focus;
  }

  update(dt: number, _input: FrameInput, ctx: EngineContext): void {
    if (!this.ready) return;
    const record = this.variants.get(this.currentVariant);
    if (record && this.autoRotate) record.root.rotation.y += dt * 0.35;
    if (this.currentLod === 'auto') {
      const distance = ctx.camera.camera.position.distanceTo(this.focus);
      const next = distance < 2.5 ? 0 : distance < 5 ? 1 : distance < 9 ? 2 : 3;
      if (next !== this.resolvedLod) {
        this.resolvedLod = next;
        this.applyVisibility();
        this.notify();
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    for (const record of this.variants.values()) {
      for (const item of record.meshes) {
        geometries.add(item.mesh.geometry);
        const list = Array.isArray(item.mesh.material) ? item.mesh.material : [item.mesh.material];
        for (const material of list) materials.add(material);
      }
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.variants.clear();
    this.ready = false;
  }
}
