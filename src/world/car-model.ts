import {
  CUSTOM_PAINTS,
  STOCK_PAINTS,
  findHeadlightTintCosmetic,
  findRimFinishCosmetic,
  findUnderglowCosmetic,
  findWindowTintCosmetic,
  type GarageCosmetics,
} from '../../sim/garage-cosmetics.ts';
import { finishGt4, tuneGt4Material } from './gt4-finish.ts';
import { tyreContact } from './tyre-contact.ts';
import { articulateBody, isChassisArticulated } from './crash-body.ts';
import { createCadDrivetrain } from './cad-drivetrain.ts';
import { CHASSIS, wheelAt } from '../../sim/chassis.ts';
import * as THREE from 'three';
import { cloneGltfScene, loadSharedGltf } from './gltf-cache.ts';
import type { CarInput, CarState } from '../../sim/car.ts';
import type { PlayerState } from '../../sim/player.ts';
import { createSuspension, resetSuspension, stepSuspension, type RideSample, type WheelFootprint } from '../../sim/suspension.ts';
import { clamp, damp } from '../../sim/math.ts';
import { HOOD_MOUNT } from '../camera/chase-camera.ts';
import { vehicleFacadeFallback } from '../render/street-reflections.ts';
import { loadCoastReflectionMap, vehicleReflections } from '../render/coast-reflections.ts';
import { HEADLIGHT_DAY, headlightShare } from '../render/headlight-daylight.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { CarDamage } from './car-damage.ts';
export { worldToCarLocal } from './car-damage.ts';
import { createDoorMotion } from './car-door.ts';
import { createHatchMotion, HATCH_MOTION } from './car-hatch.ts';
import { applyBodyPaintHex, collectCarStandardMaterials, createCarLightbar } from './car-lightbar.ts';
import { carbonSpoilerFinish, CARBON_SPOILER_MATERIAL } from './car-spoiler.ts';
import { extractCarWheels } from './car-wheels.ts';
import { createExhaustBackfire, EXHAUST_OUTLET_NAMES } from './exhaust-backfire.ts';
import { lightConeGeometry, lightConeMaterial } from './light-cone.ts';
import { contactShadowTexture, headlightBeamTexture, radialGlowTexture, tailGlowTexture } from './textures.ts';

export interface CarPaint {
  readonly id: string;
  readonly name: string;
  readonly swatch: string;
  readonly colour: number;
  readonly metalness: number;
  readonly roughness: number;
}

export const CAR_PAINTS: readonly CarPaint[] = [
  ...STOCK_PAINTS,
  ...CUSTOM_PAINTS,
];

export const PAINT_STORAGE_KEY = 'rainline.paint';

export const paintById = (id: string | null): CarPaint => CAR_PAINTS.find((paint) => paint.id === id) ?? CAR_PAINTS[0] ?? {
  id: 'silver', name: 'Midnight Silver', swatch: '#7d8896', colour: 0x768394, metalness: 0.72, roughness: 0.16,
};

export function applyCarCosmetics(
  carVisual: CarVisual,
  cosmetics: GarageCosmetics,
  underglowOn: boolean,
  headlightsOff: boolean,
): void {
  carVisual.setPaint?.(cosmetics.paint);
  const glow = findUnderglowCosmetic(cosmetics.underglow);
  carVisual.setUnderglow?.(glow.colour, underglowOn && glow.id !== 'off');
  const rim = findRimFinishCosmetic(cosmetics.rimFinish);
  carVisual.setRimFinish?.(rim.colour, rim.metalness, rim.roughness);
  const tint = findWindowTintCosmetic(cosmetics.windowTint);
  carVisual.setWindowTint?.(tint.colour, tint.opacity);
  const lamp = findHeadlightTintCosmetic(cosmetics.headlightTint);
  carVisual.setHeadlightTint?.(lamp.rgb, lamp.colour);
  carVisual.setHeadlightsOff?.(headlightsOff);
}

