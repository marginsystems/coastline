import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HOME } from '../../../sim/world/home-layout.ts';
import { pieceSpan } from '../../../sim/world/home-rooms.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildHomeInteriorViews, furnishHome, HOME_LOOK, homeStructure } from './home-interior-views.ts';
import { followGround, nearestRooms } from './interior-batches.ts';
import type { FittingBucket } from './interior-put.ts';
import { furnishedRoom } from './standalone-interior-views.ts';

interface Placed { readonly bucket: FittingBucket; readonly box: THREE.Box3 }

const world = buildWorld(MALIBU), UNIT = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
const homes = [...world.homes].map(([block, plan], pick) => {
  const placed: Placed[] = [], form = world.facades.get(block)?.form ?? 0;
  furnishHome((bucket, u, y, v, w, h, d, _tint, extra) => {
    const { yaw = 0, pitch = 0 } = typeof extra === 'object' ? extra : {};
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    placed.push({ bucket, box: UNIT.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(u, y, v), turn, new THREE.Vector3(w, h, bucket === 'ring' ? d * 0.09 : d))) });
  }, plan, form, pick);
  return { plan, form, pick, placed };
});

test('everything solid in a home can be seen, and at the size people bump into', () => {
  for (const { plan, pick, placed } of homes) for (const piece of plan.inside.pieces) {
    const [across, deep] = pieceSpan(piece), low = new THREE.Vector3(piece.x - across / 2, 0, piece.z - deep / 2), high = new THREE.Vector3(piece.x + across / 2, piece.height, piece.z + deep / 2);
    const solid = new THREE.Box3(low, high), wide = solid.clone().expandByScalar(0.12);
    const seen = placed.filter(({ box }) => wide.containsPoint(box.getCenter(new THREE.Vector3()))).reduce((all, { box }) => all.union(box), new THREE.Box3());
    const where = `home ${pick}: ${piece.kind} in the ${piece.room} ${JSON.stringify([solid, seen])}`;
    assert.ok(seen.min.x < low.x + 0.12 && seen.max.x > high.x - 0.12 && seen.min.z < low.z + 0.12 && seen.max.z > high.z - 0.12, where);
    assert.ok(seen.max.y > piece.height - 0.12, where);
  }
});

test('every lamp shade is drawn once, from at most three boxes', () => {
  for (const { pick, placed } of homes) {
    const shades = new Map<string, number>();
    for (const { bucket, box } of placed) if (bucket === 'lamps') {
      const at = box.getCenter(new THREE.Vector3()).toArray().map((value) => value.toFixed(3)).join(' ');
      shades.set(at, (shades.get(at) ?? 0) + 1);
    }
    assert.ok(shades.size > 15);
    for (const [at, boxes] of shades) assert.ok(boxes === 1 || boxes === 3, `home ${pick}: ${boxes} boxes for the lamp at ${at}`);
  }
});

test('furniture stays inside the walls and under the ceiling', () => {
  for (const { plan, pick, placed } of homes) for (const { bucket, box } of placed) {
    const where = `home ${pick}: ${bucket} at ${JSON.stringify(box)}`;
    assert.ok(box.min.y > 0 && box.max.y < 3.1, where);
    assert.ok(Math.max(-box.min.x, box.max.x) < plan.width / 2 - 0.2 && Math.max(-box.min.z, box.max.z) < plan.depth / 2 - 0.2, where);
  }
});

test('the batches hold every home near the player at once', () => {
  const rooms = homes.map(({ plan, form, pick }) => furnishedRoom(plan, 0, (put) => furnishHome(put, plan, form, pick)));
  const built = new Map(rooms.map((room) => [room, followGround(room.build())]));
  for (const { cx, cz } of rooms) {
    const counts = new Map<FittingBucket, number>();
    for (const room of nearestRooms(rooms, cx, cz, HOME_LOOK.reach)) for (const { bucket } of built.get(room) ?? []) counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    for (const [bucket, count] of counts) assert.ok(count * 1.1 <= HOME_LOOK.capacity[bucket], `${bucket} needs ${count}`);
  }
});

test('walls, boards and casings leave the doorways open', () => {
  for (const { plan, form, pick } of homes) {
    const parts = homeStructure({ ...plan, x: 0, z: 0, yaw: 0 }, form);
    for (const { x, z, width, top, across } of plan.inside.openings) {
      const half = width / 2 - 0.02, way = new THREE.Box3(new THREE.Vector3(x - (across === 'x' ? half : 0.3), 0.2, z - (across === 'x' ? 0.3 : half)), new THREE.Vector3(x + (across === 'x' ? half : 0.3), top - 0.02, z + (across === 'x' ? 0.3 : half)));
      for (const { matrix } of [...parts.plaster, ...parts.trim, ...parts.tiles]) assert.ok(!UNIT.clone().applyMatrix4(matrix).intersectsBox(way), `home ${pick}: something fills the doorway at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});

test('every room has a lamp, and pictures only draw near the player', () => {
  const views = buildHomeInteriorViews(world), [first] = homes;
  assert.ok(first);
  for (const { plan } of homes) for (const room of plan.inside.rooms) {
    const x = plan.x + room.x * Math.cos(plan.yaw) + room.z * Math.sin(plan.yaw), z = plan.z - room.x * Math.sin(plan.yaw) + room.z * Math.cos(plan.yaw);
    assert.ok(views.lamps.some((lamp) => Math.hypot(lamp.x - x, lamp.z - z) < 4), `${room.name} is dark`);
  }
  const shown = (): number => views.group.children.filter((child) => child.name.endsWith('pictures and rugs') && child.visible).length;
  assert.equal(shown(), 0);
  views.update(first.plan.x, first.plan.z);
  assert.ok(shown() >= 1 && shown() < 6);
  views.update(0, 0);
  assert.equal(shown(), 0);
  views.dispose();
});

test('no lining, floor or skirting shows through the outer side and rear walls', () => {
  for (const { plan, form, pick } of homes) {
    const back = new THREE.Matrix4().makeRotationY(plan.yaw).setPosition(plan.x, 0, plan.z).invert(), side = plan.width / 2 - HOME.wall / 2, rear = plan.depth / 2 - HOME.wall / 2;
    for (const [part, items] of Object.entries(homeStructure(plan, form))) for (const { matrix } of items) {
      const box = UNIT.clone().applyMatrix4(back.clone().multiply(matrix));
      assert.ok(box.min.x > -side && box.max.x < side && box.min.z > -rear, `home ${pick}: ${part} at ${JSON.stringify(box)}`);
    }
  }
});
