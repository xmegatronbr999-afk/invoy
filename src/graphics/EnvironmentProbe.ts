import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

/**
 * Image-Based Lighting source. By default it builds a soft studio environment
 * from three's RoomEnvironment via PMREM — fully procedural, no external HDR file
 * required, which keeps the project asset-free for the foundation stage.
 *
 * An equirectangular HDR can be supplied later via `fromHDR(url)` for richer, art
 * directed reflections (the HDR would be a licensed/CC0 asset in ASSET_LICENSES).
 */
export class EnvironmentProbe {
  static create(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new RoomEnvironment();
    const envMap = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
    return envMap;
  }

  static async fromHDR(renderer: THREE.WebGLRenderer, url: string): Promise<THREE.Texture> {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const hdr = await new RGBELoader().loadAsync(url);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const envMap = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    pmrem.dispose();
    return envMap;
  }
}
