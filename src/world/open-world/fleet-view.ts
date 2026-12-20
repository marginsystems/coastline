import { FleetVisibility } from './visibility.ts';
import { SHADOW_TAIL, limitShadowTail, shadowDistance } from './canopy-shadows.ts';
import { frameGeometry, isChassisArticulated, panelMotion, splitBody, type Section } from '../crash-body.ts';
import type { Chassis } from '../../../sim/chassis.ts';
import { doorTransform, separateDoors } from './fleet-doors.ts';
import { groundOffset } from '../ground-layers.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cloneGltfScene, isSharedGltfTexture, loadSharedGltf } from '../gltf-cache.ts';
import { trafficTailpipe, type ExhaustKey, type OfferExhaust, type Tailpipe } from '../../fx/near-exhaust.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { contactShadowTexture, radialGlowTexture } from '../textures.ts';
import { buildWheelRigFromPieces } from './fleet-wheels.ts';
import { headlightShare } from '../../render/headlight-daylight.ts';

export const FLEET_LOOK = {
  environmentIntensity: 1.55,
  paintMaterials: ['Paint', 'Body'],
  glassMaterial: 'Glass',
  roughnessFloor: 0.12,
  glassRoughness: 0.04,
  coatWeight: 0.95,
  coatRoughness: 0.045,
  shadowOpacity: 0.8,
  shadowScale: [1.25, 1.12],
  shadowLift: 0.006,
  minHalfWidth: 0.8,
  minFrontReach: 1.6,
  minRearReach: -1.6,
  dimShade: 0.35,
  charColour: 0x16120f,
  dimLampSize: 0.01,
  headDayShare: 0.2,
  tailDayShare: 0.4,
  strobeRed: [4.4, 0.16, 0.12],
  strobeBlue: [0.18, 0.72, 4.6],
  glowSize: 0.4,
  haloSize: 1.7,
  haloGain: 0.09,
  haloSpread: 0.3,
  barSize: [1.2, 0.1, 0.28],
  barColour: 0x0b0d11,
  barRoughness: 0.45,
  barMetalness: 0.35,
  barSink: 0.012,
  barZShift: 0,
  lensSize: [0.27, 0.125, 0.24],
  lensCentres: [0.15, 0.44],
  lensLift: 0.005,
  lensRed: [3.4, 0.12, 0.1],
  lensBlue: [0.14, 0.55, 3.6],
  lensDarkRed: [0.2, 0.012, 0.012],
  lensDarkBlue: [0.012, 0.03, 0.22],
  roofBand: 0.05,
  roofFallbackShare: 0.9,
  flashCycle: 1,
  flashCount: 4,
  flashOn: 0.05,
  flashGap: 0.04,
  flashFade: 0.3,
  flashOffsetStep: 0.137,
  tailColour: [0.86, 0.042, 0.019],
  tailSize: 0.30,
  tailHeightShare: 0.66,
  brakeColour: [2.15, 0.082, 0.036],
  brakeSize: 0.38,
  boostColour: [0.45, 1.35, 3.8],
  boostSize: 0.56,
  boostEdgeShare: 0.34,
  boostHeight: 0.34,
  pipePulseHz: 3,
  boostRearOffset: 0.08,
  headColour: [2.15, 2.0, 1.65],
  headSize: 0.34,
  lampCrush: 0.36,
  lampHeight: 0.68,
  lampEdgeShare: 0.68,
  groundPoolLift: 0.035,
  groundHeadForward: 2.9,
  groundHeadWidthScale: 3.1,
  groundHeadLength: 6.2,
  groundHeadColour: [0.95, 0.88, 0.72] as readonly [number, number, number],
  groundHeadNightOpacity: 0.34,
  groundTailBack: 1.05,
  groundTailWidthScale: 2.3,
  groundTailLength: 2.3,
  groundBrakeWidthScale: 3.1,
  groundBrakeLength: 3.3,
  groundTailColour: [0.72, 0.08, 0.04] as readonly [number, number, number],
  groundBrakeColour: [1.0, 0.14, 0.06] as readonly [number, number, number],
  groundTailNightOpacity: 0.36,
} as const;

export function decodeFleetFlags(flags: number): { readonly braking: boolean; readonly boosting: boolean } {
  if (!Number.isFinite(flags)) return { braking: false, boosting: false };
  const bits = Math.round(flags);
  return { braking: (bits & 1) !== 0, boosting: (bits & 2) !== 0 };
}

export function lightbarPhase(seconds: number, offset: number): number {
  const { flashCycle, flashCount, flashOn, flashGap, flashFade } = FLEET_LOOK;
  const t = (((seconds + offset) % flashCycle) + flashCycle) % flashCycle;
  const half = flashCycle / 2;
  const red = t < half;
  const inside = red ? t : t - half;
  const slot = flashOn + flashGap;
  const index = Math.floor(inside / slot);
  const into = inside - index * slot;
  if (index >= flashCount || into >= flashOn) return 0;
  const intensity = 1 - flashFade * (into / flashOn);
  return red ? intensity : -intensity;
}

