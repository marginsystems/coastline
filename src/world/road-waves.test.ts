import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { ROAD_WAVES as W, RoadWaves } from './road-waves.ts';

const drive = { dt: 0.08, speed: 18, track: 12, axle: -20 } as const;

function centre(cell: number): number {
  return (cell + 0.5) * W.pitch;
}

function texels(waves: RoadWaves): Uint8Array {
  const data = waves.texture.image.data;
  assert.ok(data instanceof Uint8Array);
  return data;
}

function sample(waves: RoadWaves, x: number, z: number) {
  const { region } = waves;
  assert.ok(region.z > 0);
  const i = Math.floor((centre(x) - region.x) * region.z * W.size);
  const j = Math.floor((centre(z) - region.y) * region.z * W.size);
  assert.ok(i >= 0 && i < W.size && j >= 0 && j < W.size);
  const data = texels(waves);
  const k = 2 * (j * W.size + i);
  const height = data[k], film = data[k + 1];
  assert.ok(height !== undefined && film !== undefined);
  return { height: height - 128, film };
}

function footprint(x = 0, z = 0): RoadWaves {
  const waves = new RoadWaves();
  waves.begin(0, 0, W.step, 1, null);
  waves.foot(new THREE.Vector3(centre(x), 0, centre(z)));
  waves.publish();
  return waves;
}

function axle(position: THREE.Vector3) {
  return {
    wheels: [-drive.track, drive.track].map(side => ({ x: side * W.pitch, z: drive.axle * W.pitch, rear: true })),
    localToWorld(x: number, y: number, z: number, out: THREE.Vector3) {
      return out.set(z, y, -x).add(position);
    },
  };
}

function roll(waves: RoadWaves, visual: ReturnType<typeof axle>, id: number, speed: number = drive.speed) {
  waves.begin(0, 0, drive.dt, 1, id);
  waves.drive(visual, speed, drive.dt);
  waves.publish();
}

test('foot pressure travels outwards symmetrically while displaced water refills at the contact', () => {
  const waves = footprint();
  assert.equal(waves.texture.format, THREE.RGFormat);
  assert.equal(waves.texture.magFilter, THREE.LinearFilter);
  const initial = sample(waves, 0, 0);
  assert.ok(initial.height < 0 && initial.film > 0);
  const radius = Math.ceil(W.footRadius / W.pitch) + 2;
  assert.deepEqual(sample(waves, radius, 0), { height: 0, film: 0 });
  let trough = 0, crest = 0;
  for (let i = 0; i < 24; i++) {
    waves.begin(0, 0, W.step, 1, null);
    waves.publish();
    const ripple = sample(waves, radius, 0);
    assert.deepEqual(sample(waves, -radius, 0), ripple);
    assert.deepEqual(sample(waves, 0, radius), ripple);
    assert.deepEqual(sample(waves, 0, -radius), ripple);
    assert.equal(ripple.film, 0);
    trough = Math.min(trough, ripple.height);
    crest = Math.max(crest, ripple.height);
  }
  assert.ok(trough < 0 && crest > 0);
  const settled = sample(waves, 0, 0);
  assert.ok(Math.abs(settled.height) < Math.abs(initial.height));
  assert.ok(settled.film > 0 && settled.film < initial.film);
});

test('fixed steps give identical fields across frame subdivisions and eventually stop publishing', () => {
  const whole = footprint(), split = footprint();
  for (let i = 0; i < 6; i++) {
    whole.begin(0, 0, W.step * 2, 1, null);
    split.begin(0, 0, W.step, 1, null);
    split.begin(0, 0, W.step, 1, null);
  }
  whole.publish();
  split.publish();
  assert.deepEqual(texels(whole), texels(split));
  const version = whole.texture.version;
  for (let i = 0; i <= Math.ceil(W.rest / W.maxFrame); i++) whole.begin(0, 0, W.maxFrame, 1, null);
  whole.publish();
  assert.equal(whole.region.z, 0);
  assert.equal(whole.texture.version, version);
});

test('the published field follows world positions through positive and negative scrolls on both axes', () => {
  const fixed = footprint(-19, 27), moving = footprint(-19, 27);
  const shift = W.shift + 5;
  const route = [[shift, shift], [-shift, shift], [-shift, -shift], [shift, -shift], [0, 0]] as const;
  for (const [x, z] of route) {
    fixed.begin(0, 0, W.step, 1, null);
    moving.begin(x * W.pitch, z * W.pitch, W.step, 1, null);
    fixed.publish();
    moving.publish();
    assert.equal(moving.region.x, (x - W.size / 2) * W.pitch);
    assert.equal(moving.region.y, (z - W.size / 2) * W.pitch);
    assert.deepEqual(sample(moving, -19, 27), sample(fixed, -19, 27));
    assert.deepEqual(sample(moving, -17, 26), sample(fixed, -17, 26));
  }
  assert.deepEqual(texels(moving), texels(fixed));
});

