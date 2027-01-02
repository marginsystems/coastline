import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { releaseAfterUpload } from './texture-release.ts';

const COAST_PHOTO = 'hdr/malibu_sky_1k.hdr';

interface ReflectiveFinish {
  readonly material: THREE.MeshStandardMaterial;
  readonly strength: number;
}

export interface VehicleReflections {
  setEnvironmentLight(intensity: number): void;
  setReflectionProbe(texture: THREE.Texture | null): void;
  setCoastFallback(enabled: boolean): void;
  ensureFallback(): void;
}

let coastMap: Promise<THREE.Texture | null> | undefined;

export function loadCoastReflectionMap(): Promise<THREE.Texture | null> {
  coastMap ??= new HDRLoader().loadAsync(COAST_PHOTO).then((texture) => {
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return releaseAfterUpload(texture);
  }).catch((error: unknown) => {
    console.warn('Could not load coastal vehicle reflections.', error);
    return null;
  });
  return coastMap;
}

type CoastMapSource = Promise<THREE.Texture | null> | (() => Promise<THREE.Texture | null>) | null;

export function vehicleReflections(map: CoastMapSource, finishes: readonly ReflectiveFinish[]): VehicleReflections {
  let coastTexture: THREE.Texture | null = null;
  let coastEnabled = map !== null;
  let coastRequested = false;
  let probe: THREE.Texture | null = null;
  let sceneIntensity = 1;

  const refresh = (): void => {
    const texture = probe ?? (coastEnabled ? coastTexture : null);
    const light = probe ? 1 : sceneIntensity;
    for (const { material, strength } of finishes) {
      if (material.envMap !== texture) {
        material.envMap = texture;
        material.needsUpdate = true;
      }
      material.envMapIntensity = light * strength;
    }
  };

  const requestCoast = (): void => {
    if (coastRequested || !coastEnabled || probe !== null) return;
    coastRequested = true;
    const source = typeof map === 'function' ? map() : map ?? loadCoastReflectionMap();
    void source.then((texture) => {
      coastTexture = texture;
      refresh();
    });
  };

  return {
    setEnvironmentLight(intensity) {
      if (intensity === sceneIntensity) return;
      sceneIntensity = intensity;
      refresh();
    },
    setReflectionProbe(texture) {
      if (texture === probe) return;
      probe = texture;
      refresh();
    },
    setCoastFallback(enabled) {
      if (coastEnabled === enabled) return;
      coastEnabled = enabled;
      refresh();
    },
    ensureFallback: requestCoast,
  };
}
