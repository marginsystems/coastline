import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { OFFICE_FLOOR_SPEC, type OfficeBuildingFloors, type OfficeFloorPlan } from '../../../sim/world/office-floors.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { bowUnder } from '../../render/contour.ts';
import { FITTING } from './fitting-shapes.ts';
import { followGround, nearestRooms, standingOf, type BatchedRoom } from './interior-batches.ts';
import type { FittingBucket } from './interior-put.ts';
import { buildOfficeBoxes, OFFICE_VIEW, officeCenter } from './office-floor-views.ts';
import { furnishOfficeFloor, officeSeed } from './office-furniture.ts';

const world = buildWorld(MALIBU), { officeFloors } = world.commercialInteriors;

interface Part { readonly bucket: FittingBucket; readonly u: number; readonly y: number; readonly v: number; readonly across: number; readonly deep: number; readonly tall: number }

function parts(plan: OfficeFloorPlan, seed: number): Part[] {
  const placed: Part[] = [];
  furnishOfficeFloor((bucket, u, y, v, w, h, size, _color, extra) => {
    const d = bucket === 'ring' ? size * FITTING.ring.tube * 2 : size;
    const yaw = typeof extra === 'object' ? extra.yaw ?? 0 : 0, pitch = typeof extra === 'object' ? extra.pitch ?? 0 : 0;
    const deep = Math.abs(Math.cos(pitch)) * d + Math.abs(Math.sin(pitch)) * h, tall = Math.abs(Math.cos(pitch)) * h + Math.abs(Math.sin(pitch)) * d;
    const cos = Math.abs(Math.cos(yaw)), sin = Math.abs(Math.sin(yaw));
    placed.push({ bucket, u, y, v, across: (cos * w + sin * deep) / 2, deep: (sin * w + cos * deep) / 2, tall: tall / 2 });
  }, plan, seed);
  return placed;
}

const floors = officeFloors.flatMap((office: OfficeBuildingFloors) => office.floors.map((plan, index) => ({ office, plan, placed: parts(plan, officeSeed(office.blockIndex, index)) })));

test('office furniture stands inside its own room and between floor and ceiling', () => {
  for (const { plan, placed } of floors) {
    for (const { bucket, u, y, v, across, deep, tall } of placed) {
      const where = `${bucket} at ${(u - plan.stairCenterU).toFixed(2)}, ${(y - plan.floorY).toFixed(2)}, ${v.toFixed(2)}`;
      assert.ok(y - tall > plan.floorY - 0.01 && y + tall < plan.ceilY - 0.2, where);
      const room = plan.rooms.find(({ u0, u1, v0, v1 }) => u > u0 && u < u1 && v > v0 && v < v1);
      const [u0, u1, v0, v1] = room ? [room.u0, room.u1, room.v0, room.v1] : [plan.stairCenterU - OFFICE_FLOOR_SPEC.corridorHalfU, plan.stairCenterU + OFFICE_FLOOR_SPEC.corridorHalfU, OFFICE_FLOOR_SPEC.stairVFront, plan.suiteVMax];
      assert.ok(u - across > u0 + 0.05 && u + across < u1 - 0.05 && v - deep > v0 + 0.05 && v + deep < v1 - 0.05, `${room?.kind ?? 'open'} ${where}`);
    }
  }
});

test('every office door opens onto clear floor on both sides', () => {
  for (const { plan, placed } of floors) {
    for (const { kind, doorU, doorV, doorStyle } of plan.rooms) {
      const along = kind === 'conf', half = 0.5, reach = 0.95;
      for (const { bucket, u, y, v, across, deep, tall } of placed) {
        if (y + tall < plan.floorY + 0.1 || y - tall > plan.floorY + 2.1) continue;
        const du = Math.abs(u - doorU) - across, dv = Math.abs(v - doorV) - deep;
        assert.ok(along ? du > half || dv > reach : dv > half || du > reach, `${kind} ${doorStyle} ${bucket} at ${(u - doorU).toFixed(2)}, ${(v - doorV).toFixed(2)} from the door`);
      }
    }
  }
});

test('chairs, plants and bins that can be knocked about do not start inside the furniture', () => {
  let checked = 0;
  for (const { office, plan, placed } of floors) {
    const { x, z, yaw } = office.face, sin = Math.sin(yaw), cos = Math.cos(yaw);
    for (const [id, def] of world.interiorProps.defs.entries()) {
      const spot = world.interiorProps.states[id];
      if (!spot) continue;
      const dx = spot.x - x, dz = spot.z - z, su = dx * cos - dz * sin, sv = dx * sin + dz * cos;
      if (Math.abs(def.floorY - plan.floorY) > 0.5 || su < plan.suiteU0 || su > plan.suiteU1 || sv < plan.suiteVMin || sv > plan.suiteVMax) continue;
      checked++;
      for (const { bucket, u, y, v, across, deep, tall } of placed) {
        if (y + tall < plan.floorY + 0.1 || y - tall > plan.floorY + def.halfY * 1.3) continue;
        const gap = Math.max(Math.abs(u - su) - across, Math.abs(v - sv) - deep);
        assert.ok(gap > def.radius * 0.7, `${def.kind} at ${(su - plan.stairCenterU).toFixed(2)}, ${sv.toFixed(2)} is ${gap.toFixed(2)} from ${bucket} at ${(u - plan.stairCenterU).toFixed(2)}, ${v.toFixed(2)}`);
      }
    }
  }
  assert.ok(checked >= floors.length * 14, `${checked}`);
});

test('every office room is furnished, and the busiest corner of town fits the drawing limits', () => {
  for (const { plan, placed } of floors) for (const { kind, u0, u1, v0, v1 } of plan.rooms) assert.ok(placed.filter(({ u, v }) => u > u0 && u < u1 && v > v0 && v < v1).length > 40, kind);
  const counted = officeFloors.map((office) => {
    const counts = new Map<FittingBucket, number>(), center = officeCenter(office);
    for (const { bucket } of followGround(buildOfficeBoxes(office))) counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    return { cx: center.x, cz: center.z, build: () => [], counts };
  });
  const byRoom = new Map<BatchedRoom, ReadonlyMap<FittingBucket, number>>(counted.map((room) => [room, room.counts])), peak = new Map<FittingBucket, number>();
  for (const { cx, cz } of counted) for (const [du, dv] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]] as const) {
    const total = new Map<FittingBucket, number>();
    for (const room of nearestRooms(counted, cx + du, cz + dv, OFFICE_VIEW.roomReach)) for (const [bucket, count] of byRoom.get(room) ?? []) total.set(bucket, (total.get(bucket) ?? 0) + count);
    for (const [bucket, count] of total) peak.set(bucket, Math.max(peak.get(bucket) ?? 0, count));
  }
  if (process.env.SHOW_PEAK) console.log(JSON.stringify([...peak]));
  for (const [bucket, count] of peak) assert.ok(count < OFFICE_VIEW.capacity[bucket], `${bucket} ${count}`);
});

test('office floors bend with the hill, so rugs and desks stay on top of them', () => {
  for (const office of officeFloors) for (const { matrix, bucket } of followGround(buildOfficeBoxes(office))) {
    const gap = bowUnder(standingOf(matrix));
    assert.ok(gap < 0.006 || bucket === 'glass', `${bucket} ${gap.toFixed(4)}`);
  }
});