const SIDES: readonly number[] = [-1, 1];
const UNTINTED = new THREE.Color(1, 1, 1);

export interface FleetCar {
  readonly ambulance?: boolean;
  readonly structure?: Chassis;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll?: number;
  readonly steer?: number;
  readonly driverDoor?: number;
  readonly passengerDoor?: number;
  readonly paint: number | null;
  readonly strobe: boolean;
  readonly dim: boolean;
  readonly headlightsOff?: boolean;
  readonly charred?: boolean;
  readonly exhaust?: { readonly key: ExhaustKey; readonly speed: number };
  readonly braking?: boolean;
  readonly boosting?: boolean;
}

export interface FleetViewOptions {
  readonly lightbar?: boolean;
  readonly opacity?: number;
  readonly prepare?: (group: THREE.Object3D) => Promise<void>;
}

export interface FleetView {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  readonly glass: readonly THREE.Object3D[];
  update(cars: readonly FleetCar[], seconds: number, camera: THREE.Camera, exhaust?: OfferExhaust): void;
  setDaylight(day: number): void;
  dispose(): void;
}

interface Part {
  readonly tag: Section;
  readonly side: number;
  readonly mesh: THREE.InstancedMesh;
  readonly painted: boolean;
}

interface LightbarRig {
  readonly bar: THREE.InstancedMesh;
  readonly lenses: THREE.InstancedMesh;
  readonly strobes: THREE.InstancedMesh;
  readonly halos: THREE.InstancedMesh;
  readonly barY: number;
  readonly barZ: number;
  readonly lensY: number;
  readonly lensHeight: number;
  readonly lensSlots: number;
}

