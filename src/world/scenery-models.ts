import * as THREE from 'three';
import { whenSceneryMayLoad } from '../boot-gate.ts';
import { modelLoader } from './model-loader.ts';
import { freezeStaticTransforms } from '../three-kit/freeze-static.ts';
import { COMPACT_LENGTH, COMPACT_URL } from './traffic-lamps.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

const VIEW_DISTANCE = {
  'mountain-road': 1200, 'beacon-reef': 960, 'night-building': 720, 'abandoned-building': 1200,
  'brick-shop': 1200, 'brno-saucer': 240, 'parked-sedan': 175, pine: 260,
  'ponderosa-mature': 260, 'ponderosa-young': 195, 'ponderosa-seedling': 100,
  hydrant: 65, 'refuse-bin': 70, cone: 55, 'delivery-box': 45, register: 44,
} as const;

export type SceneryModel = keyof typeof VIEW_DISTANCE;

const UNREFLECTED_MODELS = new Set<SceneryModel>([
  'beacon-reef', 'pine', 'ponderosa-mature', 'ponderosa-young', 'ponderosa-seedling',
]);

export const DEFERRED_SCENERY_MODELS: ReadonlySet<SceneryModel> = new Set<SceneryModel>([
  'register', 'refuse-bin', 'cone', 'delivery-box', 'hydrant',
]);

export interface SceneryPlacement {
  readonly model: SceneryModel;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
}

interface SceneryMotion {
  readonly reach: number;
  register(spot: SceneryPlacement, setTransform: (matrix: THREE.Matrix4) => void): void;
}

const CELL_METRES = 80;
const assets = new Map<SceneryModel, Promise<THREE.Group>>();

function loadModel(model: SceneryModel): Promise<THREE.Group> {
  const existing = assets.get(model);
  if (existing) return existing;
  const url = model === 'parked-sedan' ? COMPACT_URL : `models/scenery/${model}.glb`;
  const run = (): Promise<THREE.Group> => modelLoader().loadAsync(url).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    return scene;
  });
  const loading = (DEFERRED_SCENERY_MODELS.has(model) ? whenSceneryMayLoad().then(run) : run()).catch((error: unknown) => {
    assets.delete(model);
    throw error;
  });
  assets.set(model, loading);
  return loading;
}

export function sceneryModels(placements: readonly SceneryPlacement[], castsShadow = false, motion?: SceneryMotion,
  prepare?: (mesh: THREE.InstancedMesh, model: SceneryModel) => void): THREE.Group {
  const group = new THREE.Group();
  const models = new Map<SceneryModel, Map<string, SceneryPlacement[]>>();
  for (const spot of placements) {
    let cells = models.get(spot.model);
    if (!cells) {
      cells = new Map();
      models.set(spot.model, cells);
    }
    const key = Math.floor(spot.x / CELL_METRES) + ',' + Math.floor(spot.z / CELL_METRES);
    const spots = cells.get(key) ?? [];
    spots.push(spot);
    cells.set(key, spots);
  }
  for (const [model, cells] of models) {
    const sourceWidth = model === 'parked-sedan' ? COMPACT_LENGTH : 1;
    void loadModel(model).then((scene) => {
      for (const spots of cells.values()) {
        const first = spots[0];
        if (!first) continue;
        const detail = new THREE.Group(), lod = new THREE.LOD();
        lod.name = model;
        lod.position.set(first.x, first.y, first.z);
        let spread = 0;
        const matrices = spots.map((spot) => {
          spread = Math.max(spread, Math.hypot(spot.x - first.x, spot.z - first.z));
          return new THREE.Matrix4().makeRotationY(spot.yaw).scale(new THREE.Vector3().setScalar(spot.width / sourceWidth))
            .setPosition(spot.x - first.x, spot.y - first.y, spot.z - first.z);
        });
        const parts: { mesh: THREE.InstancedMesh; transform: THREE.Matrix4 }[] = [];
        scene.traverse((part) => {
          if (!(part instanceof THREE.Mesh)) return;
          const batch = new THREE.InstancedMesh(part.geometry, part.material, spots.length);
          const matrix = new THREE.Matrix4();
          matrices.forEach((placement, index) => batch.setMatrixAt(index, matrix.multiplyMatrices(placement, part.matrixWorld)));
          batch.computeBoundingSphere();
          if (motion && batch.boundingSphere) batch.boundingSphere.radius += motion.reach;
          batch.receiveShadow = true;
          batch.castShadow = castsShadow;
          prepare?.(batch, model);
          if (UNREFLECTED_MODELS.has(model)) batch.layers.set(UNREFLECTED_LAYER);
          detail.add(batch);
          if (motion) parts.push({ mesh: batch, transform: part.matrixWorld });
        });
        if (motion) {
          const movedBounds = new THREE.Sphere();
          const local = new THREE.Matrix4(), matrix = new THREE.Matrix4(), position = new THREE.Vector3();
          spots.forEach((spot, index) => motion.register(spot, (world) => {
            position.setFromMatrixPosition(world).sub(lod.position);
            local.copy(world).setPosition(position);
            const limit = lod.levels[1];
            if (limit) limit.distance = Math.max(limit.distance, VIEW_DISTANCE[model] + position.length());
            for (const { mesh, transform } of parts) {
              mesh.setMatrixAt(index, matrix.multiplyMatrices(local, transform));
              const bounds = mesh.geometry.boundingSphere;
              if (bounds) mesh.boundingSphere?.union(movedBounds.copy(bounds).applyMatrix4(matrix));
              mesh.instanceMatrix.needsUpdate = true;
            }
          }));
        }
        lod.addLevel(detail, 0);
        lod.addLevel(new THREE.Group(), VIEW_DISTANCE[model] + spread + (motion?.reach ?? 0));
        group.add(lod);
        freezeStaticTransforms(lod);
      }
    }).catch((error: unknown) => console.warn(`Could not load scenery model ${model}.`, error));
  }
  return group;
}
