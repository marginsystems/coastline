import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { houseLotAt, onHousePaving } from '../../../sim/world/neighborhoods.ts';
import { buildWorld } from '../../../sim/world/world.ts';
const element = (): object => ({ style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined });
Object.assign(globalThis, { document: { createElement: element, createElementNS: element }, self: globalThis });
process.on('unhandledRejection', () => undefined);
Object.assign(console, { warn: () => undefined });
const { buildLawnBlades, insideBy, LAWN_BLADES, lawnSquares, lawnTufts, ringed, tuftGeometry } = await import('./lawn-blades.ts');
const { lawnMaterial, turnedShareGlsl, turnedTurfGlsl } = await import('./lawn-ground.ts');
const { buildResidences } = await import('./residences.ts');
const { yardPatches } = await import('./yard-life.ts');

const world = buildWorld(MALIBU), residences = buildResidences(world);
const blades = residences.group.getObjectByName('Mown lawn blades');
assert.ok(blades instanceof THREE.InstancedMesh);

function settle(update: (x: number, z: number, seconds?: number, density?: number) => void, x: number, z: number, density = 1): void {
  for (let frame = 0; frame < 60; frame++) update(x, z, 0, density);
}

function roots(mesh: THREE.InstancedMesh): (readonly [number, number])[] {
  const at = new THREE.Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, at);
    return [at.elements[12], at.elements[14]] as const;
  });
}

test('blades grow on front and back lawns and stay off paving, houses and yard ground', () => {
  const patches = world.scenery.yards.flatMap((piece) => yardPatches(piece).map(({ corners }) => ringed(corners)));
  let back = 0, front = 0;
  for (const lot of world.houseLots.filter((_, i) => i % 60 === 0)) {
    for (const [x, z] of [[(lot.garden.minX + lot.garden.maxX) / 2, (lot.garden.minZ + lot.garden.maxZ) / 2], [lot.path.x, lot.path.z]] as const) {
      settle(residences.update, x, z);
      const near = patches.filter(({ bounds }) => Math.abs(bounds.minX - x) < 25 && Math.abs(bounds.minZ - z) < 25);
      for (const [px, pz] of roots(blades)) {
        assert.ok(!onHousePaving(world.houseLots, px, pz), `paving at ${px}, ${pz}`);
        for (const patch of near) assert.ok(insideBy(patch, px, pz) < 0, `yard ground at ${px}, ${pz}`);
        const own = houseLotAt(world.houseLots, px, pz);
        if (!own) continue;
        for (const { bounds } of own.solids) assert.ok(px < bounds.minX || px > bounds.maxX || pz < bounds.minZ || pz > bounds.maxZ, `house at ${px}, ${pz}`);
        const { garden } = own;
        if (px > garden.minX && px < garden.maxX && pz > garden.minZ && pz < garden.maxZ) back++;
        else front++;
      }
    }
  }
  assert.ok(back > 5000 && front > 5000, `${back} behind, ${front} in front`);
});

test('the same blades come back, all within reach, and grass quality thins them out', () => {
  const [lot] = world.houseLots;
  assert.ok(lot);
  const { x, z } = lot.path;
  settle(residences.update, x, z);
  const first = roots(blades);
  assert.ok(first.length > 0 && first.length < LAWN_BLADES.most);
  for (const [px, pz] of first) assert.ok(Math.hypot(px - x, pz - z) <= LAWN_BLADES.reach + LAWN_BLADES.refreshMetres);
  settle(residences.update, x + 500, z);
  settle(residences.update, x, z);
  assert.deepEqual(roots(blades), first);
  settle(residences.update, x, z, 0.5);
  assert.ok(Math.abs(blades.count / first.length - 0.5) < 0.05, `${blades.count} of ${first.length}`);
  residences.update(x, z, 0, 0);
  assert.equal(blades.visible, false);
});

