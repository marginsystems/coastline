import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const COAST_PHOTO = 'hdr/malibu_sky_1k.hdr';

interface ReflectiveFinish {
  readonly material: THREE.MeshStandardMaterial;
  readonly strength: number;
}

interface VehicleReflections {
  setEnvironmentLight(intensity: number): void;
  setReflectionProbe(texture: THREE.Texture | null): void;
  setCoastFallback(enabled: boolean): void;
}

let coastMap: Promise<THREE.Texture | null> | undefined;

export function loadCoastReflectionMap(): Promise<THREE.Texture | null> {
  coastMap ??= new HDRLoader().loadAsync(COAST_PHOTO).then((texture) => {
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
  }).catch((error: unknown) => {
    console.warn('Could not load coastal vehicle reflections.', error);
    return null;
  });
  return coastMap;
}

export function vehicleReflections(map: Promise<THREE.Texture | null> | null, finishes: readonly ReflectiveFinish[]): VehicleReflections {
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

  const loadCoast = (source: Promise<THREE.Texture | null>): void => {
    if (coastRequested) return;
    coastRequested = true;
    void source.then((texture) => {
      coastTexture = texture;
      refresh();
    });
  };

  if (map) loadCoast(map);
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
      if (enabled) loadCoast(loadCoastReflectionMap());
      if (coastEnabled === enabled) return;
      coastEnabled = enabled;
      refresh();
    },
  };
}