export const CAR_LOOK = {
  url: 'models/car.glb',
  steerAngle: 0.52,
  wheelspinSpeed: 15,
  environmentScale: 0.86,
  glassReflection: 1.08,
  facadeShare: 0.44,
  glassOpacity: 0.62,
  cadCutawayPaintOpacity: 0.18,
  panelGapPaintShare: 0.25,
  panelGapBase: 0x141518,
  headlightEmissive: 6.2,
  runningLight: 0.14,
  tailEmissive: 1.85,
  brakeIdleEmissive: 0.55,
  brakeEmissive: 5.8,
  stopPedalThreshold: 0.05,
  reverseLampSpeed: 0.4,
  tailColour: [1.0, 0.06, 0.02],
  reverseEmissive: 5.6,
  reverseColour: [0.95, 0.98, 1],
  roughnessFloor: 0.16,
  glassRoughnessFloor: 0.04,
  coatRoughnessFloor: 0.085,
  grazingStart: 0.05,
  grazingEnd: 0.54,
  grazingFloor: 0.16,
  paintHighlightKnee: 1.32,
  paintHighlightShoulder: 1.05,
  headlampIntensity: 46,
  headlampReach: 90,
  headlampDecay: 1,
  headlampAngle: 0.26,
  headlampPenumbra: 0.82,
  headlampAim: [0.6, 0.5, 34],
  headlampX: 0.55,
  headlampY: 0.72,
  headlampZ: 2.26,
  headlampNearWallMetres: 6,
  headlampNearWallShare: 0.12,
  offRoadLampShare: 0.58,
  wallContactLampShare: 0.35,
  offRoadBeamShare: 0.14,
  wallContactBeamShare: 0.04,
  beamMinScale: 0,
  coneMinScale: 0,
  beamHideThreshold: 0.01,
  beamDampRate: 12,
  beamConeLength: 16,
  beamConeRadius: 2.0,
  beamConeStrength: 0.13,
  overlayHeight: 0.006,
  shadowHeight: 0.018,
  shadowSize: [3.14, 6.4],
  shadowOpacity: 0.92,
  beamSize: [7.6, 24],
  beamColour: [1, 0.94, 0.84],
  beamOpacity: 0.34,
  beamStartZ: 2.25,
  tailSplashSize: [2.85, 5.4],
  tailSplashZ: -4.25,
  tailSplashIdleOpacity: 0.145,
  tailSplashBrakeOpacity: 0.44,
  brakeGlowIntensity: 1.15,
  brakeGlowColour: 0xff1408,
  brakeGlowReach: 9.5,
  tailSplashOffRoadShare: 0.58,
  tailSplashNight: 2.6,
  brakeGlowHeight: 0.46,
  brakeGlowBehind: 3.7,
  nitroGlowIntensity: 6.4,
  nitroGlowColour: 0x48b0ff,
  nitroGlowPosition: [0, 0.34, -2.55],
  backfireMinSpeed: 18,
  backfireUpshiftThrottle: 0.5,
  backfireLiftFrom: 0.7,
  backfireLiftTo: 0.2,
  backfireLiftRpm: 0.68,
  shiftSquatPitch: 0.016,
  shiftSquatRate: 10,
  underglow: [0.08, 1.1, 1.9],
  underglowSize: [3.6, 6],
  underglowOpacity: 0,
  underglowActiveOpacity: 0.54,
  underglowColorGain: 1.35,
  fallbackWheelRadius: 0.325,
  fallbackPaint: 0x7a8594,
  hood: [0, 0.78, 1.38],
} as const;

export function shouldTriggerBackfire(gear: number, lastGear: number, throttle: number, lastThrottle: number, rpm: number, forwardSpeed: number): boolean {
  if (forwardSpeed <= CAR_LOOK.backfireMinSpeed) return false;
  if (gear > lastGear && throttle > CAR_LOOK.backfireUpshiftThrottle) return true;
  return lastThrottle > CAR_LOOK.backfireLiftFrom && throttle < CAR_LOOK.backfireLiftTo && rpm > CAR_LOOK.backfireLiftRpm;
}

export type WheelPoint = WheelFootprint;

