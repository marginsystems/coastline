import { clamp, wrapAngle } from '../../../sim/math.ts';
import { MOTION_DATA } from '../../../sim/motion-data.ts';
import { turnSecondaryMotion } from '../../../sim/world/npc-motion.ts';
import { carLocalToWorld, VEHICLE_SIM } from '../../../sim/vehicles.ts';
import { measureFor } from '../../character/motion-library.ts';
import { choice, PLAYER_CUTS, styleFeatures } from '../../character/appearance.ts';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createEyelids } from '../../character/eyelids.ts';
import { makeCharacterReadable } from '../../character/surface.ts';
import { loadCharacterAssets, type CharacterAssets, type LoadedGltf } from '../../character/character-assets.ts';
import { CABIN, createCabinPose } from '../../character/cabin-pose.ts';
import { twoBoneIK, type LimbBones } from '../../character/ik.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { minSkinnedLocalY, packSkinSamples, type PackedSkinSamples } from '../../character/surface-contact.ts';
import { createRestingGroup } from '../../three-kit/freeze-static.ts';
import { poseOncePerTick } from '../../three-kit/pose-once.ts';
import type { CoastalPose } from './coastal-people.ts';
import { attachNpcAccessories, type AccessoryKit } from './npc-accessories.ts';
import type { NpcProfile } from './npc-profiles.ts';

const CAST = {
  url: 'models/civilians.glb',
  shirts: [0x5f91b5, 0xfff4df, 0xb33b45, 0x518f85, 0xb1c2e5, 0x464655, 0xecc477, 0x63686f],
  beach: [0xfbc27d, 0x59b9cb, 0xffeacf, 0x98d8c3, 0xe7867f],
  trousers: [0x9aacce, 0x837576, 0xf1dac0, 0x7496ad],
  man: ['short02', 'short04', 'short01'],
  woman: ['short03', 'ponytail01', 'braid01'],
  scrubs: 0x20babc, coat: 0xffffff, uniform: 0x165b7e,
  maleScale: 0.976, femaleScale: 0.955,
  heel: 0.09, toe: 0.018, clearance: 0.007, soleBand: 0.022,
  sitting: 0.155, ankleForward: 0.74, kneeHeight: 0.9,
  restWidth: 0.127, restStagger: 0.066, gaze: 0.37, glance: 0.13, nodPeriod: 11, foldRate: 0.76,
  blinkPeriod: 4.52, blinkClose: 0.065, blinkRelease: 0.1, blinkEnd: 0.21,
  jogStartSpeed: 1.85, jogFullSpeed: 2.55,
  maxLookYaw: 0.62,
  leashHand: [-0.31, 0.81, 0.26],
  leashElbow: [-0.46, 0.94, -0.14],
  leashIkWeight: 0.62,
  far: 25, distantHz: 18,
} as const;

type Frame = 'man' | 'woman';
export type CivilianStyle = 'street' | 'balcony' | 'seated' | 'beach' | 'nurse' | 'doctor' | 'driver';

export function shirtTint(style: CivilianStyle, packed: number) {
  if (style === 'doctor') return CAST.coat;
  if (style === 'nurse') return CAST.scrubs;
  return choice(style === 'street' || style === 'balcony' || style === 'driver' ? CAST.shirts : CAST.beach, packed >>> 13);
}

export function trouserTint(style: CivilianStyle, packed: number) {
  if (style === 'doctor') return CAST.uniform;
  if (style === 'nurse') return CAST.scrubs;
  return choice(CAST.trousers, packed >>> 10);
}

