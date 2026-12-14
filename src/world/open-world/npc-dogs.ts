import * as THREE from 'three';
import { clamp, lerp } from '../../../sim/math.ts';
import type { DogBreed, DogCompanion } from '../../../sim/world/npc-roster.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundOffset } from '../ground-layers.ts';

export const DOG_VISUAL = {
  reach: 88,
  reachLow: 56,
  leashSegments: 8,
  leashRadius: 0.0085,
  leashSagMax: 0.24,
  leashSlackAt: 1.55,
  strideCycle: 0.92,
  legSwing: 0.56,
  bodyBounce: 0.022,
  wagAmp: 0.42,
  headLeadGain: 0.16,
  headLeadMax: 0.38,
  shadowLift: 0.014,
  shadowOpacity: 0.44,
} as const;

interface BreedSpec {
  readonly coat: number;
  readonly belly: number;
  readonly ear: number;
  readonly collar: number;
  readonly bodyLen: number;
  readonly bodyRad: number;
  readonly legLen: number;
  readonly headSize: number;
  readonly snoutLen: number;
  readonly earKind: 'floppy' | 'pointed';
  readonly tailLen: number;
  readonly tailCurl: number;
}

const BREEDS: Record<DogBreed, BreedSpec> = {
  golden: {
    coat: 0xd8a354, belly: 0xf1e3c7, ear: 0xc28a3d, collar: 0xc8372d,
    bodyLen: 0.68, bodyRad: 0.145, legLen: 0.34, headSize: 0.125, snoutLen: 0.11,
    earKind: 'floppy', tailLen: 0.32, tailCurl: 0.25,
  },
  husky: {
    coat: 0x5c646d, belly: 0xf0f2f5, ear: 0x454c54, collar: 0x2e86c1,
    bodyLen: 0.66, bodyRad: 0.14, legLen: 0.35, headSize: 0.12, snoutLen: 0.115,
    earKind: 'pointed', tailLen: 0.3, tailCurl: 0.82,
  },
  corgi: {
    coat: 0xd48742, belly: 0xf6f0e4, ear: 0xc27633, collar: 0x1f9d8b,
    bodyLen: 0.56, bodyRad: 0.125, legLen: 0.17, headSize: 0.112, snoutLen: 0.095,
    earKind: 'pointed', tailLen: 0.11, tailCurl: 0.4,
  },
  lab: {
    coat: 0x4b3629, belly: 0x5d4435, ear: 0x3b291f, collar: 0xe07a22,
    bodyLen: 0.7, bodyRad: 0.155, legLen: 0.35, headSize: 0.13, snoutLen: 0.11,
    earKind: 'floppy', tailLen: 0.31, tailCurl: 0.18,
  },
  terrier: {
    coat: 0xb8966e, belly: 0xdfd0bc, ear: 0x4f4338, collar: 0x264673,
    bodyLen: 0.44, bodyRad: 0.105, legLen: 0.21, headSize: 0.098, snoutLen: 0.08,
    earKind: 'pointed', tailLen: 0.16, tailCurl: 0.55,
  },
};

export interface DogActor {
  readonly root: THREE.Group;
  readonly leash: THREE.Mesh;
  pose(dog: DogCompanion, handWorld: THREE.Vector3, time: number): void;
  dispose(): void;
}

