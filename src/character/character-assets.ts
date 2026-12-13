import { makeCharacterReadable } from './surface.ts';
import { buildDirectionalClips } from './eight-way.ts';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { WeaponId } from '../../sim/weapons.ts';
import { measureClipGait, measureStance, type ClipGait, type Stance } from './gait.ts';
import { clipPhase, TIER_NAMES } from './locomotion.ts';

export const CHARACTER_SPEC = {
  url: 'models/character.glb',
  ual2Url: 'models/character-ual2-anims.glb',
  weaponsUrl: 'models/weapons.glb',
  itemsUrl: 'models/items.glb',
  parachuteUrl: 'models/parachute.glb',
  height: 1.8,
} as const;

export type GaitKey = 'walk' | 'jog' | 'sprint' | 'crouch';

export const GAIT_CLIPS: Readonly<Record<GaitKey, string>> = {
  walk: 'Walk_Loop',
  jog: 'Jog_Fwd_Loop',
  sprint: 'Sprint_Loop',
  crouch: 'Crouch_Fwd_Loop',
};

const ARM_BONE = /^DEF-(shoulder|upper_arm|forearm|hand|f_|thumb|palm)/;
const LEG_BONE = /^(root|DEF-(hips|thigh|shin|foot|toe))/;

const isLowerLod = (o: THREE.Object3D): boolean => /_LOD[12](?:_|$)/.test(o.name) || (o.parent !== null && /_LOD[12](?:_|$)/.test(o.parent.name));
const isAccessory = (o: THREE.Object3D): boolean => o.name.startsWith('Accessories');

export function bodyHeightBounds(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && !isAccessory(o) && !isLowerLod(o)) {
      box.expandByObject(o);
    }
  });
  return box;
}

export function pinRootMotion(clips: Iterable<THREE.AnimationClip>): void {
  for (const c of clips) {
    c.tracks = c.tracks.filter((tr) => {
      const bone = tr.name.split('.')[0] ?? '';
      if (tr.name.endsWith('.scale')) return false;
      if (tr.name.endsWith('.position') && bone !== 'DEF-hips' && bone !== 'root') return false;
      return true;
    });
    for (const tr of c.tracks) {
      const bone = tr.name.split('.')[0] ?? '';
      if (bone !== 'root' || !tr.name.endsWith('.position')) continue;
      const v = tr.values;
      const x0 = v[0] ?? 0;
      const y0 = v[1] ?? 0;
      const z0 = v[2] ?? 0;
      for (let i = 0; i < v.length; i += 3) {
        v[i] = x0;
        v[i + 1] = y0;
        v[i + 2] = z0;
      }
    }
  }
}

export function legsOnlyClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => !ARM_BONE.test(t.name.split('.')[0] ?? ''));
  return new THREE.AnimationClip(`${clip.name}_legs`, clip.duration, tracks);
}

export function upperBodyClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => !LEG_BONE.test(t.name.split('.')[0] ?? ''));
  return new THREE.AnimationClip(`${clip.name}_upper`, clip.duration, tracks);
}

export interface CharacterAssets {
  readonly template: THREE.Object3D;
  readonly clips: ReadonlyMap<string, THREE.AnimationClip>;
  readonly legsClips: ReadonlyMap<string, THREE.AnimationClip>;
  readonly gait: Readonly<Record<GaitKey, ClipGait>>;
  readonly standStance: Stance;
  readonly crouchStance: Stance;
  readonly weapons: ReadonlyMap<WeaponId, THREE.Object3D>;
  readonly items: ReadonlyMap<string, THREE.Object3D>;
  readonly parachute: THREE.Object3D | null;
  instance(owned?: Set<THREE.Material | THREE.Skeleton>): THREE.Object3D;
}

let cached: Promise<CharacterAssets> | null = null;
let parachuteLoad: Promise<THREE.Object3D | null> | null = null;

export function loadParachuteAsset(): Promise<THREE.Object3D | null> {
  parachuteLoad ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(CHARACTER_SPEC.parachuteUrl).then((gltf) => {
    const chute = gltf.scene;
    chute.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });
    return chute;
  }).catch(() => null);
  return parachuteLoad;
}

function copySurface(source: THREE.Material) {
  const copy = source.clone();
  makeCharacterReadable(copy);
  return copy;
}

function prepareMeshFlags(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (isLowerLod(o)) {
      o.visible = false;
      return;
    }
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;
  });
}

export interface LoadedGltf {
  readonly scene: THREE.Group;
  readonly animations: readonly THREE.AnimationClip[];
}

export interface CharacterSources {
  readonly character: LoadedGltf;
  readonly animations: LoadedGltf | null;
  readonly weapons: LoadedGltf | null;
  readonly items: LoadedGltf | null;
  readonly parachute: LoadedGltf | null;
}

const yieldTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function loadAll(): Promise<CharacterAssets> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [character, animations, weapons, items] = await Promise.all([
    loader.loadAsync(CHARACTER_SPEC.url),
    loader.loadAsync(CHARACTER_SPEC.ual2Url).catch(() => null),
    loader.loadAsync(CHARACTER_SPEC.weaponsUrl).catch(() => null),
    loader.loadAsync(CHARACTER_SPEC.itemsUrl).catch(() => null),
  ]);
  await yieldTask();
  return buildCharacterAssetsAsync({ character, animations, weapons, items, parachute: null });
}

async function buildCharacterAssetsAsync(sources: CharacterSources): Promise<CharacterAssets> {
  const { character: charGltf, animations: ual2Gltf, weapons: weaponsGltf, items: itemsGltf, parachute: chuteGltf } = sources;
  const template = charGltf.scene;
  prepareMeshFlags(template);

  const box = bodyHeightBounds(template);
  const h = box.max.y - box.min.y;
  if (!(h > 0)) throw new Error('character.glb has empty bounds');
  const s = CHARACTER_SPEC.height / h;
  template.scale.setScalar(s);
  template.position.set(0, -box.min.y * s, 0);
  template.rotation.set(0, 0, 0);
  template.updateMatrixWorld(true);

  const allAnims: THREE.AnimationClip[] = [
    ...charGltf.animations,
    ...(ual2Gltf ? ual2Gltf.animations : []),
  ];
  pinRootMotion(allAnims);

  const clips = new Map<string, THREE.AnimationClip>();
  const legsClips = new Map<string, THREE.AnimationClip>();
  for (const clip of allAnims) {
    clips.set(clip.name, clip);
    legsClips.set(clip.name, legsOnlyClip(clip));
  }

  const measureWrap = new THREE.Group();
  const measureOn = cloneSkinned(template);
  measureWrap.add(measureOn);
  measureWrap.updateMatrixWorld(true);

  const idleClip = clips.get('Idle_Loop');
  const crouchIdleClip = clips.get('Crouch_Idle_Loop') ?? idleClip;
  const standMeasured = idleClip ? measureStance(measureOn, idleClip) : { stance: { L: { x: 0.11, z: 0 }, R: { x: -0.11, z: 0 } }, minSoleY: 0 };
  const crouchMeasured = crouchIdleClip ? measureStance(measureOn, crouchIdleClip) : standMeasured;

  const gaitClip = (key: GaitKey): THREE.AnimationClip => {
    const c = clips.get(GAIT_CLIPS[key]);
    if (!c) throw new Error(`${CHARACTER_SPEC.ual2Url} has no clip ${GAIT_CLIPS[key]}`);
    return c;
  };
  const gaitAnimations: Record<GaitKey, THREE.AnimationClip> = {
    walk: gaitClip('walk'),
    jog: gaitClip('jog'),
    sprint: gaitClip('sprint'),
    crouch: gaitClip('crouch'),
  };
  await yieldTask();
  const walkGait = measureClipGait(measureOn, gaitAnimations.walk);
  const jogGait = measureClipGait(measureOn, gaitAnimations.jog);
  await yieldTask();
  const sprintGait = measureClipGait(measureOn, gaitAnimations.sprint);
  const crouchGait = measureClipGait(measureOn, gaitAnimations.crouch);
  const gait: Record<GaitKey, ClipGait> = { walk: walkGait, jog: jogGait, sprint: sprintGait, crouch: crouchGait };
  await yieldTask();
  const rig = cloneSkinned(template);
  rig.updateMatrixWorld(true);
  for (const tier of TIER_NAMES) {
    for (const clip of buildDirectionalClips(rig, tier, gaitAnimations[tier], clipPhase(gait, tier, 0))) {
      clips.set(clip.name, clip);
      legsClips.set(clip.name, legsOnlyClip(clip));
    }
    await yieldTask();
  }
  return finalizeCharacterAssets(template, clips, legsClips, gait, standMeasured.stance, crouchMeasured.stance, weaponsGltf, itemsGltf, chuteGltf);
}

