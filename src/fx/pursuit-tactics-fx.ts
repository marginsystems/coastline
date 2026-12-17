import * as THREE from 'three';
import { PURSUIT_TACTICS, type PursuitTacticsState } from '../../sim/world/pursuit-tactics.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const PURSUIT_FX = {
  stripeTexWidth: 64,
  stripeTexHeight: 16,
  stripePeriod: 16,
  stripeBand: 8,
  glowTexSize: 64,
  sawhorseWidth: 2.35,
  sawhorseHeight: 1.04,
  sawhorseGap: 0.35,
  boardHeight: 0.25,
  boardDepth: 0.08,
  boardTopY: 0.86,
  boardBottomY: 0.48,
  legWidth: 0.07,
  legDepth: 0.07,
  legSpread: 0.28,
  legTilt: 0.24,
  legInsetX: 0.92,
  flasherBaseWidth: 0.68,
  flasherBaseHeight: 0.08,
  flasherBaseDepth: 0.2,
  flasherLensWidth: 0.24,
  flasherLensHeight: 0.14,
  flasherLensDepth: 0.16,
  flasherOffsetX: 0.16,
  flasherRate: 8.5,
  flasherEmissiveOn: 3.4,
  flasherEmissiveOff: 0.15,
  spikeBaseHeight: 0.045,
  spikeBaseDepth: PURSUIT_TACTICS.spikeHalfWidth * 2,
  spikeToothCount: 16,
  spikeToothRowOffset: PURSUIT_TACTICS.spikeHalfWidth * 0.45,
  spikeToothRadius: 0.032,
  spikeToothHeight: 0.115,
  spikeLift: 0.025,
  fuselageWidth: 1.9,
  fuselageHeight: 1.8,
  fuselageLength: 5.8,
  cockpitWidth: 1.68,
  cockpitHeight: 1.1,
  cockpitLength: 2.1,
  cockpitOffsetY: -0.08,
  cockpitOffsetZ: 2.45,
  stripeHeight: 0.28,
  tailLength: 5.4,
  tailRadiusFront: 0.34,
  tailRadiusRear: 0.17,
  tailOffsetY: 0.28,
  tailOffsetZ: -5.2,
  tailFinWidth: 0.12,
  tailFinHeight: 1.45,
  tailFinLength: 0.92,
  tailFinOffsetY: 0.72,
  tailFinOffsetZ: -7.55,
  skidRadius: 0.055,
  skidLength: 4.5,
  skidOffsetX: 1.06,
  skidOffsetY: -1.2,
  skidStrutHeight: 0.56,
  skidStrutOffsetZ: 1.25,
  mastRadius: 0.13,
  mastHeight: 0.58,
  mastOffsetY: 1.12,
  mainBladeLength: 9.8,
  mainBladeWidth: 0.26,
  mainBladeHeight: 0.04,
  mainRotorOffsetY: 1.42,
  tailBladeLength: 1.85,
  tailBladeWidth: 0.13,
  tailBladeHeight: 0.04,
  tailRotorOffsetX: 0.22,
  tailRotorOffsetY: 0.72,
  tailRotorOffsetZ: -7.65,
  tailRotorSpeedRatio: 3.4,
  chinOffsetY: 0.95,
  beamTopRadiusRatio: 0.06,
  beamSegments: 24,
  beamSweepOpacity: 0.045,
  beamLockedOpacity: 0.075,
  discSweepOpacity: 0.14,
  discLockedOpacity: 0.22,
  discLift: 0.08,
  frameColor: 0x1e2430,
  metalColor: 0x9aa4b2,
  flasherRed: 0xff2e3b,
  flasherBlue: 0x2f8cff,
  bodyColor: 0x141c2a,
  bodyStripeColor: 0xe6edf5,
  cockpitColor: 0x1e354d,
  rotorColor: 0x10141c,
  beamColorSweep: 0xdbeeff,
  beamColorLocked: 0xf4f8ff,
  navRed: 0xff3b30,
  navGreen: 0x34d399,
  navStrobe: 0xf8fafc,
  navEmissive: 2.2,
  strobeRate: 6.5,
  strobeThreshold: 0.65,
  strobeOn: 3.5,
  strobeOff: 0.2,
  spikeEdgeInset: 0.24,
  navRadius: 0.11,
} as const;