function uploadRange(attr: THREE.BufferAttribute | THREE.InstancedBufferAttribute, count: number): void {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

export function showFilledBatches(batches: readonly THREE.InstancedMesh[]): void {
  for (const mesh of batches) mesh.visible = mesh.count > 0;
}

export async function loadFleetView(url: string, capacity: number, options?: FleetViewOptions): Promise<FleetView> {
  const hasLightbar = options?.lightbar ?? true;
  const opacity = Math.min(1, Math.max(0, options?.opacity ?? 1));
  const seeThrough = opacity < 1;
  const gltf = await loadSharedGltf(url);
  const scene = cloneGltfScene(gltf.scene, false);
  const pieces = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const wheelSources: { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material; readonly front?: boolean }[] = [];
  const bounds = new THREE.Box3();
  const paintPieces: THREE.BufferGeometry[] = [];
  const pipes: Tailpipe[] = [];
  const outlet = new THREE.Vector3();
  scene.traverse((child) => {
    if (child.name.startsWith('Exhaust') && !(child instanceof THREE.Mesh)) {
      child.getWorldPosition(outlet);
      pipes.push([outlet.x, outlet.y, outlet.z]);
    }
    if (!(child instanceof THREE.Mesh)) return;
    const material: THREE.Material | undefined = Array.isArray(child.material) ? child.material[0] : child.material;
    if (!material) return;
    const piece: THREE.BufferGeometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
    for (const name of Object.keys(piece.attributes)) if (!['position', 'normal', 'uv'].includes(name)) piece.deleteAttribute(name);
    piece.computeBoundingBox();
    if (FLEET_LOOK.paintMaterials.some((name) => name === material.name)) paintPieces.push(piece);
    if (piece.boundingBox) bounds.union(piece.boundingBox);
    const isWheelNode = child.name.startsWith('Wheel') || material.name === 'Tyre';
    if (isWheelNode) {
      wheelSources.push({ geometry: piece, material, front: child.name.includes('FL') || child.name.includes('FR') ? true : child.name.includes('RL') || child.name.includes('RR') ? false : undefined });
      return;
    }
    const list = pieces.get(material) ?? [];
    list.push(piece);
    pieces.set(material, list);
  });
  const group = new THREE.Group();
  const motion = panelMotion();
  const panelTransform = doorTransform();
  const wheelRig = buildWheelRigFromPieces(wheelSources, capacity, group, seeThrough);
  const glass: THREE.Object3D[] = [];
  const singleParts: Part[] = [];
  const intactParts: Part[] = [];
  const splitParts: Part[] = [];
  const frame = new THREE.InstancedMesh(frameGeometry(), new THREE.MeshStandardMaterial({ color: 0x262831, metalness: 0.52, roughness: 0.63 }), capacity);
  frame.frustumCulled = false;
  frame.layers.set(UNREFLECTED_LAYER);
  frame.count = 0;
  group.add(frame);
  singleParts.push({ mesh: frame, tag: 'fixed', side: 0, painted: false });
  const makePartMesh = (geo: THREE.BufferGeometry, material: THREE.Material, isGlass: boolean, painted: boolean): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, material, capacity);
    const isInterior = material.name === 'Interior' || material.name === 'Decal';
    if (isGlass) glass.push(mesh);
    const isShell = painted || FLEET_LOOK.paintMaterials.some((name) => name === material.name);
    mesh.castShadow = !isGlass && !isInterior && !seeThrough && (isShell || material.name === 'EMS');
    mesh.receiveShadow = !isGlass && !seeThrough;
    if (isGlass || isInterior) mesh.layers.set(UNREFLECTED_LAYER);
    if (mesh.castShadow) limitShadowTail(mesh, SHADOW_TAIL.prop);
    mesh.frustumCulled = false;
    mesh.count = 0;
    if (painted) mesh.setColorAt(0, UNTINTED);
    group.add(mesh);
    return mesh;
  };
  for (const [material, list] of pieces) {
    const geometry = list.length === 1 && list[0] ? list[0] : mergeGeometries(list);
    const fullGeometry = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geometry.attributes)) fullGeometry.setAttribute(name, attr);
    if (geometry.index) fullGeometry.setIndex(geometry.index);
    const doors = url.includes('traffic/') && ['Body', 'Trim', 'Glass', 'Interior'].includes(material.name);
    const sections = doors ? separateDoors(geometry) : [{ geometry, side: 0 }];
    const painted = FLEET_LOOK.paintMaterials.some((name) => name === material.name) && material instanceof THREE.MeshStandardMaterial && !material.map;
    const isGlass = material.name === FLEET_LOOK.glassMaterial;
    if (material instanceof THREE.MeshStandardMaterial) {
      if (material.name === 'Decal' && material.transparent && material.side === THREE.DoubleSide) material.forceSinglePass = true;
      material.envMapIntensity = FLEET_LOOK.environmentIntensity;
      material.roughness = isGlass ? FLEET_LOOK.glassRoughness : Math.max(material.roughness, FLEET_LOOK.roughnessFloor);
      if (material instanceof THREE.MeshPhysicalMaterial) {
        if (isGlass) {
          material.clearcoat = 1;
          material.clearcoatRoughness = 0.03;
          material.roughness = FLEET_LOOK.glassRoughness;
        } else if (painted || FLEET_LOOK.paintMaterials.some((name) => name === material.name)) {
          material.clearcoat = Math.max(material.clearcoat, FLEET_LOOK.coatWeight);
          material.clearcoatRoughness = FLEET_LOOK.coatRoughness;
        }
      }
      if (painted) material.color.set(0xffffff);
    }
    if (isGlass && doors) {
      material.transparent = true;
      material.opacity = 0.26;
      material.depthWrite = false;
    }
    if (seeThrough) {
      material.transparent = true;
      material.opacity = opacity;
    }
    const produced: { readonly tag: Section; readonly side: number; readonly geometry: THREE.BufferGeometry }[] = [];
    for (const section of sections) {
      const chunks = !section.side && (painted || ['Body', 'Trim', 'Glass', 'Chrome', 'Paint'].includes(material.name))
        ? splitBody(section.geometry, isGlass, url.includes('traffic/') ? 2.46 : 2.27)
        : [{ tag: 'fixed' as const, geometry: section.geometry }];
      for (const chunk of chunks) produced.push({ tag: chunk.tag, side: section.side, geometry: chunk.geometry });
    }
    if (produced.length === 1 && produced[0]) {
      const only = produced[0];
      singleParts.push({ mesh: makePartMesh(only.geometry, material, isGlass, painted), painted, side: only.side, tag: only.tag });
    } else if (produced.length > 1) {
      intactParts.push({ mesh: makePartMesh(fullGeometry, material, isGlass, painted), painted, side: 0, tag: 'fixed' });
      for (const chunk of produced) {
        splitParts.push({ mesh: makePartMesh(chunk.geometry, material, isGlass, painted), painted, side: chunk.side, tag: chunk.tag });
      }
    }
  }
  const halfWidth = Math.max(FLEET_LOOK.minHalfWidth, (bounds.max.x - bounds.min.x) / 2), front = Math.max(FLEET_LOOK.minFrontReach, bounds.max.z), rear = Math.min(FLEET_LOOK.minRearReach, bounds.min.z);
  const fallbackPipe = trafficTailpipe(halfWidth, rear);
  const glowMap = radialGlowTexture();
  const plane = new THREE.PlaneGeometry(1, 1);
  const glow = (lights: number): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({ map: glowMap, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), lights);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.setColorAt(0, UNTINTED);
    return mesh;
  };
  let lightbarRig: LightbarRig | null = null;
  if (hasLightbar) {
    let roofTop = bounds.max.y * FLEET_LOOK.roofFallbackShare;
    if (paintPieces.length > 0) {
      roofTop = -Infinity;
      for (const piece of paintPieces) {
        const attribute = piece.getAttribute('position');
        for (let k = 0; k < attribute.count; k++) roofTop = Math.max(roofTop, attribute.getY(k));
      }
    }
    let roofMin = Infinity, roofMax = -Infinity;
    for (const piece of paintPieces) {
      const attribute = piece.getAttribute('position');
      for (let k = 0; k < attribute.count; k++) {
        if (attribute.getY(k) < roofTop - FLEET_LOOK.roofBand) continue;
        roofMin = Math.min(roofMin, attribute.getZ(k));
        roofMax = Math.max(roofMax, attribute.getZ(k));
      }
    }
    const roofMid = roofMin <= roofMax ? (roofMin + roofMax) / 2 : 0;
    const barZ = roofMid + FLEET_LOOK.barZShift;
    const [barWidth, barHeight, barDepth] = FLEET_LOOK.barSize;
    const [lensWidth, lensHeight, lensDepth] = FLEET_LOOK.lensSize;
    const barY = roofTop + barHeight / 2 - FLEET_LOOK.barSink;
    const lensY = barY + FLEET_LOOK.lensLift;
    const lensSlots = FLEET_LOOK.lensCentres.length * 2;
    const bar = new THREE.InstancedMesh(
      new THREE.BoxGeometry(barWidth, barHeight, barDepth),
      new THREE.MeshStandardMaterial({ color: FLEET_LOOK.barColour, roughness: FLEET_LOOK.barRoughness, metalness: FLEET_LOOK.barMetalness }),
      capacity,
    );
    bar.castShadow = true;
    limitShadowTail(bar, SHADOW_TAIL.prop);
    bar.frustumCulled = false;
    bar.count = 0;
    const lenses = new THREE.InstancedMesh(new THREE.BoxGeometry(lensWidth, lensHeight, lensDepth), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), capacity * lensSlots);
    lenses.frustumCulled = false;
    lenses.count = 0;
    lenses.setColorAt(0, UNTINTED);
    const strobes = glow(capacity * lensSlots), halos = glow(capacity);
    group.add(bar, lenses, strobes, halos);
    lightbarRig = { bar, lenses, strobes, halos, barY, barZ, lensY, lensHeight, lensSlots };
  }
  const heads = glow(capacity * 2), tails = glow(capacity * 2), boosts = glow(capacity * 2);
  const groundQuad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const groundHeads = new THREE.InstancedMesh(
    groundQuad,
    new THREE.MeshBasicMaterial({ map: glowMap, color: 0xffffff, transparent: true, opacity: FLEET_LOOK.groundHeadNightOpacity * opacity, blending: THREE.AdditiveBlending, depthWrite: false, ...groundOffset('contact') }),
    capacity,
  );
  groundHeads.frustumCulled = false;
  groundHeads.count = 0;
  groundHeads.layers.set(UNREFLECTED_LAYER);
  groundHeads.setColorAt(0, UNTINTED);
  const groundTails = new THREE.InstancedMesh(
    groundQuad,
    new THREE.MeshBasicMaterial({ map: glowMap, color: 0xffffff, transparent: true, opacity: FLEET_LOOK.groundTailNightOpacity * opacity, blending: THREE.AdditiveBlending, depthWrite: false, ...groundOffset('contact') }),
    capacity,
  );
  groundTails.frustumCulled = false;
  groundTails.count = 0;
  groundTails.layers.set(UNREFLECTED_LAYER);
  groundTails.setColorAt(0, UNTINTED);
  const shadows = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: FLEET_LOOK.shadowOpacity * opacity, depthWrite: false, ...groundOffset('contact') }),
    capacity,
  );
  shadows.frustumCulled = false;
  shadows.count = 0;
  shadows.layers.set(UNREFLECTED_LAYER);
  group.add(heads, tails, boosts, groundHeads, groundTails, shadows);
  await options?.prepare?.(group).catch((error: unknown) => console.error(error));

  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3(1, 1, 1);
  const euler = new THREE.Euler(0, 0, 0, 'YXZ'), local = new THREE.Vector3(), colour = new THREE.Color(), faceCamera = new THREE.Quaternion();
  const red = new THREE.Color().setRGB(...FLEET_LOOK.strobeRed), blue = new THREE.Color().setRGB(...FLEET_LOOK.strobeBlue);
  const head = new THREE.Color().setRGB(...FLEET_LOOK.headColour), tail = new THREE.Color().setRGB(...FLEET_LOOK.tailColour);
  const brake = new THREE.Color().setRGB(...FLEET_LOOK.brakeColour), boost = new THREE.Color().setRGB(...FLEET_LOOK.boostColour);
  const lensRed = new THREE.Color().setRGB(...FLEET_LOOK.lensRed), lensBlue = new THREE.Color().setRGB(...FLEET_LOOK.lensBlue);
  const darkRed = new THREE.Color().setRGB(...FLEET_LOOK.lensDarkRed), darkBlue = new THREE.Color().setRGB(...FLEET_LOOK.lensDarkBlue);
  const groundHeadTint = new THREE.Color().setRGB(...FLEET_LOOK.groundHeadColour);
  const groundTailTint = new THREE.Color().setRGB(...FLEET_LOOK.groundTailColour);
  const groundBrakeTint = new THREE.Color().setRGB(...FLEET_LOOK.groundBrakeColour);
  const glowColour = new THREE.Color(), origin = new THREE.Vector3(), barMatrix = new THREE.Matrix4(), lensMatrix = new THREE.Matrix4();
  const flat = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), yawOnly = new THREE.Quaternion(), shadowMatrix = new THREE.Matrix4();
  const lampMeshes: readonly THREE.InstancedMesh[] = [heads, tails];
  const overlays: THREE.Object3D[] = lightbarRig ? [lightbarRig.lenses, lightbarRig.strobes, lightbarRig.halos, heads, tails, boosts, groundHeads, groundTails, shadows] : [heads, tails, boosts, groundHeads, groundTails, shadows];
  const selection = new FleetVisibility();
  const slots = new Uint32Array(capacity);
  const slotShadowDist = new Float64Array(capacity);
  const eyePos = new THREE.Vector3();
  const prevSlot = new Int32Array(capacity).fill(-1);
  const prevX = new Float64Array(capacity).fill(NaN);
  const prevY = new Float64Array(capacity).fill(NaN);
  const prevZ = new Float64Array(capacity).fill(NaN);
  const prevYaw = new Float64Array(capacity).fill(NaN);
  const prevPitch = new Float64Array(capacity).fill(NaN);
  const prevRoll = new Float64Array(capacity).fill(NaN);
  const prevDriver = new Float64Array(capacity).fill(NaN);
  const prevPassenger = new Float64Array(capacity).fill(NaN);
  const prevPaint = new Int32Array(capacity).fill(-2);
  const prevFlags = new Uint8Array(capacity);
  const prevPhase = new Float64Array(capacity).fill(NaN);
  const prevCameraQuat = new THREE.Quaternion(NaN, NaN, NaN, NaN);
  let previousShown = 0;
  const batches = group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
  const showFilled = (): void => showFilledBatches(batches);

  const light = (mesh: THREE.InstancedMesh, at: number, size: number, tint: THREE.Color, heightShare = 1): void => {
    mesh.setMatrixAt(at, matrix.compose(local, faceCamera, scale.set(size, size * heightShare, 1)));
    mesh.setColorAt(at, tint);
  };

  const toWorld = (x: number, y: number, z: number): void => {
    local.set(x, y, z).applyQuaternion(rotation).add(origin);
  };

  return {
    group,
    overlays,
    glass,
    update(cars, seconds, camera, exhaust) {
      const shown = selection.select(camera, cars, slots);
      if (shown === 0 && previousShown === 0) {
        showFilled();
        return;
      }
      if (shown > 1) {
        eyePos.setFromMatrixPosition(camera.matrixWorld);
        for (let i = 0; i < shown; i++) {
          const idx = slots[i] ?? 0;
          const c = cars[idx];
          slotShadowDist[i] = c ? shadowDistance(c.x - eyePos.x, c.y - eyePos.y, c.z - eyePos.z) : Infinity;
        }
        for (let i = 1; i < shown; i++) {
          const keySlot = slots[i] ?? 0;
          const keyDist = slotShadowDist[i] ?? Infinity;
          let j = i - 1;
          while (j >= 0 && (slotShadowDist[j] ?? Infinity) > keyDist) {
            slots[j + 1] = slots[j] ?? 0;
            slotShadowDist[j + 1] = slotShadowDist[j] ?? Infinity;
            j--;
          }
          slots[j + 1] = keySlot;
          slotShadowDist[j + 1] = keyDist;
        }
      }
      faceCamera.copy(camera.quaternion);
      const camRotated = !prevCameraQuat.equals(faceCamera);
      prevCameraQuat.copy(faceCamera);
      const wheelDt = wheelRig.begin(seconds);
      let strobeCount = 0, haloCount = 0, boostCount = 0;
      let bodyDirty = false, lampsDirty = false, lensesDirty = false;
      for (let i = 0; i < shown; i++) {
        const index = slots[i];
        if (index === undefined) continue;
        const car = cars[index];
        if (!car) continue;
        const bodyPitch = car.pitch + (car.braking && !car.dim && car.pitch === 0 ? 0.024 : 0);
        const bodyRoll = car.roll ?? 0;
        const driver = car.driverDoor ?? 0;
        const passenger = car.passengerDoor ?? 0;
        const paint = car.paint ?? -1;
        const flags = (car.dim ? 1 : 0) | (car.charred ? 2 : 0) | (car.braking ? 4 : 0) | (car.boosting ? 8 : 0) | (car.strobe ? 16 : 0) | (car.headlightsOff ? 32 : 0);
        const damaged = Boolean(car.structure && (car.structure.hitCount > 0 || car.structure.glass));
        const carChanged = damaged
          || prevSlot[i] !== index
          || prevX[i] !== car.x
          || prevY[i] !== car.y
          || prevZ[i] !== car.z
          || prevYaw[i] !== car.yaw
          || prevPitch[i] !== bodyPitch
          || prevRoll[i] !== bodyRoll
          || prevDriver[i] !== driver
          || prevPassenger[i] !== passenger
          || prevPaint[i] !== paint
          || prevFlags[i] !== flags;
        const phase = lightbarRig && car.strobe && !car.dim ? lightbarPhase(seconds, index * FLEET_LOOK.flashOffsetStep) : 0;
        const lensChanged = lightbarRig !== null && (carChanged || prevPhase[i] !== phase);
        const needTransform = carChanged || camRotated || (car.boosting && !car.dim) || lensChanged || phase !== 0;
        if (needTransform) {
          rotation.setFromEuler(euler.set(bodyPitch, car.yaw, bodyRoll));
          origin.set(car.x, car.y, car.z);
        }
        if (carChanged) {
          prevSlot[i] = damaged ? -1 : index;
          prevX[i] = car.x;
          prevY[i] = car.y;
          prevZ[i] = car.z;
          prevYaw[i] = car.yaw;
          prevPitch[i] = bodyPitch;
          prevRoll[i] = bodyRoll;
          prevDriver[i] = driver;
          prevPassenger[i] = passenger;
          prevPaint[i] = paint;
          prevFlags[i] = flags;
          bodyDirty = true;
          matrix.compose(position.set(car.x, car.y, car.z), rotation, flat);
          for (const part of singleParts) {
            part.mesh.setMatrixAt(i, motion(panelTransform(matrix, part.side, part.side > 0 ? driver : passenger), part.tag, car.structure));
            if (part.painted) part.mesh.setColorAt(i, car.charred ? colour.setHex(FLEET_LOOK.charColour) : colour.setHex(car.paint ?? 0xffffff).multiplyScalar(car.dim ? FLEET_LOOK.dimShade : 1));
          }
          shadows.setMatrixAt(i, shadowMatrix.compose(position.set(car.x, car.y + FLEET_LOOK.shadowLift, car.z), yawOnly.setFromAxisAngle(up, car.yaw), scale.set(halfWidth * 2 * FLEET_LOOK.shadowScale[0], 1, (front - rear) * FLEET_LOOK.shadowScale[1])));
          const sYaw = Math.sin(car.yaw), cYaw = Math.cos(car.yaw);
          const noseDead = car.dim || car.headlightsOff || car.charred || Boolean(car.structure && (car.structure.debris.nose || car.structure.crush.nose > FLEET_LOOK.lampCrush));
          const tailDead = car.dim || car.charred || Boolean(car.structure && (car.structure.debris.tail || car.structure.crush.tail > FLEET_LOOK.lampCrush));
          if (noseDead) {
            groundHeads.setMatrixAt(i, shadowMatrix.makeScale(0, 0, 0));
          } else {
            const reach = front + FLEET_LOOK.groundHeadForward;
            groundHeads.setMatrixAt(i, shadowMatrix.compose(position.set(car.x + sYaw * reach, car.y + FLEET_LOOK.groundPoolLift, car.z + cYaw * reach), yawOnly, scale.set(halfWidth * FLEET_LOOK.groundHeadWidthScale, 1, FLEET_LOOK.groundHeadLength)));
            groundHeads.setColorAt(i, groundHeadTint);
          }
          if (tailDead) {
            groundTails.setMatrixAt(i, shadowMatrix.makeScale(0, 0, 0));
          } else {
            const back = rear - FLEET_LOOK.groundTailBack;
            const tw = halfWidth * (car.braking ? FLEET_LOOK.groundBrakeWidthScale : FLEET_LOOK.groundTailWidthScale);
            const tl = car.braking ? FLEET_LOOK.groundBrakeLength : FLEET_LOOK.groundTailLength;
            groundTails.setMatrixAt(i, shadowMatrix.compose(position.set(car.x + sYaw * back, car.y + FLEET_LOOK.groundPoolLift, car.z + cYaw * back), yawOnly, scale.set(tw, 1, tl)));
            groundTails.setColorAt(i, car.braking ? groundBrakeTint : groundTailTint);
          }
        }
        wheelRig.updateCar(i, car.exhaust?.key ?? index, car.x, car.y, car.z, car.yaw, bodyPitch, car.dim ? 0 : (car.exhaust?.speed ?? 0), wheelDt, seconds, car.structure, bodyRoll, car.steer);
        if (exhaust && car.exhaust && !car.dim && !car.boosting) {
          const pipe = pipes[pipes.length > 1 ? Math.floor(seconds * FLEET_LOOK.pipePulseHz) % pipes.length : 0] ?? fallbackPipe;
          exhaust(car.exhaust.key, { x: car.x, y: car.y, z: car.z, yaw: car.yaw, pitch: car.pitch, speed: car.exhaust.speed }, pipe);
        }
        if (carChanged || camRotated) {
          lampsDirty = true;
          const structure = car.structure;
          const noseBroken = structure !== undefined && (structure.debris.nose || structure.crush.nose > FLEET_LOOK.lampCrush);
          const tailBroken = structure !== undefined && (structure.debris.tail || structure.crush.tail > FLEET_LOOK.lampCrush);
          const headSize = car.dim || car.headlightsOff || noseBroken ? FLEET_LOOK.dimLampSize : FLEET_LOOK.headSize;
          const tailSize = car.dim || tailBroken ? FLEET_LOOK.dimLampSize : car.braking ? FLEET_LOOK.brakeSize : FLEET_LOOK.tailSize;
          const tailTint = car.braking && !car.dim ? brake : tail;
          for (const side of SIDES) {
            toWorld(side * halfWidth * FLEET_LOOK.lampEdgeShare, FLEET_LOOK.lampHeight, front);
            light(heads, i * 2 + (side > 0 ? 1 : 0), headSize, head);
            toWorld(side * halfWidth * FLEET_LOOK.lampEdgeShare, FLEET_LOOK.lampHeight, rear);
            light(tails, i * 2 + (side > 0 ? 1 : 0), tailSize, tailTint, FLEET_LOOK.tailHeightShare);
          }
        }
        if (car.boosting && !car.dim) {
          for (const side of SIDES) {
            toWorld(side * halfWidth * FLEET_LOOK.boostEdgeShare, FLEET_LOOK.boostHeight, rear - FLEET_LOOK.boostRearOffset);
            light(boosts, boostCount++, FLEET_LOOK.boostSize, boost);
          }
        }
        if (!lightbarRig) continue;
        if (carChanged) {
          toWorld(0, lightbarRig.barY, lightbarRig.barZ);
          lightbarRig.bar.setMatrixAt(i, barMatrix.compose(local, rotation, flat));
        }
        if (lensChanged || phase !== 0) {
          if (lensChanged) {
            prevPhase[i] = phase;
            lensesDirty = true;
          }
          const dark = car.dim ? FLEET_LOOK.dimShade : 1;
          for (const side of SIDES) {
            const redSide = side > 0;
            const lit = redSide ? phase > 0 : phase < 0;
            const level = lit ? Math.abs(phase) : 0;
            for (let k = 0; k < FLEET_LOOK.lensCentres.length; k++) {
              const centre = FLEET_LOOK.lensCentres[k] ?? 0;
              if (lensChanged) {
                const slot = i * lightbarRig.lensSlots + (redSide ? 0 : FLEET_LOOK.lensCentres.length) + k;
                toWorld(side * centre, lightbarRig.lensY, lightbarRig.barZ);
                lightbarRig.lenses.setMatrixAt(slot, lensMatrix.compose(local, rotation, flat));
                if (lit) lightbarRig.lenses.setColorAt(slot, colour.copy(redSide ? lensRed : lensBlue).multiplyScalar(level));
                else lightbarRig.lenses.setColorAt(slot, colour.copy(redSide ? darkRed : darkBlue).multiplyScalar(dark));
              }
              if (!lit) continue;
              toWorld(side * centre, lightbarRig.lensY + lightbarRig.lensHeight / 2, lightbarRig.barZ);
              light(lightbarRig.strobes, strobeCount++, FLEET_LOOK.glowSize, glowColour.copy(redSide ? red : blue).multiplyScalar(level));
            }
            if (!lit) continue;
            toWorld(side * FLEET_LOOK.haloSpread, lightbarRig.lensY + lightbarRig.lensHeight, lightbarRig.barZ);
            light(lightbarRig.halos, haloCount++, FLEET_LOOK.haloSize, glowColour.copy(redSide ? red : blue).multiplyScalar(level * FLEET_LOOK.haloGain));
          }
        }
      }
      if (bodyDirty || shown !== previousShown) {
        let intactCount = 0;
        let splitCount = 0;
        for (let i = 0; i < shown; i++) {
          const index = slots[i];
          if (index === undefined) continue;
          const car = cars[index];
          if (!car) continue;
          const bodyPitch = car.pitch + (car.braking && !car.dim && car.pitch === 0 ? 0.024 : 0);
          const driver = car.driverDoor ?? 0;
          const passenger = car.passengerDoor ?? 0;
          rotation.setFromEuler(euler.set(bodyPitch, car.yaw, car.roll ?? 0));
          matrix.compose(position.set(car.x, car.y, car.z), rotation, flat);
          const articulated = driver !== 0 || passenger !== 0 || isChassisArticulated(car.structure);
          if (!articulated) {
            for (const part of intactParts) {
              part.mesh.setMatrixAt(intactCount, matrix);
              if (part.painted) part.mesh.setColorAt(intactCount, car.charred ? colour.setHex(FLEET_LOOK.charColour) : colour.setHex(car.paint ?? 0xffffff).multiplyScalar(car.dim ? FLEET_LOOK.dimShade : 1));
            }
            intactCount++;
          } else {
            for (const part of splitParts) {
              const door = part.side > 0 ? driver : passenger;
              part.mesh.setMatrixAt(splitCount, motion(panelTransform(matrix, part.side, door), part.tag, car.structure));
              if (part.painted) part.mesh.setColorAt(splitCount, car.charred ? colour.setHex(FLEET_LOOK.charColour) : colour.setHex(car.paint ?? 0xffffff).multiplyScalar(car.dim ? FLEET_LOOK.dimShade : 1));
            }
            splitCount++;
          }
        }
        for (const part of intactParts) {
          part.mesh.count = intactCount;
          if (intactCount > 0) {
            uploadRange(part.mesh.instanceMatrix, intactCount);
            if (part.mesh.instanceColor) uploadRange(part.mesh.instanceColor, intactCount);
          }
        }
        for (const part of splitParts) {
          part.mesh.count = splitCount;
          if (splitCount > 0) {
            uploadRange(part.mesh.instanceMatrix, splitCount);
            if (part.mesh.instanceColor) uploadRange(part.mesh.instanceColor, splitCount);
          }
        }
      }
      for (const part of singleParts) {
        part.mesh.count = shown;
        if (bodyDirty && shown > 0) {
          uploadRange(part.mesh.instanceMatrix, shown);
          if (part.mesh.instanceColor) uploadRange(part.mesh.instanceColor, shown);
        }
      }
      wheelRig.finish(shown);
      for (const mesh of lampMeshes) {
        mesh.count = shown * 2;
        if (lampsDirty && shown > 0) {
          uploadRange(mesh.instanceMatrix, shown * 2);
          if (mesh.instanceColor) uploadRange(mesh.instanceColor, shown * 2);
        }
      }
      boosts.count = boostCount;
      if (boostCount > 0) {
        uploadRange(boosts.instanceMatrix, boostCount);
        if (boosts.instanceColor) uploadRange(boosts.instanceColor, boostCount);
      }
      if (lightbarRig) {
        lightbarRig.bar.count = shown;
        if (bodyDirty && shown > 0) uploadRange(lightbarRig.bar.instanceMatrix, shown);
        lightbarRig.lenses.count = shown * lightbarRig.lensSlots;
        if (lensesDirty && shown > 0) {
          uploadRange(lightbarRig.lenses.instanceMatrix, lightbarRig.lenses.count);
          if (lightbarRig.lenses.instanceColor) uploadRange(lightbarRig.lenses.instanceColor, lightbarRig.lenses.count);
        }
        lightbarRig.strobes.count = strobeCount;
        if (strobeCount > 0) {
          uploadRange(lightbarRig.strobes.instanceMatrix, strobeCount);
          if (lightbarRig.strobes.instanceColor) uploadRange(lightbarRig.strobes.instanceColor, strobeCount);
        }
        lightbarRig.halos.count = haloCount;
        if (haloCount > 0) {
          uploadRange(lightbarRig.halos.instanceMatrix, haloCount);
          if (lightbarRig.halos.instanceColor) uploadRange(lightbarRig.halos.instanceColor, haloCount);
        }
      }
      shadows.count = shown;
      if (bodyDirty && shown > 0) uploadRange(shadows.instanceMatrix, shown);
      groundHeads.count = shown;
      groundTails.count = shown;
      if (bodyDirty && shown > 0) {
        uploadRange(groundHeads.instanceMatrix, shown);
        if (groundHeads.instanceColor) uploadRange(groundHeads.instanceColor, shown);
        uploadRange(groundTails.instanceMatrix, shown);
        if (groundTails.instanceColor) uploadRange(groundTails.instanceColor, shown);
      }
      previousShown = shown;
      showFilled();
    },
    setDaylight(day) {
      for (const [mesh, share] of [[heads, FLEET_LOOK.headDayShare], [tails, FLEET_LOOK.tailDayShare]] as const) {
        if (mesh.material instanceof THREE.MeshBasicMaterial) mesh.material.color.setScalar(headlightShare(day, share));
      }
      const nightPool = Math.max(0.06, Math.min(1, 1 - day * 1.15));
      if (groundHeads.material instanceof THREE.MeshBasicMaterial) groundHeads.material.opacity = FLEET_LOOK.groundHeadNightOpacity * opacity * nightPool;
      if (groundTails.material instanceof THREE.MeshBasicMaterial) groundTails.material.opacity = FLEET_LOOK.groundTailNightOpacity * opacity * nightPool;
    },
    dispose() {
      const disposedMaterials = new Set<THREE.Material>();
      group.traverse((child) => {
        if (!(child instanceof THREE.InstancedMesh)) return;
        child.dispose();
        child.geometry.dispose();
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
          if (disposedMaterials.has(material)) continue;
          disposedMaterials.add(material);
          for (const texture of Object.values(material).filter((value): value is THREE.Texture => value instanceof THREE.Texture)) {
            if (!isSharedGltfTexture(texture)) texture.dispose();
          }
          material.dispose();
        }
      });
    },
  };
}