function makeShadowTexture(): THREE.DataTexture {
  const size = 24;
  const rgba = new Uint8Array(size * size * 4);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(((x + 0.5) / size) * 2 - 1, ((z + 0.5) / size) * 2 - 1);
      const a = clamp(1 - Math.max(0, (r - 0.1) / 0.88), 0, 1);
      rgba[(z * size + x) * 4 + 3] = Math.round(a * a * 255);
    }
  }
  const tex = new THREE.DataTexture(rgba, size, size);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function buildLeashGeometry(segments: number): {
  readonly geometry: THREE.BufferGeometry;
  readonly positions: Float32Array;
} {
  const rings = segments + 1;
  const sides = 4;
  const positions = new Float32Array(rings * sides * 3);
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = i * sides;
    const b = (i + 1) * sides;
    for (let s = 0; s < sides; s++) {
      const sn = (s + 1) % sides;
      indices.push(a + s, b + s, b + sn, a + s, b + sn, a + sn);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return { geometry, positions };
}

function createDogActor(breed: DogBreed, shadowTex: THREE.DataTexture): DogActor {
  const spec = BREEDS[breed];
  const root = new THREE.Group();
  root.name = `Malibu dog ${breed}`;
  const coatMat = new THREE.MeshStandardMaterial({ color: spec.coat, roughness: 0.88 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: spec.belly, roughness: 0.9 });
  const earMat = new THREE.MeshStandardMaterial({ color: spec.ear, roughness: 0.86 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.32 });
  const collarMat = new THREE.MeshStandardMaterial({ color: spec.collar, roughness: 0.55 });
  const tagMat = new THREE.MeshStandardMaterial({ color: 0xebd068, metalness: 0.65, roughness: 0.35 });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: DOG_VISUAL.shadowOpacity,
    depthWrite: false,
    ...groundOffset('contact'),
  });
  const materials: THREE.Material[] = [coatMat, bellyMat, earMat, darkMat, collarMat, tagMat, shadowMat];
  const geometries: THREE.BufferGeometry[] = [];

  const part = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    castShadow = true,
  ): THREE.Mesh => {
    geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    parent.add(mesh);
    return mesh;
  };

  const shadowGeo = new THREE.PlaneGeometry(spec.bodyRad * 3.1, spec.bodyLen * 1.45).rotateX(-Math.PI / 2);
  geometries.push(shadowGeo);
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = DOG_VISUAL.shadowLift;
  shadow.layers.set(UNREFLECTED_LAYER);
  root.add(shadow);

  const body = new THREE.Group();
  const baseBodyY = spec.legLen + spec.bodyRad * 0.78;
  body.position.y = baseBodyY;
  root.add(body);

  const torsoGeo = new THREE.CapsuleGeometry(spec.bodyRad, Math.max(0.14, spec.bodyLen - spec.bodyRad * 1.6), 6, 10).rotateX(Math.PI / 2);
  part(body, torsoGeo, coatMat, 0, 0, 0);
  const chestGeo = new THREE.SphereGeometry(spec.bodyRad * 0.88, 10, 8);
  part(body, chestGeo, bellyMat, 0, -spec.bodyRad * 0.22, spec.bodyLen * 0.2);

  const neckZ = spec.bodyLen * 0.42;
  const neckY = spec.bodyRad * 0.56;
  const headGroup = new THREE.Group();
  headGroup.position.set(0, neckY, neckZ);
  body.add(headGroup);

  const neckGeo = new THREE.CylinderGeometry(spec.headSize * 0.62, spec.bodyRad * 0.72, spec.headSize * 1.25, 10);
  const neck = part(headGroup, neckGeo, coatMat, 0, spec.headSize * 0.42, spec.headSize * 0.2);
  neck.rotation.x = 0.36;

  const collarGeo = new THREE.TorusGeometry(spec.headSize * 0.74, 0.017, 8, 16).rotateX(Math.PI / 2 + 0.36);
  part(headGroup, collarGeo, collarMat, 0, spec.headSize * 0.26, spec.headSize * 0.14, false);
  const collarAnchor = new THREE.Object3D();
  collarAnchor.position.set(0, spec.headSize * 0.5, -spec.headSize * 0.18);
  headGroup.add(collarAnchor);
  part(headGroup, new THREE.CylinderGeometry(0.014, 0.014, 0.006, 10).rotateX(Math.PI / 2), tagMat, 0, spec.headSize * 0.12, spec.headSize * 0.82, false);

  const skullY = spec.headSize * 1.02;
  const skullZ = spec.headSize * 0.52;
  part(headGroup, new THREE.SphereGeometry(spec.headSize, 10, 8), coatMat, 0, skullY, skullZ);
  const snoutGeo = new THREE.BoxGeometry(spec.headSize * 0.86, spec.headSize * 0.66, spec.snoutLen);
  part(headGroup, snoutGeo, bellyMat, 0, skullY - spec.headSize * 0.22, skullZ + spec.headSize * 0.72 + spec.snoutLen * 0.35);
  part(headGroup, new THREE.SphereGeometry(spec.headSize * 0.22, 8, 6), darkMat, 0, skullY - spec.headSize * 0.12, skullZ + spec.headSize * 0.72 + spec.snoutLen * 0.86, false);

  for (const side of [-1, 1] as const) {
    part(headGroup, new THREE.SphereGeometry(spec.headSize * 0.14, 6, 6), darkMat, side * spec.headSize * 0.44, skullY + spec.headSize * 0.14, skullZ + spec.headSize * 0.82, false);
    if (spec.earKind === 'floppy') {
      const ear = part(headGroup, new THREE.BoxGeometry(spec.headSize * 0.28, spec.headSize * 0.92, spec.headSize * 0.54), earMat, side * spec.headSize * 0.88, skullY - spec.headSize * 0.06, skullZ - spec.headSize * 0.06);
      ear.rotation.z = side * 0.26;
    } else {
      const ear = part(headGroup, new THREE.ConeGeometry(spec.headSize * 0.32, spec.headSize * 0.86, 6), earMat, side * spec.headSize * 0.58, skullY + spec.headSize * 0.86, skullZ - spec.headSize * 0.06);
      ear.rotation.z = -side * 0.22;
    }
  }

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, spec.bodyRad * 0.36, -spec.bodyLen * 0.46);
  body.add(tailPivot);
  const tailGeo = new THREE.CapsuleGeometry(spec.bodyRad * 0.24, Math.max(0.06, spec.tailLen), 5, 8);
  const tailMesh = part(tailPivot, tailGeo, coatMat, 0, spec.tailLen * 0.44, -spec.tailLen * 0.25);
  tailMesh.rotation.x = -0.62 - spec.tailCurl * 0.55;

  const legOffsets: readonly (readonly [x: number, z: number, front: boolean])[] = [
    [-spec.bodyRad * 0.68, spec.bodyLen * 0.3, true],
    [spec.bodyRad * 0.68, spec.bodyLen * 0.3, true],
    [-spec.bodyRad * 0.68, -spec.bodyLen * 0.32, false],
    [spec.bodyRad * 0.68, -spec.bodyLen * 0.32, false],
  ];
  const legPivots: THREE.Group[] = [];
  const legRad = Math.max(0.024, spec.bodyRad * 0.24);
  for (const [lx, lz] of legOffsets) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, -spec.bodyRad * 0.34, lz);
    body.add(pivot);
    part(pivot, new THREE.CylinderGeometry(legRad * 1.1, legRad * 0.82, spec.legLen, 7), coatMat, 0, -spec.legLen * 0.5, 0);
    part(pivot, new THREE.SphereGeometry(legRad * 1.05, 6, 6), bellyMat, 0, -spec.legLen + legRad * 0.4, legRad * 0.45);
    legPivots.push(pivot);
  }

  receiveBuildingSun(root);

  const leashData = buildLeashGeometry(DOG_VISUAL.leashSegments);
  const leashMat = new THREE.MeshStandardMaterial({ color: 0x2a211b, roughness: 0.78 });
  const leash = new THREE.Mesh(leashData.geometry, leashMat);
  leash.name = 'Dog leash';
  leash.frustumCulled = false;
  leash.layers.set(UNREFLECTED_LAYER);

  const collarWorld = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const prevPt = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const fallbackUp = new THREE.Vector3(1, 0, 0);

  function updateLeash(from: THREE.Vector3, to: THREE.Vector3): void {
    const span = from.distanceTo(to);
    const slack = clamp(1 - span / DOG_VISUAL.leashSlackAt, 0.08, 1);
    const sag = DOG_VISUAL.leashSagMax * slack;
    const segments = DOG_VISUAL.leashSegments;
    const radius = DOG_VISUAL.leashRadius;
    const pos = leashData.positions;
    const midX = (from.x + to.x) * 0.5;
    const midY = (from.y + to.y) * 0.5 - sag;
    const midZ = (from.z + to.z) * 0.5;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const omt = 1 - t;
      pt.set(
        omt * omt * from.x + 2 * omt * t * midX + t * t * to.x,
        omt * omt * from.y + 2 * omt * t * midY + t * t * to.y,
        omt * omt * from.z + 2 * omt * t * midZ + t * t * to.z,
      );
      if (i === 0) {
        tangent.set(midX - from.x, midY - from.y, midZ - from.z);
      } else {
        tangent.subVectors(pt, prevPt);
      }
      if (tangent.lengthSq() < 1e-8) tangent.set(0, -1, 0);
      else tangent.normalize();
      const ref = Math.abs(tangent.y) > 0.92 ? fallbackUp : worldUp;
      sideA.crossVectors(tangent, ref).normalize().multiplyScalar(radius);
      sideB.crossVectors(tangent, sideA).normalize().multiplyScalar(radius);
      const base = i * 12;
      pos[base] = pt.x + sideA.x;
      pos[base + 1] = pt.y + sideA.y;
      pos[base + 2] = pt.z + sideA.z;
      pos[base + 3] = pt.x + sideB.x;
      pos[base + 4] = pt.y + sideB.y;
      pos[base + 5] = pt.z + sideB.z;
      pos[base + 6] = pt.x - sideA.x;
      pos[base + 7] = pt.y - sideA.y;
      pos[base + 8] = pt.z - sideA.z;
      pos[base + 9] = pt.x - sideB.x;
      pos[base + 10] = pt.y - sideB.y;
      pos[base + 11] = pt.z - sideB.z;
      prevPt.copy(pt);
    }
    const attr = leashData.geometry.getAttribute('position');
    if (attr instanceof THREE.BufferAttribute) attr.needsUpdate = true;
    leashData.geometry.computeVertexNormals();
  }

  return {
    root,
    leash,
    pose(dog, handWorld, time) {
      root.visible = true;
      leash.visible = true;
      root.position.set(dog.x, dog.y, dog.z);
      root.rotation.y = dog.yaw;
      const moveWeight = clamp(dog.speed / 1.1, 0, 1) * (1 - dog.sitting);
      const phase = (dog.stride / DOG_VISUAL.strideCycle) * Math.PI * 2;
      const swing = Math.sin(phase) * DOG_VISUAL.legSwing * moveWeight;
      const bounce = Math.abs(Math.sin(phase)) * DOG_VISUAL.bodyBounce * moveWeight;
      const sit = dog.sitting;
      body.position.y = lerp(baseBodyY + bounce, baseBodyY - spec.legLen * 0.24, sit);
      body.rotation.x = lerp(0, -0.34, sit);
      headGroup.rotation.x = lerp(Math.sin(time * 2.2 + dog.seed) * 0.05 + (time < dog.barkUntil ? -0.18 * Math.abs(Math.sin(time * 18)) : 0), 0.28, sit);
      headGroup.rotation.y = clamp(dog.turnRate * DOG_VISUAL.headLeadGain, -DOG_VISUAL.headLeadMax, DOG_VISUAL.headLeadMax);
      tailPivot.rotation.y = Math.sin(dog.wagPhase) * DOG_VISUAL.wagAmp;
      const fl = legPivots[0], fr = legPivots[1], rl = legPivots[2], rr = legPivots[3];
      if (fl) fl.rotation.x = lerp(swing, 0.34, sit);
      if (fr) fr.rotation.x = lerp(-swing, 0.34, sit);
      if (rl) rl.rotation.x = lerp(-swing, -1.05, sit);
      if (rr) rr.rotation.x = lerp(swing, -1.05, sit);
      root.updateMatrixWorld(true);
      collarAnchor.getWorldPosition(collarWorld);
      updateLeash(handWorld, collarWorld);
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      leashData.geometry.dispose();
      leashMat.dispose();
      root.removeFromParent();
      leash.removeFromParent();
    },
  };
}