export interface CarVisual {
  readonly root: THREE.Group;
  readonly overlays: THREE.Object3D[];
  readonly damage: CarDamage;
  readonly wheels: readonly WheelPoint[];
  readonly exhausts: readonly THREE.Vector3[];
  readonly debrisColours: readonly THREE.Color[];
  update(car: CarState, input: CarInput, wallAheadMetres: number, dt: number, ride?: RideSample, alpha?: number): void;
  resetRide?(): void;
  place(x: number, z: number, yaw: number): void;
  localToWorld(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3;
  hoodCameraWorld(out: THREE.Vector3, lookingBack: boolean): THREE.Vector3;
  setPaint?(id: string): void;
  setPaintHex?(hex: number | null): void;
  setSiren?(active: boolean, seconds: number): void;
  setUnderglow?(hex: number, active: boolean): void;
  setRimFinish?(hex: number, metalness: number, roughness: number): void;
  setWindowTint?(hex: number, opacity: number): void;
  setHeadlightTint?(rgb: readonly [number, number, number], hex: number): void;
  setHeadlightsOff?(off: boolean): void;
  setHatchOpen?(open: boolean): void;
  updateDriverDoor(mode: PlayerState['mode'], car: CarState, dt: number, held: boolean): void;
  setCarbonSpoiler?(fitted: boolean): void;
  setEnvironmentLight?(intensity: number): void;
  setReflectionProbe?(texture: THREE.Texture | null): void;
  setCoastFallback?(enabled: boolean): void;
  setDaylight?(day: number): void;
  setWrecked?(wrecked: boolean): void;
  setCadCutaway?(active: boolean): void;
}

export const CAR_WRECK = {
  charColour: 0x120f0d,
  charShare: 0.88,
  roughness: 0.96,
  metalness: 0.12,
} as const;

export interface CarModelOptions {
  readonly url?: string;
  readonly hoodForward?: readonly [number, number, number];
  readonly hoodRear?: readonly [number, number, number];
  readonly footprintScaleX?: number;
  readonly footprintScaleZ?: number;
  readonly headlampYOffset?: number;
  readonly tailEmissiveScale?: number;
  readonly lightbar?: boolean;
  readonly bodyLength?: number;
}

export async function loadCar(
  initialPaintId: string | null = null,
  coastReflections = false,
  options?: CarModelOptions,
): Promise<CarVisual> {
  const coastEnvironment = coastReflections ? loadCoastReflectionMap() : null;
  const gltf = await loadSharedGltf(options?.url ?? CAR_LOOK.url);
  const scaleX = options?.footprintScaleX ?? 1;
  const scaleZ = options?.footprintScaleZ ?? 1;
  const lampYOffset = options?.headlampYOffset ?? 0;
  const tailScale = options?.tailEmissiveScale ?? 1;
  const scene = cloneGltfScene(gltf.scene, true);
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const wheels = extractCarWheels(scene, root, chassis);
  const outlets = EXHAUST_OUTLET_NAMES.flatMap((name) => {
    const outlet = chassis.children.find((node) => node.name === name);
    return outlet ? [outlet] : [];
  });
  const baseExhausts = outlets.length > 0
    ? outlets.map((outlet) => outlet.position.clone())
    : [new THREE.Vector3(-0.56 * scaleX, 0.28, -2.36 * scaleZ)];
  const exhausts = baseExhausts.map((point) => point.clone());
  const wheelPoints = wheels.map((wheel) => ({ x: wheel.pivot.position.x, z: wheel.pivot.position.z, rear: !wheel.front }));
  const suspension = createSuspension(wheelPoints);
  const wheelRadius = Math.max(0.2, wheels[0]?.restY ?? CAR_LOOK.fallbackWheelRadius);
  const treads = wheels.map((wheel) => {
    const update: ((drop: number) => void)[] = [];
    wheel.spin.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const apply = tyreContact(child, wheel.restY);
      if (apply) update.push(apply);
    });
    return (drop: number) => update.forEach((apply) => apply(drop));
  });
  const hatch = createHatchMotion(chassis);
  const doors = [createDoorMotion(chassis, 1, wheelPoints), createDoorMotion(chassis, -1, wheelPoints)].filter((door) => door !== null);
  const body = chassis.getObjectByName('Body') ?? chassis.getObjectByName('sedan') ?? chassis.getObjectByName('police');
  const gt4 = options?.url === 'models/vehicles/gt4rs.glb';
  if (gt4 && body) finishGt4(body);
  const damagePanels = body ? [body, hatch?.pivot, ...doors.map((door) => door.pivot)] : [chassis];

  const damage = new CarDamage(...damagePanels.filter((panel) => panel !== undefined));
  const cadDrivetrain = createCadDrivetrain(scaleX, scaleZ);
  chassis.add(cadDrivetrain.root);
  const articulate = body ? articulateBody(body, false, options?.bodyLength) : undefined;
  const glass: THREE.Object3D[] = [];
  const materials = collectCarStandardMaterials(root, glass);
  const lightbar = options?.lightbar ? createCarLightbar(chassis) : null;
  const named = (name: string): THREE.MeshStandardMaterial[] => materials.filter((material) => material.name === name);
  for (const material of materials) {
    if (material.name === 'Decal' && material.transparent && material.side === THREE.DoubleSide) material.forceSinglePass = true;
    material.roughness = Math.max(material.roughness, material.name === 'Glass' ? CAR_LOOK.glassRoughnessFloor : CAR_LOOK.roughnessFloor);
    if (material.name === 'Glass') {
      material.transparent = true;
      material.opacity = material instanceof THREE.MeshPhysicalMaterial ? CAR_LOOK.glassOpacity : 0.34;
      material.roughness = CAR_LOOK.glassRoughnessFloor;
      material.depthWrite = false;
    }
    if (material instanceof THREE.MeshPhysicalMaterial) {
      material.clearcoatRoughness = Math.max(material.clearcoatRoughness, CAR_LOOK.coatRoughnessFloor);
      if (material.name === 'Glass') {
        material.clearcoat = 1;
        material.ior = 1.52;
      }
      if (material.name === 'Paint') {
        material.clearcoat = 0.78;
        material.clearcoatRoughness = 0.115;
      }
    }
  }
  const reflectiveFinishes = ['Paint', 'Body', 'Glass', 'Chrome', 'Accent', 'Rim', CARBON_SPOILER_MATERIAL].flatMap(named).map((material) => ({
    material, strength: CAR_LOOK.environmentScale * (material.name === 'Glass' ? CAR_LOOK.glassReflection : 1),
  }));
  const reflections = vehicleReflections(coastEnvironment, reflectiveFinishes);
  const headlamps = named('Headlight');
  const comboLamps = named('Lamps');
  for (const material of comboLamps) {
    if (material.map) material.emissiveMap = material.map;
    material.emissive.setRGB(1, 0.96, 0.88);
    material.emissiveIntensity = 1.1;
  }
  let lensLevel: number = CAR_LOOK.headlightEmissive;
  for (const material of headlamps) {
    material.emissive.setRGB(1, 0.97, 0.90);
    material.emissiveIntensity = CAR_LOOK.headlightEmissive;
  }
  const plates = named('CoastPlate');
  const tails = named('Taillight');
  for (const material of tails) {
    if (tailScale < 1) {
      material.color.setRGB(0.24, 0.008, 0.006);
      material.emissive.setRGB(1, 0.028, 0.008);
    } else {
      material.emissive.setRGB(1, 0.14, 0.06);
    }
    material.emissiveIntensity = CAR_LOOK.tailEmissive * tailScale;
  }
  if (gt4) materials.forEach(tuneGt4Material);
  const stops = named('BrakeLens');
  for (const material of stops) {
    if (tailScale < 1) {
      material.color.setRGB(0.24, 0.008, 0.006);
      material.emissive.setRGB(1, 0.022, 0.006);
    } else {
      material.emissive.setRGB(1, 0.08, 0.03);
    }
    material.emissiveIntensity = CAR_LOOK.brakeIdleEmissive * tailScale;
  }
  const cargoLenses = named('CargoLampLens');
  for (const material of cargoLenses) {
    material.emissive.setHex(HATCH_MOTION.cargoLight.colour);
    material.emissiveIntensity = 0;
  }
  const reverses = named('ReverseLight');
  for (const material of reverses) {
    material.emissive.setRGB(...CAR_LOOK.reverseColour);
    material.emissiveIntensity = 0;
  }
  const paintMaterials = named('Paint');
  for (const material of paintMaterials) {
    material.customProgramCacheKey = () => 'coupe-paint-metallic-clearcoat';
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPaintLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintLocal = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vPaintLocal;
float paintFlakeHash(vec3 p) {
  vec3 q = fract(p * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float paintViewDot = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
float paintFlop = pow(max(1.0 - paintViewDot, 0.0), 2.6);
diffuseColor.rgb *= mix(1.04, 0.72, paintFlop * 0.65);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float flakeFootprint = length(fwidth(vPaintLocal * 380.0));
float flakeFade = 1.0 - smoothstep(0.35, 1.6, flakeFootprint);
float flakeCell = paintFlakeHash(floor(vPaintLocal * 380.0));
float flakeSparkle = smoothstep(0.76, 0.99, flakeCell) * flakeFade;
roughnessFactor = clamp(roughnessFactor - flakeSparkle * 0.055, ${CAR_LOOK.roughnessFloor}, 1.0);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float skyRetention = mix(${CAR_LOOK.grazingFloor}, 1.0, smoothstep(${CAR_LOOK.grazingStart}, ${CAR_LOOK.grazingEnd}, paintViewDot));
reflectedLight.indirectSpecular *= skyRetention;
#ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect *= skyRetention;
#endif
vec3 paintHighlight = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
#ifdef USE_CLEARCOAT
  paintHighlight += (clearcoatSpecularDirect + clearcoatSpecularIndirect) * material.clearcoat;
#endif
float paintPeak = max(paintHighlight.r, max(paintHighlight.g, paintHighlight.b));
if (paintPeak > ${CAR_LOOK.paintHighlightKnee}) {
  float excess = paintPeak - ${CAR_LOOK.paintHighlightKnee};
  float retained = (${CAR_LOOK.paintHighlightKnee} + excess / (1.0 + excess / ${CAR_LOOK.paintHighlightShoulder})) / paintPeak;
  reflectedLight.directSpecular *= retained;
  reflectedLight.indirectSpecular *= retained;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect *= retained;
    clearcoatSpecularIndirect *= retained;
  #endif
}`);
    };
  }
  const reflectedDay = { value: 1 };
  const fallback = { value: coastReflections ? 1 : 0 };
  if (coastReflections) {
    for (const material of [...paintMaterials, ...named('Glass')]) vehicleFacadeFallback(material, fallback, reflectedDay);
  }
  const setCarbonSpoiler = carbonSpoilerFinish(hatch?.pivot, paintMaterials[0]);
  const rimMaterials = named('Rim');
  const glassMaterials = named('Glass');
  const panelGaps = named('PanelGap');
  const debrisPaint = new THREE.Color(CAR_LOOK.fallbackPaint);
  let rimCustom: { readonly hex: number; readonly metalness: number; readonly roughness: number } | null = null;
  let tintCustom: { readonly hex: number; readonly opacity: number } | null = null;
  let headlightRgb: readonly [number, number, number] = [1, 0.97, 0.90];
  let headlightHex = 0xfff2dc;
  let headlightsOff = false;
  let underglowHex = 0x000000;
  let underglowOn = false;
  const applyPaint = (id: string | null): void => {
    const preset = paintById(id);
    debrisPaint.setHex(preset.colour);
    for (const material of paintMaterials) {
      material.color.setHex(preset.colour);
      material.metalness = preset.metalness;
      material.roughness = Math.max(preset.roughness, CAR_LOOK.roughnessFloor);
    }
    for (const material of panelGaps) {
      material.color.setHex(CAR_LOOK.panelGapBase).lerp(debrisPaint, CAR_LOOK.panelGapPaintShare);
    }
  };
  const applyRimFinish = (): void => {
    if (!rimCustom) return;
    for (const material of rimMaterials) {
      material.color.setHex(rimCustom.hex);
      material.metalness = rimCustom.metalness;
      material.roughness = Math.max(rimCustom.roughness, CAR_LOOK.roughnessFloor);
    }
  };
  let cadCutaway = false;
  const applyWindowTint = (): void => {
    if (!tintCustom) return;
    for (const material of glassMaterials) {
      material.color.setHex(tintCustom.hex);
      if (!cadCutaway) material.opacity = tintCustom.opacity;
    }
  };
  applyPaint(initialPaintId);
  let paintId = initialPaintId;
  let paintHex: number | null = null;
  let wrecked = false;
  const charColour = new THREE.Color(CAR_WRECK.charColour);
  const pristine = materials.map((material) => ({
    material,
    colour: material.color.clone(),
    roughness: material.roughness,
    metalness: material.metalness,
    transparent: material.transparent,
    opacity: material.opacity,
    depthWrite: material.depthWrite,
  }));
  const cutawayMaterials = pristine.filter(({ material }) => !material.name.startsWith('CAD_') && material.name !== 'Headlight' && material.name !== 'Taillight' && material.name !== 'BrakeLens');
  const applyCadCutaway = (active: boolean): void => {
    cadCutaway = active;
    for (const entry of cutawayMaterials) {
      const { material } = entry;
      const isPaint = material.name === 'Paint';
      const isGlass = material.name === 'Glass';
      if (active) {
        material.transparent = true;
        material.opacity = isPaint ? CAR_LOOK.cadCutawayPaintOpacity : isGlass ? 0.12 : 0.05;
        material.depthWrite = false;
      } else {
        material.transparent = entry.transparent;
        material.opacity = isGlass ? (tintCustom?.opacity ?? entry.opacity) : entry.opacity;
        material.depthWrite = entry.depthWrite;
      }
      material.needsUpdate = true;
    }
    cadDrivetrain.setExposed(active || wrecked);
  };
  const charBody = (): void => {
    for (const { material } of pristine) {
      if (material.name === 'Glass') continue;
      material.color.lerp(charColour, CAR_WRECK.charShare);
      material.roughness = CAR_WRECK.roughness;
      material.metalness = Math.min(material.metalness, CAR_WRECK.metalness);
    }
  };
  const setWrecked = (next: boolean): void => {
    if (next === wrecked) return;
    wrecked = next;
    if (next) charBody();
    else {
      for (const { material, colour, roughness, metalness } of pristine) {
        material.color.copy(colour);
        material.roughness = roughness;
        material.metalness = metalness;
      }
      applyPaint(paintId);
      if (paintHex !== null) applyBodyPaintHex(materials, paintHex);
      applyRimFinish();
      applyWindowTint();
    }
    for (const plate of plates) plate.emissiveIntensity = next ? 0 : 1;
    for (const pane of glass) pane.visible = !next;
    if (hatch) hatch.pivot.visible = !next;
    for (const door of doors) door.pivot.visible = !next;
    for (const material of headlamps) material.emissiveIntensity = next || headlightsOff ? 0 : lensLevel;
    for (const material of comboLamps) material.emissiveIntensity = next || headlightsOff ? 0 : 1.1 * daylightBeam;
  };

  const lamps: THREE.SpotLight[] = [];
  const cones: THREE.Mesh[] = [];
  const coneGeometry = lightConeGeometry(CAR_LOOK.beamConeRadius, CAR_LOOK.beamConeLength).rotateX(-Math.PI / 2);
  const coneMaterial = lightConeMaterial(CAR_LOOK.beamColour, CAR_LOOK.beamConeStrength);
  for (const side of [-1, 1]) {
    const lamp = new THREE.SpotLight(0xfff2dc, CAR_LOOK.headlampIntensity, CAR_LOOK.headlampReach, CAR_LOOK.headlampAngle, CAR_LOOK.headlampPenumbra, CAR_LOOK.headlampDecay);
    lamp.position.set(side * CAR_LOOK.headlampX * scaleX, CAR_LOOK.headlampY + lampYOffset, CAR_LOOK.headlampZ * scaleZ);
    lamp.target.position.set(side * CAR_LOOK.headlampAim[0], CAR_LOOK.headlampAim[1], CAR_LOOK.headlampAim[2]);
    chassis.add(lamp, lamp.target);
    lamps.push(lamp);
    const cone = new THREE.Mesh(coneGeometry, coneMaterial);
    cone.position.set(side * CAR_LOOK.headlampX * scaleX, CAR_LOOK.headlampY + lampYOffset, CAR_LOOK.headlampZ * scaleZ - 0.3);
    cone.rotation.x = 0.03;
    cone.layers.set(UNREFLECTED_LAYER);
    chassis.add(cone);
    cones.push(cone);
  }
  const brakeGlow = new THREE.PointLight(CAR_LOOK.brakeGlowColour, 0, CAR_LOOK.brakeGlowReach, 2);
  const placeBrakeGlowRest = (): void => {
    brakeGlow.position.set(0, CAR_LOOK.brakeGlowHeight + lampYOffset * 0.5, -CAR_LOOK.brakeGlowBehind * scaleZ);
  };
  placeBrakeGlowRest();
  chassis.add(brakeGlow);

  const nitroGlow = new THREE.PointLight(CAR_LOOK.nitroGlowColour, 0, 7, 2);
  nitroGlow.position.set(CAR_LOOK.nitroGlowPosition[0], CAR_LOOK.nitroGlowPosition[1], CAR_LOOK.nitroGlowPosition[2] * scaleZ);
  chassis.add(nitroGlow);

  const backfire = createExhaustBackfire(outlets);

  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR_LOOK.shadowSize[0] * scaleX, CAR_LOOK.shadowSize[1] * scaleZ).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(wheelPoints, CAR_LOOK.shadowSize[0] * scaleX, CAR_LOOK.shadowSize[1] * scaleZ), transparent: true, opacity: CAR_LOOK.shadowOpacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );
  contactShadow.position.y = CAR_LOOK.shadowHeight;
  contactShadow.layers.set(UNREFLECTED_LAYER);

  const glowMaterial = new THREE.MeshBasicMaterial({ map: radialGlowTexture(), color: new THREE.Color().setRGB(...CAR_LOOK.underglow), transparent: true, opacity: CAR_LOOK.underglowOpacity, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR_LOOK.underglowSize[0] * scaleX, CAR_LOOK.underglowSize[1] * scaleZ).rotateX(-Math.PI / 2),
    glowMaterial,
  );
  glow.position.y = CAR_LOOK.overlayHeight;
  glow.layers.set(UNREFLECTED_LAYER);

  const beamMaterial = new THREE.MeshBasicMaterial({
    map: headlightBeamTexture(),
    color: new THREE.Color().setRGB(...CAR_LOOK.beamColour),
    transparent: true,
    opacity: CAR_LOOK.beamOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const beam = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR_LOOK.beamSize[0] * scaleX, CAR_LOOK.beamSize[1]).rotateX(-Math.PI / 2).rotateY(Math.PI),
    beamMaterial,
  );
  beam.position.set(0, CAR_LOOK.overlayHeight, CAR_LOOK.beamStartZ * scaleZ + CAR_LOOK.beamSize[1] / 2);
  beam.layers.set(UNREFLECTED_LAYER);

  const tailSplashMaterial = new THREE.MeshBasicMaterial({
    map: tailGlowTexture(),
    color: new THREE.Color().setRGB(...CAR_LOOK.tailColour),
    transparent: true,
    opacity: CAR_LOOK.tailSplashIdleOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const tailSplash = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR_LOOK.tailSplashSize[0] * scaleX, CAR_LOOK.tailSplashSize[1]).rotateX(-Math.PI / 2),
    tailSplashMaterial,
  );
  tailSplash.position.set(0, CAR_LOOK.overlayHeight, CAR_LOOK.tailSplashZ * scaleZ);
  tailSplash.layers.set(UNREFLECTED_LAYER);

  root.add(contactShadow, glow, beam, tailSplash);

  let brakeLevel = 0, reverseLevel = 0, nitroLevel = 0, pulsePhase = 0, lightInCargo = false;
  let lampScale = 1, beamAlpha = 1, beamLengthScale = 1, coneLengthScale = 1, daylightBeam = 1, splashScale = 1;
  let lastGear = 0, lastThrottle = 0, shiftSquat = 0;

  return {
    root,
    overlays: [contactShadow, glow, beam, tailSplash, ...cones, ...glass, ...backfire.flames, ...(lightbar?.overlays ?? [])],
    damage,
    wheels: wheelPoints,
    exhausts,
    debrisColours: [debrisPaint, debrisPaint, new THREE.Color(0x0b0b0e), new THREE.Color(0x2a2d33)],
    place(x, z, yaw) {
      root.position.set(x, 0, z);
      root.rotation.y = yaw;
    },
    setPaint(id) {
      paintId = id;
      paintHex = null;
      applyPaint(id);
      if (wrecked) charBody();
    },
    setPaintHex(hex) {
      paintHex = hex;
      if (hex !== null) {
        debrisPaint.setHex(hex);
        if (!wrecked) applyBodyPaintHex(materials, hex);
      }
    },
    setSiren(active, seconds) {
      lightbar?.update(active, seconds, wrecked);
    },
    setUnderglow(hex, active) {
      underglowHex = hex;
      underglowOn = active && hex !== 0;
      if (underglowOn) {
        glowMaterial.color.setHex(underglowHex).multiplyScalar(CAR_LOOK.underglowColorGain);
        glowMaterial.opacity = CAR_LOOK.underglowActiveOpacity;
      } else {
        glowMaterial.opacity = 0;
      }
      glow.visible = !wrecked && underglowOn;
    },
    setRimFinish(hex, metalness, roughness) {
      rimCustom = { hex, metalness, roughness };
      if (!wrecked) applyRimFinish();
    },
    setWindowTint(hex, opacity) {
      tintCustom = { hex, opacity };
      applyWindowTint();
    },
    setHeadlightTint(rgb, hex) {
      headlightRgb = rgb;
      headlightHex = hex;
      for (const lens of headlamps) lens.emissive.setRGB(rgb[0], rgb[1], rgb[2]);
      for (const lamp of lamps) lamp.color.setHex(headlightHex);
      beamMaterial.color.setRGB(rgb[0], rgb[1], rgb[2]);
      const coneCol = coneMaterial.uniforms['uColour'];
      if (coneCol?.value instanceof THREE.Vector3) coneCol.value.set(rgb[0], rgb[1], rgb[2]);
    },
    setHeadlightsOff(off) {
      headlightsOff = off;
      for (const lens of headlamps) lens.emissiveIntensity = wrecked || headlightsOff ? 0 : lensLevel;
      for (const lens of comboLamps) lens.emissiveIntensity = wrecked || headlightsOff ? 0 : 1.1 * daylightBeam;
    },
    setWrecked,
    setCadCutaway: applyCadCutaway,
    setDaylight(day) {
      reflectedDay.value = clamp(day, 0, 1);
      daylightBeam = headlightShare(day, HEADLIGHT_DAY.beamShare);
      splashScale = CAR_LOOK.tailSplashNight + (1 - CAR_LOOK.tailSplashNight) * Math.max(0, Math.min(1, day));
      lensLevel = CAR_LOOK.headlightEmissive * headlightShare(day, CAR_LOOK.runningLight);
      if (!wrecked) {
        for (const lens of headlamps) {
          lens.emissive.setRGB(headlightRgb[0], headlightRgb[1], headlightRgb[2]);
          lens.emissiveIntensity = headlightsOff ? 0 : lensLevel;
        }
      }
    },
    setHatchOpen(open) {
      hatch?.setOpen(open);
    },
    updateDriverDoor(mode, car, dt, held) {
      for (const door of doors) door.update(mode, car, dt, held);
    },
    setCarbonSpoiler,
    ...reflections,
    setReflectionProbe(texture) {
      fallback.value = texture ? CAR_LOOK.facadeShare : 1;
      reflections.setReflectionProbe(texture);
    },
    resetRide() {
      resetSuspension(suspension);
      backfire.reset();
      for (const door of doors) door.reset();
      shiftSquat = 0;
    },
    update(car, input, wallAheadMetres, dt, ride, alpha) {
      const open = clamp(wallAheadMetres / CAR_LOOK.headlampNearWallMetres, CAR_LOOK.headlampNearWallShare, 1);
      const lampSurface = car.wallContact ? CAR_LOOK.wallContactLampShare : car.onRoad ? 1 : CAR_LOOK.offRoadLampShare;
      const beamSurface = car.wallContact ? CAR_LOOK.wallContactBeamShare : car.onRoad ? 1 : CAR_LOOK.offRoadBeamShare;
      const targetLampScale = open * lampSurface;
      lampScale = Math.min(damp(lampScale, targetLampScale, CAR_LOOK.beamDampRate, dt), targetLampScale);
      const targetBeamAlpha = open * beamSurface;
      beamAlpha = Math.min(damp(beamAlpha, targetBeamAlpha, CAR_LOOK.beamDampRate, dt), targetBeamAlpha);
      const targetBeamScale = clamp((wallAheadMetres - CAR_LOOK.beamStartZ) / CAR_LOOK.beamSize[1], CAR_LOOK.beamMinScale, 1);
      const targetConeScale = clamp((wallAheadMetres - CAR_LOOK.headlampZ) / CAR_LOOK.beamConeLength, CAR_LOOK.coneMinScale, 1);
      beamLengthScale = Math.min(damp(beamLengthScale, targetBeamScale, CAR_LOOK.beamDampRate, dt), targetBeamScale);
      coneLengthScale = Math.min(damp(coneLengthScale, targetConeScale, CAR_LOOK.beamDampRate, dt), targetConeScale);
      const lightMult = headlightsOff ? 0 : daylightBeam;
      for (const lamp of lamps) lamp.intensity = CAR_LOOK.headlampIntensity * lampScale * lightMult;
      beam.visible = !headlightsOff && beamLengthScale > CAR_LOOK.beamHideThreshold;
      beam.scale.z = beamLengthScale;
      beam.position.z = CAR_LOOK.beamStartZ + (CAR_LOOK.beamSize[1] * beamLengthScale) / 2;
      beamMaterial.opacity = CAR_LOOK.beamOpacity * beamAlpha * lightMult;
      const showCones = !headlightsOff && coneLengthScale > CAR_LOOK.beamHideThreshold;
      for (const cone of cones) {
        cone.visible = showCones;
        cone.scale.z = coneLengthScale;
      }
      const coneStrength = coneMaterial.uniforms['uStrength'];
      if (coneStrength) coneStrength.value = CAR_LOOK.beamConeStrength * lampScale * lightMult;
      if (car.gear > lastGear && car.forwardSpeed > CAR_LOOK.backfireMinSpeed && input.throttle > CAR_LOOK.backfireUpshiftThrottle) {
        shiftSquat = -CAR_LOOK.shiftSquatPitch;
      }
      backfire.update(shouldTriggerBackfire(car.gear, lastGear, input.throttle, lastThrottle, car.rpm, car.forwardSpeed), dt);
      lastGear = car.gear;
      lastThrottle = input.throttle;
      shiftSquat = damp(shiftSquat, 0, CAR_LOOK.shiftSquatRate, dt);
      stepSuspension(suspension, car, dt, ride);
      chassis.rotation.set(suspension.pitch.x + shiftSquat, 0, suspension.roll.x);
      const wheelsDown = car.structure?.wheels;
      const settled = wheelsDown?.reduce((sum, w) => sum + (1 - w.pressure), 0) ?? 0;
      const tilt = wheelsDown?.reduce((sum, w) => sum + (1 - w.pressure) * w.x, 0) ?? 0;
      chassis.position.y = suspension.heave.x - settled * CHASSIS.sink / 4;
      chassis.rotation.z -= tilt * CHASSIS.sink / 4;
      hatch?.update(dt);
      chassis.updateMatrix();
      damage.bind(car.structure);
      articulate?.(car.structure, alpha ?? 1);
      const drivetrainVisible = cadCutaway || wrecked || isChassisArticulated(car.structure);
      cadDrivetrain.setExposed(drivetrainVisible);
      exhausts.forEach((point, index) => {
        const base = baseExhausts[index];
        if (base) point.copy(base).applyMatrix4(chassis.matrix);
      });
      const rolling = car.forwardSpeed / wheelRadius;
      const driven = (car.forwardSpeed + car.wheelSpin * CAR_LOOK.wheelspinSpeed) / wheelRadius;
      if (drivetrainVisible) {
        cadDrivetrain.update(
          car,
          driven,
          [suspension.travel[0]?.x ?? 0, suspension.travel[1]?.x ?? 0, suspension.travel[2]?.x ?? 0, suspension.travel[3]?.x ?? 0],
          wrecked,
          dt,
        );
      }
      for (const [i, wheel] of wheels.entries()) {
        const fault = car.structure && wheelAt(car.structure, wheel.pivot.position.x, wheel.pivot.position.z);
        const flat = 1 - (fault?.pressure ?? 1);
        wheel.pivot.position.y = wheel.restY + (suspension.travel[i]?.x ?? 0) - flat * CHASSIS.sink;
        treads[i]?.(flat * CHASSIS.sink);
        wheel.pivot.rotation.y = (wheel.front ? clamp(car.wheelAngle, -CAR_LOOK.steerAngle, CAR_LOOK.steerAngle) : 0) + (fault?.toe ?? 0);
        wheel.pivot.rotation.z = (fault?.toe ?? 0) * 0.74;
        const locked = !wheel.front && input.handbrake;
        wheel.spin.rotation.x += (locked ? 0 : wheel.front ? rolling : driven) * dt;
      }
      const reversing = car.forwardSpeed < -CAR_LOOK.reverseLampSpeed;
      const braking = input.brake > CAR_LOOK.stopPedalThreshold && !reversing ? 1 : 0;
      brakeLevel = damp(brakeLevel, braking, 18, dt);
      if (stops.length === 0) {
        for (const material of tails) material.emissiveIntensity = (CAR_LOOK.tailEmissive + (CAR_LOOK.brakeEmissive - CAR_LOOK.tailEmissive) * brakeLevel) * tailScale;
      } else {
        for (const material of tails) material.emissiveIntensity = (CAR_LOOK.tailEmissive + brakeLevel * 1.4) * tailScale;
      }
      for (const material of stops) material.emissiveIntensity = (CAR_LOOK.brakeIdleEmissive + (CAR_LOOK.brakeEmissive - CAR_LOOK.brakeIdleEmissive) * brakeLevel) * tailScale;
      const cargoShare = (hatch?.pivot.rotation.x ?? 0) / HATCH_MOTION.openRadians;
      const cargoLight = HATCH_MOTION.cargoLight;
      for (const material of cargoLenses) material.emissiveIntensity = cargoLight.lensGlow * cargoShare;
      const lightCargo = cargoShare > 0;
      if (lightCargo !== lightInCargo) {
        lightInCargo = lightCargo;
        brakeGlow.color.setHex(lightCargo ? cargoLight.colour : CAR_LOOK.brakeGlowColour);
        brakeGlow.distance = lightCargo ? cargoLight.reach : CAR_LOOK.brakeGlowReach;
        if (lightCargo) brakeGlow.position.set(...cargoLight.position);
        else placeBrakeGlowRest();
      }
      brakeGlow.intensity = lightCargo ? cargoLight.intensity * cargoShare : CAR_LOOK.brakeGlowIntensity * brakeLevel;
      tailSplashMaterial.opacity = (CAR_LOOK.tailSplashIdleOpacity + (CAR_LOOK.tailSplashBrakeOpacity - CAR_LOOK.tailSplashIdleOpacity) * brakeLevel)
        * (car.onRoad ? 1 : CAR_LOOK.tailSplashOffRoadShare) * splashScale;

      reverseLevel = damp(reverseLevel, reversing ? 1 : 0, 16, dt);
      for (const material of reverses) material.emissiveIntensity = CAR_LOOK.reverseEmissive * reverseLevel;

      pulsePhase += dt * 38;
      nitroLevel = damp(nitroLevel, car.boosting ? 1 : 0, 14, dt);
      nitroGlow.intensity = CAR_LOOK.nitroGlowIntensity * nitroLevel * (0.85 + 0.15 * Math.sin(pulsePhase));
      glow.visible = !wrecked && underglowOn && CAR_LOOK.underglowOpacity > 0;
      if (!wrecked) return;
      for (const lamp of lamps) lamp.intensity = 0;
      beam.visible = false;
      for (const cone of cones) cone.visible = false;
      brakeGlow.intensity = 0;
      nitroGlow.intensity = 0;
      tailSplashMaterial.opacity = 0;
      for (const material of [...tails, ...stops, ...reverses, ...comboLamps]) material.emissiveIntensity = 0;
    },
    localToWorld(x, y, z, out) {
      return root.localToWorld(out.set(x, y, z));
    },
    hoodCameraWorld(out, lookingBack) {
      const [x, y, z] = lookingBack ? (options?.hoodRear ?? HOOD_MOUNT.rear) : (options?.hoodForward ?? HOOD_MOUNT.forward);
      return chassis.localToWorld(out.set(x, y, z));
    },
  };
}
