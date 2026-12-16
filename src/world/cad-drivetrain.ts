import * as THREE from 'three';
import type { CarState } from '../../sim/car.ts';
import { clamp, damp } from '../../sim/math.ts';
import { cloneGltfScene, loadSharedGltf } from './gltf-cache.ts';

export const CAD_DRIVETRAIN = {
  url: 'models/cad-drivetrain.glb',
  idleRpmRadPerSec: 11.5,
  redlineRpmRadPerSec: 54.0,
  altPulleyRatio: 2.15,
  coolingFanRatio: 1.45,
  finalDriveRatio: 3.73,
  suspArmLength: 0.31,
  suspMaxTiltRad: 0.34,
  exhaustHeatRpmStart: 0.68,
  exhaustHeatRiseRate: 2.4,
  exhaustHeatCoolRate: 1.1,
  exhaustBoostHeat: 0.92,
  exhaustHotColour: [1.0, 0.24, 0.04] as readonly [number, number, number],
  exhaustMaxEmissive: 2.8,
  wreckSputterFreq: 13.0,
  wreckIdleScale: 0.22,
} as const;

export interface CadDrivetrainKinematics {
  readonly crankDelta: number;
  readonly altDelta: number;
  readonly fanDelta: number;
  readonly driveshaftDelta: number;
  readonly rearAxleDelta: number;
  readonly suspTilt: readonly [number, number, number, number];
  readonly exhaustGlow: number;
}

export function computeCadDrivetrainStep(
  rpmNorm: number,
  drivenWheelRadPerSec: number,
  travel: readonly [number, number, number, number],
  boosting: boolean,
  wrecked: boolean,
  prevExhaustHeat: number,
  phaseSeconds: number,
  dt: number,
): CadDrivetrainKinematics {
  const safeDt = Math.max(0, Math.min(dt, 0.1));
  const clampedRpm = clamp(rpmNorm, 0, 1.15);
  const sputter = wrecked
    ? CAD_DRIVETRAIN.wreckIdleScale * (0.5 + 0.5 * Math.sin(phaseSeconds * CAD_DRIVETRAIN.wreckSputterFreq))
    : 1;
  const crankRate = (CAD_DRIVETRAIN.idleRpmRadPerSec
    + (CAD_DRIVETRAIN.redlineRpmRadPerSec - CAD_DRIVETRAIN.idleRpmRadPerSec) * clampedRpm) * sputter;
  const crankDelta = crankRate * safeDt;
  const altDelta = crankDelta * CAD_DRIVETRAIN.altPulleyRatio;
  const fanDelta = crankDelta * CAD_DRIVETRAIN.coolingFanRatio;
  const rearAxleDelta = drivenWheelRadPerSec * safeDt;
  const driveshaftDelta = rearAxleDelta * CAD_DRIVETRAIN.finalDriveRatio;
  const tilt = (val: number, sign: number): number => clamp((val / CAD_DRIVETRAIN.suspArmLength) * sign, -CAD_DRIVETRAIN.suspMaxTiltRad, CAD_DRIVETRAIN.suspMaxTiltRad);
  const suspTilt: readonly [number, number, number, number] = [
    tilt(travel[0], -1),
    tilt(travel[1], 1),
    tilt(travel[2], -1),
    tilt(travel[3], 1),
  ];
  const rpmHeat = clamp(
    (clampedRpm - CAD_DRIVETRAIN.exhaustHeatRpmStart) / (1 - CAD_DRIVETRAIN.exhaustHeatRpmStart),
    0,
    1,
  );
  const targetHeat = wrecked ? 0.45 : boosting ? Math.max(rpmHeat, CAD_DRIVETRAIN.exhaustBoostHeat) : rpmHeat;
  const rate = targetHeat > prevExhaustHeat ? CAD_DRIVETRAIN.exhaustHeatRiseRate : CAD_DRIVETRAIN.exhaustHeatCoolRate;
  const exhaustGlow = damp(prevExhaustHeat, targetHeat, rate, safeDt);
  return { crankDelta, altDelta, fanDelta, driveshaftDelta, rearAxleDelta, suspTilt, exhaustGlow };
}

export interface CadDrivetrainHandle {
  readonly root: THREE.Group;
  readonly loaded: Promise<boolean>;
  setExposed(exposed: boolean): void;
  update(car: CarState, drivenWheelRadPerSec: number, travel: readonly [number, number, number, number], wrecked: boolean, dt: number): void;
}

