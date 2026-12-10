import * as THREE from 'three';
import type { SpeedTrapNode } from '../../sim/speed-traps.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const SPEED_TRAP_FX = {
  curbInset: 0.8,
  poleRadius: 0.11,
  poleBaseScale: 1.15,
  poleHeight: 3.1,
  poleSegments: 10,
  poleColor: 0x1e2533,
  headWidth: 0.44,
  headHeight: 0.56,
  headDepth: 0.36,
  headLiftRatio: 0.35,
  headColor: 0x0f172a,
  lensRadius: 0.15,
  lensSegments: 14,
  lensOffsetZ: 0.19,
  haloRadius: 0.32,
  armedColor: 0xf59e0b,
  cooldownColor: 0x334155,
  flashColor: 0xffffff,
  flashSeconds: 0.45,
  pulseSpeed: 3.6,
  pulseMin: 0.72,
  pulseSwing: 0.28,
  cooldownOpacity: 0.45,
  armedHaloOpacity: 0.22,
  flashHaloOpacity: 0.9,
} as const;

export interface SpeedTrapVisuals {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  flash(index: number): void;
  update(cooldowns: readonly number[], seconds: number, dt: number): void;
}

export function createSpeedTrapVisuals(traps: readonly SpeedTrapNode[]): SpeedTrapVisuals {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const poleGeo = new THREE.CylinderGeometry(
    SPEED_TRAP_FX.poleRadius,
    SPEED_TRAP_FX.poleRadius * SPEED_TRAP_FX.poleBaseScale,
    SPEED_TRAP_FX.poleHeight,
    SPEED_TRAP_FX.poleSegments,
  );
  poleGeo.translate(0, SPEED_TRAP_FX.poleHeight * 0.5, 0);
  const headGeo = new THREE.BoxGeometry(SPEED_TRAP_FX.headWidth, SPEED_TRAP_FX.headHeight, SPEED_TRAP_FX.headDepth);
  const lensGeo = new THREE.CircleGeometry(SPEED_TRAP_FX.lensRadius, SPEED_TRAP_FX.lensSegments);
  const haloGeo = new THREE.CircleGeometry(SPEED_TRAP_FX.haloRadius, SPEED_TRAP_FX.lensSegments);

  const poleMat = new THREE.MeshStandardMaterial({ color: SPEED_TRAP_FX.poleColor, roughness: 0.45, metalness: 0.65 });
  const headMat = new THREE.MeshStandardMaterial({ color: SPEED_TRAP_FX.headColor, roughness: 0.35, metalness: 0.5 });

  const lensMats: THREE.MeshBasicMaterial[] = [];
  const haloMats: THREE.MeshBasicMaterial[] = [];
  const flashTimers: number[] = [];

  for (const trap of traps) {
    const fx = Math.sin(trap.yaw);
    const fz = Math.cos(trap.yaw);
    const rx = fz;
    const rz = -fx;
    const sideOffset = trap.halfWidth - SPEED_TRAP_FX.curbInset;
    const headY = SPEED_TRAP_FX.poleHeight + SPEED_TRAP_FX.headHeight * SPEED_TRAP_FX.headLiftRatio;

    const unit = new THREE.Group();
    unit.position.set(trap.x + rx * sideOffset, trap.y, trap.z + rz * sideOffset);
    unit.rotation.y = trap.yaw;

    const pole = new THREE.Mesh(poleGeo, poleMat);
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, headY, 0);

    const lensMat = new THREE.MeshBasicMaterial({
      color: SPEED_TRAP_FX.armedColor,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: SPEED_TRAP_FX.armedColor,
      transparent: true,
      opacity: SPEED_TRAP_FX.armedHaloOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const lensFront = new THREE.Mesh(lensGeo, lensMat);
    lensFront.position.set(0, headY, SPEED_TRAP_FX.lensOffsetZ);
    const lensBack = new THREE.Mesh(lensGeo, lensMat);
    lensBack.position.set(0, headY, -SPEED_TRAP_FX.lensOffsetZ);
    lensBack.rotation.y = Math.PI;

    const haloFront = new THREE.Mesh(haloGeo, haloMat);
    haloFront.position.set(0, headY, SPEED_TRAP_FX.lensOffsetZ + 0.01);
    const haloBack = new THREE.Mesh(haloGeo, haloMat);
    haloBack.position.set(0, headY, -(SPEED_TRAP_FX.lensOffsetZ + 0.01));
    haloBack.rotation.y = Math.PI;

    unit.add(pole, head, lensFront, lensBack, haloFront, haloBack);
    unit.traverse((child) => {
      child.layers.set(UNREFLECTED_LAYER);
    });
    overlays.push(lensFront, lensBack, haloFront, haloBack);
    group.add(unit);
    lensMats.push(lensMat);
    haloMats.push(haloMat);
    flashTimers.push(0);
  }

  return {
    group,
    overlays,
    flash(index) {
      if (index >= 0 && index < flashTimers.length) flashTimers[index] = SPEED_TRAP_FX.flashSeconds;
    },
    update(cooldowns, seconds, dt) {
      const pulse = SPEED_TRAP_FX.pulseMin + SPEED_TRAP_FX.pulseSwing * (0.5 + 0.5 * Math.sin(seconds * SPEED_TRAP_FX.pulseSpeed));
      for (let i = 0; i < lensMats.length; i++) {
        const mat = lensMats[i];
        const halo = haloMats[i];
        if (!mat || !halo) continue;
        const f = Math.max(0, (flashTimers[i] ?? 0) - dt);
        flashTimers[i] = f;
        if (f > 0) {
          mat.color.setHex(SPEED_TRAP_FX.flashColor);
          mat.opacity = 1;
          halo.color.setHex(SPEED_TRAP_FX.flashColor);
          halo.opacity = (f / SPEED_TRAP_FX.flashSeconds) * SPEED_TRAP_FX.flashHaloOpacity;
        } else if ((cooldowns[i] ?? 0) > 0) {
          mat.color.setHex(SPEED_TRAP_FX.cooldownColor);
          mat.opacity = SPEED_TRAP_FX.cooldownOpacity;
          halo.opacity = 0;
        } else {
          mat.color.setHex(SPEED_TRAP_FX.armedColor);
          mat.opacity = pulse;
          halo.color.setHex(SPEED_TRAP_FX.armedColor);
          halo.opacity = SPEED_TRAP_FX.armedHaloOpacity * pulse;
        }
      }
    },
  };
}
