import * as THREE from 'three';
import { EJECT } from '../../sim/ejection.ts';
import { damp, lerp, smoothstep } from '../../sim/math.ts';
import type { PlayerState, RagdollState } from '../../sim/player.ts';
import type { World } from '../../sim/world.ts';
import { motionSpring } from '../motion-spring.ts';

const SHOT = {
  startAngle: 1.06, passAngle: 1.82, restAngle: 2.32, pass: 0.57, drift: 1.52,
  startRange: 3.45, close: 2.99, restRange: 4.1, widen: 0.43,
  startHeight: 0.86, skim: 0.26, rise: 1.24, bank: 0.061,
  breakFov: 44, flightFov: 40, restFov: 47, clearance: 0.18,
  centre: 0.32, lead: 0.32, settle: 0.24, levelHz: 5.7, damping: 0.9, easeOut: 8,
  recoilHz: 9.6, recoilDamping: 0.94, maxKick: 26,
  anticipate: 0.065, steps: 7, near: 0.06, recoveryLead: 0.14, widenLimit: 11, lift: 0.21, fade: 0.32,
} as const;

export function createCrashShot() {
  const look = new THREE.Vector3(), boom = new THREE.Vector3(), view = new THREE.Vector3();
  const level = motionSpring(), probe = new THREE.Vector3(), line = new THREE.Vector3();
  const offsetX = motionSpring(), offsetZ = motionSpring();
  let vx = 0, vz = 0;
  let previous: RagdollState | null = null;
  let side = 1, range = 0, clearance = 1;

  return (player: PlayerState, world: World, eye: THREE.Vector3, target: THREE.Vector3, dt: number) => {
    const fall = player.ragdoll;
    if (!fall?.ejected) {
      previous = null;
      return null;
    }
    const age = fall.elapsed, weight = smoothstep(0, EJECT.restore, fall.timer);
    if (weight === 0) return null;
    const pass = smoothstep(0, SHOT.pass, age), drift = smoothstep(SHOT.widen, SHOT.drift, age);
    const angle = lerp(SHOT.startAngle, SHOT.passAngle, pass) + (SHOT.restAngle - SHOT.passAngle) * drift;
    const radius = lerp(SHOT.startRange, SHOT.close, pass) + (SHOT.restRange - SHOT.close) * drift;
    const height = lerp(SHOT.startHeight, SHOT.skim, pass) + (SHOT.rise - SHOT.skim) * drift;
    const ahead = SHOT.lead * (1 - drift);
    const y = player.y + lerp(SHOT.centre, SHOT.settle, drift) + SHOT.lift * (1 - smoothstep(0, SHOT.fade, age));
    if (previous !== fall) {
      level.reset(y);
      offsetX.reset();
      offsetZ.reset();
    } else {
      offsetX.kick(THREE.MathUtils.clamp(vx - player.vx, -SHOT.maxKick, SHOT.maxKick));
      offsetZ.kick(THREE.MathUtils.clamp(vz - player.vz, -SHOT.maxKick, SHOT.maxKick));
    }
    vx = player.vx;
    vz = player.vz;
    look.set(player.x + ahead * Math.sin(player.yaw) + offsetX.step(0, SHOT.recoilHz, SHOT.recoilDamping, dt),
      level.step(y, SHOT.levelHz, SHOT.damping, dt),
      player.z + ahead * Math.cos(player.yaw) + offsetZ.step(0, SHOT.recoilHz, SHOT.recoilDamping, dt));
    const cast = (from: THREE.Vector3, dir: THREE.Vector3, distance: number) => {
      const max = distance + SHOT.clearance;
      const hit = world.phys ? world.phys.ray(from, dir, max, true)?.t ?? max : world.shotRayDist(from, dir, max);
      return Math.max(0, hit - SHOT.clearance);
    };
    const reach = (sign: number) => {
      const bearing = player.yaw + sign * angle;
      boom.set(Math.sin(bearing) * radius, height, Math.cos(bearing) * radius);
      const desired = boom.length();
      boom.normalize();
      let distance = cast(look, boom, desired);
      if (Math.hypot(player.vx, player.vz) > 1) {
        for (let i = 1; i <= SHOT.steps; i++) {
          const t = i / SHOT.steps;
          const time = t * SHOT.anticipate;
          probe.set(player.vx, player.vy, player.vz).multiplyScalar(time).add(look);
          const clear = cast(probe, boom, desired);
          distance = Math.min(distance, lerp(clear, desired, t));
        }
      }
      return distance;
    };
    if (previous !== fall) {
      side = reach(1) >= reach(-1) ? 1 : -1;
      range = Infinity;
      clearance = 1;
      previous = fall;
    }
    const space = reach(side);
    range = Math.max(SHOT.near, space < range ? space : damp(range, space, SHOT.easeOut, dt));
    view.copy(target).sub(eye).setLength(range).add(eye);
    boom.multiplyScalar(range).add(look);
    if (fall.timer < EJECT.restore + SHOT.recoveryLead) {
      let fraction = 1;
      for (let i = 0; i < SHOT.steps; i++) {
        const t = i / SHOT.steps;
        const share = smoothstep(0, EJECT.restore, fall.timer - t * SHOT.recoveryLead);
        probe.lerpVectors(view, look, share);
        line.lerpVectors(eye, boom, share).sub(probe);
        const length = line.length();
        if (length < SHOT.near) continue;
        const allowed = cast(probe, line.normalize(), length);
        fraction = Math.min(fraction, lerp(Math.max(SHOT.near, allowed) / length, 1, t));
      }
      clearance = Math.min(fraction, damp(clearance, fraction, SHOT.easeOut, dt));
    }
    target.lerpVectors(view, look, weight);
    eye.lerp(boom, weight).lerp(target, 1 - clearance);
    const compensate = Math.min(SHOT.widenLimit, Math.max(0, Math.hypot(radius, height) / range - 1) * SHOT.flightFov);
    const fov = lerp(SHOT.breakFov, SHOT.flightFov, pass) + (SHOT.restFov - SHOT.flightFov) * drift + compensate;
    return { fov, weight, bank: -side * SHOT.bank * (1 - pass) * weight };
  };
}
