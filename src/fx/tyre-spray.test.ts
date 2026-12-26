import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SPRAY_OPTICS } from './tyre-spray-shader.ts';
import { createTyreSpray, sprayWater, TYRE_SPRAY } from './tyre-spray.ts';

function fixture() {
  const root = new THREE.Group();
  root.position.set(8, 0.4, -2);
  const wheels = [
    { x: -0.8, z: -1.3, rear: true }, { x: 0.8, z: -1.3, rear: true },
    { x: -0.8, z: 1.3, rear: false }, { x: 0.8, z: 1.3, rear: false },
  ];
  const visual = {
    root, wheels,
    localToWorld(x: number, y: number, z: number, out: THREE.Vector3) {
      return root.localToWorld(out.set(x, y, z));
    },
  };
  const spray = createTyreSpray(new THREE.Texture());
  const { geometry, material } = spray.object;
  const contact = geometry.getAttribute('aContact');
  const flow = geometry.getAttribute('aFlow');
  const shape = geometry.getAttribute('aShape');
  return { spray, visual, geometry, material, contact, flow, shape };
}

test('spray leaves all four transformed tyre contacts with low mist and ballistic droplets', () => {
  const { spray, visual, geometry, contact, flow, shape } = fixture();
  visual.root.rotation.y = Math.PI / 2;
  const speed = 25;
  const dt = 0.08;
  spray.emit({ vx: speed, vz: 0, yawRate: 0 }, visual, 1, dt, true);
  spray.update(dt);
  const seen = new Set<string>();
  let mist = 0;
  for (let i = 0; i < geometry.instanceCount; i++) {
    const age = contact.getW(i);
    const longitudinal = contact.getX(i) + speed * age - visual.root.position.x;
    const transverse = contact.getZ(i) - visual.root.position.z;
    const behind = Math.sign(longitudinal) * 1.3 - longitudinal;
    assert.ok(behind >= 0.0499 && behind <= 0.2201);
    assert.ok(Math.abs(transverse) > 0.8 && Math.abs(transverse) < 0.94);
    assert.ok(Math.abs(contact.getY(i) - visual.root.position.y) < 0.0001);
    assert.ok(age >= 0 && age < dt);
    assert.ok(flow.getX(i) > 0 && flow.getX(i) < speed);
    assert.ok(flow.getZ(i) * transverse > 0);
    assert.ok(flow.getY(i) > 0);
    if (shape.getW(i)) {
      assert.ok(shape.getX(i) > 1);
      mist++;
    } else {
      assert.ok(shape.getX(i) < 0.02);
      assert.ok(flow.getW(i) <= 2 * flow.getY(i) / SPRAY_OPTICS.gravity + 0.0001);
    }
    seen.add(Math.sign(longitudinal) + ',' + Math.sign(transverse));
  }
  assert.equal(seen.size, 4);
  assert.equal(mist * (1 + TYRE_SPRAY.drops), geometry.instanceCount);
});

test('reverse and yaw move the contact fan to the trailing edge of the rolling wheel', () => {
  const { spray, visual, geometry, contact, flow } = fixture();
  const wheel = { x: 0.8, z: -1.3, rear: true };
  const car = { vx: 0, vz: -24, yawRate: 3 };
  const vx = car.vx + car.yawRate * wheel.z, vz = car.vz - car.yawRate * wheel.x;
  spray.emit(car, { ...visual, wheels: [wheel] }, 1, 0.1, true);
  spray.update(0.1);
  assert.ok(geometry.instanceCount > 0);
  for (let i = 0; i < geometry.instanceCount; i++) {
    const age = contact.getW(i);
    const x = contact.getX(i) + age * vx - visual.root.position.x - wheel.x;
    const z = contact.getZ(i) + age * vz - visual.root.position.z - wheel.z;
    assert.ok(x > 0 && x < 0.17);
    assert.ok(z > 0 && z < 0.23);
    assert.ok(flow.getZ(i) < 0);
    assert.ok(flow.getX(i) - vx * (flow.getZ(i) / vz) > 0);
  }
});

