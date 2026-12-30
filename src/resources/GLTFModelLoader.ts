import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ResourceManager } from './ResourceManager';

/**
 * GLB/glTF loader with the full mobile compression stack wired up:
 *   - Draco geometry decompression (vendor/draco).
 *   - KTX2 / Basis Universal textures (vendor/basis) transcoded per-GPU.
 *   - Meshopt buffer decompression.
 *
 * Results are cached in the shared ResourceManager so a model is decoded once.
 * Decoder binaries are served locally (copied at install) → no runtime CDN.
 */
export class GLTFModelLoader {
  private loader: GLTFLoader;
  private manager: ResourceManager;
  private cachePrefix = 'gltf:';

  constructor(renderer: THREE.WebGLRenderer, manager: ResourceManager) {
    const base = import.meta.env.BASE_URL || '/';

    const draco = new DRACOLoader().setDecoderPath(`${base}vendor/draco/`);
    const ktx2 = new KTX2Loader().setTranscoderPath(`${base}vendor/basis/`).detectSupport(renderer);

    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(draco);
    this.loader.setKTX2Loader(ktx2);
    this.loader.setMeshoptDecoder(MeshoptDecoder);

    this.manager = manager;
  }

  /** Load (and cache) a GLB/glTF by URL. */
  async load(url: string, onProgress?: (e: ProgressEvent) => void): Promise<GLTF> {
    const key = this.cachePrefix + url;
    return this.manager.load<GLTF>(key, () => this.loader.loadAsync(url, onProgress));
  }

  /**
   * Clone a loaded glTF scene, preserving skinned meshes and skeletons. Use this
   * to spawn multiple instances of the same model. Returns the cloned root.
   */
  instantiate(gltf: GLTF): THREE.Object3D {
    return cloneSkinned(gltf.scene);
  }

  dispose(): void {
    // GLTFLoader holds no global state we must free; decoders are shared singletons.
  }
}
