import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import { MOVE, createPlayerState } from '../../sim/player.ts';
import { wrapAngle } from '../../sim/math.ts';
import { loadCharacterAssetsFromDisk, parseCharacterGlb } from '../../test/character-rig.ts';
import { buildCharacterAssets, CHARACTER_SPEC } from './character-assets.ts';
import { CharacterRig, type CharacterUpdateContext } from './character-view.ts';
import { FOOT_SIDES, type FootSide } from './gait.ts';
import { mergeMotionLibraries, readMotionLibrary } from './motion-library.ts';

async function character() {
  const scene = new THREE.Scene();
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), scene);
  const player = createPlayerState(0, 0, 0);
  const frame = (options: Partial<CharacterUpdateContext> = {}) => {
    rig.update({
      dt: 1 / 60, player, weapon: 'ar', activeHeal: null, hammerActive: false, hammerSwing: 0,
      ads: false, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground: null, ...options,
    });
    scene.updateMatrixWorld(true);
  };
  const bone = (name: string) => {
    const joint = scene.getObjectByName(name) ?? scene.getObjectByName(name.replace(/\.([LR])$/, '$1'));
    assert.ok(joint, name);
    return joint;
  };
  const position = (name: string) => bone(name).getWorldPosition(new THREE.Vector3());
  return { rig, player, frame, scene, bone, position };
}

function soleSamples(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const points: { mesh: THREE.SkinnedMesh; index: number; side: FootSide }[] = [];
  const point = new THREE.Vector3();
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.SkinnedMesh)) return;
    const count = mesh.geometry.getAttribute('position').count;
    for (let index = 0; index < count; index++) {
      mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
      if (point.y < 0.1) points.push({ mesh, index, side: point.x > 0 ? 'L' : 'R' });
    }
  });
  assert.ok(points.length > 100);
  return (floor: (x: number, z: number) => number) => {
    const clearance = { L: Infinity, R: Infinity };
    for (const { mesh, index, side } of points) {
      mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
      clearance[side] = Math.min(clearance[side], point.y - floor(point.x, point.z));
    }
    return clearance;
  };
}

test('the skinned soles reach both levels at a curb with the capsule on either side', async () => {
  const { rig, player, frame } = await character();
  const measure = soleSamples(rig.root);
  const floor = (x: number) => x > 0 ? 0.17 : 0;
  for (const y of [0, 0.17]) {
    player.y = y;
    for (let i = 0; i < 25; i++) {
      frame({ ground: floor });
      for (const clearance of Object.values(measure(floor))) {
        assert.ok(clearance >= -0.001 && clearance < 0.01, String(clearance));
      }
    }
  }
});

test('running, crouching and reversing at 22 and 60 fps keep the boot mesh out of the pavement', async () => {
  for (const hz of [22, 60]) {
    const { rig, player, frame } = await character();
    const measure = soleSamples(rig.root);
    for (const [vx, vz, crouched, ads] of [[0, 4.7, false, false], [0, 6.4, false, false], [4.7, 0, false, false], [-4.7, 0, false, true], [0, -1.75, true, false], [0, 0, false, false]] as const) {
      Object.assign(player, { vx, vz, crouched, sprinting: vz > 5.5 });
      for (let i = 0; i < hz; i++) {
        player.x += vx / hz;
        player.z += vz / hz;
        frame({ dt: 1 / hz, ads });
        const soles = measure(() => 0);
        for (const side of FOOT_SIDES) {
          assert.ok(soles[side] > -0.003, `${hz} fps ${side}: ${soles[side]}`);
          if (rig.gaitContact[side]) assert.ok(soles[side] < 0.06, `${hz} fps: ${soles[side]}`);
        }
        if (vx && i > hz * 0.6) {
          if (ads) assert.ok(Math.abs(rig.facingYaw) < Math.PI / 6);
          else assert.ok(Math.abs(wrapAngle(rig.facingYaw - Math.atan2(vx, vz))) < 0.25);
        }
      }
    }
  }
});

test('the gaze follows pitch and yaw in a crouch while small turns keep both boots planted', async () => {
  const { frame, position, player, bone } = await character();
  player.crouched = true;
  frame();
  const planted = position('DEF-toe.L');
  player.yaw = 0.43;
  player.pitch = 0.51;
  for (let i = 0; i < 30; i++) frame({ ads: true });
  const look = bone('DEF-head').getWorldDirection(new THREE.Vector3());
  assert.ok(Math.abs(Math.asin(look.y) - player.pitch) < 0.07);
  assert.ok(Math.abs(Math.atan2(look.x, look.z) - player.yaw) < 0.04);
  assert.ok(position('DEF-toe.L').distanceTo(planted) < 0.004);
  assert.ok(position('DEF-head').y < 1.28);
});