export interface PursuitTacticsFx {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  sync(state: PursuitTacticsState, groundAt: (x: number, z: number) => number, elapsed: number): void;
}

interface RoadblockSlot {
  readonly root: THREE.Group;
  readonly leftSawhorse: THREE.Group;
  readonly rightSawhorse: THREE.Group;
  readonly spikeGroup: THREE.Group;
  readonly redMat: THREE.MeshStandardMaterial;
  readonly blueMat: THREE.MeshStandardMaterial;
}

function createHazardStripeTexture(): THREE.DataTexture {
  const width = PURSUIT_FX.stripeTexWidth;
  const height = PURSUIT_FX.stripeTexHeight;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const amber = ((x + y) % PURSUIT_FX.stripePeriod) < PURSUIT_FX.stripeBand;
      data[idx] = amber ? 255 : 22;
      data[idx + 1] = amber ? 182 : 26;
      data[idx + 2] = amber ? 48 : 34;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

function createSearchlightDiscTexture(): THREE.DataTexture {
  const size = PURSUIT_FX.glowTexSize;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.sqrt(dx * dx + dy * dy);
      const t = Math.max(0, Math.min(1, 1 - r));
      const smooth = t * t * (3 - 2 * t);
      const alpha = Math.round(smooth * smooth * 255);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function setLayerRecursive(object: THREE.Object3D, layer: number): void {
  object.traverse((child) => {
    child.layers.set(layer);
  });
}

function buildSawhorse(
  boardGeo: THREE.BoxGeometry,
  legGeo: THREE.BoxGeometry,
  flasherBaseGeo: THREE.BoxGeometry,
  flasherLensGeo: THREE.BoxGeometry,
  boardMat: THREE.MeshStandardMaterial,
  frameMat: THREE.MeshStandardMaterial,
  redMat: THREE.MeshStandardMaterial,
  blueMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const unit = new THREE.Group();
  const topBoard = new THREE.Mesh(boardGeo, boardMat);
  topBoard.position.set(0, PURSUIT_FX.boardTopY, 0);
  const lowBoard = new THREE.Mesh(boardGeo, boardMat);
  lowBoard.position.set(0, PURSUIT_FX.boardBottomY, 0);
  unit.add(topBoard, lowBoard);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, frameMat);
      leg.position.set(
        sx * PURSUIT_FX.legInsetX,
        PURSUIT_FX.sawhorseHeight * 0.5,
        sz * PURSUIT_FX.legSpread * 0.5,
      );
      leg.rotation.x = -sz * PURSUIT_FX.legTilt;
      unit.add(leg);
    }
  }

  const barY = PURSUIT_FX.boardTopY + PURSUIT_FX.boardHeight * 0.5 + PURSUIT_FX.flasherBaseHeight * 0.5;
  const flasherBase = new THREE.Mesh(flasherBaseGeo, frameMat);
  flasherBase.position.set(0, barY, 0);
  const lensY = barY + PURSUIT_FX.flasherBaseHeight * 0.5 + PURSUIT_FX.flasherLensHeight * 0.5;
  const redLens = new THREE.Mesh(flasherLensGeo, redMat);
  redLens.position.set(-PURSUIT_FX.flasherOffsetX, lensY, 0);
  const blueLens = new THREE.Mesh(flasherLensGeo, blueMat);
  blueLens.position.set(PURSUIT_FX.flasherOffsetX, lensY, 0);
  unit.add(flasherBase, redLens, blueLens);

  return unit;
}

function buildSpikeStrip(
  baseGeo: THREE.BoxGeometry,
  toothGeo: THREE.ConeGeometry,
  baseMat: THREE.MeshStandardMaterial,
  metalMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const strip = new THREE.Group();
  strip.name = 'PursuitSpikeStrip';
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.set(0, PURSUIT_FX.spikeLift, 0);
  strip.add(base);

  const span = PURSUIT_TACTICS.spikeHalfLength * 2;
  const count = PURSUIT_FX.spikeToothCount;
  for (let i = 0; i < count; i++) {
    const u = count > 1 ? (i / (count - 1)) - 0.5 : 0;
    const rowZ = (i % 2 === 0 ? -1 : 1) * PURSUIT_FX.spikeToothRowOffset;
    const tooth = new THREE.Mesh(toothGeo, metalMat);
    tooth.position.set(u * (span - PURSUIT_FX.spikeEdgeInset), PURSUIT_FX.spikeLift + PURSUIT_FX.spikeToothHeight * 0.5, rowZ);
    strip.add(tooth);
  }
  return strip;
}

