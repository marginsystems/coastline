import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createEyelids } from '../../character/eyelids.ts';
import { makeCharacterReadable } from '../../character/surface.ts';
import { loadCharacterAssets, type CharacterAssets, type LoadedGltf } from '../../character/character-assets.ts';
import { twoBoneIK } from '../../character/ik.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { poseOncePerTick } from '../../three-kit/pose-once.ts';
import type { CoastalPose } from './coastal-people.ts';

const CAST = {
  url: 'models/civilians.glb',
  shirts: [0x5f91b5, 0xfff4df, 0xc86a50, 0x518f85, 0xb1c2e5, 0x464655, 0xecc477, 0xe59789],
  beach: [0xfbc27d, 0x59b9cb, 0xffeacf, 0x98d8c3, 0xe7867f],
  trousers: [0x9aacce, 0x837576, 0xf1dac0, 0x7496ad],
  skin: [0xffffff, 0xe4bd9c, 0x986d54, 0xf5d3bd, 0xb48b6f],
  hair: [0x342322, 0x965937, 0x503329, 0xd09856, 0x52463c, 0x261e26],
  man: ['SimpleParted', 'Buzzed'],
  woman: ['Long', 'Buns', 'BuzzedFemale'],
  scrubs: 0x20babc, coat: 0xffffff, uniform: 0x165b7e,
  maleScale: 0.976, femaleScale: 0.955,
  heel: 0.09, toe: 0.018, clearance: 0.007, soleBand: 0.022,
  sitting: 0.155, ankleForward: 0.74, kneeHeight: 0.9,
  restWidth: 0.127, restStagger: 0.066, gaze: 0.37, glance: 0.13, nodPeriod: 11, foldRate: 0.76,
  blinkPeriod: 4.52, blinkClose: 0.065, blinkRelease: 0.1, blinkEnd: 0.21,
  far: 25, distantHz: 18,
} as const;

type Frame = 'man' | 'woman';
export type CivilianStyle = 'street' | 'balcony' | 'seated' | 'beach' | 'nurse' | 'doctor';

export function prepareCast(assets: CharacterAssets, file: LoadedGltf | null) {
  const clips = new Map(assets.clips);
  const hands = assets.clips.get('Sitting_Idle_Loop')?.tracks.filter((track) => /^DEF-(f_|thumb)/.test(track.name)) ?? [];
  for (const key of ['Idle_Loop', 'Walk_Loop']) {
    const source = assets.clips.get(key);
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
  return { man: template('man'), woman: template('woman'), clips, stride: assets.gait.walk.strideLength, modular: !!file };
}

type Cast = ReturnType<typeof prepareCast>;
let loading: Promise<Cast> | undefined;

export function loadCast(): Promise<Cast> {
  loading ??= Promise.all([loadCharacterAssets(), new GLTFLoader().loadAsync(CAST.url).catch((error: unknown) => {
    console.warn('Using the player model for civilians.', error);
    return null;
  })]).then(([assets, file]) => prepareCast(assets, file));
  return loading;
}

function choice<T>(choices: readonly T[], code: number): T {
  const result = choices[code % choices.length];
  if (result === undefined) throw new Error('Empty civilian variant set');
  return result;
}

const shoeSamples = new WeakMap<THREE.BufferGeometry, number[]>();

function soles(geometry: THREE.BufferGeometry) {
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
  const indices = [...samples.values()];
  shoeSamples.set(geometry, indices);
  return indices;
}

function createUniform(style: 'nurse' | 'doctor') {
  const group = new THREE.Group();
  const piece = (x: number, y: number, z: number, geo: THREE.BufferGeometry, color: number) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color }));
    mesh.position.set(x, y, z);
    mesh.layers.set(UNREFLECTED_LAYER);
    group.add(mesh);
  };
  piece(0.09, -0.08, 0.145, new THREE.BoxGeometry(0.092, 0.071, 0.009), CAST.coat);
  piece(0.09, -0.05, 0.152, new THREE.BoxGeometry(0.094, 0.016, 0.009), CAST.uniform);
  piece(0.064, -0.084, 0.152, new THREE.BoxGeometry(0.026, 0.032, 0.009), CAST.scrubs);
  if (style === 'doctor') {
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.07, -0.18, 0.15), new THREE.Vector3(-0.11, 0.02, 0.11),
      new THREE.Vector3(0, 0.065, -0.09), new THREE.Vector3(0.11, 0.02, 0.11), new THREE.Vector3(0.028, -0.14, 0.15),
    ]);
    piece(0, 0, 0, new THREE.TubeGeometry(path, 24, 0.009, 6), CAST.uniform);
    piece(-0.07, -0.18, 0.15, new THREE.CylinderGeometry(0.031, 0.031, 0.016, 10).rotateX(Math.PI / 2), 0x94a2b4);
  }
  return group;
}

