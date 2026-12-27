import { MOTION_DATA } from '../../sim/motion-data.ts';
import { localAssets, localCharacterUrl, localMotionUrl } from '../local-assets.ts';
import { makeCharacterReadable } from './surface.ts';
import { measureFor, mergeMotionLibraries, readMotionLibrary, type MotionLibrary } from './motion-library.ts';
import * as THREE from 'three';
import { modelLoader } from '../world/model-loader.ts';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { WeaponId } from '../../sim/weapons.ts';
import { measureStance, type ClipGait, type Stance } from './gait.ts';
import { bodyWithoutAimUpper, sanitizeRifleClavicleClips } from './clavicle-sanitize.ts';

export const CHARACTER_SPEC = {
  url: 'models/character.glb',
  motionUrl: 'models/motion.bin',
  ual2Url: 'models/character-ual2-anims.glb',
  weaponsUrl: 'models/weapons.glb',
  itemsUrl: 'models/items.glb',
  parachuteUrl: 'models/parachute.glb',
  height: 1.8,
} as const;

export type GaitKey = 'walk' | 'jog' | 'run' | 'sprint' | 'crouch';

function forwardGait(motions: MotionLibrary, tier: GaitKey): ClipGait {
  const row = measureFor(motions, `${tier}_F`) ?? MOTION_DATA[`${tier}_F`];
  const strideLength = row[0] ?? 1.5;
  const duration = row[1] ?? 1;
  const l = row[2] ?? 0;
  const left = row[3] ?? 0.5;
  const r = row[4] ?? 0.5;
  const right = row[5] ?? 0.5;
  const foot = (down: number, share: number) => ({ down, up: (down + share) % 1, travel: share * strideLength });
  return { strideLength, duration, contacts: { L: foot(l, left), R: foot(r, right) } };
}

function buildGaitTable(motions: MotionLibrary): Readonly<Record<GaitKey, ClipGait>> {
  return {
    walk: forwardGait(motions, 'walk'),
    jog: forwardGait(motions, 'jog'),
    run: forwardGait(motions, 'run'),
    sprint: forwardGait(motions, 'sprint'),
    crouch: forwardGait(motions, 'crouch'),
  };
}

const EQUIPMENT_ARM = /^DEF-(upper_arm|forearm|hand|f_|thumb|palm)/;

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

export function bodyWithoutEquipmentArms(clip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => !EQUIPMENT_ARM.test(t.name.split('.')[0] ?? ''));
  return new THREE.AnimationClip(`${clip.name}_legs`, clip.duration, tracks);
}

export function upperBodyClip(clip: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = clip.tracks.filter((t) => EQUIPMENT_ARM.test(t.name.split('.')[0] ?? ''));
  return new THREE.AnimationClip(`${clip.name}_upper`, clip.duration, tracks);
}

export interface CharacterAssets {
  readonly motions: MotionLibrary;
  readonly hasRifleClips: boolean;
  readonly template: THREE.Object3D;
  readonly heroTemplate?: THREE.Object3D;
  readonly clips: ReadonlyMap<string, THREE.AnimationClip>;
  readonly legsClips: ReadonlyMap<string, THREE.AnimationClip>;
  readonly adsLegsClips: ReadonlyMap<string, THREE.AnimationClip>;
  readonly gait: Readonly<Record<GaitKey, ClipGait>>;
  readonly standStance: Stance;
  readonly crouchStance: Stance;
  readonly weapons: ReadonlyMap<WeaponId, THREE.Object3D>;
  readonly items: ReadonlyMap<string, THREE.Object3D>;
  readonly parachute: THREE.Object3D | null;
  instance(owned?: Set<THREE.Material | THREE.Skeleton>, hero?: boolean): THREE.Object3D;
}

let cached: Promise<CharacterAssets> | null = null;
let parachuteLoad: Promise<THREE.Object3D | null> | null = null;

export function loadParachuteAsset(): Promise<THREE.Object3D | null> {
  parachuteLoad ??= modelLoader().loadAsync(CHARACTER_SPEC.parachuteUrl).then((gltf) => {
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

const CHARACTER_BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 2.4);
const RECESSED_FACIAL_MESH = /^(Eyes|Eyebrows)$/;

function prepareMeshFlags(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (isLowerLod(o)) {
      o.visible = false;
      return;
    }
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = !RECESSED_FACIAL_MESH.test(o.name);
    o.receiveShadow = true;
    if (o instanceof THREE.SkinnedMesh) {
      o.boundingSphere = CHARACTER_BOUNDS;
      o.frustumCulled = true;
    } else {
      o.frustumCulled = false;
    }
  });
}

export interface LoadedGltf {
  readonly scene: THREE.Group;
  readonly animations: readonly THREE.AnimationClip[];
}

export interface CharacterSources {
  readonly motions: MotionLibrary;
  readonly character: LoadedGltf;
  readonly heroCharacter?: LoadedGltf | null;
  readonly animations: LoadedGltf | null;
  readonly weapons: LoadedGltf | null;
  readonly items: LoadedGltf | null;
  readonly parachute: LoadedGltf | null;
}

const yieldTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function fetchMotionOverlay(): Promise<ArrayBuffer | null> {
  const { motion } = await localAssets();
  if (!motion) return null;
  const response = await fetch(localMotionUrl(motion));
  return response.ok ? response.arrayBuffer() : null;
}