test('the hands follow the equipped model, reload moves the magazine and a swap changes meshes at the low point', async () => {
  const { frame, scene, position, rig, bone } = await character();
  for (let i = 0; i < 40; i++) frame();
  const reach = (hand: string) => position(hand).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(bone(hand).getWorldQuaternion(new THREE.Quaternion())), 0.106);
  const ready = rig.muzzleWorld(new THREE.Vector3());
  for (const ads of [true, false]) {
    for (let i = 0; i < 30; i++) frame({ ads });
    const support = reach('DEF-hand.L').sub(position('ar_support_L'));
    assert.ok(Math.hypot(support.x, support.y) < 0.014 && Math.abs(support.z) < 0.04);
    assert.ok(reach('DEF-hand.R').distanceTo(position('ar_grip_R')) < 0.01);
  }
  const home = bone('ar_mag').position.clone();
  frame({ reloading: true, reloadProgress: 0.45 });
  assert.ok(bone('ar_mag').position.distanceTo(home) > 0.18);
  frame();
  assert.ok(bone('ar_mag').position.distanceTo(home) < 0.001);
  frame({ weapon: 'shotgun' });
  assert.ok(scene.getObjectByName('ar'));
  for (let i = 0; i < 12 && scene.getObjectByName('ar'); i++) frame({ weapon: 'shotgun' });
  assert.ok(scene.getObjectByName('shotgun'));
  assert.ok(rig.muzzleWorld(new THREE.Vector3()).y < ready.y - 0.6);
  for (let i = 0; i < 40; i++) frame({ weapon: 'shotgun' });
  assert.ok(Math.abs(rig.muzzleWorld(new THREE.Vector3()).y - ready.y) < 0.06);
});

test('the pivot step keeps the boots and knees on their own side through a fast turn', async () => {
  for (const hz of [22, 60]) {
    const { rig, player, frame, position } = await character();
    frame();
    for (const direction of [1, -1]) {
      const start = player.yaw;
      for (let i = 1; i <= hz; i++) {
        player.yaw = start + direction * Math.min(Math.PI, 20 * i / hz);
        frame({ dt: 1 / hz });
        const left = new THREE.Vector3(Math.cos(rig.facingYaw), 0, -Math.sin(rig.facingYaw));
        for (const joint of ['foot', 'shin']) {
          const separation = position('DEF-' + joint + '.L').sub(position('DEF-' + joint + '.R')).dot(left);
          assert.ok(separation > 0.12, joint + ' ' + separation);
        }
      }
    }
  }
});

test('an armed runner drives the chest, clears the ground and stays in a narrow lane across eight directions at 22 fps', async () => {
  const { player, frame, position } = await character();
  const dt = 1 / 22;
  for (let i = 0; i < 8; i++) {
    const yaw = i * Math.PI / 4, speed = i >= 3 && i <= 5 ? 4.6 : 5.4;
    const direction = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const across = new THREE.Vector3(direction.z, 0, -direction.x);
    Object.assign(player, { vx: speed * direction.x, vz: speed * direction.z, wishing: true });
    const heights: number[] = [], twist: number[] = [];
    let reach = 0, lift = 0;
    for (let f = 0; f < 46; f++) {
      player.x += dt * player.vx;
      player.z += dt * player.vz;
      frame({ dt });
      if (f < 17) continue;
      const feet = position('DEF-footL').sub(position('DEF-footR'));
      const pelvis = position('DEF-hips');
      heights.push(pelvis.y);
      twist.push(position('DEF-upper_armL').z - position('DEF-upper_armR').z);
      lift = Math.max(lift, Math.abs(feet.y));
      reach = Math.max(reach, Math.abs(feet.dot(direction)));
      assert.ok(Math.abs(feet.dot(across)) < 0.30);
      if (i === 0 || i === 1 || i === 7) assert.ok(position('DEF-spine003').sub(pelvis).dot(direction) > 0.045);
    }
    assert.ok(lift > 0.14 && reach > 0.4, String(i));
    assert.ok(Math.max(...heights) - Math.min(...heights) > 0.035);
    if (i === 0) assert.ok(Math.max(...twist) - Math.min(...twist) > 0.055);
  }
});

test('stepping out of a car restores standing scale without lifting the soles off the street', async () => {
  const { player, frame, rig } = await character();
  const soles = soleSamples(rig.root);
  player.mode = { kind: 'driving', vehicleId: 1 };
  for (let i = 0; i < 36; i++) frame();
  player.mode = { kind: 'on-foot' };
  for (let i = 0; i < 18; i++) {
    frame();
    if (i === 0) assert.ok(rig.root.scale.y < 0.92);
    for (const height of Object.values(soles(() => 0))) assert.ok(height >= -0.002 && height < 0.008, String(height));
  }
});

