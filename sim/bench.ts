import { M } from './dmath.ts';
import { guidedRoute, span, walkable, type StepPoint } from './door-route.ts';
import { BTN, type InputFrame } from './input.ts';
import { clamp, smoothstep, wrapAngle } from './math.ts';
import { MOVE, type PlayerState } from './player.ts';
import type { Vehicle } from './vehicles.ts';
import type { World } from './world.ts';

export const BENCH = {
  range: 3.6, front: 0.735, flank: 1.37, rear: 0.82, arrive: 0.004,
  speed: 1.72, acceleration: 6.5, pivot: 4.3, steer: 6.1, aligned: 0.008,
  depth: 0.095, shift: 0.13, contact: 0.86,
  settle: 0.18, sit: 0.86, stand: 0.72, seatedHeight: 1.31,
  movement: BTN.FWD | BTN.BACK | BTN.LEFT | BTN.RIGHT,
  cancel: BTN.JUMP_P | BTN.INTERACT_P | BTN.CROUCH_P | BTN.FIRE_P,
} as const;

type Seat = World['malibu']['scenery']['sidewalk']['street']['benches'][number];

export type BenchMode = {
  readonly kind: 'bench';
  readonly index: number;
  readonly path: StepPoint[];
  phase: 'approach' | 'turn' | 'sit' | 'rest' | 'rise';
  progress: number;
  pause: number;
  held: number;
  look: number;
  grade: number;
};

export function seatWeight(progress: number) {
  return smoothstep(BENCH.shift, BENCH.contact, progress);
}

function point(seat: Seat, side: number, front: number) {
  const c = M.cos(seat.yaw), s = M.sin(seat.yaw);
  return { x: seat.x + c * side + s * front, z: seat.z - s * side + c * front };
}

function route(p: PlayerState, seat: Seat, world: World, cars: readonly Vehicle[]) {
  const end = point(seat, 0, BENCH.front);
  const clear = (a: StepPoint, b: StepPoint) => walkable(world, cars, a, b);
  if (!clear(end, end)) return null;
  if (clear(p, end)) return [end];
  const nodes = [end];
  for (const side of [-BENCH.flank, BENCH.flank]) {
    for (const z of [-BENCH.rear, BENCH.front]) {
      const corner = point(seat, side, z);
      if (clear(corner, corner)) nodes.push(corner);
    }
  }
  return guidedRoute(p, end, nodes, clear);
}

export function guidedAction(p: PlayerState, vehicle: Vehicle | null, world: World, cars: readonly Vehicle[], actors: ReadonlyMap<number, { player: PlayerState }>) {
  const fallback = vehicle && !p.platform ? { kind: 'vehicle' as const, vehicle } : null;
  if (!p.grounded || p.swimming || p.mantle || p.ragdoll || p.sliding || p.mode.kind !== 'on-foot') return fallback;
  let nearest = Math.min(BENCH.range, vehicle ? span(p, vehicle.car) : Infinity);
  let found: { kind: 'bench'; index: number; path: StepPoint[] } | null = null;
  for (const [index, seat] of world.malibu.scenery.sidewalk.street.benches.entries()) {
    if (Math.abs(seat.x - p.x) > nearest || Math.abs(seat.z - p.z) > nearest || Math.abs(seat.y - p.y) > MOVE.stepHeight) continue;
    const distance = span(p, seat);
    if (distance >= nearest || (world.malibu.looseMotions.has(seat.prop) || world.malibu.released.has(seat.prop))) continue;
    let reserved = false;
    for (const { player } of actors.values()) {
      if (player !== p && player.mode.kind === 'bench' && player.mode.index === index) reserved = true;
    }
    if (reserved) continue;
    const path = route(p, seat, world, cars);
    if (!path) continue;
    found = { kind: 'bench', index, path };
    nearest = distance;
  }
  return found ?? fallback;
}

export function approachBench(p: PlayerState, action: { index: number; path: StepPoint[] }, buttons: number) {
  p.mode = {
    kind: 'bench', index: action.index, path: action.path, phase: 'approach', progress: 0,
    held: buttons & BENCH.movement, look: p.yaw, grade: 0, pause: 0,
  };
  p.gesture = null;
  p.platform = undefined;
  p.sprinting = p.sliding = p.crouched = false;
  p.height = MOVE.standHeight;
  p.jumpBuf = 0;
}

export function stepBench(p: PlayerState, frame: InputFrame, world: World, cars: readonly Vehicle[], dt: number) {
  const m = p.mode;
  if (m.kind !== 'bench') return false;
  const seat = world.malibu.scenery.sidewalk.street.benches[m.index];
  const finish = () => {
    p.mode = { kind: 'on-foot' };
    p.height = MOVE.standHeight;
    p.yaw = wrapAngle(frame.yaw);
    p.vx = p.vz = 0;
    p.wishing = false;
    return true;
  };
  if (!seat || !p.alive || (world.malibu.looseMotions.has(seat.prop) || world.malibu.released.has(seat.prop))) return finish();
  m.look = frame.yaw;
  p.pitch = frame.pitch;
  m.held &= frame.b;
  if (frame.b & (BENCH.cancel | (BENCH.movement & ~m.held))) {
    if (m.progress <= 0) return finish();
    m.phase = 'rise';
  }
  const face = (yaw: number, speed: number) => {
    const delta = wrapAngle(yaw - p.yaw);
    p.yaw = wrapAngle(p.yaw + clamp(delta, -speed * dt, speed * dt));
    return Math.abs(delta) < BENCH.aligned;
  };
  const next = m.path[0];
  if (m.phase === 'approach' && next) {
    const d = span(p, next), remain = m.path.length === 1 ? d : Infinity;
    const speed = Math.min(BENCH.speed, M.hypot(p.vx, p.vz) + BENCH.acceleration * dt, Math.sqrt(2 * BENCH.acceleration * remain));
    const share = d <= BENCH.arrive ? 1 : Math.min(1, speed * dt / d);
    const dx = (next.x - p.x) * share, dz = (next.z - p.z) * share;
    const to = { x: p.x + dx, z: p.z + dz };
    if (!walkable(world, cars, p, to)) return finish();
    if (d > BENCH.arrive) face(M.atan2(dx, dz), BENCH.steer);
    p.vx = dx / dt;
    p.vz = dz / dt;
    p.x = to.x;
    p.z = to.z;
    p.y = world.groundAt(to.x, to.z);
    p.wishing = true;
    if (share >= 1) m.path.shift();
    if (m.path.length) return true;
    m.phase = 'turn';
    m.grade = seat.y - p.y;
  }
  p.vx = p.vz = 0;
  p.wishing = false;
  if (m.phase === 'turn' && face(seat.yaw, BENCH.pivot)) {
    p.yaw = wrapAngle(seat.yaw);
    m.pause += dt;
    if (m.pause >= BENCH.settle) m.phase = 'sit';
  }
  if (m.phase === 'sit') {
    m.progress = Math.min(1, m.progress + dt / BENCH.sit);
    if (m.progress === 1) m.phase = 'rest';
  } else if (m.phase === 'rise') {
    m.progress = Math.max(0, m.progress - dt / BENCH.stand);
    if (!m.progress) return finish();
  }
  p.height = MOVE.standHeight + (BENCH.seatedHeight - MOVE.standHeight) * m.progress;
  return true;
}
