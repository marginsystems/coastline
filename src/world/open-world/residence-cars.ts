import * as THREE from 'three';
import { modelLoader } from '../model-loader.ts';
import type { HouseLot } from '../../../sim/world/neighborhoods.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { reflectStreet } from '../../render/traffic-reflections.ts';
import { tuneTrafficMaterial } from '../traffic-materials.ts';
import { rigidFixture } from './instance-views.ts';

export const PARKED_CARS = {
  url: 'models/traffic/sedan.glb',
  reach: 150,
  refreshMetres: 12,
  paints: [0xe9e8e3, 0x1c1e21, 0x8d9296, 0x2b4468, 0x7a1f1c, 0xb9b4a6, 0x35493b, 0x5b6167, 0xc7a15a, 0xf4f2ec],
} as const;

export function buildParkedCars(lots: readonly HouseLot[]): {
  readonly group: THREE.Group;
  update(x: number, z: number, force?: boolean): void;
  setFilter(predicate: ((lotIndex: number) => boolean) | null): void;
} {
  const group = new THREE.Group(), up = new THREE.Vector3(0, 1, 0), unit = new THREE.Vector3(1, 1, 1);
  group.name = 'Cars parked in driveways';
  const cars = lots.flatMap(({ car, tone }, lotIndex) => car ? [{
    lotIndex,
    x: car.x, z: car.z, paint: new THREE.Color(PARKED_CARS.paints[Math.floor(tone * 997) % PARKED_CARS.paints.length] ?? 0xffffff),
    pose: new THREE.Matrix4().compose(new THREE.Vector3(car.x, 0.01, car.z), new THREE.Quaternion().setFromAxisAngle(up, car.yaw), unit),
  }] : []);
  const parts: { readonly mesh: THREE.InstancedMesh; readonly place: THREE.Matrix4; readonly painted: boolean }[] = [];
  const pose = new THREE.Matrix4();
  let atX = Infinity, atZ = Infinity, wantedX = 0, wantedZ = 0;
  let filter: ((lotIndex: number) => boolean) | null = null;
  const fill = (): void => {
    const near = cars.filter(({ lotIndex, x, z }) => Math.hypot(x - wantedX, z - wantedZ) < PARKED_CARS.reach && (filter ? filter(lotIndex) : true));
    for (const { mesh, place, painted } of parts) {
      near.forEach((car, i) => {
        mesh.setMatrixAt(i, pose.multiplyMatrices(car.pose, place));
        if (painted) mesh.setColorAt(i, car.paint);
      });
      mesh.count = near.length;
      mesh.visible = near.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  if (cars.length > 0 && typeof document !== 'undefined') {
    void modelLoader().loadAsync(PARKED_CARS.url).then(({ scene }) => {
      scene.updateMatrixWorld(true);
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || Array.isArray(object.material) || !(object.material instanceof THREE.Material)) return;
        const material = object.material.clone(), finish = tuneTrafficMaterial(material);
        if (material instanceof THREE.MeshStandardMaterial) material.emissiveIntensity = 0;
        const mesh = rigidFixture(new THREE.InstancedMesh(object.geometry, material, cars.length));
        mesh.name = 'Cars parked in driveways';
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parts.push({ mesh, place: object.matrixWorld.clone(), painted: finish.painted });
        group.add(mesh);
      });
      reflectStreet(group);
      receiveBuildingSun(group);
      fill();
    }).catch((error: unknown) => console.warn('Could not load the parked cars.', error));
  }
  return {
    group,
    update(x, z, force = false) {
      if (!force && Math.hypot(x - atX, z - atZ) < PARKED_CARS.refreshMetres) return;
      atX = wantedX = x;
      atZ = wantedZ = z;
      fill();
    },
    setFilter(predicate) {
      filter = predicate;
      if (Number.isFinite(atX)) fill();
    },
  };
}
