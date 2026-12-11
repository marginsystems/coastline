import * as THREE from 'three';
import type { DriftZoneNode } from '../../sim/drift-zones.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const DRIFT_ZONE_FX = {
  curbOffsetPad: 0.7,
  poleRadius: 0.12,
  poleBaseScale: 1.2,
  poleHeight: 3.4,
  poleSegments: 10,
  poleColor: 0x1e2533,
  stripWidth: 0.2,
  stripHeight: 1.4,
  stripY: 2.55,
  beaconRadiusTop: 0.16,
  beaconRadiusBottom: 0.42,
  beaconHeight: 28,
  idleColor: 0xff5cb8,
  activeExitColor: 0x34d399,
  cooldownColor: 0x475569,
  pulseSpeed: 3.8,
  pulseMin: 0.65,
  pulseSwing: 0.35,
  beaconOpacity: 0.18,
  cooldownOpacity: 0.35,
} as const;

export interface DriftZoneVisuals {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  update(activeIndex: number | null, exitSide: 'A' | 'B', cooldowns: readonly number[], seconds: number): void;
}

interface GatePairMeshes {
  readonly stripMat: THREE.MeshBasicMaterial;
  readonly beacon: THREE.Mesh;
}

export function createDriftZoneVisuals(zones: readonly DriftZoneNode[]): DriftZoneVisuals {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];

  const poleGeo = new THREE.CylinderGeometry(
    DRIFT_ZONE_FX.poleRadius,
    DRIFT_ZONE_FX.poleRadius * DRIFT_ZONE_FX.poleBaseScale,
    DRIFT_ZONE_FX.poleHeight,
    DRIFT_ZONE_FX.poleSegments,
  );
  poleGeo.translate(0, DRIFT_ZONE_FX.poleHeight * 0.5, 0);
  const stripGeo = new THREE.BoxGeometry(DRIFT_ZONE_FX.stripWidth, DRIFT_ZONE_FX.stripHeight, DRIFT_ZONE_FX.stripWidth);
  const beaconGeo = new THREE.CylinderGeometry(
    DRIFT_ZONE_FX.beaconRadiusTop,
    DRIFT_ZONE_FX.beaconRadiusBottom,
    DRIFT_ZONE_FX.beaconHeight,
    DRIFT_ZONE_FX.poleSegments,
    1,
    true,
  );
  beaconGeo.translate(0, DRIFT_ZONE_FX.beaconHeight * 0.5, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: DRIFT_ZONE_FX.poleColor, roughness: 0.45, metalness: 0.65 });

  const buildGate = (x: number, y: number, z: number, yaw: number, roadHalfWidth: number): GatePairMeshes => {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = fz;
    const rz = -fx;
    const sideOffset = roadHalfWidth + DRIFT_ZONE_FX.curbOffsetPad;

    const stripMat = new THREE.MeshBasicMaterial({
      color: DRIFT_ZONE_FX.idleColor,
      transparent: true,
      opacity: 0.9,
    });
    const beaconMat = new THREE.MeshBasicMaterial({
      color: DRIFT_ZONE_FX.activeExitColor,
      transparent: true,
      opacity: DRIFT_ZONE_FX.beaconOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    for (const sign of [-1, 1] as const) {
      const unit = new THREE.Group();
      unit.position.set(x + rx * sideOffset * sign, y, z + rz * sideOffset * sign);
      unit.rotation.y = yaw;
      const pole = new THREE.Mesh(poleGeo, poleMat);
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.y = DRIFT_ZONE_FX.stripY;
      unit.add(pole, strip);
      unit.traverse((child) => child.layers.set(UNREFLECTED_LAYER));
      overlays.push(strip);
      group.add(unit);
    }

    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(x, y, z);
    beacon.layers.set(UNREFLECTED_LAYER);
    beacon.visible = false;
    overlays.push(beacon);
    group.add(beacon);

    return { stripMat, beacon };
  };

  const pairs = zones.map((zone) => ({
    a: buildGate(zone.gateA.x, zone.gateA.y, zone.gateA.z, zone.gateA.yaw, zone.roadHalfWidth),
    b: buildGate(zone.gateB.x, zone.gateB.y, zone.gateB.z, zone.gateB.yaw, zone.roadHalfWidth),
  }));

  return {
    group,
    overlays,
    update(activeIndex, exitSide, cooldowns, seconds) {
      const pulse = DRIFT_ZONE_FX.pulseMin + DRIFT_ZONE_FX.pulseSwing * (0.5 + 0.5 * Math.sin(seconds * DRIFT_ZONE_FX.pulseSpeed));
      for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i];
        if (!pair) continue;
        const isActive = activeIndex === i;
        const onCooldown = (cooldowns[i] ?? 0) > 0;
        const updateSide = (gate: GatePairMeshes, isExit: boolean): void => {
          gate.beacon.visible = isActive && isExit;
          if (isActive && isExit) {
            gate.stripMat.color.setHex(DRIFT_ZONE_FX.activeExitColor);
            gate.stripMat.opacity = 1;
          } else if (onCooldown || (activeIndex !== null && !isActive)) {
            gate.stripMat.color.setHex(DRIFT_ZONE_FX.cooldownColor);
            gate.stripMat.opacity = DRIFT_ZONE_FX.cooldownOpacity;
          } else {
            gate.stripMat.color.setHex(DRIFT_ZONE_FX.idleColor);
            gate.stripMat.opacity = pulse;
          }
        };
        updateSide(pair.a, exitSide === 'A');
        updateSide(pair.b, exitSide === 'B');
      }
    },
  };
}
