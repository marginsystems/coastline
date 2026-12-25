import { groundOffset, onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { showWhenPrepared, type PrepareScenery } from './loaded-scenery.ts';
import { modelLoader } from '../model-loader.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { whenSceneryMayLoad } from '../../boot-gate.ts';
import { BEACH_SIGNS, SIGN_FALL, beachSignPose, type BeachSign, type BeachSignFall } from '../../../sim/world/beach-signs.ts';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';

const SIGN_MODELS = {
  url: 'models/scenery/beach-signs.glb',
  shadowUrl: 'models/scenery/beach-sign-shadow.png',
  shadowReach: 3.2,
  shadowLift: 0.02,
  shadowOpacity: 0.7,
} as const;

function signShadowGeometry(variant: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, (variant + uv.getX(i)) / BEACH_SIGNS.variants.length);
  return geometry;
}

export function buildBeachSigns(world: World, prepare?: PrepareScenery) {
  const signs = world.scenery.beachSigns;
  const group = new THREE.Group();
  group.name = 'Beach rule signs';
  const overlays: THREE.Object3D[] = [];
  if (!signs.length) return { group, overlays, update() {} };
  const matrix = new THREE.Matrix4(), placed = new THREE.Matrix4();
  const position = new THREE.Vector3(), spin = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const upright = new THREE.Vector3(0, 1, 0);
  const setPose = (sign: BeachSign, fall?: BeachSignFall): void => {
    const { pivot, rotation } = beachSignPose(sign, fall);
    matrix.compose(position.set(pivot.x, pivot.y, pivot.z), spin.set(rotation.x, rotation.y, rotation.z, rotation.w), scale);
  };
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x000000, map: new THREE.TextureLoader().load(SIGN_MODELS.shadowUrl), transparent: true,
    opacity: SIGN_MODELS.shadowOpacity, depthWrite: false, ...groundOffset('contact'),
  });
  const reach = SIGN_MODELS.shadowReach;
  const shadowScale = new THREE.Vector3(reach, 1, reach);
  const byVariant = BEACH_SIGNS.variants.map((variant) => {
    const members = signs.filter((sign) => sign.variant === variant);
    const batches: { mesh: THREE.InstancedMesh; transform: THREE.Matrix4 }[] = [];
    const shadows = onGround(new THREE.InstancedMesh(signShadowGeometry(variant), shadowMaterial, members.length), 'contact');
    members.forEach((sign, index) => {
      const y = sign.y + BEACH_SIGNS.sink + SIGN_MODELS.shadowLift;
      const transform = world.signFalls.has(sign) ? matrix.makeScale(0, 0, 0)
        : matrix.compose(position.set(sign.x, y, sign.z), spin.setFromAxisAngle(upright, sign.yaw), shadowScale);
      shadows.setMatrixAt(index, transform);
    });
    shadows.computeBoundingSphere();
    shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    shadows.layers.set(UNREFLECTED_LAYER);
    if (members.length) {
      group.add(shadows);
      overlays.push(shadows);
    }
    return { members, batches, shadows };
  });
  const indices = new Map<BeachSign, number>();
  for (const { members } of byVariant) members.forEach((sign, index) => indices.set(sign, index));
  const moved = new Map<BeachSign, number>();

  void whenSceneryMayLoad().then(() => modelLoader().loadAsync(SIGN_MODELS.url)).then(async ({ scene }) => {
    const loaded = new THREE.Group();
    scene.updateMatrixWorld(true);
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const owner = part.parent && /SignPost\d$/.test(part.parent.name) ? part.parent.name : part.name;
      const variant = byVariant[Number(/(\d+)$/.exec(owner)?.[1] ?? '-1')];
      if (!variant?.members.length) return;
      const { members, batches } = variant;
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, members.length);
      members.forEach((sign, index) => {
        setPose(sign, world.signFalls.get(sign));
        mesh.setMatrixAt(index, placed.multiplyMatrices(matrix, part.matrixWorld));
      });
      mesh.computeBoundingSphere();
      if (mesh.boundingSphere) mesh.boundingSphere.radius += SIGN_FALL.reach;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      loaded.add(mesh);
      freezeStaticTransforms(mesh);
      batches.push({ mesh, transform: part.matrixWorld });
    });
    await showWhenPrepared(group, loaded, prepare);
  }).catch((error: unknown) => {
    group.clear();
    console.warn('Could not load beach signs.', error);
  });

  return {
    group, overlays,
    update() {
      for (const [sign, fall] of world.signFalls) {
        const index = indices.get(sign);
        const variant = byVariant[sign.variant];
        if (index === undefined || !variant || fall.elapsed === 0 || moved.get(sign) === (fall.slide?.stamp ?? fall.elapsed)) continue;
        const { batches, shadows } = variant;
        if (!moved.has(sign)) {
          shadows.setMatrixAt(index, matrix.makeScale(0, 0, 0));
          shadows.instanceMatrix.addUpdateRange(index * 16, 16);
          shadows.instanceMatrix.needsUpdate = true;
        }
        setPose(sign, fall);
        for (const { mesh, transform } of batches) {
          mesh.setMatrixAt(index, placed.multiplyMatrices(matrix, transform));
          mesh.boundingSphere = null;
          mesh.instanceMatrix.addUpdateRange(index * 16, 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
        moved.set(sign, fall.slide?.stamp ?? fall.elapsed);
      }
    },
  };
}