test('a full circle of lawn never runs out of blades and thins out with distance', () => {
  const half = LAWN_BLADES.reach + 5, tint = new THREE.Color(0xffffff), square = [[-half, -half], [half, -half], [half, half], [-half, half]] as const;
  const { mesh, update } = buildLawnBlades([{ lot: { yaw: 0, tone: 0.5 }, pieces: [square], tint }], [], { value: 0 });
  settle((x, z) => update(x, z), 0, 0);
  assert.ok(mesh.count > LAWN_BLADES.most * 0.8 && mesh.count < LAWN_BLADES.most, `${mesh.count}`);
  const within = (from: number, to: number): number => roots(mesh).filter(([x, z]) => Math.hypot(x, z) >= from && Math.hypot(x, z) < to).length / (to ** 2 - from ** 2);
  assert.ok(within(0, 4) > within(6, 8) && within(6, 8) > within(10, 12) && within(10, 12) > 0);
});

test('inside means inside whichever way round the corners run', () => {
  const corners = [[0, 0], [4, 0], [4, 2], [0, 2]] as const;
  for (const ring of [corners, [...corners].reverse()]) {
    assert.equal(insideBy(ringed(ring), 2, 1), 1);
    assert.equal(insideBy(ringed(ring), 5, 1), -1);
  }
  const tufts = lawnSquares(ringed(corners)).flatMap((square) => [...lawnTufts(square, [ringed([[1, 0], [2, 0], [2, 2], [1, 2]])])]);
  assert.ok(tufts.length > 0);
  for (let i = 0; i < tufts.length; i += LAWN_BLADES.stride) assert.ok((tufts[i] ?? 0) < 1 || (tufts[i] ?? 0) > 2);
});

test('blades are mown short and take light like the lawn below them', () => {
  const geometry = tuftGeometry(), normal = geometry.getAttribute('normal');
  geometry.computeBoundingBox();
  assert.ok((geometry.boundingBox?.max.y ?? 1) * LAWN_BLADES.tuft[1] < 0.11);
  for (let i = 0; i < normal.count; i++) assert.ok(normal.getY(i) > 0.95);
});

test('growing a lawn is spread over frames and starts before the lawn is in reach', () => {
  const wide = LAWN_BLADES.pitch * LAWN_BLADES.squareCells, square = [[0, 0], [wide * 4, 0], [wide * 4, wide * 4], [0, wide * 4]] as const;
  const { mesh, update } = buildLawnBlades([{ lot: { yaw: 0, tone: 0.5 }, pieces: [square], tint: new THREE.Color(0xffffff) }], [], { value: 0 });
  const middle = wide * 2, counts = Array.from({ length: 12 }, () => {
    update(middle, middle);
    return mesh.count;
  });
  assert.ok((counts[0] ?? 0) < (counts.at(-1) ?? 0) / 2);
  assert.deepEqual(counts, [...counts].sort((a, b) => a - b));
  const early = buildLawnBlades([{ lot: { yaw: 0, tone: 0.5 }, pieces: [square], tint: new THREE.Color(0xffffff) }], [], { value: 0 });
  for (let frame = 0; frame < 12; frame++) early.update(-LAWN_BLADES.reach - 2, middle);
  assert.equal(early.mesh.count, 0);
  early.update(-LAWN_BLADES.reach + 4, middle);
  const arrived = early.mesh.count;
  for (let frame = 0; frame < 12; frame++) early.update(-LAWN_BLADES.reach + 4, middle);
  assert.ok(arrived > 0 && arrived === early.mesh.count, `${arrived} of ${early.mesh.count}`);
});

test('blades and the ground below them turn the same patches of the grass picture', () => {
  const compiled = (material: THREE.Material): { vertexShader: string; fragmentShader: string } => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader = { uniforms: {}, vertexShader, fragmentShader };
    material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    return shader;
  };
  assert.ok(blades.material instanceof THREE.Material);
  const ground = compiled(lawnMaterial()).fragmentShader, blade = compiled(blades.material);
  assert.ok(ground.includes(`texture2D(map, ${turnedTurfGlsl('vMapUv')})`) && ground.includes(`mix(turf, turnedTurf, ${turnedShareGlsl('lawnAt')})`));
  assert.ok(blade.vertexShader.includes(`vLawnTurned = vec3(${turnedTurfGlsl('vLawnRoot')}, ${turnedShareGlsl('lawnAt')});`));
  assert.match(blade.fragmentShader, /mix\(textureLod\(uLawnTurf, vLawnRoot, [\d.]+\)\.rgb, textureLod\(uLawnTurf, vLawnTurned\.xy, [\d.]+\)\.rgb, vLawnTurned\.z\)/);
});