function buildChopper(overlays: THREE.Object3D[]): {
  readonly root: THREE.Group;
  readonly mainRotor: THREE.Group;
  readonly tailRotor: THREE.Group;
  readonly strobeMat: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();
  root.name = 'PursuitChopper';
  const bodyMat = new THREE.MeshStandardMaterial({ color: PURSUIT_FX.bodyColor, roughness: 0.45, metalness: 0.55 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: PURSUIT_FX.bodyStripeColor, roughness: 0.4, metalness: 0.25 });
  const cockpitMat = new THREE.MeshStandardMaterial({ color: PURSUIT_FX.cockpitColor, roughness: 0.2, metalness: 0.75 });
  const rotorMat = new THREE.MeshStandardMaterial({ color: PURSUIT_FX.rotorColor, roughness: 0.6, metalness: 0.4 });
  const navRedMat = new THREE.MeshStandardMaterial({
    color: PURSUIT_FX.navRed,
    emissive: PURSUIT_FX.navRed,
    emissiveIntensity: PURSUIT_FX.navEmissive,
    roughness: 0.3,
  });
  const navGreenMat = new THREE.MeshStandardMaterial({
    color: PURSUIT_FX.navGreen,
    emissive: PURSUIT_FX.navGreen,
    emissiveIntensity: PURSUIT_FX.navEmissive,
    roughness: 0.3,
  });
  const strobeMat = new THREE.MeshStandardMaterial({
    color: PURSUIT_FX.navStrobe,
    emissive: PURSUIT_FX.navStrobe,
    emissiveIntensity: PURSUIT_FX.strobeOn,
    roughness: 0.2,
  });

  const fuselage = new THREE.Mesh(
    new THREE.BoxGeometry(PURSUIT_FX.fuselageWidth, PURSUIT_FX.fuselageHeight, PURSUIT_FX.fuselageLength),
    bodyMat,
  );
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(PURSUIT_FX.fuselageWidth + 0.04, PURSUIT_FX.stripeHeight, PURSUIT_FX.fuselageLength * 0.86),
    stripeMat,
  );
  const cockpit = new THREE.Mesh(
    new THREE.BoxGeometry(PURSUIT_FX.cockpitWidth, PURSUIT_FX.cockpitHeight, PURSUIT_FX.cockpitLength),
    cockpitMat,
  );
  cockpit.position.set(0, PURSUIT_FX.cockpitOffsetY, PURSUIT_FX.cockpitOffsetZ);

  const tailGeo = new THREE.CylinderGeometry(
    PURSUIT_FX.tailRadiusRear,
    PURSUIT_FX.tailRadiusFront,
    PURSUIT_FX.tailLength,
    10,
  );
  tailGeo.rotateX(Math.PI * 0.5);
  const tailBoom = new THREE.Mesh(tailGeo, bodyMat);
  tailBoom.position.set(0, PURSUIT_FX.tailOffsetY, PURSUIT_FX.tailOffsetZ);

  const tailFin = new THREE.Mesh(
    new THREE.BoxGeometry(PURSUIT_FX.tailFinWidth, PURSUIT_FX.tailFinHeight, PURSUIT_FX.tailFinLength),
    bodyMat,
  );
  tailFin.position.set(0, PURSUIT_FX.tailFinOffsetY, PURSUIT_FX.tailFinOffsetZ);

  const skidGeo = new THREE.CylinderGeometry(PURSUIT_FX.skidRadius, PURSUIT_FX.skidRadius, PURSUIT_FX.skidLength, 8);
  skidGeo.rotateX(Math.PI * 0.5);
  const strutGeo = new THREE.CylinderGeometry(PURSUIT_FX.skidRadius * 0.8, PURSUIT_FX.skidRadius * 0.8, PURSUIT_FX.skidStrutHeight, 6);
  for (const side of [-1, 1]) {
    const skid = new THREE.Mesh(skidGeo, rotorMat);
    skid.position.set(side * PURSUIT_FX.skidOffsetX, PURSUIT_FX.skidOffsetY, 0.25);
    root.add(skid);
    for (const sz of [-1, 1]) {
      const strut = new THREE.Mesh(strutGeo, rotorMat);
      strut.position.set(
        side * PURSUIT_FX.skidOffsetX * 0.86,
        PURSUIT_FX.skidOffsetY + PURSUIT_FX.skidStrutHeight * 0.45,
        sz * PURSUIT_FX.skidStrutOffsetZ,
      );
      root.add(strut);
    }
  }

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(PURSUIT_FX.mastRadius, PURSUIT_FX.mastRadius * 1.15, PURSUIT_FX.mastHeight, 10),
    rotorMat,
  );
  mast.position.set(0, PURSUIT_FX.mastOffsetY, 0);

  const mainRotor = new THREE.Group();
  mainRotor.name = 'PursuitChopperMainRotor';
  mainRotor.position.set(0, PURSUIT_FX.mainRotorOffsetY, 0);
  const mainBladeA = new THREE.Mesh(
    new THREE.BoxGeometry(PURSUIT_FX.mainBladeLength, PURSUIT_FX.mainBladeHeight, PURSUIT_FX.mainBladeWidth),
    rotorMat,
  );
  const mainBladeB = new THREE.Mesh(
    new THREE.BoxGeometry(PURSUIT_FX.mainBladeWidth, PURSUIT_FX.mainBladeHeight, PURSUIT_FX.mainBladeLength),
    rotorMat,
  );
  mainRotor.add(mainBladeA, mainBladeB);

  const tailRotor = new THREE.Group();
  tailRotor.name = 'PursuitChopperTailRotor';
  tailRotor.position.set(PURSUIT_FX.tailRotorOffsetX, PURSUIT_FX.tailRotorOffsetY, PURSUIT_FX.tailRotorOffsetZ);
  const tailBlade = new THREE.Mesh(
    new THREE.BoxGeometry(PURSUIT_FX.tailBladeHeight, PURSUIT_FX.tailBladeLength, PURSUIT_FX.tailBladeWidth),
    rotorMat,
  );
  tailRotor.add(tailBlade);

  const navGeo = new THREE.SphereGeometry(PURSUIT_FX.navRadius, 8, 6);
  const portLight = new THREE.Mesh(navGeo, navRedMat);
  portLight.position.set(PURSUIT_FX.fuselageWidth * 0.55, 0.1, 0.4);
  const starboardLight = new THREE.Mesh(navGeo, navGreenMat);
  starboardLight.position.set(-PURSUIT_FX.fuselageWidth * 0.55, 0.1, 0.4);
  const tailStrobe = new THREE.Mesh(navGeo, strobeMat);
  tailStrobe.position.set(0, PURSUIT_FX.tailFinOffsetY + PURSUIT_FX.tailFinHeight * 0.55, PURSUIT_FX.tailFinOffsetZ);

  root.add(fuselage, stripe, cockpit, tailBoom, tailFin, mast, mainRotor, tailRotor, portLight, starboardLight, tailStrobe);
  setLayerRecursive(root, UNREFLECTED_LAYER);
  overlays.push(portLight, starboardLight, tailStrobe);
  root.visible = false;
  return { root, mainRotor, tailRotor, strobeMat };
}