test('a slow frame distributes spray along the travelled path at the same ages as four shorter frames', () => {
  function mistAges(frames: number) {
    const { spray, visual, geometry, contact, shape } = fixture();
    const dt = 0.1 / frames;
    for (let tick = 0; tick < frames; tick++) {
      visual.root.position.z += 20 * dt;
      spray.emit({ vx: 0, vz: 20, yawRate: 0 }, visual, 1, dt, true);
      spray.update(dt);
    }
    const ages: number[] = [];
    for (let i = 0; i < geometry.instanceCount; i++) {
      if (shape.getW(i)) ages.push(Math.round(contact.getW(i) * 10000));
    }
    return ages.sort((a, b) => a - b);
  }
  const ages = mistAges(1);
  assert.ok(new Set(ages).size > 5);
  assert.deepEqual(ages, mistAges(4));
});

test('lingering mist responds to vehicle lights and loses their tint immediately when switched off', () => {
  const { spray, visual, material, geometry } = fixture();
  const lamp = new THREE.PointLight(0xff0000, 2, 6);
  lamp.position.set(0, 0.4, -3.7);
  visual.root.add(lamp);
  visual.root.updateMatrixWorld(true);
  const car = { vx: 0, vz: 28, yawRate: 0 };
  const step = (demand: number) => {
    spray.emit(car, visual, demand, 0.025, true);
    spray.update(0.025);
  };
  step(1);
  const colour: THREE.Color = material.uniforms.uLampColour?.value[0];
  const position: THREE.Vector4 = material.uniforms.uLamp?.value[0];
  assert.equal(colour.r, 2);
  assert.equal(position.z, visual.root.position.z + lamp.position.z);
  lamp.intensity = 0;
  step(0);
  assert.equal(colour.r, 0);
  lamp.intensity = 2;
  step(0);
  assert.equal(colour.r, 2);
  spray.update(0.025);
  assert.ok(geometry.instanceCount > 0);
  assert.equal(colour.r, 0);
});

test('spray follows both headlight cones without displacing brake, nitro or backfire glow', () => {
  const { spray, visual, material } = fixture();
  const left = new THREE.SpotLight(0xff0000, 24, 55, 0.3, 0.6, 1);
  const right = new THREE.SpotLight(0x0000ff, 19, 32, 0.25, 0, 1);
  left.position.set(-0.7, 1, 2);
  left.target.position.set(-0.7, 1, 10);
  visual.root.rotation.y = Math.PI / 2;
  visual.root.add(left, right, left.target, right.target);
  for (let i = 0; i < SPRAY_OPTICS.lamps; i++) visual.root.add(new THREE.PointLight(0xffffff, 2, 5));
  visual.root.updateMatrixWorld(true);
  const car = { vx: 28, vz: 0, yawRate: 0 };
  spray.emit(car, visual, 1, 0.025, true);
  spray.update(0.025);
  const colours: THREE.Color[] = material.uniforms.uHeadlampRadiance?.value;
  const points: THREE.Color[] = material.uniforms.uLampColour?.value;
  const origin: THREE.Vector4[] = material.uniforms.uHeadlampStart?.value;
  const axis: THREE.Vector4[] = material.uniforms.uHeadlampAxis?.value;
  const ranges: Float32Array = material.uniforms.uHeadlampRange?.value;
  assert.equal(origin[0]?.x, visual.root.position.x + left.position.z);
  assert.equal(axis[0]?.x, 1);
  assert.ok(origin[1] && axis[1] && axis[1].w > origin[1].w);
  assert.deepEqual(Array.from(ranges), [55, 32]);
  assert.equal(colours[0]?.r, 24);
  assert.equal(colours[1]?.b, 19);
  assert.ok(points.every(colour => colour.g === 2));
  assert.match(material.vertexShader, /headlampScatter\(world\)/);
  left.visible = false;
  right.intensity = 0;
  spray.emit(car, visual, 0, 0.025, true);
  spray.update(0.025);
  assert.ok(colours.every(colour => colour.getHex() === 0));
  assert.ok(points.every(colour => colour.g === 2));
});