function createCivilian(cast: Cast, frame: Frame) {
  const root = new THREE.Group();
  const model = cloneSkinned(cast[frame]);
  root.add(model);
  root.name = 'Coastline resident';
  const patterns = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();
  const parts: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  model.traverse((mesh) => {
    if (!(mesh instanceof THREE.SkinnedMesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
    mesh.material = mesh.material.clone();
    makeCharacterReadable(mesh.material);
    patterns.set(mesh.material, mesh.material.map);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    const shared = parts[0]?.skeleton;
    if (shared) mesh.skeleton = shared;
    parts.push(mesh);
  });
  const eyelids = createEyelids(model, cast.modular && frame === 'woman');
  receiveBuildingSun(root);
  poseOncePerTick(root);
  const joint = (name: string) => {
    const bone = model.getObjectByName('DEF-' + name);
    if (!(bone instanceof THREE.Bone)) throw new Error('Missing civilian joint ' + name);
    return bone;
  };
  const head = joint('head'), hip = joint('hips');
  const shoes = parts.find((part) => part.name === 'Peasant_Feet');
  const samples = shoes ? soles(shoes.geometry) : [];
  const chest = joint('spine003');
  let insignia: THREE.Group | undefined;
  const legs = (['L', 'R'] as const).map((side) => ({
    upper: joint('thigh' + side), lower: joint('shin' + side), end: joint('foot' + side), toe: joint('toe' + side),
  }));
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
  const walk = action('Walk_Loop'), idle = action('Idle_Loop'), sit = action('Sitting_Idle_Loop'), fall = action('Death01');
  const fold = cast.modular ? action('Idle_FoldArms_Loop') : null;
  const nod = cast.modular ? action('Yes') : null;
  const point = new THREE.Vector3(), pole = new THREE.Vector3(), centre = new THREE.Vector3();
  const angle = new THREE.Quaternion(), inverse = new THREE.Quaternion(), axis = new THREE.Vector3(0, 1, 0);
  let lastSeed = -1, lastStyle: CivilianStyle | undefined, sampled = -Infinity;
  function dress(packed: number, style: CivilianStyle) {
    const haircut = choice(CAST[frame], packed >>> 6);
    const medical = style === 'doctor' || style === 'nurse';
    const shirt = medical ? style === 'doctor' ? CAST.coat : CAST.scrubs : choice(style === 'street' || style === 'balcony' ? CAST.shirts : CAST.beach, packed >>> 13);
    const hair = choice(CAST.hair, packed >>> 20);
    for (const part of parts) {
      const material = part.material;
      if (part.name === 'Peasant_Body' || part.name === 'Peasant_Legs') {
        const pattern = medical ? null : patterns.get(material) ?? null;
        if (material.map !== pattern) { material.map = pattern; material.needsUpdate = true; }
      }
      if (part.name.startsWith('Hair_')) {
        part.visible = part.name === 'Hair_' + haircut || (part.name === 'Hair_Beard' && (packed & 8) !== 0);
        material.color.setHex(hair);
      } else if (/skin/i.test(material.name)) material.color.setHex(choice(CAST.skin, packed >>> 3));
      else if (part.name.startsWith('Peasant_Legs')) material.color.setHex(medical ? style === 'doctor' ? CAST.uniform : CAST.scrubs : choice(CAST.trousers, packed >>> 10));
      else if (part.name.startsWith('Peasant_Feet')) material.color.setHex(choice(CAST.trousers, packed >>> 17));
      else if (material.name === 'MI_Peasant') material.color.setHex(shirt);
    }
  }
  return {
    root,
    pose(ped: CoastalPose, packed: number, style: CivilianStyle, time: number, pace: number, fallen: number, distance: number, stature: number) {
      const medical = style === 'nurse' || style === 'doctor';
      if (medical && !insignia) {
        insignia = createUniform(style);
        root.add(insignia);
      }
      if (insignia) insignia.visible = medical;
      const changed = lastSeed !== packed || lastStyle !== style;
      if (changed) dress(packed, style);
      lastSeed = packed;
      lastStyle = style;
      root.visible = true;
      root.position.set(ped.x, ped.y, ped.z);
      root.rotation.y = ped.yaw;
      root.scale.setScalar(stature);
      if (!changed && !fallen && distance > CAST.far && time >= sampled && time - sampled < 1 / CAST.distantHz) return;
      sampled = time;
      const seated = style === 'seated';
      const clock = time * (0.87 + (packed & 15) / 64) + (packed >>> 8) % 71;
      const standing = seated ? 0 : (1 - pace) * (1 - fallen);
      const folded = (packed & 16) !== 0 ? standing * THREE.MathUtils.smoothstep(Math.sin(clock * CAST.foldRate), -0.8, 0.25) : 0;
      walk((ped.stride / (cast.stride * stature) + (packed & 255) / 256) % 1, seated ? 0 : pace * (1 - fallen));
      idle((clock / 3) % 1, standing - folded);
      sit((clock / 4) % 1, Number(seated));
      fall(0.999, fallen);
      fold?.((clock / 4) % 1, folded);
      const yes = Math.min(1, (clock % CAST.nodPeriod) / 1.25);
      nod?.(yes, standing * Math.sin(yes * Math.PI));
      mixer.update(0);
      const blinkPhase = (clock + (packed & 31) * 0.291) % CAST.blinkPeriod;
      const close = THREE.MathUtils.smoothstep(blinkPhase, 0, CAST.blinkClose);
      const release = THREE.MathUtils.smoothstep(blinkPhase, CAST.blinkRelease, CAST.blinkEnd);
      eyelids(Math.max(fallen, close * (1 - release)), 0.36 * Math.sin(clock * 1.09 + 0.35) * (1 - fallen));
      head.quaternion.multiply(angle.setFromAxisAngle(axis, Math.sin(clock * 1.09) * (ped.waiting || seated ? CAST.gaze : CAST.glance) * (1 - fallen)));
      model.position.y = 0;
      root.updateMatrixWorld(true);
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
        for (const index of samples) floor = Math.min(floor, shoes.getVertexPosition(index, point).y * model.scale.y);
      } else {
        for (const leg of legs) {
          floor = Math.min(floor, root.worldToLocal(leg.end.getWorldPosition(point)).y - CAST.heel,
            root.worldToLocal(leg.toe.getWorldPosition(point)).y - CAST.toe);
        }
        floor = Math.min(floor, root.worldToLocal(hip.getWorldPosition(point)).y - CAST.sitting);
      }
      model.position.y = CAST.clearance - floor;
      if (medical && insignia) root.worldToLocal(chest.getWorldPosition(insignia.position));
    },
    dispose() {
      insignia?.traverse((part) => {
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
    next(packed: number) {
      const frame = (packed & 1) === 0 ? 'man' : 'woman';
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