interface CadAnimatedRig {
  readonly crankPulley: THREE.Object3D | null;
  readonly altPulleyL: THREE.Object3D | null;
  readonly altPulleyR: THREE.Object3D | null;
  readonly coolingFan: THREE.Object3D | null;
  readonly flywheelGear: THREE.Object3D | null;
  readonly driveshaft: THREE.Object3D | null;
  readonly rearAxleL: THREE.Object3D | null;
  readonly rearAxleR: THREE.Object3D | null;
  readonly suspFL: THREE.Object3D | null;
  readonly suspFR: THREE.Object3D | null;
  readonly suspRL: THREE.Object3D | null;
  readonly suspRR: THREE.Object3D | null;
  readonly exhaustMaterials: readonly THREE.MeshStandardMaterial[];
}

export function createCadDrivetrain(scaleX = 1, scaleZ = 1): CadDrivetrainHandle {
  const root = new THREE.Group();
  root.name = 'CAD_DrivetrainRoot';
  root.scale.set(scaleX, 1, scaleZ);
  root.visible = false;

  let rig: CadAnimatedRig | null = null;
  let exposed = false;
  let exhaustHeat = 0;
  let phaseSeconds = 0;

  const loaded = loadSharedGltf(CAD_DRIVETRAIN.url).then((gltf) => {
    const model = cloneGltfScene(gltf.scene, true);
    const exhaustMaterials: THREE.MeshStandardMaterial[] = [];
    model.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = false;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshStandardMaterial && mat.name === 'CAD_ExhaustHot') {
          mat.emissive.setRGB(...CAD_DRIVETRAIN.exhaustHotColour);
          mat.emissiveIntensity = 0;
          exhaustMaterials.push(mat);
        }
      }
    });
    root.add(model);
    rig = {
      crankPulley: model.getObjectByName('CAD_CrankPulley') ?? null,
      altPulleyL: model.getObjectByName('CAD_AltPulleyL') ?? null,
      altPulleyR: model.getObjectByName('CAD_AltPulleyR') ?? null,
      coolingFan: model.getObjectByName('CAD_CoolingFan') ?? null,
      flywheelGear: model.getObjectByName('CAD_FlywheelGear') ?? null,
      driveshaft: model.getObjectByName('CAD_Driveshaft') ?? null,
      rearAxleL: model.getObjectByName('CAD_RearAxleL') ?? null,
      rearAxleR: model.getObjectByName('CAD_RearAxleR') ?? null,
      suspFL: model.getObjectByName('CAD_SuspFL') ?? null,
      suspFR: model.getObjectByName('CAD_SuspFR') ?? null,
      suspRL: model.getObjectByName('CAD_SuspRL') ?? null,
      suspRR: model.getObjectByName('CAD_SuspRR') ?? null,
      exhaustMaterials,
    };
    root.visible = exposed;
    return true;
  }).catch(() => false);

  return {
    root,
    loaded,
    setExposed(next) {
      exposed = next;
      root.visible = next && rig !== null;
    },
    update(car, drivenWheelRadPerSec, travel, wrecked, dt) {
      if (!rig || !exposed) return;
      root.visible = true;
      phaseSeconds += Math.max(0, Math.min(dt, 0.1));
      const step = computeCadDrivetrainStep(
        car.rpm,
        drivenWheelRadPerSec,
        travel,
        car.boosting,
        wrecked,
        exhaustHeat,
        phaseSeconds,
        dt,
      );
      exhaustHeat = step.exhaustGlow;
      if (rig.crankPulley) rig.crankPulley.rotation.z += step.crankDelta;
      if (rig.altPulleyL) rig.altPulleyL.rotation.z -= step.altDelta;
      if (rig.altPulleyR) rig.altPulleyR.rotation.z += step.altDelta;
      if (rig.coolingFan) rig.coolingFan.rotation.z += step.fanDelta;
      if (rig.flywheelGear) rig.flywheelGear.rotation.z += step.crankDelta;
      if (rig.driveshaft) rig.driveshaft.rotation.z += step.driveshaftDelta;
      if (rig.rearAxleL) rig.rearAxleL.rotation.x += step.rearAxleDelta;
      if (rig.rearAxleR) rig.rearAxleR.rotation.x += step.rearAxleDelta;
      if (rig.suspFL) rig.suspFL.rotation.z = step.suspTilt[0];
      if (rig.suspFR) rig.suspFR.rotation.z = step.suspTilt[1];
      if (rig.suspRL) rig.suspRL.rotation.z = step.suspTilt[2];
      if (rig.suspRR) rig.suspRR.rotation.z = step.suspTilt[3];
      const glowIntensity = step.exhaustGlow * CAD_DRIVETRAIN.exhaustMaxEmissive;
      for (const mat of rig.exhaustMaterials) mat.emissiveIntensity = glowIntensity;
    },
  };
}
