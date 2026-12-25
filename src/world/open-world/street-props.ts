import * as THREE from 'three';
import { fallenHydrantPose } from '../../../sim/world/hydrant-fall.ts';
import type { World } from '../../../sim/world/world.ts';
import { LOOSE_PROPS, looseTilt, type LooseProp } from '../../../sim/world/loose-props.ts';
import { STREET_FURNITURE } from '../../../sim/world/street-furniture.ts';
import { loosePoseMatrix } from './loose-prop-pose.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { sceneryModels, type SceneryModel, type SceneryPlacement } from '../scenery-models.ts';
import { carveBoxes } from './carve-boxes.ts';
import { streetShell } from './street-building-shells.ts';

export function streetProps(world: World): SceneryPlacement[] {
  const spots: SceneryPlacement[] = [];
  for (const block of world.blocks) {
    const building = block.streetBuilding;
    if (!building) continue;
    const { model, x, z, yaw, width } = building;
    spots.push({ model, x, z, yaw, width, y: 0 });
  }
  return spots;
}

export function buildStreetBuildings(world: World): THREE.Group {
  const cuts = new Map<SceneryModel, readonly THREE.Box3[]>();
  for (const interior of world.standaloneInteriors.values()) {
    const model = interior.block.streetBuilding?.model, shell = streetShell(interior);
    if (model && shell) cuts.set(model, shell.cuts);
  }
  return sceneryModels(streetProps(world), false, undefined, (mesh, model) => {
    const holes = cuts.get(model);
    if (holes) mesh.geometry = carveBoxes(mesh.geometry, holes);
    receiveBuildingSun(mesh);
  });
}

export function loosePlacement(prop: LooseProp): SceneryPlacement | null {
  if (prop.model !== 'delivery-box' && prop.model !== 'refuse-bin') return null;
  const shape = prop.model === 'delivery-box' ? STREET_FURNITURE.deliveryBox.shape : STREET_FURNITURE.refuseBinShape;
  return { model: prop.model, x: prop.x, y: prop.y, z: prop.z, yaw: prop.yaw, width: prop.halfWidth * 2 / shape[0] };
}

export function buildLooseModels(world: World) {
  const views = new Map<SceneryPlacement, { prop: LooseProp; setTransform(matrix: THREE.Matrix4): void; pose: string }>();
  const spots = new Map<SceneryPlacement, LooseProp>();
  for (const prop of world.scenery.furniture.loose) {
    const spot = loosePlacement(prop);
    if (spot) spots.set(spot, prop);
  }
  const group = sceneryModels([...spots.keys()], false, {
    reach: LOOSE_PROPS.reach,
    register(spot, setTransform) {
      const prop = spots.get(spot);
      if (prop) views.set(spot, { prop, setTransform, pose: '' });
    },
  });
  const matrix = new THREE.Matrix4(), scale = new THREE.Matrix4();
  return {
    group,
    update() {
      for (const [spot, view] of views) {
        const motion = world.looseMotions.get(view.prop);
        if (!motion) continue;
        const pose = `${motion.x},${motion.z},${motion.yaw},${looseTilt(motion)}`;
        if (view.pose === pose) continue;
        view.setTransform(loosePoseMatrix(view.prop, motion, matrix).multiply(scale.makeScale(spot.width, spot.width, spot.width)));
        view.pose = pose;
      }
    },
  };
}

const HYDRANT_PAINT = { metalness: 0.14, roughness: 0.58 } as const;

export function buildHydrants(world: World) {
  const views = new Map<SceneryPlacement, { setTransform(matrix: THREE.Matrix4): void; elapsed: number }>();
  const group = sceneryModels(world.scenery.hydrants, true, {
    reach: LOOSE_PROPS.reach,
    register(spot, setTransform) {
      views.set(spot, { setTransform, elapsed: 0 });
    },
  }, (batch) => {
    if (!(batch.material instanceof THREE.MeshStandardMaterial)) return;
    const enamel = batch.material.clone();
    enamel.metalness = HYDRANT_PAINT.metalness;
    enamel.roughness = HYDRANT_PAINT.roughness;
    batch.material = enamel;
  });
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), size = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  return {
    group,
    update() {
      for (const [hydrant, fall] of world.hydrantFalls) {
        const view = views.get(hydrant);
        if (!view || view.elapsed === (fall.slide?.stamp ?? fall.elapsed)) continue;
        const { pivot, rotation } = fallenHydrantPose(hydrant, fall);
        position.set(pivot.x, pivot.y, pivot.z);
        orientation.set(rotation.x, rotation.y, rotation.z, rotation.w);
        matrix.compose(position, orientation, size.setScalar(hydrant.width));
        view.setTransform(matrix);
        view.elapsed = fall.slide?.stamp ?? fall.elapsed;
      }
    },
  };
}