test('standing at ease moves the waist, hands, lids and gaze while the boots stay put', async () => {
  const { rig, frame, position, bone } = await character();
  const face = bone('Head'), eyes = bone('Eyes');
  assert.ok(face instanceof THREE.SkinnedMesh && eyes instanceof THREE.SkinnedMesh);
  const upper = face.userData['upperLid'], lower = face.userData['lowerLid'];
  assert.ok(Number.isInteger(upper) && Number.isInteger(lower) && upper !== lower);
  const positions = face.geometry.getAttribute('position');
  assert.ok(positions.getY(upper) - positions.getY(lower) > 0.005);
  assert.equal(eyes.material.name, 'Iris');
  const heights: number[] = [], looks: number[] = [], wrists: number[] = [];
  let closed = false, opened = false;
  const toe = new THREE.Vector3(), vertex = new THREE.Vector3();
  for (let i = 0; i < 165; i++) {
    frame({ dt: 1 / 30, weapon: null });
    if (i < 30) continue;
    if (i === 30) toe.copy(position('DEF-toeL'));
    assert.ok(position('DEF-toeL').distanceTo(toe) < 0.004);
    heights.push(position('DEF-hips').y);
    for (const side of FOOT_SIDES) {
      const knee = position('DEF-shin' + side);
      const thigh = position('DEF-thigh' + side).sub(knee);
      const shin = knee.sub(position('DEF-foot' + side));
      const flexion = THREE.MathUtils.radToDeg(thigh.angleTo(shin));
      assert.ok(flexion > 5 && flexion < 26, String(flexion));
    }
    wrists.push(position('DEF-handR').x);
    looks.push(eyes.morphTargetInfluences?.[0] ?? 0);
    if ((face.morphTargetInfluences?.[0] ?? 0) > 0.99) {
      const top = face.getVertexPosition(upper, vertex).y;
      const bottom = face.getVertexPosition(lower, vertex).y;
      assert.ok(Math.abs(top - bottom) < 0.003);
      assert.ok((eyes.morphTargetInfluences?.[1] ?? 0) > 0.99);
      closed = true;
    } else if (closed && face.morphTargetInfluences?.[0] === 0) opened = true;
  }
  assert.ok(opened);
  const range = (values: number[]) => Math.max(...values) - Math.min(...values);
  assert.ok(range(heights) > 0.003 && range(heights) < 0.04, String(range(heights)));
  assert.ok(range(looks) > 0.2);
  assert.ok(wrists.length > 0 && rig.root.visible);
});

test('standing and running jumps lift cleanly through flight and settle on touchdown', async () => {
  const { player, frame, position } = await character();
  const step = () => frame({ dt: 1 / 30, weapon: null });
  for (const speed of [0, MOVE.walkSpeed]) {
    for (let i = 0; i < 20; i++) step();
    let maxAnkleY = 0;
    for (let i = 1; i <= 22; i++) {
      const t = i / 30;
      Object.assign(player, {
        jumpEvent: i === 1,
        grounded: false,
        airTime: t,
        vy: MOVE.jumpSpeed - MOVE.gravity * t,
        y: Math.max(0, t * (MOVE.jumpSpeed - 0.5 * MOVE.gravity * t)),
        vz: speed,
      });
      player.z += speed / 30;
      step();
      maxAnkleY = Math.max(maxAnkleY, position('DEF-footL').y - player.y, position('DEF-footR').y - player.y);
    }
    assert.ok(maxAnkleY > 0.14, String(maxAnkleY));
    Object.assign(player, { grounded: true, y: 0, airTime: 0, vy: 0, vz: 0, landSpeed: MOVE.jumpSpeed });
    for (let i = 0; i < 18; i++) step();
    for (const side of FOOT_SIDES) assert.ok(position('DEF-foot' + side).y < 0.12);
  }
});

test('pruning releases all cloned surfaces and the skeleton but leaves shared accessories intact', async () => {
  const scene = new THREE.Scene(), assets = await loadCharacterAssetsFromDisk();
  const source = new THREE.MeshBasicMaterial(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), [source, source]);
  mesh.name = 'StaticClothing';
  assets.template.add(mesh);
  const rig = new CharacterRig(assets, scene);
  const clothing = rig.root.getObjectByName(mesh.name), face = rig.root.getObjectByName('Head');
  assert.ok(clothing instanceof THREE.Mesh && Array.isArray(clothing.material) && face instanceof THREE.SkinnedMesh);
  const extra = new THREE.Mesh(mesh.geometry, source);
  clothing.add(extra);
  let shared = 0, released = 0;
  source.addEventListener('dispose', () => { shared++; });
  face.skeleton.computeBoneTexture();
  assert.ok(face.skeleton.boneTexture);
  for (const resource of [...clothing.material, face.material, face.skeleton.boneTexture]) {
    resource.addEventListener('dispose', () => { released++; });
  }
  rig.dispose(scene);
  assert.equal(face.skeleton.boneTexture, null);
  assert.equal(released, 4);
  assert.equal(shared, 0);
  assets.template.remove(mesh);
  mesh.geometry.dispose();
  source.dispose();
});

test('a side run spends half its cycle supporting weight and reverses without a pelvis snap', async () => {
  for (const hz of [22, 60]) {
    const { rig, player, frame, position } = await character();
    let support = 0, previous = 0, peak = 0;
    for (let i = 0; i < 3 * hz; i++) {
      player.vx = i < hz * 2 ? 5.4 : -5.4;
      player.x += player.vx / hz;
      frame({ dt: 1 / hz });
      const height = position('DEF-head').y;
      if (i >= hz && i < 2 * hz && (rig.gaitContact.L || rig.gaitContact.R)) support++;
      if (i >= hz) peak = Math.max(peak, Math.abs(height - previous));
      previous = height;
    }
    assert.ok(support >= hz * 0.44, String(support));
    assert.ok(peak < 0.085, String(peak));
  }
});

