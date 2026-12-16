import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import {
  activateInteriorProp,
  INTERIOR_PROP_MAX_REVISION,
  interiorPropCellCoord,
  interiorPropCellKey,
  markInteriorPropRevision,
  moveInteriorPropCell,
  type InteriorPropRegistry,
  type InteriorPropState,
} from './interior-props.ts';

export interface InteriorPropSyncPayload {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly broken: boolean;
  readonly exploded: boolean;
  readonly revision: number;
}

const COLLIDE_SPEC = {
  restitution: 0.42,
  overlapShare: 0.78,
  fragileImpactSpeed: 3.4,
  restSpeedThreshold: 0.06,
  restPosEpsilon: 0.01,
} as const;

export function interiorPropResting(st: Pick<InteriorPropState, 'vx' | 'vy' | 'vz' | 'exploded'>): boolean {
  if (st.exploded) return true;
  return (
    Math.abs(st.vx) < COLLIDE_SPEC.restSpeedThreshold
    && Math.abs(st.vy) < COLLIDE_SPEC.restSpeedThreshold
    && Math.abs(st.vz) < COLLIDE_SPEC.restSpeedThreshold
  );
}

export function resolveInteriorPropCollisions(registry: InteriorPropRegistry): boolean {
  if (registry.activeIds.size === 0) return false;
  const activeSnapshot = Array.from(registry.activeIds);
  const moved: { readonly id: number; readonly st: InteriorPropState }[] = [];
  const movedSeen = new Set<number>();
  const trackMoved = (id: number, st: InteriorPropState): void => {
    if (movedSeen.has(id)) return;
    movedSeen.add(id);
    moved.push({ id, st });
  };

  for (const aId of activeSnapshot) {
    const defA = registry.defs[aId];
    const stA = registry.states[aId];
    if (!defA || !stA || stA.exploded || (stA.broken && defA.behavior === 'fragile')) continue;
    const cx = interiorPropCellCoord(stA.x);
    const cz = interiorPropCellCoord(stA.z);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = registry.cells.get(interiorPropCellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (const bId of bucket) {
          if (bId === aId) continue;
          const defB = registry.defs[bId];
          const stB = registry.states[bId];
          if (!defB || !stB || stB.exploded || (stB.broken && defB.behavior === 'fragile')) continue;
          if (stB.active && bId < aId) continue;
          if (stA.y + defA.halfY * 2 <= stB.y + 0.04 || stB.y + defB.halfY * 2 <= stA.y + 0.04) continue;

          const ox = stB.x - stA.x;
          const oz = stB.z - stA.z;
          const reach = defA.radius + defB.radius;
          const distSq = ox * ox + oz * oz;
          if (distSq >= reach * reach) continue;

          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-4 ? ox / dist : M.cos((aId + bId) * 1.9);
          const nz = dist > 1e-4 ? oz / dist : M.sin((aId + bId) * 1.9);
          const overlap = reach - dist;
          const invA = 1 / Math.max(0.4, defA.mass);
          const invB = 1 / Math.max(0.4, defB.mass);
          const invSum = invA + invB;
          const sep = overlap * COLLIDE_SPEC.overlapShare;
          stA.x -= nx * sep * (invA / invSum);
          stA.z -= nz * sep * (invA / invSum);
          stB.x += nx * sep * (invB / invSum);
          stB.z += nz * sep * (invB / invSum);

          const relVn = (stB.vx - stA.vx) * nx + (stB.vz - stA.vz) * nz;
          const wasActiveB = stB.active;
          const wasBrokenA = stA.broken;
          const wasBrokenB = stB.broken;
          if (relVn < 0) {
            const impactSpeed = -relVn;
            const j = (-(1 + COLLIDE_SPEC.restitution) * relVn) / invSum;
            stA.vx -= nx * j * invA;
            stA.vz -= nz * j * invA;
            stB.vx += nx * j * invB;
            stB.vz += nz * j * invB;
            stB.vy = Math.max(stB.vy, clamp(impactSpeed * 0.16, 0, 1.8));
            stA.vYaw += (aId % 2 === 0 ? 1 : -1) * clamp(impactSpeed * 0.6, 0.5, 4.5);
            stB.vYaw += (bId % 2 === 0 ? -1 : 1) * clamp(impactSpeed * 0.75, 0.6, 5.2);
            stB.vPitch += nz * impactSpeed * 0.28;
            stB.vRoll -= nx * impactSpeed * 0.28;
            if (impactSpeed >= COLLIDE_SPEC.fragileImpactSpeed) {
              if (defA.behavior === 'fragile' && !stA.broken) {
                stA.integrity = 0;
                stA.broken = true;
              }
              if (defB.behavior === 'fragile' && !stB.broken) {
                stB.integrity = 0;
                stB.broken = true;
              }
            }
          }

          if (overlap > 0.01 || relVn < -0.1) {
            activateInteriorProp(registry, bId, stB);
            if (!stA.replicated) {
              if (!wasActiveB || stB.replicated || (stB.broken && !wasBrokenB)) markInteriorPropRevision(registry, bId, stB);
              if (stA.broken && !wasBrokenA) markInteriorPropRevision(registry, aId, stA);
            }
          }
          trackMoved(aId, stA);
          trackMoved(bId, stB);
        }
      }
    }
  }

  for (const item of moved) moveInteriorPropCell(registry, item.id, item.st);
  return moved.length > 0;
}

