import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PropertyBinding } from 'three';
import { loadCharacterAssetsFromDisk, parseCharacterGlb } from '../../test/character-rig.ts';
import { CHARACTER_SPEC, bodyWithoutEquipmentArms, upperBodyClip } from './character-assets.ts';
import { MOTION_DATA } from '../../sim/motion-data.ts';
import { measureFor, mergeMotionLibraries, readMotionLibrary, type Take } from './motion-library.ts';
import { cycleKey, samplePhase } from './eight-way.ts';
import { TIER_NAMES } from './locomotion.ts';

const raw = readFileSync('public/models/motion.bin');
const lock = JSON.parse(readFileSync('blender/motion-sources.json', 'utf8')) as Record<string, {
  sha256: string; rig: string; license: string; take: string; author: string; url: string;
}>;
const bytes = Uint8Array.from(raw).buffer;
const library = readMotionLibrary(bytes);

test('every packed skeletal track matches its source record and approved performance digest', () => {
  let offset = 4 + raw.readUInt32LE(0);
  const { bones, clips } = JSON.parse(raw.toString('utf8', 4, offset)) as { bones: string[]; clips: Take[] };
  assert.equal(new Set(bones).size, 22);
  assert.equal(library.size, clips.length);
  assert.deepEqual(new Set(clips.map(c => c.source)), new Set(Object.keys(lock)));
  for (const take of clips) {
    const source = lock[take.source];
    assert.ok(source?.author && source.take && source.url.startsWith('https://'), take.name);
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert.equal(source.sha256, take.sha256);
    assert.ok(source.rig === 'UAL' && source.license === 'CC0-1.0' && take.source.endsWith('.glb')
      || source.rig === '100STYLE' && source.license === 'CC-BY-4.0' && take.source.endsWith('.bvh'));
    const end = offset + take.frames * (13 + bones.length * 4) * 4;
    assert.equal(createHash('sha256').update(raw.subarray(offset, end)).digest('hex'), take.digest, take.name);
    const motion = library.get(take.name);
    assert.ok(motion);
    assert.ok(motion.clip.tracks.every(track => track.values.every(Number.isFinite)));
    assert.ok(motion.poses.every(p => Number.isFinite(p.yaw) && Number.isFinite(p.velocity.length())));
    offset = end;
  }
  assert.equal(offset, raw.byteLength);
  assert.throws(() => readMotionLibrary(bytes.slice(0, bytes.byteLength - 1)));
});

test('all four eight-way sets contain independent takes with unshared source frames and advancing support curves', () => {
  const takes: Take[] = [];
  const channels = new Set<string>();
  const directions = ['F', 'FR', 'R', 'BR', 'B', 'BL', 'L', 'FL'] as const;
  for (const tier of TIER_NAMES) for (const direction of directions) {
    const key = cycleKey(tier, direction);
    const motion = library.get(key);
    assert.ok(motion);
    const { take, clip } = motion;
    for (const prior of takes) {
      if (prior.sha256 !== take.sha256) continue;
      assert.ok(prior.start + prior.frames <= take.start || take.start + take.frames <= prior.start, key);
    }
    takes.push(take);
    const skeletal = clip.tracks.filter(t => /^DEF-(shin|thigh|foot|spine|upper_arm)/.test(t.name));
    assert.ok(skeletal.length >= 11);
    const digest = createHash('sha256');
    for (const track of skeletal) digest.update(new Uint8Array(track.values.buffer, track.values.byteOffset, track.values.byteLength));
    channels.add(digest.digest('hex'));
    const [length, seconds, l, durationL, r, durationR, duty] = MOTION_DATA[key];
    assert.ok(Math.abs(seconds - clip.duration) < 0.00001);
    assert.ok(length > 0 && length <= take.distance + 0.00001);
    assert.deepEqual(take.contacts, [l, durationL, r, durationR]);
    let previous = samplePhase(key, 0, duty), cycle = 0;
    for (let i = 1; i <= 240; i++) {
      const next = samplePhase(key, i / 240, duty);
      const delta = (next - previous + 1) % 1;
      assert.ok(delta < 0.06, key + ' jumped by ' + delta);
      cycle += delta;
      previous = next;
    }
    assert.ok(Math.abs(cycle - 1) < 0.00001, key);
  }
  assert.equal(channels.size, 32);
});

test('the motion selector consumes sourced tracks without constructing replacement cycles', () => {
  for (const file of ['eight-way', 'locomotion']) {
    const code = readFileSync('src/character/' + file + '.ts', 'utf8');
    assert.doesNotMatch(code, /KeyframeTrack|new (?:THREE\.)?AnimationClip|\.setFromEuler\(/);
  }
  const importer = readFileSync('blender/build_motion.py', 'utf8');
  assert.doesNotMatch(importer, /(?:math|np)\.(?:sin|cos)\(/);
});

test('the full capture binds to GLTFLoader nodes and only the locomotion layer owns the shoulders', async () => {
  const { template } = await loadCharacterAssetsFromDisk();
  const walk = library.get('walk_F')?.clip;
  assert.ok(walk);
  const body = new Set(bodyWithoutEquipmentArms(walk).tracks.map(tr => tr.name));
  const arms = new Set(upperBodyClip(walk).tracks.map(tr => tr.name));
  for (const track of walk.tracks) {
    const name = PropertyBinding.parseTrackName(track.name).nodeName;
    assert.ok(template.getObjectByName(name), track.name);
    assert.notEqual(body.has(track.name), arms.has(track.name));
  }
  for (const side of ['L', 'R']) {
    assert.ok(body.has('DEF-shoulder' + side + '.quaternion'));
    assert.ok(arms.has('DEF-upper_arm' + side + '.quaternion'));
  }
});

test('the checked-in full action library is intact and jump playback is independent of distance', async () => {
  const { animations } = await parseCharacterGlb(CHARACTER_SPEC.ual2Url);
  const actions = new Set(animations.map(a => a.name));
  assert.ok(actions.size >= 31);
  for (const name of ['Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Fwd_Loop', 'Sitting_Exit', 'LayToIdle']) {
    assert.ok(actions.has(name), name);
  }
  assert.equal(Object.keys(MOTION_DATA).length, 33);
  for (const name of ['jump_start', 'jump_loop', 'jump_land']) {
    assert.ok(library.has(name));
    assert.ok(!Object.hasOwn(MOTION_DATA, name));
  }
});

test('local motion overlays override base clips and supply embedded stride measurements', () => {
  const baseWalk = library.get('walk_F');
  assert.ok(baseWalk);
  const customMeasure = [1.89, 1.0, 0.25, 0.5, 0.75, 0.5, 0.42, ...MOTION_DATA.walk_F.slice(7)];
  const overlay = new Map([
    ['rifle_walk_F', {
      ...baseWalk,
      take: { ...baseWalk.take, name: 'rifle_walk_F', distance: 1.89, measure: customMeasure },
    }],
  ]);
  const merged = mergeMotionLibraries(library, overlay);
  assert.equal(merged.size, library.size + 1);
  assert.equal(measureFor(merged, 'rifle_walk_F')?.[0], 1.89);
  assert.equal(measureFor(merged, 'walk_F')?.[0], MOTION_DATA.walk_F[0]);
});
