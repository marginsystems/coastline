import * as THREE from 'three';

export const TRAFFIC_FINISH = {
  body: 'Body',
  busPaint: 'Paint',
  glass: 'Glass',
  tyre: 'Tyre',
  trim: 'Trim',
  interior: 'Interior',
  lamps: 'Lamps',
  paintMetalness: 0.62,
  servicePaintMetalness: 0.24,
  paintRoughness: 0.19,
  busRoughness: 0.28,
  coatRoughness: 0.05,
  coatWeight: 0.96,
  glassColour: 0x0b1018,
  mappedGlassColour: 0x52606e,
  glassRoughness: 0.045,
  rubberMetalness: 0.035,
  rubberRoughness: 0.84,
  rimMetalness: 0.88,
  trimMetalness: 0.14,
  mappedTrimMetalness: 0.82,
  trimRoughness: 0.52,
  mappedTrimRoughness: 0.72,
  interiorRoughness: 0.92,
  lensRoughness: 0.14,
  lensEmission: 0.82,
  paintReflection: 1.18,
  glassReflection: 1.32,
  trimReflection: 0.56,
  lensReflection: 0.72,
  otherMetalnessCeiling: 0.35,
  otherRoughnessFloor: 0.45,
} as const;

interface MaterialFinish {
  readonly painted: boolean;
  readonly strength: number;
}

const MATT_FINISH: MaterialFinish = { painted: false, strength: 0 };

export function tuneTrafficMaterial(material: THREE.Material): MaterialFinish {
  if (!(material instanceof THREE.MeshStandardMaterial)) return MATT_FINISH;
  const physical = material instanceof THREE.MeshPhysicalMaterial ? material : null;
  switch (material.name) {
    case TRAFFIC_FINISH.glass:
      material.color.setHex(material.map ? TRAFFIC_FINISH.mappedGlassColour : TRAFFIC_FINISH.glassColour);
      material.metalness = 0;
      material.transparent = false;
      material.opacity = 1;
      material.roughness = TRAFFIC_FINISH.glassRoughness;
      material.depthWrite = true;
      if (physical) {
        physical.transmission = 0;
        physical.clearcoat = 1;
        physical.clearcoatRoughness = 0.035;
      }
      return { painted: false, strength: TRAFFIC_FINISH.glassReflection };
    case TRAFFIC_FINISH.tyre:
      material.metalness = material.metalnessMap ? TRAFFIC_FINISH.rimMetalness : TRAFFIC_FINISH.rubberMetalness;
      material.roughness = material.roughnessMap ? 1 : TRAFFIC_FINISH.rubberRoughness;
      return { painted: false, strength: TRAFFIC_FINISH.trimReflection };
    case TRAFFIC_FINISH.trim:
      material.metalness = material.metalnessMap ? TRAFFIC_FINISH.mappedTrimMetalness : TRAFFIC_FINISH.trimMetalness;
      material.roughness = material.roughnessMap ? TRAFFIC_FINISH.mappedTrimRoughness : TRAFFIC_FINISH.trimRoughness;
      return { painted: false, strength: TRAFFIC_FINISH.trimReflection };
    case TRAFFIC_FINISH.interior:
      material.metalness = 0;
      material.roughness = TRAFFIC_FINISH.interiorRoughness;
      return MATT_FINISH;
    case TRAFFIC_FINISH.lamps:
      material.metalness = 0;
      material.roughness = TRAFFIC_FINISH.lensRoughness;
      if (material.map) {
        material.emissiveMap = material.map;
        material.emissive.setRGB(1, 1, 1);
        material.emissiveIntensity = TRAFFIC_FINISH.lensEmission;
      }
      return { painted: false, strength: TRAFFIC_FINISH.lensReflection };
    case TRAFFIC_FINISH.body: {
      const painted = material.map === null;
      material.metalness = painted ? TRAFFIC_FINISH.paintMetalness : TRAFFIC_FINISH.servicePaintMetalness;
      material.roughness = TRAFFIC_FINISH.paintRoughness;
      if (physical) {
        physical.clearcoat = Math.max(physical.clearcoat, TRAFFIC_FINISH.coatWeight);
        physical.clearcoatRoughness = Math.max(physical.clearcoatRoughness, TRAFFIC_FINISH.coatRoughness);
      }
      if (painted) material.color.setHex(0xffffff);
      return { painted, strength: TRAFFIC_FINISH.paintReflection };
    }
    case TRAFFIC_FINISH.busPaint:
      material.metalness = TRAFFIC_FINISH.servicePaintMetalness;
      material.roughness = TRAFFIC_FINISH.busRoughness;
      return { painted: false, strength: TRAFFIC_FINISH.paintReflection };
    default:
      material.metalness = Math.min(material.metalness, TRAFFIC_FINISH.otherMetalnessCeiling);
      material.roughness = Math.max(material.roughness, TRAFFIC_FINISH.otherRoughnessFloor);
      return MATT_FINISH;
  }
}
