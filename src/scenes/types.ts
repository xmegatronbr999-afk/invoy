import type * as THREE from 'three';
import type { SceneManager } from '../scene/SceneManager';
import type { CameraController } from '../scene/CameraController';
import type { LightingRig } from '../scene/LightingRig';
import type { ResourceManager } from '../resources/ResourceManager';
import type { GLTFModelLoader } from '../resources/GLTFModelLoader';
import type { TextureManager } from '../resources/TextureManager';
import type { IRenderer } from '../renderer/IRenderer';
import type { Capabilities, QualityProfile } from '../device/types';
import type { EventBus } from '../core/EventBus';
import type { FrameInput } from '../core/events';

/** Everything a scene needs from the engine to build and update itself. */
export interface EngineContext {
  scene: SceneManager;
  camera: CameraController;
  lighting: LightingRig;
  renderer: IRenderer;
  resources: ResourceManager;
  gltf: GLTFModelLoader;
  textures: TextureManager;
  capabilities: Capabilities;
  quality: QualityProfile;
  bus: EventBus;
  maxAnisotropy: number;
}

/** Contract every game scene implements. */
export interface GameScene {
  readonly name: string;
  build(ctx: EngineContext): Promise<void> | void;
  update(dt: number, input: FrameInput, ctx: EngineContext): void;
  /** World position the camera should follow (null if none). */
  getPlayerPosition(): THREE.Vector3 | null;
  dispose(): void;
}
