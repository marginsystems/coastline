import * as THREE from 'three';
import type { SprintGate } from '../../sim/sprint.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const SPRINT_GATE_FX = {
  halfSpan: 6.2,
  pylonRadiusTop: 0.22,
  pylonRadiusBottom: 0.34,
  pylonHeight: 7.5,
  archThickness: 0.32,
  beamHeight: 54,
  beamRadiusTop: 0.24,
  beamRadiusBottom: 0.72,
  ringInner: 5.4,
  ringOuter: 6.6,
  ringLift: 0.14,
  radialSegments: 12,
  ringSegments: 32,
  pulseSpeed: 4.2,
  activeOpacity: 0.36,
  activeOpacitySwing: 0.12,
  nextOpacity: 0.16,
  beamOpacitySwing: 0.08,
  activeColor: 0x38bdf8,
  finishColor: 0xfbbf24,
  nextColor: 0x7dd3fc,
} as const;

export interface SprintGateVisuals {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  update(current: SprintGate | null, next: SprintGate | null, isFinal: boolean, seconds: number): void;
}

export function createSprintGateVisuals(): SprintGateVisuals {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];

  const activeGroup = new THREE.Group();
  const pylonGeo = new THREE.CylinderGeometry(
    SPRINT_GATE_FX.pylonRadiusTop,
    SPRINT_GATE_FX.pylonRadiusBottom,
    SPRINT_GATE_FX.pylonHeight,
    SPRINT_GATE_FX.radialSegments,
    1,
    true,
  );
  pylonGeo.translate(0, SPRINT_GATE_FX.pylonHeight * 0.5, 0);
  const archGeo = new THREE.BoxGeometry(SPRINT_GATE_FX.halfSpan * 2, SPRINT_GATE_FX.archThickness, SPRINT_GATE_FX.archThickness);
  const ringGeo = new THREE.RingGeometry(SPRINT_GATE_FX.ringInner, SPRINT_GATE_FX.ringOuter, SPRINT_GATE_FX.ringSegments).rotateX(-Math.PI / 2);
  const beamGeo = new THREE.CylinderGeometry(
    SPRINT_GATE_FX.beamRadiusTop,
    SPRINT_GATE_FX.beamRadiusBottom,
    SPRINT_GATE_FX.beamHeight,
    SPRINT_GATE_FX.radialSegments,
    1,
    true,
  );
  beamGeo.translate(0, SPRINT_GATE_FX.beamHeight * 0.5, 0);

  const activeMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GATE_FX.activeColor,
    transparent: true,
    opacity: SPRINT_GATE_FX.activeOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GATE_FX.activeColor,
    transparent: true,
    opacity: SPRINT_GATE_FX.nextOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });

  const leftPylon = new THREE.Mesh(pylonGeo, activeMat);
  leftPylon.position.x = -SPRINT_GATE_FX.halfSpan;
  const rightPylon = new THREE.Mesh(pylonGeo, activeMat);
  rightPylon.position.x = SPRINT_GATE_FX.halfSpan;
  const topArch = new THREE.Mesh(archGeo, activeMat);
  topArch.position.y = SPRINT_GATE_FX.pylonHeight;
  const groundRing = new THREE.Mesh(ringGeo, activeMat);
  groundRing.position.y = SPRINT_GATE_FX.ringLift;
  const centerBeam = new THREE.Mesh(beamGeo, beamMat);

  activeGroup.add(leftPylon, rightPylon, topArch, groundRing, centerBeam);
  activeGroup.traverse((o) => o.layers.set(UNREFLECTED_LAYER));
  activeGroup.visible = false;
  group.add(activeGroup);
  overlays.push(activeGroup);

  const nextMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GATE_FX.nextColor,
    transparent: true,
    opacity: SPRINT_GATE_FX.nextOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const nextBeacon = new THREE.Mesh(beamGeo, nextMat);
  nextBeacon.layers.set(UNREFLECTED_LAYER);
  nextBeacon.visible = false;
  group.add(nextBeacon);
  overlays.push(nextBeacon);

  return {
    group,
    overlays,
    update(current, next, isFinal, seconds) {
      if (!current) {
        activeGroup.visible = false;
        nextBeacon.visible = false;
        return;
      }
      activeGroup.visible = true;
      activeGroup.position.set(current.x, current.y, current.z);
      activeGroup.rotation.set(0, current.yaw, 0);
      const col = isFinal ? SPRINT_GATE_FX.finishColor : SPRINT_GATE_FX.activeColor;
      activeMat.color.setHex(col);
      beamMat.color.setHex(col);
      const pulse = 0.5 + 0.5 * Math.sin(seconds * SPRINT_GATE_FX.pulseSpeed);
      activeMat.opacity = SPRINT_GATE_FX.activeOpacity + pulse * SPRINT_GATE_FX.activeOpacitySwing;
      beamMat.opacity = SPRINT_GATE_FX.nextOpacity + pulse * SPRINT_GATE_FX.beamOpacitySwing;

      if (next) {
        nextBeacon.visible = true;
        nextBeacon.position.set(next.x, next.y, next.z);
      } else {
        nextBeacon.visible = false;
      }
    },
  };
}