test('jump and crouch keep head movement continuous relative to the moving capsule', async () => {
  const { player, frame, position } = await character();
  let last = 0;
  for (let i = 0; i < 200; i++) {
    const t = (i - 30) / 60;
    player.grounded = t < 0 || t >= 0.7;
    player.vy = player.grounded ? 0 : 7 - 20 * t;
    player.airTime = player.grounded ? 0 : t;
    player.y = player.grounded ? 0 : t * (7 - 10 * t);
    player.jumpEvent = i === 30;
    player.landSpeed = i === 72 ? 7 : 0;
    player.crouched = i > 100 && i < 155;
    frame();
    const height = position('DEF-head').y - player.y;
    if (i > 15) assert.ok(Math.abs(height - last) < 0.055, String(i) + ' ' + (height - last));
    last = height;
  }
});

test('a fall across the curb keeps the head, clothing and limbs above both surfaces', async () => {
  await RAPIER.init();
  const { rig, player, frame } = await character();
  player.grounded = true;
  const point = new THREE.Vector3();
  const ground = (_x: number, _y: number, z: number) => z > 0.24 ? 0.16 : 0;
  for (const pitch of [1.6, -1.5]) {
    player.ragdoll = { timer: 1.9, elapsed: 0.7, roll: 0.6, pitch, spin: 0, ejected: true };
    for (let i = 0; i < 8; i++) frame({ ground, weapon: null });
    let deepest = Infinity;
    rig.root.traverseVisible(mesh => {
      if (!(mesh instanceof THREE.SkinnedMesh)) return;
      for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
        deepest = Math.min(deepest, point.y - ground(point.x, point.y, point.z));
      }
    });
    assert.ok(deepest >= -0.005 && deepest < 0.035, String(deepest));
  }
});

test('the phone is raised with the wrist and stowed when the screen closes', async () => {
  const { frame, position, bone, player } = await character();
  player.grounded = true;
  for (let i = 0; i < 25; i++) frame({ phone: true, weapon: null });
  assert.ok(position('Handset').distanceTo(position('DEF-hand.R')) < 0.12);
  assert.ok(position('Handset').z > 0.2);
  frame();
  assert.equal(bone('Handset').visible, false);
});

test('walk, crouch, aim strafe and run keep boots grounded without unnatural leg splits', async () => {
  for (const hz of [22, 60]) {
    const { frame, position, player, rig } = await character();
    const soles = soleSamples(rig.root);
    for (const [speed, crouched, ads] of [[1.55, false, false], [-1.75, true, false], [2.1, false, true], [-4.7, false, false], [4.7, false, false]] as const) {
      player.vx = speed;
      player.wishing = true;
      player.crouched = crouched;
      for (let i = 0; i < hz * 2; i++) {
        player.x += speed / hz;
        frame({ dt: 1 / hz, ads });
        if (i < hz * 0.6) continue;
        const spread = position('DEF-foot.L').distanceTo(position('DEF-foot.R'));
        assert.ok(spread < 0.85, [speed, hz, spread].join(' '));
        for (const height of Object.values(soles(() => 0))) assert.ok(height > -0.003, [speed, hz, height].join(' '));
      }
    }
  }
});

test('forward strides preserve natural toe roll, swing clearance and arm-leg opposition', async () => {
  for (const weapon of ['ar', null] as const) {
    const { frame, player, position, bone } = await character();
    const toeL = bone('DEF-toeL');
    const restToe = toeL.quaternion.clone();
    player.vz = weapon ? MOVE.walkSpeed : MOVE.sprintSpeed;
    player.sprinting = !weapon;
    player.wishing = true;
    let minToe = Infinity, maxToe = -Infinity, lift = 0, opposition = 0, samples = 0;
    for (let i = 0; i < 144; i++) {
      player.z += player.vz / 60;
      frame({ weapon });
      if (i < 36) continue;
      const ankle = position('DEF-footL');
      const knee = position('DEF-shinL').sub(position('DEF-shinR')).z;
      const wrist = position('DEF-handR').sub(position('DEF-handL')).z;
      if (Math.abs(knee) > 0.16) {
        samples++;
        if (knee * wrist > 0) opposition++;
      }
      lift = Math.max(lift, ankle.y - player.y);
      const flex = toeL.quaternion.angleTo(restToe);
      minToe = Math.min(minToe, flex);
      maxToe = Math.max(maxToe, flex);
    }
    assert.ok(maxToe - minToe > 0.12, String(maxToe - minToe));
    assert.ok(lift > 0.24, String(lift));
    if (!weapon) assert.ok(samples > 15 && opposition > samples * 0.65, [opposition, samples].join(' '));
  }
});