export function createPursuitTacticsFx(): PursuitTacticsFx {
  const group = new THREE.Group();
  group.name = 'PursuitTacticsFx';
  const overlays: THREE.Object3D[] = [];

  const stripeTex = createHazardStripeTexture();
  const discTex = createSearchlightDiscTexture();

  const boardGeo = new THREE.BoxGeometry(PURSUIT_FX.sawhorseWidth, PURSUIT_FX.boardHeight, PURSUIT_FX.boardDepth);
  const legGeo = new THREE.BoxGeometry(PURSUIT_FX.legWidth, PURSUIT_FX.sawhorseHeight, PURSUIT_FX.legDepth);
  const flasherBaseGeo = new THREE.BoxGeometry(
    PURSUIT_FX.flasherBaseWidth,
    PURSUIT_FX.flasherBaseHeight,
    PURSUIT_FX.flasherBaseDepth,
  );
  const flasherLensGeo = new THREE.BoxGeometry(
    PURSUIT_FX.flasherLensWidth,
    PURSUIT_FX.flasherLensHeight,
    PURSUIT_FX.flasherLensDepth,
  );
  const spikeBaseGeo = new THREE.BoxGeometry(
    PURSUIT_TACTICS.spikeHalfLength * 2,
    PURSUIT_FX.spikeBaseHeight,
    PURSUIT_FX.spikeBaseDepth,
  );
  const spikeToothGeo = new THREE.ConeGeometry(PURSUIT_FX.spikeToothRadius, PURSUIT_FX.spikeToothHeight, 4);

  const boardMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.55, metalness: 0.15 });
  const frameMat = new THREE.MeshStandardMaterial({ color: PURSUIT_FX.frameColor, roughness: 0.6, metalness: 0.45 });
  const metalMat = new THREE.MeshStandardMaterial({ color: PURSUIT_FX.metalColor, roughness: 0.32, metalness: 0.82 });

  const roadblockPool: RoadblockSlot[] = [];
  for (let i = 0; i < PURSUIT_TACTICS.maxRoadblocks; i++) {
    const redMat = new THREE.MeshStandardMaterial({
      color: PURSUIT_FX.flasherRed,
      emissive: PURSUIT_FX.flasherRed,
      emissiveIntensity: PURSUIT_FX.flasherEmissiveOn,
      roughness: 0.25,
    });
    const blueMat = new THREE.MeshStandardMaterial({
      color: PURSUIT_FX.flasherBlue,
      emissive: PURSUIT_FX.flasherBlue,
      emissiveIntensity: PURSUIT_FX.flasherEmissiveOff,
      roughness: 0.25,
    });
    const root = new THREE.Group();
    root.name = 'PursuitRoadblock';
    const leftSawhorse = buildSawhorse(boardGeo, legGeo, flasherBaseGeo, flasherLensGeo, boardMat, frameMat, redMat, blueMat);
    const rightSawhorse = buildSawhorse(boardGeo, legGeo, flasherBaseGeo, flasherLensGeo, boardMat, frameMat, redMat, blueMat);
    const spikeGroup = buildSpikeStrip(spikeBaseGeo, spikeToothGeo, frameMat, metalMat);
    root.add(leftSawhorse, rightSawhorse, spikeGroup);
    setLayerRecursive(root, UNREFLECTED_LAYER);
    root.visible = false;
    group.add(root);
    overlays.push(root);
    roadblockPool.push({ root, leftSawhorse, rightSawhorse, spikeGroup, redMat, blueMat });
  }

  const chopper = buildChopper(overlays);
  group.add(chopper.root);

  const beamGeo = new THREE.CylinderGeometry(
    PURSUIT_FX.beamTopRadiusRatio,
    1,
    1,
    PURSUIT_FX.beamSegments,
    1,
    true,
  );
  const beamMat = new THREE.MeshBasicMaterial({
    color: PURSUIT_FX.beamColorSweep,
    transparent: true,
    opacity: PURSUIT_FX.beamSweepOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.name = 'PursuitSearchlightCone';
  beamMesh.layers.set(UNREFLECTED_LAYER);
  beamMesh.visible = false;
  group.add(beamMesh);
  overlays.push(beamMesh);

  const discGeo = new THREE.CircleGeometry(1, PURSUIT_FX.beamSegments);
  discGeo.rotateX(-Math.PI * 0.5);
  const discMat = new THREE.MeshBasicMaterial({
    map: discTex,
    color: PURSUIT_FX.beamColorSweep,
    transparent: true,
    opacity: PURSUIT_FX.discSweepOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const discMesh = new THREE.Mesh(discGeo, discMat);
  discMesh.name = 'PursuitSearchlightDisc';
  discMesh.layers.set(UNREFLECTED_LAYER);
  discMesh.visible = false;
  group.add(discMesh);
  overlays.push(discMesh);

  const beamStart = new THREE.Vector3();
  const beamEnd = new THREE.Vector3();
  const beamMid = new THREE.Vector3();
  const beamDir = new THREE.Vector3();
  const beamQuat = new THREE.Quaternion();
  const upAxis = new THREE.Vector3(0, 1, 0);

  return {
    group,
    overlays,
    sync(state, groundAt, elapsed) {
      for (let i = 0; i < roadblockPool.length; i++) {
        const slot = roadblockPool[i];
        if (!slot) continue;
        const rb = state.roadblocks[i];
        if (!rb) {
          slot.root.visible = false;
          continue;
        }
        const groundY = groundAt(rb.x, rb.z);
        slot.root.visible = true;
        slot.root.position.set(rb.x, groundY, rb.z);
        slot.root.rotation.set(0, rb.yaw, 0);

        const flankOffset = rb.spikeHalfLength + PURSUIT_FX.sawhorseWidth * 0.5 + PURSUIT_FX.sawhorseGap;
        slot.leftSawhorse.position.set(rb.spikeOffset + flankOffset, 0, 0);
        slot.rightSawhorse.position.set(rb.spikeOffset - flankOffset, 0, 0);

        slot.spikeGroup.visible = rb.spikeStripActive;
        slot.spikeGroup.position.set(rb.spikeOffset, 0, 0);
        const scaleX = rb.spikeHalfLength / PURSUIT_TACTICS.spikeHalfLength;
        const scaleZ = rb.spikeHalfWidth / PURSUIT_TACTICS.spikeHalfWidth;
        slot.spikeGroup.scale.set(scaleX, 1, scaleZ);

        const phase = Math.sin(elapsed * PURSUIT_FX.flasherRate + i * Math.PI);
        const redOn = phase >= 0;
        slot.redMat.emissiveIntensity = redOn ? PURSUIT_FX.flasherEmissiveOn : PURSUIT_FX.flasherEmissiveOff;
        slot.blueMat.emissiveIntensity = redOn ? PURSUIT_FX.flasherEmissiveOff : PURSUIT_FX.flasherEmissiveOn;
      }

      const heli = state.chopper;
      if (!heli.active) {
        chopper.root.visible = false;
        beamMesh.visible = false;
        discMesh.visible = false;
        return;
      }

      const heliGroundY = groundAt(heli.x, heli.z);
      const heliY = heliGroundY + heli.y;
      chopper.root.visible = true;
      chopper.root.position.set(heli.x, heliY, heli.z);
      chopper.root.rotation.set(0, heli.yaw, 0);
      chopper.mainRotor.rotation.set(0, heli.rotorAngle, 0);
      chopper.tailRotor.rotation.set(heli.rotorAngle * PURSUIT_FX.tailRotorSpeedRatio, 0, 0);
      chopper.strobeMat.emissiveIntensity = Math.sin(elapsed * PURSUIT_FX.strobeRate) > PURSUIT_FX.strobeThreshold
        ? PURSUIT_FX.strobeOn
        : PURSUIT_FX.strobeOff;

      const beamGroundY = groundAt(heli.beamX, heli.beamZ);
      const radius = Math.max(1, heli.beamRadius);
      beamStart.set(heli.x, heliY - PURSUIT_FX.chinOffsetY, heli.z);
      beamEnd.set(heli.beamX, beamGroundY + PURSUIT_FX.discLift, heli.beamZ);
      beamMid.addVectors(beamStart, beamEnd).multiplyScalar(0.5);
      beamDir.subVectors(beamStart, beamEnd);
      const beamLength = Math.max(1, beamDir.length());
      beamDir.multiplyScalar(1 / beamLength);
      beamQuat.setFromUnitVectors(upAxis, beamDir);

      beamMesh.visible = true;
      beamMesh.position.copy(beamMid);
      beamMesh.quaternion.copy(beamQuat);
      beamMesh.scale.set(radius, beamLength, radius);
      beamMat.color.setHex(heli.locked ? PURSUIT_FX.beamColorLocked : PURSUIT_FX.beamColorSweep);
      beamMat.opacity = heli.locked ? PURSUIT_FX.beamLockedOpacity : PURSUIT_FX.beamSweepOpacity;

      discMesh.visible = true;
      discMesh.position.set(heli.beamX, beamGroundY + PURSUIT_FX.discLift, heli.beamZ);
      discMesh.scale.set(radius, 1, radius);
      discMat.color.setHex(heli.locked ? PURSUIT_FX.beamColorLocked : PURSUIT_FX.beamColorSweep);
      discMat.opacity = heli.locked ? PURSUIT_FX.discLockedOpacity : PURSUIT_FX.discSweepOpacity;
    },
  };
}
