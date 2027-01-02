import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SUSPENSION, VEHICLE_SUSPENSION } from '../../../sim/suspension.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { RELIEF_UNIFORM } from '../../render/relief.ts';
import { TRAFFIC_LAMPS } from '../traffic-lamps.ts';
import { FLEET_LAMPS, beamStrength, beamTexture, buildFleetLamps, glowingLens, lampLit, switchGlowPerCar, trafficLampsFor, type LampPose } from './fleet-lamps.ts';

const { beam } = FLEET_LAMPS;

function pose(change: Partial<LampPose> = {}): LampPose {
  const at = { x: 40, y: 3, z: -20, yaw: 0.7, pitch: 0, heads: true, tails: true, braking: false, ...change };
  return { ...at, body: new THREE.Quaternion().setFromEuler(new THREE.Euler(at.pitch, at.yaw, 0, 'YXZ')) };
}

function placed(mesh: THREE.InstancedMesh | undefined, slot: number) {
  assert.ok(mesh);
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
  mesh.getMatrixAt(slot, matrix);
  matrix.decompose(at, turn, size);
  return { at, size, matrix, ahead: new THREE.Vector3(0, 0, 1).transformDirection(matrix) };
}

test('every traffic model finds its own lamps, near or far, and an unknown one gets a guess inside its body', () => {
  assert.equal(trafficLampsFor('models/traffic/sedan.glb', 0.92, 2.5, -2.5), TRAFFIC_LAMPS.sedan);
  assert.equal(trafficLampsFor('models/traffic/sedan-far.glb', 0.92, 2.5, -2.5), TRAFFIC_LAMPS.sedan);
  assert.equal(trafficLampsFor('models/traffic/police.glb', 0.92, 2.54, -2.54), TRAFFIC_LAMPS.police);
  const { head, tail } = trafficLampsFor('models/car.glb', 0.95, 2.2, -2.3);
  assert.ok(head[0] < 0.95 && head[2] < 2.2 && head[2] > 1.9 && tail[2] > -2.3 && tail[2] < -2);
});

test('the lights shine from the lamps of the car, not from in front of its bumper', () => {
  const lamps = buildFleetLamps(4, TRAFFIC_LAMPS.sedan, 1), car = pose();
  lamps.place(1, car);
  for (const [mesh, [x, y, z], direction] of [[lamps.meshes[0], TRAFFIC_LAMPS.sedan.head, 1], [lamps.meshes[1], TRAFFIC_LAMPS.sedan.tail, -1]] as const) {
    for (const [i, side] of [-1, 1].entries()) {
      const { at, matrix } = placed(mesh, 2 + i), expected = new THREE.Vector3(side * x, y, z).applyQuaternion(car.body).add(new THREE.Vector3(car.x, car.y, car.z));
      assert.ok(at.distanceTo(expected) < 1e-3);
      const shines = new THREE.Vector3().setFromMatrixColumn(matrix, 2).normalize();
      assert.ok(Math.abs(shines.x - direction * Math.sin(car.yaw)) < 1e-3 && Math.abs(shines.z - direction * Math.cos(car.yaw)) < 1e-3);
    }
  }
});

test('a lamp that is off or broken shows nothing and lights no road', () => {
  const lamps = buildFleetLamps(2, TRAFFIC_LAMPS.sedan, 1);
  lamps.place(0, pose({ heads: false }));
  const [heads, tails, beams, washes] = lamps.meshes;
  const glass = new THREE.Matrix4(), corner = new THREE.Vector3();
  heads?.getMatrixAt(0, glass);
  assert.ok(corner.setFromMatrixScale(glass).length() < 0.001);
  assert.ok(Math.abs(placed(tails, 0).size.x) > 0.1);
  const dark = new THREE.Matrix4();
  beams?.getMatrixAt(0, dark);
  assert.ok(corner.setFromMatrixScale(dark).length() === 0);
  assert.ok(placed(washes, 0).size.z > 1);
});

