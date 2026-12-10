import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { WeaponId } from '../../sim/weapons.ts';
import { measureClipGait, measureStance, type ClipGait, type Stance } from './gait.ts';

export const CHARACTER_SPEC = {
  url: 'models/character.glb',
  ual2Url: 'models/character-ual2-anims.glb',
  weaponsUrl: 'models/weapons.glb',
  itemsUrl: 'models/items.glb',
  parachuteUrl: 'models/parachute.glb',
  height: 1.8,
} as const;

export type GaitKey = 'walk' | 'jog' | 'sprint' | 'crouch';

const ARM_BONE = /^DEF-(shoulder|upper_arm|forearm|hand|f_|thumb|palm)/;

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

function makeCharacterReadable(material: THREE.Material): void {
  if (!(material instanceof THREE.MeshStandardMaterial)) return;
  if (/hair/i.test(material.name)) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
  }
  material.customProgramCacheKey = () => 'coastline-character-readable';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `float outfitLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = max(vec3(0.0), (mix(vec3(outfitLuma), diffuseColor.rgb, 1.18) - 0.18) * 1.18 + 0.18);
#include <roughnessmap_fragment>`,
    );
  };
  material.needsUpdate = true;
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
  instance(): THREE.Object3D;
}

let cached: Promise<CharacterAssets> | null = null;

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

async function loadAll(): Promise<CharacterAssets> {
  const loader = new GLTFLoader();
  const [charGltf, ual2Gltf, weaponsGltf, itemsGltf, chuteGltf] = await Promise.all([
    loader.loadAsync(CHARACTER_SPEC.url),
    loader.loadAsync(CHARACTER_SPEC.ual2Url).catch(() => null),
    loader.loadAsync(CHARACTER_SPEC.weaponsUrl).catch(() => null),
    loader.loadAsync(CHARACTER_SPEC.itemsUrl).catch(() => null),
    loader.loadAsync(CHARACTER_SPEC.parachuteUrl).catch(() => null),
  ]);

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

  const measureKey = (name: string, fallback: number): ClipGait => {
    const c = clips.get(name);
    if (!c) {
      return {
        strideLength: fallback,
        duration: 0.85,
        contacts: { L: { down: 0.05, up: 0.5, travel: fallback * 0.45 }, R: { down: 0.55, up: 0.0, travel: fallback * 0.45 } },
      };
    }
    return measureClipGait(measureOn, c, fallback);
  };

  const gait: Record<GaitKey, ClipGait> = {
    walk: measureKey('Walk_Loop', 1.45),
    jog: measureKey('Jog_Fwd_Loop', 2.25),
    sprint: measureKey('Sprint_Loop', 2.95),
    crouch: measureKey('Crouch_Fwd_Loop', 1.15),
  };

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
    standStance: standMeasured.stance,
    crouchStance: crouchMeasured.stance,
    weapons,
    items,
    parachute,
    instance() {
      const model = cloneSkinned(template);
      prepareMeshFlags(model);
      const patched = new Set<THREE.Material>();
      model.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const own = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
        o.material = own;
        const list = Array.isArray(own) ? own : [own];
        for (const m of list) {
          if (!patched.has(m)) {
            makeCharacterReadable(m);
            patched.add(m);
          }
        }
      });
      return model;
    },
  };
}

export function loadCharacterAssets(): Promise<CharacterAssets> {
  cached ??= loadAll().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}