export function createDogView() {
  const group = new THREE.Group();
  group.name = 'Malibu neighborhood dogs';
  const shadowTex = makeShadowTexture();
  const pools: Record<DogBreed, DogActor[]> = { golden: [], husky: [], corgi: [], lab: [], terrier: [] };
  const counts: Record<DogBreed, number> = { golden: 0, husky: 0, corgi: 0, lab: 0, terrier: 0 };

  return {
    group,
    begin() {
      counts.golden = counts.husky = counts.corgi = counts.lab = counts.terrier = 0;
    },
    add(dog: DogCompanion, handWorld: THREE.Vector3, time: number, distSq: number, detail: number) {
      const limit = detail >= 70 ? DOG_VISUAL.reach : DOG_VISUAL.reachLow;
      if (distSq >= limit * limit) return;
      const pool = pools[dog.breed];
      const index = counts[dog.breed]++;
      let actor = pool[index];
      if (!actor) {
        actor = createDogActor(dog.breed, shadowTex);
        group.add(actor.root, actor.leash);
        pool.push(actor);
      }
      actor.pose(dog, handWorld, time);
    },
    finish() {
      for (const breed of ['golden', 'husky', 'corgi', 'lab', 'terrier'] as const) {
        const pool = pools[breed];
        for (let i = counts[breed]; i < pool.length; i++) {
          const actor = pool[i];
          if (actor) {
            actor.root.visible = false;
            actor.leash.visible = false;
          }
        }
      }
    },
    dispose() {
      for (const pool of Object.values(pools)) for (const actor of pool) actor.dispose();
      shadowTex.dispose();
    },
  };
}
