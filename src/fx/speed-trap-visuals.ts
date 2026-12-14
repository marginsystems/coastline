import * as THREE from 'three';
import { freezeStaticTransforms } from '../three-kit/freeze-static.ts';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { World } from '../../sim/world/world.ts';
import { loosePoseMatrix } from '../world/open-world/loose-prop-pose.ts';
import { radialGlowTexture } from '../world/textures.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const SPEED_TRAP_FX = {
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
  lensRadius: 0.108,
  lensSegments: 14,
  lensOffsetZ: 0.22,
  haloRadius: 0.46,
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

export function createSpeedTrapVisuals(world: World): SpeedTrapVisuals {
  const group = new THREE.Group();
  const traps = world.scenery.sidewalk.cameras;
  const units: THREE.Group[] = [];
  const overlays: THREE.Object3D[] = [];
  const poleGeo = new THREE.CylinderGeometry(
    SPEED_TRAP_FX.poleRadius,
    SPEED_TRAP_FX.poleRadius * SPEED_TRAP_FX.poleBaseScale,
    SPEED_TRAP_FX.poleHeight,
    SPEED_TRAP_FX.poleSegments,
  );
  poleGeo.translate(0, SPEED_TRAP_FX.poleHeight * 0.5, 0);
  const headGeo = new RoundedBoxGeometry(SPEED_TRAP_FX.headWidth, SPEED_TRAP_FX.headHeight, SPEED_TRAP_FX.headDepth, 2, 0.04);
  const lensGeo = new THREE.CircleGeometry(SPEED_TRAP_FX.lensRadius, SPEED_TRAP_FX.lensSegments);
  const haloGeo = new THREE.PlaneGeometry(SPEED_TRAP_FX.haloRadius * 2, SPEED_TRAP_FX.haloRadius * 2);
  const glow = radialGlowTexture();
  const collar = new THREE.CylinderGeometry(0.116, 0.16, 0.22, 12).translate(0, 0.11, 0);
  const rim = new THREE.CylinderGeometry(0.133, 0.142, 0.064, 24).rotateX(Math.PI / 2);
  const trim = new THREE.MeshStandardMaterial({ color: 0x626973, metalness: 0.48, roughness: 0.45 });

  const poleMat = new THREE.MeshStandardMaterial({ color: SPEED_TRAP_FX.poleColor, roughness: 0.45, metalness: 0.65 });
  const headMat = new THREE.MeshStandardMaterial({ color: SPEED_TRAP_FX.headColor, roughness: 0.35, metalness: 0.5 });

  const lensMats: THREE.MeshBasicMaterial[] = [];
  const haloMats: THREE.MeshBasicMaterial[] = [];
  const flashTimers: number[] = [];

  for (const trap of traps) {
    const headY = SPEED_TRAP_FX.poleHeight + SPEED_TRAP_FX.headHeight * SPEED_TRAP_FX.headLiftRatio;

    const unit = new THREE.Group();
    unit.matrixAutoUpdate = false;
    loosePoseMatrix(trap, world.looseMotions.get(trap), unit.matrix);
    units.push(unit);

    const pole = new THREE.Mesh(poleGeo, poleMat);
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.set(0, headY, 0);

    const lensMat = new THREE.MeshBasicMaterial({
      color: SPEED_TRAP_FX.armedColor,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      map: glow,
      color: SPEED_TRAP_FX.armedColor,
      transparent: true,
      opacity: SPEED_TRAP_FX.armedHaloOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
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

    unit.add(new THREE.Mesh(collar, trim));
    for (const side of [-1, 1]) {
      const bezel = new THREE.Mesh(rim, trim);
      bezel.position.set(0, headY, side * 0.187);
      unit.add(bezel);
    }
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

  freezeStaticTransforms(group);

  return {
    group,
    overlays,
    flash(index) {
      if (index >= 0 && index < flashTimers.length) flashTimers[index] = SPEED_TRAP_FX.flashSeconds;
    },
    update(cooldowns, seconds, dt) {
      const pulse = SPEED_TRAP_FX.pulseMin + SPEED_TRAP_FX.pulseSwing * (0.5 + 0.5 * Math.sin(seconds * SPEED_TRAP_FX.pulseSpeed));
      for (let i = 0; i < lensMats.length; i++) {
        const owner = traps[i], unit = units[i];
        const motion = owner && world.looseMotions.get(owner);
        if (owner && unit && motion) {
          loosePoseMatrix(owner, motion, unit.matrix);
          unit.updateMatrixWorld(true);
        }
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