export function prepareCast(assets: CharacterAssets, file: LoadedGltf | null) {
  const clips = new Map(assets.clips);
  const hands = assets.clips.get('Sitting_Idle_Loop')?.tracks.filter((track) => /^DEF-(f_|thumb)/.test(track.name)) ?? [];
  for (const [key, sourceKey] of [['Idle_Loop', 'Idle_Loop'], ['Walk_Loop', 'walk_F'], ['Jog_Civilian', 'jog_F']] as const) {
    const source = assets.clips.get(sourceKey) ?? (key === 'Jog_Civilian' ? assets.clips.get('Jog_Fwd_Loop') : undefined);
    if (!source) continue;
    const tracks = source.tracks.filter((track) => !/^DEF-(f_|thumb)/.test(track.name));
    for (const hand of hands) tracks.push(new THREE.QuaternionKeyframeTrack(hand.name, [0], hand.values.slice(0, 4)));
    clips.set(key, new THREE.AnimationClip(key, source.duration, tracks));
  }
  for (const clip of file?.animations ?? []) {
    for (const track of clip.tracks) track.name = track.name.replace(/^man_/, '');
    if (clip.name === 'Idle_FoldArms_Loop') {
      const lower = clips.get('Idle_Loop')?.tracks.filter((tr) => /^(root|DEF-(hips|thigh|shin|foot|toe))/.test(tr.name)) ?? [];
      const still = lower.map((tr) => {
        const fixed = tr.clone();
        fixed.times = tr.times.slice(0, 1);
        fixed.values = tr.values.slice(0, tr.getValueSize());
        return fixed;
      });
      clip.tracks.push(...still);
    }
    clips.set(clip.name, clip);
  }
  const template = (frame: Frame) => {
    const group = file?.scene.getObjectByName(frame);
    if (!group) return assets.template;
    group.traverse((part) => { part.name = part.name.replace(/^(man|woman)_/, ''); });
    group.scale.setScalar(frame === 'man' ? CAST.maleScale : CAST.femaleScale);
    return group;
  };
  const walkStride = measureFor(assets.motions, 'walk_F')?.[0] ?? MOTION_DATA.walk_F[0];
  const jogStride = measureFor(assets.motions, 'jog_F')?.[0] ?? MOTION_DATA.jog_F[0];
  return {
    man: template('man'),
    woman: template('woman'),
    clips,
    stride: walkStride,
    jogStride,
    modular: !!file,
  };
}

type Cast = ReturnType<typeof prepareCast>;
let loading: Promise<Cast> | undefined;

export function loadCast(): Promise<Cast> {
  loading ??= Promise.all([loadCharacterAssets(), new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(CAST.url).catch((error: unknown) => {
    console.warn('Using the player model for civilians.', error);
    return null;
  })]).then(([assets, file]) => prepareCast(assets, file));
  return loading;
}

const shoeSamples = new WeakMap<THREE.BufferGeometry, PackedSkinSamples>();

function soles(geometry: THREE.BufferGeometry): PackedSkinSamples {
  const cached = shoeSamples.get(geometry);
  if (cached) return cached;
  const positions = geometry.getAttribute('position');
  const samples = new Map<string, number>();
  for (let i = 0; i < positions.count; i++) {
    const band = Math.floor(positions.getZ(i) / CAST.soleBand);
    const key = Math.sign(positions.getX(i)) + '/' + band;
    const prev = samples.get(key);
    if (prev === undefined || positions.getY(i) < positions.getY(prev)) samples.set(key, i);
  }
  const packed = packSkinSamples(geometry, [...samples.values()]);
  shoeSamples.set(geometry, packed);
  return packed;
}