test('sprinting into a slide and pushing up into a crouch keeps the shoes clear without a head snap', async () => {
  for (const hz of [22, 30, 60]) {
    const { rig, player, frame, position, bone, scene } = await character();
    const shoes = bone('Footwear'), vertex = new THREE.Vector3();
    assert.ok(shoes instanceof THREE.SkinnedMesh);
    const count = shoes.geometry.getAttribute('position').count;
    for (const weapon of [null, 'ar'] as const) {
      let head = 0, lowest = Infinity, peak = 0, floor = Infinity;
      for (let i = -Math.round(hz * 0.7); i < hz * 1.4; i++) {
        const t = i / hz;
        player.wishing = true;
        player.sprinting = t < 0;
        player.sliding = t >= 0 && t < 0.85;
        player.crouched = t >= 0 && t < 1.2;
        player.vz = player.sprinting ? MOVE.sprintSpeed : player.sliding
          ? MOVE.slideStartSpeed - t * MOVE.slideDecay : player.crouched ? MOVE.crouchSpeed : MOVE.walkSpeed;
        player.z += player.vz / hz;
        frame({ dt: 1 / hz, weapon, ground: () => 0 });
        const y = position('DEF-head').y;
        if (t >= 0) {
          lowest = Math.min(lowest, y);
          peak = Math.max(peak, Math.abs(y - head) * hz);
          for (let j = 0; j < count; j++) {
            shoes.getVertexPosition(j, vertex).applyMatrix4(shoes.matrixWorld);
            floor = Math.min(floor, vertex.y);
          }
          if (weapon && t > 0.48 && t < 0.8) {
            const contact = position('DEF-hand.R').addScaledVector(new THREE.Vector3(0, 1, 0)
              .applyQuaternion(bone('DEF-hand.R').getWorldQuaternion(new THREE.Quaternion())), 0.106);
            assert.ok(contact.distanceTo(position('ar_grip_R')) < 0.015, String(t));
          }
        }
        head = y;
      }
      assert.ok(floor >= -0.001, String(floor));
      assert.ok(lowest < 0.62 && head > 1.25, String([lowest, head]));
      assert.ok(peak < 6.5, String([weapon, hz, peak]));
    }
    rig.dispose(scene);
  }
});


test('stowing the handset eases the wrist back into idle or a new draw', async () => {
  for (const weapon of [null, 'ar'] as const) {
    const { frame, position, rig, scene } = await character();
    for (let i = 0; i < 25; i++) frame({ phone: true, weapon: null });
    let wrist = position('DEF-handR'), peak = 0;
    for (let i = 0; i < 24; i++) {
      frame({ weapon });
      const next = position('DEF-handR');
      peak = Math.max(peak, next.distanceTo(wrist));
      wrist = next;
    }
    assert.ok(peak < 0.14, String([weapon, peak]));
    rig.dispose(scene);
  }
});

test('gestures, tool use and collapse keep the visible soles above street level', async () => {
  const { rig, frame, player, bone, scene, position } = await character();
  const mesh = bone('Footwear'), point = new THREE.Vector3();
  assert.ok(mesh instanceof THREE.SkinnedMesh);
  const count = mesh.geometry.getAttribute('position').count;
  let minimum = Infinity, handStep = 0;
  const step = (hammerActive = false) => {
    const wrist = position('DEF-handR');
    frame({ dt: 1 / 30, ground: () => 0, weapon: null, hammerActive });
    for (let j = 0; j < count; j++) {
      mesh.getVertexPosition(j, point).applyMatrix4(mesh.matrixWorld);
      minimum = Math.min(minimum, point.y);
    }
    return position('DEF-handR').distanceTo(wrist);
  };
  for (const gesture of ['fold', 'dance', 'talk'] as const) {
    for (let i = 0; i < 15; i++) step();
    player.gesture = gesture;
    for (let i = 0; i < 36; i++) step();
    player.gesture = null;
  }
  for (let i = 0; i < 25; i++) step();
  for (let i = 0; i < 30; i++) handStep = Math.max(handStep, step(i < 15));
  assert.ok(handStep < 0.2, String(handStep));
  player.alive = false;
  for (let i = 0; i < 46; i++) step();
  assert.ok(minimum > -0.001, String(minimum));
  rig.dispose(scene);
});

test('a jump, fresh draw and curb drop preserve the outgoing motion', async () => {
  for (const phone of [true, false]) {
    const { rig, frame, player, scene, position } = await character();
    for (let i = 0; i < 24; i++) frame({ phone, hammerActive: !phone, weapon: phone ? null : 'ar' });
    const wrist = position('DEF-handR');
    player.grounded = !phone;
    player.jumpEvent = phone;
    player.vy = phone ? MOVE.jumpSpeed : 0;
    frame();
    const shift = wrist.distanceTo(position('DEF-handR'));
    assert.ok(shift < 0.065, String([phone, shift]));
    rig.dispose(scene);
  }
  const { rig, frame, player, scene } = await character();
  player.sliding = player.crouched = true;
  for (let i = 0; i < 40; i++) frame({ weapon: null, ground: () => 0.17 });
  const raised = rig.root.position.y;
  frame({ weapon: null, ground: () => 0 });
  assert.ok(raised > 0.15 && rig.root.position.y < raised && rig.root.position.y > raised - 0.07);
  for (let i = 0; i < 20; i++) frame({ weapon: null, ground: () => 0 });
  assert.ok(rig.root.position.y < 0.09);
  rig.dispose(scene);
});

