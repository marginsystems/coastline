import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { groundShineGlsl } from '../ground-shine.ts';
import { STREET_EDGE, streetConcrete, streetPavement } from './town-curbs.ts';

const world = buildWorld(MALIBU);

interface Wall {
  readonly facing: THREE.Vector3;
  readonly middle: THREE.Vector3;
  readonly low: number;
}

function walls(geometry: THREE.BufferGeometry): Wall[] {
  const position = geometry.getAttribute('position'), index = geometry.getIndex(), found: Wall[] = [];
  assert.ok(index);
  const corner = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(position, index.getX(i));
  for (let i = 0; i < index.count; i += 3) {
    const a = corner(i), b = corner(i + 1), c = corner(i + 2);
    const low = Math.min(a.y, b.y, c.y);
    if (low > -STREET_EDGE.endDepth + 1e-4) continue;
    found.push({ facing: b.clone().sub(a).cross(c.clone().sub(a)).normalize(), middle: a.clone().add(b).add(c).divideScalar(3), low });
  }
  return found;
}

test('a pavement that stops has a solid concrete face looking away from it', () => {
  const road = world.roads.find(({ kind, closed }) => kind === 'street' && !closed);
  assert.ok(road);
  const gap = [road.length / 2, 8] as const;
  for (const side of [1, -1]) {
    const { curb, walk, gutter } = streetPavement(road, side, 0.02, [gap], [], []);
    for (const geometry of [curb, walk]) {
      const faces = walls(geometry);
      assert.equal(faces.length, 4 * 4 * 2);
      for (const { facing, middle } of faces) {
        const along = road.samples.reduce((best, sample) => Math.hypot(sample.x - middle.x, sample.z - middle.z) < Math.hypot(best.x - middle.x, best.z - middle.z) ? sample : best);
        const ahead = facing.x * along.tx + facing.z * along.tz;
        const nearStart = along.s < 4 || (along.s > gap[0] && along.s < road.length - 4);
        assert.ok(nearStart ? ahead < -0.95 : ahead > 0.95, `${side} ${along.s} ${ahead}`);
      }
    }
    assert.equal(walls(gutter).length, 0);
  }
});

test('sidewalks, curbs and gutters lose shine when dry and follow the street wetness', () => {
  const wetness: THREE.IUniform<number> = { value: 0 };
  for (const [curb, gutter] of [[false, false], [true, false], [false, true]] as const) {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { vertexShader, fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
    streetConcrete(curb, wetness, gutter).onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    assert.ok(shader.fragmentShader.includes(groundShineGlsl('uPavementWet')));
    assert.equal(shader.uniforms['uPavementWet'], wetness);
  }
});
