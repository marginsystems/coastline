import { recordCrashHit } from './crash-injury.ts';
import { M } from './dmath.ts';
import { clamp } from './math.ts';
import type { PlayerState, RagdollState } from './player.ts';
import { overPanel } from './vehicle-surfaces.ts';
import { circleOutOfBox, pushOutOfOrientedBox, type Push } from './world/push-geometry.ts';
import type { World } from './world.ts';

const FALL = {
  radius: 0.39, flightRadius: 0.57, height: 0.79, clearance: 0.032,
  spacing: 0.135, restitution: 0.29, impactSpin: 0.72, sideDrag: 0.17,
  groundReach: 0.105, rail: 0.24, movingLimit: 55, impactLift: 0.085, maxLift: 2.6,
  sourceLimit: 0.5, sourceMargin: 0.64, noseRise: 0.23,
} as const;

function deflect(p: PlayerState, rd: RagdollState, hit: Push, vx = 0, vz = 0) {
  p.x += hit.x;
  p.z += hit.z;
  const dx = p.vx - vx, dz = p.vz - vz;
  const speed = -(dx * hit.nx + dz * hit.nz);
  if (speed <= 0) return;
  if (p.alive) recordCrashHit(rd, 'collision', speed);
  const impulse = speed * (1 + FALL.restitution - FALL.sideDrag);
  p.vx += hit.nx * impulse - dx * FALL.sideDrag;
  p.vz += hit.nz * impulse - dz * FALL.sideDrag;
  p.vy = Math.max(p.vy, Math.min(FALL.maxLift, speed * FALL.impactLift));
  rd.spin *= FALL.impactSpin;
}

export function sweepFall(p: PlayerState, rd: RagdollState, world: World, vx: number, vz: number, dt: number) {
  const radius = rd.ejected ? FALL.flightRadius : FALL.radius;
  const distance = M.hypot(vx, vz) + Math.abs(p.vy);
  const steps = Math.max(1, Math.ceil(distance * dt / FALL.spacing));
  const step = dt / steps;
  if (rd.source !== undefined && (rd.elapsed > FALL.sourceLimit ||
    !world.vehicleSurfaces.some(b => b.id === rd.source && overPanel(b, p.x, p.z, FALL.sourceMargin)))) rd.source = undefined;
  let floor = world.groundAt(p.x, p.z);
  for (let i = 0; i < steps; i++) {
    const priorX = p.vx, priorZ = p.vz;
    const oldY = p.y;
    p.x += vx * step;
    p.z += vz * step;
    p.y += p.vy * step;
    const top = Math.max(oldY, p.y) + FALL.clearance;
    const belly = top + (rd.ejected ? FALL.noseRise * Math.max(0, 1 - rd.elapsed / FALL.sourceLimit) : 0);
    const ahead = (steps - i - 1) * step;
    for (const b of world.vehicleSurfaces) {
      if (b.id === rd.source || p.y + FALL.height < b.minY || belly >= b.maxY) continue;
      const x = p.x + clamp(b.vx, -FALL.movingLimit, FALL.movingLimit) * ahead;
      const z = p.z + clamp(b.vz, -FALL.movingLimit, FALL.movingLimit) * ahead;
      if (!overPanel(b, x, z, radius)) continue;
      const hit = pushOutOfOrientedBox(x, z, radius, { x: b.x, z: b.z, yaw: b.yaw, halfWidth: b.width, halfLength: b.length });
      if (hit) deflect(p, rd, hit, b.vx, b.vz);
    }
    const block = world.pushCircleOut(p.x, p.z, radius, Math.max(top, world.groundAt(p.x, p.z) + FALL.rail), FALL.height);
    if (block) deflect(p, rd, block);
    floor = world.groundAt(p.x, p.z);
    for (const box of world.fallCover) {
      if (box.minY > p.y + FALL.height) continue;
      if (box.maxY <= top) {
        if (circleOutOfBox(box, p.x, p.z, FALL.groundReach)) floor = Math.max(floor, box.maxY);
      } else {
        const hit = circleOutOfBox(box, p.x, p.z, radius);
        if (hit) deflect(p, rd, hit);
      }
    }
    for (const b of world.vehicleSurfaces) {
      if (b.id !== rd.source && b.maxY <= top && overPanel(b, p.x, p.z, FALL.groundReach)) floor = Math.max(floor, b.maxY);
    }
    const terrain = world.phys?.ray({ x: p.x, y: top, z: p.z }, { x: 0, y: -1, z: 0 }, Math.abs(oldY - p.y) + FALL.groundReach, true);
    if (terrain && terrain.ny > 0) floor = Math.max(floor, top - terrain.t);
    if (p.y <= floor && p.vy <= 0) break;
    if (p.vx !== priorX || p.vz !== priorZ) {
      vx = p.vx;
      vz = p.vz;
    }
  }
  return floor;
}