test('diagonal movement orients toward travel unarmed and keeps the chest on aim during ADS', async () => {
  const { player, frame, bone, rig } = await character();
  const soles = soleSamples(rig.root);
  const chest = bone('DEF-spine003'), q = new THREE.Quaternion();
  const across = new THREE.Vector3(1, 0, 0).applyQuaternion(chest.getWorldQuaternion(q).invert());
  for (const [weapon, ads, speed] of [[null, false, MOVE.casualSpeed], [null, false, MOVE.walkSpeed], ['ar', true, MOVE.adsSpeed]] as const) {
    for (const sign of [1, -1]) {
      const travelYaw = Math.atan2(sign * Math.SQRT1_2, Math.SQRT1_2);
      player.vx = sign * speed * Math.SQRT1_2;
      player.vz = speed * Math.SQRT1_2;
      player.sprinting = false;
      player.wishing = true;
      for (let i = 0; i < 90; i++) {
        player.x += player.vx / 60;
        player.z += player.vz / 60;
        frame({ weapon, ads, ground: () => 0 });
        if (i < 45) continue;
        for (const clearance of Object.values(soles(() => 0))) assert.ok(clearance > -0.003);
        const side = across.clone().applyQuaternion(chest.getWorldQuaternion(q));
        const chestYaw = Math.atan2(-side.z, side.x);
        if (ads) assert.ok(Math.abs(wrapAngle(chestYaw - player.yaw)) < 0.45);
        else assert.ok(Math.abs(wrapAngle(rig.facingYaw - travelYaw)) < 0.25);
      }
    }
  }
});

test('short lateral taps turn smoothly without leg splits and settle both boots flat on stop', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  for (const sign of [-1, 1]) for (const weapon of [null, 'ar'] as const) for (const ticks of [2, 5, 8, 16, 40]) {
    const scene = new THREE.Scene();
    const rig = new CharacterRig(assets, scene);
    const player = createPlayerState(0, 0, 0);
    const ankle = (name: string) => {
      const joint = scene.getObjectByName(name);
      assert.ok(joint);
      return joint.getWorldPosition(new THREE.Vector3());
    };
    for (let i = -18; i < ticks + 45; i++) {
      player.wishing = i >= 0 && i < ticks;
      const accel = MOVE.groundAccel / 60;
      player.vx = sign * Math.min(MOVE.walkSpeed, Math.max(0, Math.abs(player.vx) + (player.wishing ? accel : -accel)));
      player.x += player.vx / 60;
      rig.update({
        dt: 1 / 60, player, weapon, activeHeal: null, hammerActive: false, hammerSwing: 0, ads: false,
        reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => 0,
      });
      if (i < 0) continue;
      const left = ankle('DEF-footL'), right = ankle('DEF-footR');
      assert.ok(left.distanceTo(right) < 0.85, [sign, ticks, i, left.distanceTo(right)].join(' '));
      if (i === ticks + 44) assert.ok(Math.max(left.y, right.y) < 0.115, [sign, ticks, left.y, right.y].join(' '));
    }
    rig.dispose(scene);
  }
});

test('the pelvis settles on the slats with both boots planted through sitting and rising', async () => {
  const { player, frame, position } = await character();
  for (let i = 0; i < 24; i++) frame();
  player.mode = { kind: 'bench', index: 0, held: 0, path: [], look: 0, pause: 0, progress: 0, phase: 'sit', grade: 0 };
  let last = position('DEF-hips');
  for (let i = 0; i <= 180; i++) {
    const progress = Math.min(1, i / 52, (180 - i) / 44);
    player.mode.progress = progress;
    frame({ ground: () => 0 });
    const hips = position('DEF-hips');
    assert.ok(hips.distanceTo(last) < 0.05);
    last = hips;
    if (progress === 1) {
      assert.ok(Math.abs(hips.y - 0.535) < 0.021 && hips.z < -0.61);
      for (const side of FOOT_SIDES) assert.ok(position('DEF-foot' + side).y < 0.105);
    }
  }
});

test('a running lateral landing discards swing history before resuming a stride', async () => {
  const { player, frame, position, rig } = await character();
  const dt = 1 / 30;
  const sample = () => {
    player.x += player.vx * dt;
    player.z += player.vz * dt;
    frame({ dt, ground: () => 0 });
    return FOOT_SIDES.map(side => position('DEF-foot' + side).sub(rig.root.position));
  };
  player.vz = 4;
  player.wishing = true;
  for (let i = 0; i < 15; i++) sample();
  let prior = sample();
  const duration = 2 * MOVE.jumpSpeed / MOVE.gravity;
  for (let i = 1; i * dt < duration; i++) {
    const t = i * dt;
    Object.assign(player, {
      grounded: false, jumpEvent: i === 1, airTime: t, vy: MOVE.jumpSpeed - MOVE.gravity * t,
      y: t * (MOVE.jumpSpeed - MOVE.gravity * t / 2), vx: t < duration / 2 ? 0 : -3.18, vz: t < duration / 2 ? 4 : 0,
    });
    prior = sample();
  }
  Object.assign(player, { grounded: true, y: 0, vy: 0, airTime: 0, landSpeed: MOVE.jumpSpeed });
  for (let i = 0; i < 3; i++) {
    const feet = sample();
    for (const [j, foot] of feet.entries()) {
      const previous = prior[j];
      assert.ok(previous);
      assert.ok(foot.distanceTo(previous) < 0.245, `ankle jumped ${foot.distanceTo(previous)} m at landing frame ${i}`);
      assert.ok(foot.y < 0.36);
    }
    prior = feet;
  }
});