test('scrolling off an edge discards water instead of wrapping it onto the opposite side', () => {
  const waves = footprint(-W.size / 2 + 5, 0);
  waves.begin(W.shift * W.pitch, 0, W.step, 1, null);
  waves.publish();
  assert.ok(texels(waves).every((value, i) => value === (i % 2 ? 0 : 128)));
  waves.begin(W.size * W.pitch * 2, 0, W.step, 1, null);
  waves.publish();
  assert.equal(waves.region.z, 0);
});

test('distant waves evolve independently and new contacts recover after both leave the grid', () => {
  const both = footprint(-110, 108), single = footprint(72, -68);
  both.foot(new THREE.Vector3(centre(72), 0, centre(-68)));
  for (const waves of [both, single]) {
    for (let i = 0; i < 8; i++) waves.begin(0, 0, W.step, 1, null);
    waves.publish();
  }
  assert.deepEqual(sample(both, -110, 108), sample(single, 72, -68));
  assert.deepEqual(sample(both, 72, -68), sample(single, 72, -68));
  for (const waves of [both, single]) {
    waves.begin(55 * W.pitch, -55 * W.pitch, W.step, 1, null);
    waves.publish();
  }
  assert.ok(sample(both, 72, -68).film > 0);
  assert.deepEqual(texels(both), texels(single));

  both.begin(250 * W.pitch, -55 * W.pitch, W.step, 1, null);
  both.begin(0, 0, W.step, 1, null);
  both.foot(new THREE.Vector3(centre(0), 0, centre(0)));
  const fresh = footprint();
  for (const waves of [both, fresh]) {
    waves.begin(0, 0, W.step * 2, 1, null);
    waves.publish();
  }
  assert.deepEqual(texels(both), texels(fresh));
});

test('a moving, rotated axle draws two uninterrupted tyre paths and leaves the centre untouched', () => {
  const waves = new RoadWaves();
  const position = new THREE.Vector3(centre(0), 0, centre(0));
  const visual = axle(position);
  roll(waves, visual, 1);
  assert.equal(waves.region.z, 0);
  position.x += drive.speed * drive.dt;
  roll(waves, visual, 1);
  const cells = Math.round(drive.speed * drive.dt / W.pitch);
  for (let x = drive.axle; x <= drive.axle + cells; x++) {
    for (const z of [-drive.track, drive.track]) {
      const tyre = sample(waves, x, z);
      assert.ok(tyre.height < 0 && tyre.film > 0);
    }
    assert.deepEqual(sample(waves, x, 0), { height: 0, film: 0 });
  }
});

for (const gap of ['cover', 'vehicle id', 'visual swap', 'teleport', 'airtime', 'dry road'] as const) {
  test(`tyres restart without bridging a gap caused by ${gap}`, () => {
    const waves = new RoadWaves();
    const position = new THREE.Vector3(centre(0), 0, centre(0));
    let visual = axle(position);
    let id = 1;
    const version = waves.texture.version;
    roll(waves, visual, id);
    if (gap === 'cover') waves.begin(0, 0, drive.dt, 1, null);
    if (gap === 'vehicle id') id++;
    if (gap === 'visual swap') visual = axle(position);
    if (gap === 'teleport') position.x += 4;
    if (gap === 'airtime') {
      position.y = W.maxHeight + 1;
      position.x += 0.45;
      roll(waves, visual, id);
      position.y = 0;
    }
    if (gap === 'dry road') assert.equal(waves.begin(0, 0, drive.dt, 0, id), false);
    position.x += 0.45;
    roll(waves, visual, id);
    assert.equal(waves.region.z, 0);
    assert.equal(waves.texture.version, version);
    position.x += 0.45;
    roll(waves, visual, id);
    assert.ok(waves.region.z > 0 && waves.texture.version > version);
  });
}

test('dry ground disables existing waves and elevated feet and parked tyres cause no new uploads', () => {
  const waves = footprint();
  const version = waves.texture.version;
  assert.equal(waves.begin(0, 0, W.step, W.water, null), false);
  waves.publish();
  assert.equal(waves.region.z, 0);
  assert.equal(waves.begin(0, 0, W.step, 1, null), true);
  waves.foot(new THREE.Vector3(0, W.maxHeight + 1, 0));
  const position = new THREE.Vector3();
  const visual = axle(position);
  roll(waves, visual, 1);
  roll(waves, visual, 1);
  position.x += W.pitch;
  roll(waves, visual, 1, 0);
  assert.equal(waves.region.z, 0);
  assert.equal(waves.texture.version, version);
});

test('a frame without a new wave step reuses the texture unless the field has scrolled', () => {
  const waves = footprint();
  const first = waves.texture.version;
  waves.begin(0, 0, W.step / 3, 1, null);
  waves.publish();
  assert.equal(waves.texture.version, first);
  waves.begin(1, 0, W.step / 3, 1, null);
  waves.publish();
  assert.equal(waves.texture.version, first + 1);
  assert.ok(sample(waves, 0, 0).film > 0);
});