test('the light on the road starts at the lamps and follows the slope', () => {
  const lamps = buildFleetLamps(1, TRAFFIC_LAMPS.sedan, 1), car = pose({ pitch: -0.2 });
  lamps.place(0, car);
  const along = new THREE.Vector3(0, 0, 1).applyQuaternion(car.body);
  for (const [mesh, end, direction] of [[lamps.meshes[2], TRAFFIC_LAMPS.sedan.head[2], 1], [lamps.meshes[3], TRAFFIC_LAMPS.sedan.tail[2], -1]] as const) {
    const { matrix } = placed(mesh, 0), near = new THREE.Vector3(0, 0, -0.5).applyMatrix4(matrix), far = new THREE.Vector3(0, 0, 0.5).applyMatrix4(matrix);
    const base = new THREE.Vector3(car.x, car.y, car.z), ahead = far.clone().sub(near).normalize();
    assert.ok(Math.abs(near.clone().sub(base).dot(along) - end) < 0.01, 'starts at the lamp');
    assert.ok(ahead.dot(along) * direction > 0.999, 'points away from the car and up the slope');
    assert.ok(new THREE.Vector3(0, 1, 0).transformDirection(matrix).y > 0.98, 'faces up');
  }
});

test('the light stays on the road while the body dips under braking and squats under power', () => {
  const lamps = buildFleetLamps(1, TRAFFIC_LAMPS.sedan, 1), dip = SUSPENSION.pitchLimit * VEHICLE_SUSPENSION.sedan.pitchScale;
  assert.ok(dip < FLEET_LAMPS.sway[0]);
  for (const pitch of [-dip, -0.024, 0.024, dip]) {
    const car = pose({ pitch, braking: pitch > 0 });
    lamps.place(0, car);
    for (const mesh of [lamps.meshes[2], lamps.meshes[3]]) {
      const { matrix } = placed(mesh, 0);
      for (const z of [-0.5, 0.5]) assert.ok(Math.abs(new THREE.Vector3(0, 0, z).applyMatrix4(matrix).y - car.y - FLEET_LAMPS.lift) < 1e-3);
    }
  }
});

test('a car that tips over stops lighting the road, a car leaning through a bend does not', () => {
  const lamps = buildFleetLamps(1, TRAFFIC_LAMPS.sedan, 1), tint = new THREE.Color(), size = new THREE.Vector3(), matrix = new THREE.Matrix4();
  const light = (roll: number): number => {
    const car = pose();
    lamps.place(0, { ...car, body: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, car.yaw, roll, 'YXZ')) });
    const beams = lamps.meshes[2];
    assert.ok(beams);
    beams.getMatrixAt(0, matrix);
    beams.getColorAt(0, tint);
    return size.setFromMatrixScale(matrix).length() * tint.r;
  };
  const level = light(0);
  assert.ok(level > 1 && Math.abs(light(0.2) - level) < 1e-6);
  assert.ok(light(0.6) < level && light(0.6) > 0);
  assert.equal(light(Math.PI / 2), 0);
  assert.equal(light(Math.PI), 0);
});

test('the two beams meet on the road and fade out softly on every side', () => {
  const half = beam.width / 2;
  for (let i = 0; i <= 20; i++) {
    const share = i / 20;
    assert.ok(beamStrength((share - 0.5) * beam.width, beam.length * 0.995) < 0.001);
    assert.ok(beamStrength(half * 0.98, beam.length * share) < 0.002 && beamStrength(-half * 0.98, beam.length * share) < 0.002);
    assert.ok(beamStrength((share - 0.5) * beam.width, 0.05) < 0.002);
  }
  let peak = 0, peakAt = 0;
  for (let ahead = 0; ahead < beam.length; ahead += 0.1) {
    const strength = beamStrength(0, ahead);
    if (strength > peak) [peak, peakAt] = [strength, ahead];
  }
  assert.ok(peakAt > 2 && peakAt < 6, `brightest ${peakAt.toFixed(1)} m ahead`);
  assert.ok(beamStrength(beam.reference, 1.5) > beamStrength(0, 1.5) * 1.5, 'two separate beams close to the car');
  assert.ok(beamStrength(1.3, 5) === beamStrength(-1.3, 5));
});

test('the drawn beam is brightest on the same side as the computed one', () => {
  const texture = beamTexture(), { data, width, height } = texture.image;
  assert.ok(data instanceof Uint16Array && width === beam.across && height === beam.along);
  const row = (v: number): number => THREE.DataUtils.fromHalfFloat(data[(Math.floor(v * height) * width + width / 2) * 4] ?? 0);
  assert.ok(row(1 - 4 / beam.length) > 0.4 && row(0.02) < 0.01 && row(0.999) < 0.05);
});