test('the head follows the local waterline when changing from treading to a forward stroke', async () => {
  const { player, frame, position } = await character();
  Object.assign(player, { swimming: true, grounded: false, y: -0.87 });
  for (let i = 0; i < 95; i++) {
    player.vz = i > 14 && i < 75 ? MOVE.swimSpeed : 0;
    player.z += player.vz / 30;
    const waterline = -0.32 + 0.12 * Math.sin(i / 9);
    frame({ dt: 1 / 30, waterline, weapon: null });
    const head = position('DEF-head').y;
    assert.ok(head > waterline - 0.08 && head < waterline + 0.19, String([i, head, waterline]));
    assert.equal(player.y, -0.87);
  }
});

test('a high collision plane cannot leave planted boots or a swimmer hovering over the surf', async () => {
  const { player, rig, frame, position } = await character();
  Object.assign(player, { grounded: true, y: -0.026 });
  for (let i = 0; i < 30; i++) frame({ shoreFloor: -0.45, ground: () => -0.45, weapon: null });
  assert.equal(rig.root.position.y, -0.45);
  for (const side of ['L', 'R']) assert.ok(position('DEF-toe.' + side).y < -0.32);
  player.swimming = true;
  let previous = position('DEF-head').y;
  for (let i = 0; i < 60; i++) {
    const waterline = -0.32 + 0.16 * Math.sin(i / 9);
    frame({ dt: 1 / 30, shoreFloor: -0.87, waterline, weapon: null });
    const head = position('DEF-head').y;
    assert.ok(head > waterline - 0.08 && (head < waterline + 0.19 || (i < 9 && head < previous)), String([i, head, waterline, previous]));
    previous = head;
    assert.equal(player.y, -0.026);
  }
});

test('ADS keeps the rifle clear of the head across standing, crouching, pitch and fast turns', async () => {
  const { player, frame, scene } = await character();
  const headMesh = scene.getObjectByName('Head');
  assert.ok(headMesh instanceof THREE.SkinnedMesh);
  const vertex = new THREE.Vector3();
  const invGun = new THREE.Matrix4();
  const cases = [
    { label: 'stand', patch: {}, frames: 35 },
    { label: 'stand pitch up', patch: { pitch: 0.65 }, frames: 35 },
    { label: 'stand pitch down', patch: { pitch: -0.65 }, frames: 35 },
    { label: 'crouch idle', patch: { crouched: true }, frames: 35 },
    { label: 'crouch strafe left', patch: { crouched: true, vx: 1.8, wishing: true }, frames: 35 },
    { label: 'crouch strafe right', patch: { crouched: true, vx: -1.8, wishing: true }, frames: 35 },
    { label: 'crouch pitch up', patch: { crouched: true, pitch: 0.55 }, frames: 35 },
    { label: 'fast snap turn', patch: { yaw: 1.4 }, frames: 5 },
  ] as const;
  for (const item of cases) {
    Object.assign(player, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, crouched: false, wishing: false, grounded: true, ...item.patch });
    for (let i = 0; i < item.frames; i++) frame({ ads: true, weapon: 'ar', ground: () => 0 });
    const gun = scene.getObjectByName('ar');
    assert.ok(gun && gun.parent);
    invGun.copy(gun.parent.matrixWorld).invert();
    let headClip = 0;
    const pos = headMesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      headMesh.getVertexPosition(i, vertex).applyMatrix4(headMesh.matrixWorld).applyMatrix4(invGun);
      if (Math.abs(vertex.x) < 0.026 && vertex.y > -0.08 && vertex.y < 0.12 && vertex.z > -0.384 && vertex.z < 0.55) headClip++;
    }
    assert.equal(headClip, 0, `${item.label} clipped ${headClip} head vertices`);
  }
});