export function applyInteriorPropSync(
  registry: InteriorPropRegistry,
  propId: number,
  incoming: InteriorPropSyncPayload,
  snap = false,
): boolean {
  const def = registry.defs[propId];
  const st = registry.states[propId];
  if (!def || !st) return false;
  if (incoming.exploded && def.behavior !== 'explosive') return false;
  if (st.exploded) return false;
  if (!Number.isSafeInteger(incoming.revision) || incoming.revision < 1 || incoming.revision >= INTERIOR_PROP_MAX_REVISION) return false;
  if (incoming.revision < st.revision) return false;

  const resting = snap || interiorPropResting(incoming);
  if (incoming.revision === st.revision) {
    const promotesDamage = (incoming.exploded && !st.exploded) || (incoming.broken && !st.broken);
    const settlesRemote =
      resting
      && st.replicated
      && (st.active || M.hypot(incoming.x - st.x, incoming.z - st.z) > COLLIDE_SPEC.restPosEpsilon);
    if (!promotesDamage && !settlesRemote) return false;
  }

  st.x = incoming.x;
  st.y = clamp(incoming.y, def.floorY, def.floorY + 3.5);
  st.z = incoming.z;
  st.yaw = incoming.yaw;
  st.broken = st.broken || incoming.broken || incoming.exploded;
  st.exploded = incoming.exploded;
  st.revision = incoming.revision;
  st.replicated = true;
  st.fuse = 0;
  if (st.exploded) {
    st.integrity = 0;
  } else if (st.broken) {
    st.integrity = 0;
    st.pitch = 0.45 * (propId % 2 === 0 ? 1 : -1);
    st.roll = 0.35;
  }

  if (resting) {
    st.vx = 0;
    st.vy = 0;
    st.vz = 0;
    st.vYaw = 0;
    st.vPitch = 0;
    st.vRoll = 0;
    st.active = false;
    registry.activeIds.delete(propId);
  } else {
    st.vx = incoming.vx;
    st.vy = incoming.vy;
    st.vz = incoming.vz;
    activateInteriorProp(registry, propId, st);
  }

  moveInteriorPropCell(registry, propId, st);
  registry.touchedIds.add(propId);
  registry.version++;
  registry.revisionVersion++;
  return true;
}

export function nudgeInteriorPropsByVehicle(
  registry: InteriorPropRegistry,
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  vehicleRadius: number,
  vehicleHeight: number,
  attackerId: number | null,
): boolean {
  if (registry.defs.length === 0) return false;
  const speed = M.hypot(vx, vz);
  if (speed < 0.4) return false;
  const cx = interiorPropCellCoord(x);
  const cz = interiorPropCellCoord(z);
  const toMove: { readonly id: number; readonly st: InteriorPropState }[] = [];

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = registry.cells.get(interiorPropCellKey(cx + dx, cz + dz));
      if (!bucket) continue;
      for (const id of bucket) {
        const def = registry.defs[id];
        const st = registry.states[id];
        if (!def || !st || st.exploded) continue;
        if (st.broken && def.behavior === 'fragile') continue;
        if (st.y + def.halfY * 2 <= y + 0.05 || st.y >= y + vehicleHeight) continue;
        const ox = st.x - x;
        const oz = st.z - z;
        const reach = vehicleRadius + def.radius;
        const distSq = ox * ox + oz * oz;
        if (distSq >= reach * reach) continue;
        const dist = Math.sqrt(distSq);
        const nx = dist > 1e-4 ? ox / dist : M.cos(id * 1.7);
        const nz = dist > 1e-4 ? oz / dist : M.sin(id * 1.7);
        const toward = vx * nx + vz * nz;
        if (toward <= 0.1) continue;
        const overlap = reach - dist;
        st.x += nx * overlap * 0.85;
        st.z += nz * overlap * 0.85;
        const kick = clamp(
          (toward * 1.45 + overlap * Math.min(3.5, speed * 1.2)) / Math.max(0.6, def.mass),
          Math.min(1.8, toward * 0.9),
          13.5,
        );
        st.vx = nx * kick + vx * 0.55;
        st.vz = nz * kick + vz * 0.55;
        st.vy = Math.max(st.vy, clamp(speed * 0.28, 0.08, 4.2));
        st.vYaw += (id % 2 === 0 ? 1 : -1) * clamp(kick * 1.1, 0.6, 9.0);
        st.vPitch += nz * kick * 0.42;
        st.vRoll -= nx * kick * 0.42;
        const wasActive = st.active;
        const wasBroken = st.broken;
        if (def.behavior === 'fragile' && speed >= 2.8) {
          st.integrity = 0;
          st.broken = true;
        } else if (def.behavior === 'explosive' && attackerId !== null && speed >= 4.2) {
          st.integrity = Math.max(0, st.integrity - speed * 6.5);
          st.attackerId = attackerId;
          if (st.integrity <= 0 || speed >= 6.5) {
            st.fuse = st.fuse > 0 ? Math.min(st.fuse, 0.14) : 0.14;
          }
        }
        activateInteriorProp(registry, id, st);
        if (!wasActive || st.replicated || (st.broken && !wasBroken)) markInteriorPropRevision(registry, id, st);
        toMove.push({ id, st });
      }
    }
  }
  for (const item of toMove) moveInteriorPropCell(registry, item.id, item.st);
  if (toMove.length > 0) registry.version++;
  return toMove.length > 0;
}