function createUniform() {
  const group = new THREE.Group(), scope = new THREE.Group();
  group.add(scope);
  const piece = (parent: THREE.Group, x: number, y: number, z: number, geo: THREE.BufferGeometry, color: number) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color }));
    mesh.position.set(x, y, z);
    mesh.layers.set(UNREFLECTED_LAYER);
    parent.add(mesh);
  };
  const id = new THREE.Group();
  id.position.set(0.075, 0.014, 0.158);
  id.rotation.set(-0.08, 0.14, -0.05);
  group.add(id);
  piece(id, 0, 0, 0, new THREE.BoxGeometry(0.072, 0.049, 0.005), CAST.coat);
  piece(id, 0, 0.018, 0.003, new THREE.BoxGeometry(0.072, 0.011, 0.001), CAST.uniform);
  piece(id, -0.02, -0.005, 0.003, new THREE.BoxGeometry(0.021, 0.025, 0.001), CAST.scrubs);
  piece(id, 0.01, 0, 0.003, new THREE.BoxGeometry(0.028, 0.004, 0.001), CAST.uniform);
  piece(id, 0.006, -0.01, 0.003, new THREE.BoxGeometry(0.02, 0.003, 0.001), 0x819398);
  piece(id, 0, 0.029, 0.003, new THREE.BoxGeometry(0.014, 0.019, 0.006), 0x68838a);
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.071, -0.099, 0.156), new THREE.Vector3(-0.084, 0.084, 0.156),
    new THREE.Vector3(-0.089, 0.16, 0.118), new THREE.Vector3(-0.093, 0.211, 0.026),
    new THREE.Vector3(0, 0.193, -0.14), new THREE.Vector3(0.092, 0.21, 0.025),
    new THREE.Vector3(0.079, 0.16, 0.109), new THREE.Vector3(0.036, 0.097, 0.147),
    new THREE.Vector3(0.013, 0.018, 0.156),
  ]);
  piece(scope, 0, 0, 0, new THREE.TubeGeometry(path, 42, 0.0056, 8), 0x193546);
  for (const sign of [-1, 1]) {
    const fork = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.013, 0.018, 0.156), new THREE.Vector3(0.012 + sign * 0.018, -0.022, 0.156),
      new THREE.Vector3(0.012 + sign * 0.021, -0.069, 0.152), new THREE.Vector3(0.012 + sign * 0.011, -0.073, 0.152),
    ]);
    piece(scope, 0, 0, 0, new THREE.TubeGeometry(fork, 16, 0.0027, 6), 0xafbdc2);
    piece(scope, 0.012 + sign * 0.011, -0.073, 0.152, new THREE.SphereGeometry(0.005, 8, 6), 0x292f39);
  }
  piece(scope, -0.071, -0.1, 0.156, new THREE.CylinderGeometry(0.022, 0.022, 0.012, 20).rotateX(Math.PI / 2), 0x41535e);
  piece(scope, -0.071, -0.1, 0.163, new THREE.CylinderGeometry(0.018, 0.018, 0.004, 20).rotateX(Math.PI / 2), 0xc2cccf);
  return { group, scope };
}

const CHARACTER_BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 2.4);
const RECESSED_FACIAL_MESH = /^(Eyes|Eyebrows)$/;