async function loadMotionLibraryWithOverlay(): Promise<MotionLibrary> {
  const overlayBytes = fetchMotionOverlay().catch(() => null);
  const baseResponse = await fetch(CHARACTER_SPEC.motionUrl);
  if (!baseResponse.ok) throw new Error('Motion library ' + baseResponse.status);
  const base = readMotionLibrary(await baseResponse.arrayBuffer());
  const bytes = await overlayBytes;
  if (!bytes) return base;
  try {
    const overlay = readMotionLibrary(bytes, false);
    return mergeMotionLibraries(base, overlay);
  } catch {
    return base;
  }
}

async function loadAll(): Promise<CharacterAssets> {
  const loader = modelLoader();
  const loadHero = localAssets().then((local) => (local.character ? loader.loadAsync(localCharacterUrl(local.character)).catch(() => null) : null));
  const [character, heroCharacter, animations, weapons, items, motions] = await Promise.all([
    loader.loadAsync(CHARACTER_SPEC.url),
    loadHero,
    loader.loadAsync(CHARACTER_SPEC.ual2Url).catch(() => null),
    loader.loadAsync(CHARACTER_SPEC.weaponsUrl).catch(() => null),
    loader.loadAsync(CHARACTER_SPEC.itemsUrl).catch(() => null),
    loadMotionLibraryWithOverlay(),
  ]);
  await yieldTask();
  return buildCharacterAssetsAsync({ character, heroCharacter, animations, weapons, items, motions, parachute: null });
}

async function buildCharacterAssetsAsync(sources: CharacterSources): Promise<CharacterAssets> {
  return buildCharacterAssets(sources);
}

function finalizeCharacterAssets(
  motions: MotionLibrary,
  template: THREE.Group,
  heroTemplate: THREE.Group | undefined,
  clips: Map<string, THREE.AnimationClip>,
  legsClips: Map<string, THREE.AnimationClip>,
  gait: Readonly<Record<GaitKey, ClipGait>>,
  standStance: Stance,
  crouchStance: Stance,
  weaponsGltf: LoadedGltf | null,
  itemsGltf: LoadedGltf | null,
  chuteGltf: LoadedGltf | null,
): CharacterAssets {
  const adsLegsClips = new Map<string, THREE.AnimationClip>();
  const motionClips: THREE.AnimationClip[] = [];
  for (const { clip } of motions.values()) motionClips.push(clip);
  sanitizeRifleClavicleClips(motionClips, template);
  for (const clip of motionClips) {
    clips.set(clip.name, clip);
    legsClips.set(clip.name, bodyWithoutEquipmentArms(clip));
    if (clip.name.startsWith('rifle_')) adsLegsClips.set(clip.name, bodyWithoutAimUpper(clip));
  }
  const hasRifleClips = motions.has('rifle_walk_F') && motions.has('rifle_run_F') && motions.has('rifle_aim_idle');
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
    motions,
    hasRifleClips,
    template,
    heroTemplate,
    clips,
    legsClips,
    adsLegsClips,
    gait,
    standStance,
    crouchStance,
    weapons,
    items,
    parachute,
    instance(owned, hero = false) {
      const source = hero && heroTemplate ? heroTemplate : template;
      const model = cloneSkinned(source);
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

function prepareCharacterTemplate(gltf: LoadedGltf, label = 'character.glb'): THREE.Group {
  const template = gltf.scene;
  prepareMeshFlags(template);
  const box = bodyHeightBounds(template);
  const h = box.max.y - box.min.y;
  if (!(h > 0)) throw new Error(`${label} has empty bounds`);
  const s = CHARACTER_SPEC.height / h;
  template.scale.setScalar(s);
  template.position.set(0, -box.min.y * s, 0);
  template.rotation.set(0, 0, 0);
  template.updateMatrixWorld(true);
  return template;
}

export function buildCharacterAssets(sources: CharacterSources): CharacterAssets {
  const { character: charGltf, heroCharacter: heroGltf, animations: ual2Gltf, weapons: weaponsGltf, items: itemsGltf, parachute: chuteGltf } = sources;
  const template = prepareCharacterTemplate(charGltf);
  let heroTemplate: THREE.Group | undefined;
  if (heroGltf) {
    try {
      heroTemplate = prepareCharacterTemplate(heroGltf, 'hero character');
    } catch {
      heroTemplate = undefined;
    }
  }

  const allAnims: THREE.AnimationClip[] = [
    ...charGltf.animations,
    ...(ual2Gltf ? ual2Gltf.animations : []),
  ];
  pinRootMotion(allAnims);

  const clips = new Map<string, THREE.AnimationClip>();
  const legsClips = new Map<string, THREE.AnimationClip>();
  for (const clip of allAnims) {
    clips.set(clip.name, clip);
    legsClips.set(clip.name, bodyWithoutEquipmentArms(clip));
  }

  const measureWrap = new THREE.Group();
  const measureOn = cloneSkinned(template);
  measureWrap.add(measureOn);
  measureWrap.updateMatrixWorld(true);

  const idleClip = sources.motions.get('idle')?.clip ?? clips.get('Idle_Loop');
  const crouchIdleClip = sources.motions.get('crouch_idle')?.clip ?? clips.get('Crouch_Idle_Loop') ?? idleClip;
  const standMeasured = idleClip ? measureStance(measureOn, idleClip) : { stance: { L: { x: 0.11, z: 0 }, R: { x: -0.11, z: 0 } }, minSoleY: 0 };
  const crouchMeasured = crouchIdleClip ? measureStance(measureOn, crouchIdleClip) : standMeasured;

  return finalizeCharacterAssets(
    sources.motions, template, heroTemplate, clips, legsClips, buildGaitTable(sources.motions),
    standMeasured.stance, crouchMeasured.stance, weaponsGltf, itemsGltf, chuteGltf,
  );
}

export function loadCharacterAssets(): Promise<CharacterAssets> {
  cached ??= loadAll().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}