test('dry and expired spray have no instances and a saturated pool can be cleared and reused', () => {
  const { spray, visual, geometry, material } = fixture();
  const car = { vx: 0, vz: 80, yawRate: 0 };
  const drive = (demand: number) => {
    spray.emit(car, visual, demand, 0.1, true);
    spray.update(0.1);
  };
  drive(0);
  assert.equal(geometry.instanceCount, 0);
  assert.equal(material.depthWrite, false);
  assert.equal(material.depthTest, true);
  for (let tick = 0; tick < 20; tick++) {
    drive(1);
    assert.ok(geometry.instanceCount > 0 && geometry.instanceCount <= TYRE_SPRAY.capacity);
  }
  spray.clear();
  assert.equal(geometry.instanceCount, 0);
  drive(1);
  assert.ok(geometry.instanceCount > 0);
  spray.update(1);
  assert.equal(geometry.instanceCount, 0);
});

test('traffic throws water from the trailing axle and leaves capacity for the player', () => {
  const { spray, contact, geometry } = fixture();
  const axle = { halfTrack: 0.8, rear: -1.43, front: 1.31 };
  const pose = { x: 5, y: 0, z: 4, yaw: Math.PI / 2, speed: 23, axle };
  const nearby = [{ key: 'van', pose, distance2: 41 }];
  for (const reverse of [false, true]) {
    spray.clear();
    pose.speed = reverse ? -23 : 23;
    spray.traffic(nearby, 0.1, 1, () => 1);
    spray.update(0.1);
    assert.ok(geometry.instanceCount > 0);
    const sides = new Set<number>();
    for (let i = 0; i < geometry.instanceCount; i++) {
      const x = contact.getX(i) - pose.x + contact.getW(i) * pose.speed;
      const z = contact.getZ(i) - pose.z;
      assert.ok(reverse ? x > axle.front : x < axle.rear);
      assert.ok(Math.abs(z) >= axle.halfTrack && Math.abs(z) < axle.halfTrack + 0.2);
      sides.add(Math.sign(z));
    }
    assert.equal(sides.size, 2);
  }
  const fleet = Array.from({ length: 20 }, (_, i) => ({ key: String(i), pose, distance2: 1 }));
  for (let i = 0; i < 10; i++) {
    spray.traffic(fleet, 0.1, 1, () => 1);
    spray.update(0.1);
    assert.ok(geometry.instanceCount <= TYRE_SPRAY.capacity - TYRE_SPRAY.reserveForHero);
  }
});

test('spray survives an ending shower but skips stationary, covered, distant and wheelless traffic', () => {
  const { spray, geometry } = fixture();
  assert.equal(sprayWater(1, 0), 1);
  assert.equal(sprayWater(0, 0), 0);
  const water = sprayWater(0, 0.91);
  assert.ok(water > 0 && water < 1);
  const bare = { x: 1, y: 0, z: 1, yaw: 0, speed: 22 };
  const car = { ...bare, axle: { halfTrack: 0.87, front: 1.3, rear: -1.37 } };
  const moving = { key: 'a', pose: car, distance2: 2 };
  spray.traffic([moving], 0.1, 0, () => 1);
  spray.traffic([moving], 0.1, water, () => 0);
  spray.traffic([
    { ...moving, pose: bare },
    { ...moving, pose: { ...car, speed: 0 } },
    { ...moving, distance2: 99 ** 2 },
  ], 0.1, water, () => 1);
  spray.update(0.1);
  assert.equal(geometry.instanceCount, 0);
  spray.traffic([moving], 0.1, water, () => 1);
  spray.update(0.1);
  assert.ok(geometry.instanceCount > 0);
});
