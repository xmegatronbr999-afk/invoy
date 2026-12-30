import * as THREE from 'three';

export interface StandardOptions {
  color?: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  envMapIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  flatShading?: boolean;
}

/**
 * Central factory for Physically Based materials. Keeping material creation in
 * one place guarantees consistent color-space, anisotropy and environment
 * handling across the whole project.
 */
export const MaterialFactory = {
  standard(opts: StandardOptions = {}): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: opts.color ?? 0xffffff,
      roughness: opts.roughness ?? 0.6,
      metalness: opts.metalness ?? 0.0,
      map: opts.map,
      normalMap: opts.normalMap,
      roughnessMap: opts.roughnessMap,
      emissive: new THREE.Color(opts.emissive ?? 0x000000),
      emissiveIntensity: opts.emissiveIntensity ?? 1,
      envMapIntensity: opts.envMapIntensity ?? 1,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      flatShading: opts.flatShading ?? false,
    });
  },

  physical(opts: StandardOptions & { clearcoat?: number; clearcoatRoughness?: number; transmission?: number; ior?: number } = {}): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({
      color: opts.color ?? 0xffffff,
      roughness: opts.roughness ?? 0.4,
      metalness: opts.metalness ?? 0.0,
      map: opts.map,
      normalMap: opts.normalMap,
      roughnessMap: opts.roughnessMap,
      emissive: new THREE.Color(opts.emissive ?? 0x000000),
      emissiveIntensity: opts.emissiveIntensity ?? 1,
      envMapIntensity: opts.envMapIntensity ?? 1,
      clearcoat: opts.clearcoat ?? 0,
      clearcoatRoughness: opts.clearcoatRoughness ?? 0.2,
      transmission: opts.transmission ?? 0,
      ior: opts.ior ?? 1.5,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
    });
  },

  /** Large ground plane material with a tiled, subtle PBR look. */
  ground(color: THREE.ColorRepresentation = 0x10182e): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.4,
    });
  },

  /** Apply device-capped anisotropy to every texture slot of a material. */
  applyMaxAnisotropy(mat: THREE.Material, maxAnisotropy: number): void {
    const m = mat as THREE.MeshStandardMaterial;
    const slots = [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.emissiveMap, m.aoMap] as (THREE.Texture | null)[];
    for (const t of slots) if (t) t.anisotropy = Math.min(t.anisotropy || maxAnisotropy, maxAnisotropy);
  },
};