function createCivilian(cast: Cast, frame: Frame) {
  const root = createRestingGroup('Coastline resident');
  const model = cloneSkinned(cast[frame]);
  root.add(model);
  const patterns = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();
  const parts: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  model.traverse((mesh) => {
    if (!(mesh instanceof THREE.SkinnedMesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
    mesh.material = mesh.material.clone();
    makeCharacterReadable(mesh.material);
    patterns.set(mesh.material, mesh.material.map);
    mesh.boundingSphere = CHARACTER_BOUNDS;
    mesh.frustumCulled = true;
    mesh.castShadow = !RECESSED_FACIAL_MESH.test(mesh.name);
    mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    const shared = parts[0]?.skeleton;
    if (shared) mesh.skeleton = shared;
    parts.push(mesh);
  });
  const eyelids = createEyelids(model);
  receiveBuildingSun(root);
  poseOncePerTick(root);
  const joint = (name: string) => {
    const bone = model.getObjectByName('DEF-' + name);
    if (!(bone instanceof THREE.Bone)) throw new Error('Missing civilian joint ' + name);
    return bone;
  };
  const head = joint('head'), hip = joint('hips');
  const shoes = parts.find((part) => part.name === 'Footwear');
  const samples = shoes ? soles(shoes.geometry) : null;
  const chest = joint('spine003');
  let insignia: ReturnType<typeof createUniform> | undefined;
  const legs = (['L', 'R'] as const).map((side) => ({
    upper: joint('thigh' + side), lower: joint('shin' + side), end: joint('foot' + side), toe: joint('toe' + side),
  }));
  const arm = (side: 'L' | 'R'): LimbBones => ({ upper: joint('upper_arm' + side), lower: joint('forearm' + side), end: joint('hand' + side) });
  const arms = { L: arm('L'), R: arm('R') };
  const cabin = createCabinPose(model);
  const mixer = new THREE.AnimationMixer(model);
  function action(key: string) {
    const clip = cast.clips.get(key);
    if (!clip) throw new Error('Missing civilian animation ' + key);
    const act = mixer.clipAction(clip).play();
    act.paused = true;
    return (phase: number, weight: number) => {
      act.time = phase * clip.duration;
      act.setEffectiveWeight(weight);
    };
  }
  const walk = action('Walk_Loop'), idle = action('Idle_Loop'), sit = action('Sitting_Idle_Loop'), fall = action('Death01'), drive = action('Driving_Loop');
  const jog = cast.clips.has('Jog_Civilian') ? action('Jog_Civilian') : null;
  const talk = cast.clips.has('Idle_Talking_Loop') ? action('Idle_Talking_Loop') : null;
  const fold = cast.modular ? action('Idle_FoldArms_Loop') : null;
  const nod = cast.modular ? action('Yes') : null;
  let accessories: AccessoryKit | undefined;
  const point = new THREE.Vector3(), pole = new THREE.Vector3(), centre = new THREE.Vector3();
  const angle = new THREE.Quaternion(), inverse = new THREE.Quaternion(), axis = new THREE.Vector3(0, 1, 0);
  let lastSeed = -1, lastStyle: CivilianStyle | undefined, lastProfile: NpcProfile | undefined, sampled = -Infinity;
  function dress(packed: number, style: CivilianStyle, profile?: NpcProfile) {
    const haircut = choice(cast.modular ? CAST[frame] : PLAYER_CUTS, packed >>> 6);
    const medical = style === 'doctor' || style === 'nurse';
    for (const part of parts) {
      const material = part.material;
      styleFeatures(part, material, packed);
      if (profile?.hairHex !== null && profile?.hairHex !== undefined && (material.name === 'Hair' || material.name === 'Brows')) {
        material.color.setHex(profile.hairHex);
      }
      if (part.name.startsWith('Hair_')) part.visible = part.name === 'Hair_' + haircut;
      else if (part.name === 'Trousers') {
        const pattern = medical ? null : patterns.get(material) ?? null;
        if (material.map !== pattern) { material.map = pattern; material.needsUpdate = true; }
        material.color.setHex(profile && !medical ? profile.trouserHex : trouserTint(style, packed));
      } else if (part.name === 'Footwear') material.color.setHex(profile ? profile.shoeHex : choice(CAST.trousers, packed >>> 17));
      else if (part.name === 'Shirt') material.color.setHex(profile && !medical ? profile.shirtHex : shirtTint(style, packed));
    }
    const wantAccessory = !medical && style !== 'driver' ? (profile?.accessory ?? 'none') : 'none';
    if (wantAccessory !== 'none' && !accessories) {
      accessories = attachNpcAccessories(head, chest, arms.R.end);
    }
    accessories?.set(wantAccessory, frame);
  }
  return {
    root,
    handWorld(out: THREE.Vector3): THREE.Vector3 {
      return arms.R.end.getWorldPosition(out);
    },
    pose(
      ped: CoastalPose,
      packed: number,
      style: CivilianStyle,
      time: number,
      pace: number,
      fallen: number,
      distance: number,
      stature: number,
      flinch = 0,
      profile?: NpcProfile,
    ) {
      const medical = style === 'nurse' || style === 'doctor';
      if (medical && !insignia) {
        insignia = createUniform();
        insignia.group.rotation.x = frame === 'man' ? 0.226 : 0.198;
        chest.add(insignia.group);
      }
      if (insignia) {
        insignia.group.visible = medical;
        insignia.scope.visible = style === 'doctor';
      }
      const changed = lastSeed !== packed || lastStyle !== style || lastProfile !== profile;
      const driving = style === 'driver';
      if (changed) {
        dress(packed, style, profile);
        for (const part of parts) part.castShadow = !driving;
      }
      lastSeed = packed;
      lastStyle = style;
      lastProfile = profile;
      root.visible = true;
      if (driving) {
        const seat = carLocalToWorld(ped, ped.y, VEHICLE_SIM.seatLocalX, VEHICLE_SIM.seatLocalY, VEHICLE_SIM.seatLocalZ);
        root.position.set(seat.x, seat.y, seat.z);
      } else root.position.set(ped.x, ped.y, ped.z);
      root.rotation.y = ped.yaw;
      root.scale.setScalar(driving ? CABIN.bodyScale : stature);
      if (!changed && !flinch && !fallen && distance > CAST.far && time >= sampled && time - sampled < 1 / CAST.distantHz) return;
      sampled = time;
      const seated = style === 'seated';
      const clock = time * (0.87 + (packed & 15) / 64) + (packed >>> 8) % 71;
      const standing = seated || driving ? 0 : (1 - pace) * (1 - fallen);
      const speed = ped.speed ?? (ped.walking ? 1.3 : 0);
      const jogShare = jog && !seated && !driving && fallen === 0
        ? THREE.MathUtils.smoothstep(speed, CAST.jogStartSpeed, CAST.jogFullSpeed)
        : 0;
      const moveWeight = seated || driving ? 0 : pace * (1 - fallen);
      const talking = talk && !seated && !driving && fallen === 0 ? clamp(ped.talking ?? 0, 0, 1) * standing : 0;
      const folded = (packed & 16) !== 0 && !profile?.dogLeash && profile?.accessory !== 'cane'
        ? (standing - talking) * THREE.MathUtils.smoothstep(Math.sin(clock * CAST.foldRate), -0.8, 0.25)
        : 0;
      walk((ped.stride / (cast.stride * stature) + (packed & 255) / 256) % 1, moveWeight * (1 - jogShare));
      jog?.((ped.stride / (cast.jogStride * stature) + (packed & 255) / 256) % 1, moveWeight * jogShare);
      idle((clock / 3) % 1, Math.max(0, standing - folded - talking));
      talk?.((clock / 3.4) % 1, talking);
      sit((clock / 4) % 1, Number(seated));
      drive((clock / 4) % 1, Number(driving));
      fall(0.16 + 0.839 * fallen, fallen);
      fold?.((clock / 4) % 1, folded);
      const yes = Math.min(1, (clock % CAST.nodPeriod) / 1.25);
      nod?.(yes, (standing - talking) * Math.sin(yes * Math.PI));
      mixer.update(0);
      const blinkPhase = (clock + (packed & 31) * 0.291) % CAST.blinkPeriod;
      const close = THREE.MathUtils.smoothstep(blinkPhase, 0, CAST.blinkClose);
      const release = THREE.MathUtils.smoothstep(blinkPhase, CAST.blinkRelease, CAST.blinkEnd);
      eyelids(Math.max(fallen, close * (1 - release)), 0.36 * Math.sin(clock * 1.09 + 0.35) * (1 - fallen));
      const secondary = turnSecondaryMotion(ped.turnRate ?? 0, speed);
      const ambientHead = Math.sin(clock * 1.09) * (ped.waiting || seated ? CAST.gaze : CAST.glance);
      const lookOffset = ped.lookYaw !== undefined
        ? clamp(wrapAngle(ped.lookYaw - ped.yaw), -CAST.maxLookYaw, CAST.maxLookYaw)
        : ambientHead + secondary.headYaw;
      head.quaternion.multiply(angle.setFromAxisAngle(axis, lookOffset * (1 - fallen)));
      if (!driving && fallen === 0) {
        if (Math.abs(secondary.torsoYaw) > 1e-4) chest.rotation.y += secondary.torsoYaw;
        if (Math.abs(secondary.bankRoll) > 1e-4) chest.rotation.z += secondary.bankRoll;
        if (profile && profile.spinePitch > 0) chest.rotation.x += profile.spinePitch;
      }
      if (flinch) {
        chest.rotation.x -= 0.38 * flinch;
        head.rotation.x += 0.28 * flinch;
        chest.rotation.z += 0.15 * flinch;
      }
      model.position.y = 0;
      root.updateMatrixWorld(true);
      if (driving) {
        cabin({ kind: 'driving', vehicleId: 0 }, { id: 0, car: ped, air: ped }, hip, arms, 0, null);
        return;
      }
      if (profile?.dogLeash && fallen === 0 && !seated) {
        point.set(CAST.leashHand[0], CAST.leashHand[1], CAST.leashHand[2]);
        pole.set(CAST.leashElbow[0], CAST.leashElbow[1], CAST.leashElbow[2]);
        twoBoneIK(arms.R, root.localToWorld(point), root.localToWorld(pole), CAST.leashIkWeight);
      }
      let floor = Infinity;
      if (seated) {
        root.worldToLocal(hip.getWorldPosition(centre));
        for (const leg of legs) {
          root.worldToLocal(leg.upper.getWorldPosition(point));
          point.y = centre.y - CAST.sitting + CAST.heel;
          point.z = centre.z + CAST.ankleForward;
          pole.copy(point).y += CAST.kneeHeight;
          twoBoneIK(leg, root.localToWorld(point), root.localToWorld(pole), 1);
        }
        floor = centre.y - CAST.sitting;
      } else if (shoes && fallen === 0) {
        if (standing > 0) {
          legs.forEach((leg, i) => {
            const sign = i === 0 ? 1 : -1;
            const q = leg.end.getWorldQuaternion(angle);
            point.set(sign * CAST.restWidth, CAST.heel, sign * CAST.restStagger - CAST.restStagger);
            pole.set(point.x, CAST.kneeHeight, 1);
            twoBoneIK(leg, root.localToWorld(point), root.localToWorld(pole), standing);
            leg.end.quaternion.copy(leg.lower.getWorldQuaternion(inverse).invert()).multiply(q);
            leg.end.updateMatrixWorld(true);
          });
        }
        if (samples) floor = Math.min(floor, minSkinnedLocalY(shoes, samples, point) * model.scale.y);
      } else {
        for (const leg of legs) {
          floor = Math.min(floor, root.worldToLocal(leg.end.getWorldPosition(point)).y - CAST.heel,
            root.worldToLocal(leg.toe.getWorldPosition(point)).y - CAST.toe);
        }
        floor = Math.min(floor, root.worldToLocal(hip.getWorldPosition(point)).y - CAST.sitting);
      }
      model.position.y = CAST.clearance - floor;
      if (profile?.dogLeash) root.updateMatrixWorld(true);
    },
    dispose() {
      accessories?.dispose();
      insignia?.group.traverse((part) => {
        if (part instanceof THREE.Mesh) { part.geometry.dispose(); part.material.dispose(); }
      });
      mixer.stopAllAction();
      for (const part of parts) part.material.dispose();
      parts[0]?.skeleton.dispose();
      root.removeFromParent();
    },
  };
}

export function createCrowd(cast: Cast, group: THREE.Group) {
  const pools: Record<Frame, ReturnType<typeof createCivilian>[]> = { man: [], woman: [] };
  const count = { man: 0, woman: 0 };
  return {
    begin() {
      count.man = count.woman = 0;
    },
    next(packed: number, forcedFrame?: Frame) {
      const frame = forcedFrame ?? ((packed & 1) === 0 ? 'man' : 'woman');
      const pool = pools[frame], index = count[frame]++;
      const available = pool[index];
      if (available) return available;
      const actor = createCivilian(cast, frame);
      group.add(actor.root);
      pool.push(actor);
      return actor;
    },
    finish() {
      for (const frame of ['man', 'woman'] as const) {
        const pool = pools[frame];
        for (let i = count[frame]; i < pool.length; i++) {
          const actor = pool[i];
          if (actor) actor.root.visible = false;
        }
      }
    },
    dispose() {
      for (const pool of Object.values(pools)) for (const actor of pool) actor.dispose();
    },
  };
}
