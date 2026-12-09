import * as THREE from 'three';

export const TRAFFIC_FINISH = {
  body: 'Body',
  busPaint: 'Paint',
  glass: 'Glass',
  tyre: 'Tyre',
  trim: 'Trim',
  interior: 'Interior',
  lamps: 'Lamps',
  paintMetalness: 0.4,
  servicePaintMetalness: 0.16,
  paintRoughness: 0.33,
  busRoughness: 0.37,
  coatRoughness: 0.18,
  coatWeight: 0.73,
  glassColour: 0x101721,
  mappedGlassColour: 0x788794,
  glassRoughness: 0.13,
  rubberMetalness: 0.035,
  rubberRoughness: 0.84,
  rimMetalness: 0.76,
  trimMetalness: 0.11,
  mappedTrimMetalness: 0.78,
  trimRoughness: 0.58,
  mappedTrimRoughness: 0.83,
  interiorRoughness: 0.92,
  lensRoughness: 0.23,
  lensEmission: 0.68,
  paintReflection: 0.65,
  glassReflection: 0.51,
  trimReflection: 0.43,
  lensReflection: 0.45,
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
      if (physical) physical.transmission = 0;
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