function finalizeCharacterAssets(
  template: THREE.Group,
  clips: Map<string, THREE.AnimationClip>,
  legsClips: Map<string, THREE.AnimationClip>,
  gait: Record<GaitKey, ClipGait>,
  standStance: Stance,
  crouchStance: Stance,
  weaponsGltf: LoadedGltf | null,
  itemsGltf: LoadedGltf | null,
  chuteGltf: LoadedGltf | null,
): CharacterAssets {
  const weapons = new Map<WeaponId, THREE.Object3D>();
  if (weaponsGltf) {
    for (const id of ['ar', 'smg', 'shotgun', 'sniper'] as const) {
      const node = weaponsGltf.scene.getObjectByName(id);
      if (node) {
        const clone = node.clone(true);
        clone.position.set(0, 0, 0);
        clone.rotation.set(0, 0, 0);
        clone.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        weapons.set(id, clone);
      }
    }
  }

  const items = new Map<string, THREE.Object3D>();
  if (itemsGltf) {
    for (const key of ['Potion_Small', 'Potion_Large', 'Medkit'] as const) {
      const node = itemsGltf.scene.getObjectByName(key);
      if (node) {
        const clone = node.clone(true);
        clone.position.set(0, 0, 0);
        clone.rotation.set(0, 0, 0);
        clone.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        items.set(key, clone);
      }
    }
  }

  let parachute: THREE.Object3D | null = null;
  if (chuteGltf) {
    parachute = chuteGltf.scene;
    parachute.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });
  }

  return {
    template,
    clips,
    legsClips,
    gait,
    standStance,
    crouchStance,
    weapons,
    items,
    parachute,
    instance(owned) {
      const model = cloneSkinned(template);
      prepareMeshFlags(model);
      let shared: THREE.Skeleton | undefined;
      model.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        if (o instanceof THREE.SkinnedMesh) {
          shared ??= o.skeleton;
          o.skeleton = shared;
        }
        o.material = Array.isArray(o.material) ? o.material.map(copySurface) : copySurface(o.material);
        for (const surface of Array.isArray(o.material) ? o.material : [o.material]) owned?.add(surface);
      });
      if (shared) owned?.add(shared);
      return model;
    },
  };
}

export function buildCharacterAssets(sources: CharacterSources): CharacterAssets {
  const { character: charGltf, animations: ual2Gltf, weapons: weaponsGltf, items: itemsGltf, parachute: chuteGltf } = sources;
  const template = charGltf.scene;
  prepareMeshFlags(template);

  const box = bodyHeightBounds(template);
  const h = box.max.y - box.min.y;
  if (!(h > 0)) throw new Error('character.glb has empty bounds');
  const s = CHARACTER_SPEC.height / h;
  template.scale.setScalar(s);
  template.position.set(0, -box.min.y * s, 0);
  template.rotation.set(0, 0, 0);
  template.updateMatrixWorld(true);

  const allAnims: THREE.AnimationClip[] = [
    ...charGltf.animations,
    ...(ual2Gltf ? ual2Gltf.animations : []),
  ];
  pinRootMotion(allAnims);

  const clips = new Map<string, THREE.AnimationClip>();
  const legsClips = new Map<string, THREE.AnimationClip>();
  for (const clip of allAnims) {
    clips.set(clip.name, clip);
    legsClips.set(clip.name, legsOnlyClip(clip));
  }

  const measureWrap = new THREE.Group();
  const measureOn = cloneSkinned(template);
  measureWrap.add(measureOn);
  measureWrap.updateMatrixWorld(true);

  const idleClip = clips.get('Idle_Loop');
  const crouchIdleClip = clips.get('Crouch_Idle_Loop') ?? idleClip;
  const standMeasured = idleClip ? measureStance(measureOn, idleClip) : { stance: { L: { x: 0.11, z: 0 }, R: { x: -0.11, z: 0 } }, minSoleY: 0 };
  const crouchMeasured = crouchIdleClip ? measureStance(measureOn, crouchIdleClip) : standMeasured;

  const gaitClip = (key: GaitKey): THREE.AnimationClip => {
    const c = clips.get(GAIT_CLIPS[key]);
    if (!c) throw new Error(`${CHARACTER_SPEC.ual2Url} has no clip ${GAIT_CLIPS[key]}`);
    return c;
  };
  const gaitAnimations: Record<GaitKey, THREE.AnimationClip> = {
    walk: gaitClip('walk'),
    jog: gaitClip('jog'),
    sprint: gaitClip('sprint'),
    crouch: gaitClip('crouch'),
  };
  const gait: Record<GaitKey, ClipGait> = {
    walk: measureClipGait(measureOn, gaitAnimations.walk),
    jog: measureClipGait(measureOn, gaitAnimations.jog),
    sprint: measureClipGait(measureOn, gaitAnimations.sprint),
    crouch: measureClipGait(measureOn, gaitAnimations.crouch),
  };
  const rig = cloneSkinned(template);
  rig.updateMatrixWorld(true);
  for (const tier of TIER_NAMES) {
    for (const clip of buildDirectionalClips(rig, tier, gaitAnimations[tier], clipPhase(gait, tier, 0))) {
      clips.set(clip.name, clip);
      legsClips.set(clip.name, legsOnlyClip(clip));
    }
  }
  return finalizeCharacterAssets(template, clips, legsClips, gait, standMeasured.stance, crouchMeasured.stance, weaponsGltf, itemsGltf, chuteGltf);
}

export function loadCharacterAssets(): Promise<CharacterAssets> {
  cached ??= loadAll().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}