test('the road light is not drawn in daylight and the lamps grow dimmer', () => {
  const lamps = buildFleetLamps(3, TRAFFIC_LAMPS.sedan, 1);
  for (let i = 0; i < 3; i++) lamps.place(i, pose({ x: i * 6 }));
  const counts = (day: number): number[] => {
    lamps.setDaylight(day);
    lamps.show(3, true);
    return lamps.meshes.map(({ count }) => count);
  };
  assert.deepEqual(counts(1), [6, 6, 0, 0]);
  assert.deepEqual(counts(0), [6, 6, 3, 3]);
  const material = lamps.meshes[0]?.material;
  assert.ok(material instanceof THREE.ShaderMaterial);
  const night = Number(material.uniforms.uGain?.value);
  lamps.setDaylight(1);
  assert.ok(Number(material.uniforms.uGain?.value) < night * 0.3);
});

test('the lamps and the light on the road follow the hills', () => {
  const [heads, tails, beams, washes] = buildFleetLamps(1, TRAFFIC_LAMPS.sedan, 1).meshes;
  for (const mesh of [heads, tails]) {
    assert.ok(mesh?.material instanceof THREE.ShaderMaterial);
    assert.equal(mesh.material.uniforms.uRelief, RELIEF_UNIFORM);
    assert.match(mesh.material.vertexShader, /reliefLift\(\(modelMatrix \* instanceMatrix\[3\]\)\.xz\)/);
  }
  for (const mesh of [beams, washes]) {
    const rows = new Set(Array.from(mesh?.geometry.getAttribute('position').array ?? []).filter((_, i) => i % 3 === 2));
    assert.ok((beam.length / (rows.size - 1)) < 1.5, 'bends at least every metre and a half');
  }
});

test('switched off lamps are dark at their own end and a car without lights still shows that it brakes', () => {
  const ends = (car: Parameters<typeof lampLit>[0]) => [lampLit(car, 'head'), lampLit(car, 'tail')];
  const { crush } = FLEET_LAMPS, dented = { nose: crush + 0.01, tail: crush, left: 0, right: 0 };
  assert.deepEqual(ends({ dim: false }), [true, true]);
  assert.deepEqual(ends({ dim: false, headlightsOff: true }), [false, true]);
  assert.deepEqual(ends({ dim: false, lightsOff: true }), [false, false]);
  assert.deepEqual(ends({ dim: false, lightsOff: true, braking: true }), [false, true]);
  assert.deepEqual(ends({ dim: true, braking: true }), [false, false]);
  assert.deepEqual(ends({ dim: false, structure: { debris: {}, crush: dented } }), [false, true]);
});

test('the glass of a lamp goes dark with the lamp and keeps its own colour', () => {
  const glow = { emissive: 0xffffff, emissiveIntensity: 2 };
  const [head, tail, plain, paint] = [
    new THREE.MeshStandardMaterial({ name: 'Headlight', ...glow }), new THREE.MeshStandardMaterial({ name: 'Taillight', ...glow }),
    new THREE.MeshStandardMaterial({ name: 'Headlight' }), new THREE.MeshStandardMaterial({ name: 'Paint', ...glow }),
  ];
  assert.deepEqual([head, tail, plain, paint].map(glowingLens), ['head', 'tail', null, null]);
  const untouched = head.customProgramCacheKey();
  switchGlowPerCar(head);
  receiveBuildingSun(new THREE.Mesh(new THREE.BoxGeometry(), head));
  assert.notEqual(head.customProgramCacheKey(), untouched);
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  Reflect.apply(head.onBeforeCompile, head, [shader, null]);
  assert.match(shader.fragmentShader, /#include <emissivemap_fragment>\s+#ifdef USE_COLOR\s+totalEmissiveRadiance \*= vColor\.rgb;\s+#endif/);
  assert.doesNotMatch(shader.fragmentShader, /#include <color_fragment>/);
  assert.match(shader.fragmentShader, /vBuildingSunWorld/);
});