test('standing ADS keeps the upper spine upright and shoulders level across idle and strafing', async () => {
  const { player, frame, bone } = await character();
  const chest = bone('DEF-spine003');
  const restUp = new THREE.Vector3(0, 1, 0).applyQuaternion(chest.getWorldQuaternion(new THREE.Quaternion()).invert());
  const up = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const cases = [
    { label: 'stand', vx: 0, vz: 0, wishing: false },
    { label: 'walk fwd', vx: 0, vz: 2.1, wishing: true },
    { label: 'strafe right', vx: -2.1, vz: 0, wishing: true },
    { label: 'strafe left', vx: 2.1, vz: 0, wishing: true },
    { label: 'walk back', vx: 0, vz: -2.1, wishing: true },
  ] as const;
  for (const c of cases) {
    Object.assign(player, { x: 0, y: 0, z: 0, vx: c.vx, vz: c.vz, yaw: 0, pitch: 0, crouched: false, wishing: c.wishing, grounded: true });
    for (let i = 0; i < 40; i++) {
      player.x += c.vx / 60;
      player.z += c.vz / 60;
      frame({ ads: true, weapon: 'ar', ground: () => 0 });
    }
    up.copy(restUp).applyQuaternion(chest.getWorldQuaternion(q));
    const fwdPitch = Math.atan2(up.z, Math.max(0.1, up.y));
    const sideRoll = Math.atan2(-up.x, Math.max(0.1, up.y));
    assert.ok(Math.abs(fwdPitch) < 0.18, `${c.label} ADS spine pitch out of upright range: ${fwdPitch}`);
    assert.ok(Math.abs(sideRoll) < 0.12, `${c.label} ADS shoulder roll too large: ${sideRoll}`);
  }
});

test('heroCharacter overlay equips only the primary player rig and falls back when empty', async () => {
  const [character, heroCharacter, animations] = await Promise.all([
    parseCharacterGlb(CHARACTER_SPEC.url),
    parseCharacterGlb(CHARACTER_SPEC.url),
    parseCharacterGlb(CHARACTER_SPEC.ual2Url),
  ]);
  const motions = readMotionLibrary(Uint8Array.from(readFileSync('public/' + CHARACTER_SPEC.motionUrl)).buffer);
  const marker = new THREE.Group();
  marker.name = 'HeroOverlayMarker';
  heroCharacter.scene.add(marker);

  const assets = buildCharacterAssets({ character, heroCharacter, animations, weapons: null, items: null, parachute: null, motions });
  const heroScene = new THREE.Scene(), npcScene = new THREE.Scene();
  const heroRig = new CharacterRig(assets, heroScene, undefined, undefined, 1);
  const npcRig = new CharacterRig(assets, npcScene, 0x3b82f6, undefined, 2);
  assert.ok(heroRig.root.getObjectByName('HeroOverlayMarker'));
  assert.equal(npcRig.root.getObjectByName('HeroOverlayMarker'), undefined);
  heroRig.dispose(heroScene);
  npcRig.dispose(npcScene);

  const emptyHero = { scene: new THREE.Group(), animations: [] };
  const fallbackAssets = buildCharacterAssets({ character: await parseCharacterGlb(CHARACTER_SPEC.url), heroCharacter: emptyHero, animations, weapons: null, items: null, parachute: null, motions });
  assert.equal(fallbackAssets.heroTemplate, undefined);
});

test('private Crypto hero GLB keeps Footwear grounded across idle, walk, and ADS', async (t) => {
  const cryptoPath = 'public/local/models/character-crypto.glb';
  if (!existsSync(cryptoPath)) {
    t.skip('private character-crypto.glb absent');
    return;
  }
  const [character, heroCharacter, animations, weapons] = await Promise.all([
    parseCharacterGlb(CHARACTER_SPEC.url),
    parseCharacterGlb('local/models/character-crypto.glb'),
    parseCharacterGlb(CHARACTER_SPEC.ual2Url),
    parseCharacterGlb(CHARACTER_SPEC.weaponsUrl),
  ]);
  const baseMotions = readMotionLibrary(Uint8Array.from(readFileSync('public/' + CHARACTER_SPEC.motionUrl)).buffer);
  const localMotionPath = 'public/local/models/motion-local.bin';
  const motions = existsSync(localMotionPath)
    ? mergeMotionLibraries(baseMotions, readMotionLibrary(Uint8Array.from(readFileSync(localMotionPath)).buffer, false))
    : baseMotions;
  const assets = buildCharacterAssets({ character, heroCharacter, animations, weapons, items: null, parachute: null, motions });
  const heroScene = new THREE.Scene();
  const heroRig = new CharacterRig(assets, heroScene, undefined, undefined, 1);
  const shoes = heroRig.root.getObjectByName('Footwear');
  assert.ok(heroRig.root.getObjectByName('CryptoBody'));
  assert.ok(shoes instanceof THREE.SkinnedMesh);
  const player = createPlayerState(0, 0, 0);
  const pt = new THREE.Vector3();
  for (const [vz, ads, weapon] of [[0, false, null], [MOVE.walkSpeed, false, null], [MOVE.adsSpeed, true, 'ar']] as const) {
    Object.assign(player, { x: 0, y: 0, z: 0, vx: 0, vz, wishing: vz > 0, grounded: true });
    for (let i = 0; i < 30; i++) {
      player.z += vz / 60;
      heroRig.update({
        dt: 1 / 60, player, weapon, activeHeal: null, hammerActive: false, hammerSwing: 0,
        ads, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => 0,
      });
    }
    heroRig.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
      shoes.getVertexPosition(j, pt).applyMatrix4(shoes.matrixWorld);
      if (pt.y < minY) minY = pt.y;
    }
    assert.ok(minY > -0.005, `hero footwear sank below floor: ${minY}`);
  }
  heroRig.dispose(heroScene);
});
