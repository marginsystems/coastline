import * as THREE from 'three';
import { bindTextureTranscoder, modelLoader } from '../src/world/model-loader.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { buildWorld } from '../sim/world/world.ts';
import { BUILDING_SUN, BUILDING_SUN_DIRECTION, BUILDING_SUN_RIGHT, BUILDING_SUN_UP, buildingSunSource, isBuildingSunSource } from '../src/render/building-sun.ts';
import { buildBeachfront } from '../src/world/open-world/beachfront.ts';
import { buildLatigoFrontage } from '../src/world/open-world/latigo-frontage.ts';
import { buildResidences } from '../src/world/open-world/residences.ts';
import { streetProps } from '../src/world/open-world/street-props.ts';
import { buildStorefronts } from '../src/world/open-world/storefronts.ts';
import { buildTownBuildings } from '../src/world/open-world/town-buildings.ts';
import { buildGarages } from '../src/world/open-world/town-garages.ts';

const opaque = (material: THREE.Material): boolean => !material.transparent && material.alphaTest === 0;

async function capture() {
  const world = buildWorld(MALIBU);
  const groups = {
    town: buildTownBuildings(world, true).group,
    storefronts: buildStorefronts(world.storefronts).group,
    garages: buildGarages(world).group,
    latigo: buildLatigoFrontage(world).group,
    beachfront: buildBeachfront(world).group,
    neighborhoods: buildResidences(world).houses,
    imported: new THREE.Group(),
  };
  bindTextureTranscoder(new THREE.WebGLRenderer());
  const loader = modelLoader();
  for (const spot of streetProps(world)) {
    if (spot.model === 'delivery-box') continue;
    const { scene } = await loader.loadAsync(`/models/scenery/${spot.model}.glb`);
    scene.position.set(spot.x, spot.y, spot.z);
    scene.rotation.y = spot.yaw;
    scene.scale.setScalar(spot.width);
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) buildingSunSource(object);
    });
    groups.imported.add(scene);
  }

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const statistics: Record<string, number> = {};
  const meshes = Object.entries(groups).flatMap(([label, group]) => {
    group.updateMatrixWorld(true);
    const parts: { positions: number[]; indices: number[]; transforms: number[] }[] = [];
    let instances = 0;
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !isBuildingSunSource(object)) return;
      const { geometry } = object;
      const positions: number[] = [], indices: number[] = [], transforms: number[] = [];
      const attribute = geometry.getAttribute('position');
      if (!attribute) return;
      for (let i = 0; i < attribute.count; i++) {
        position.fromBufferAttribute(attribute, i);
        positions.push(...position.toArray());
      }
      const index = geometry.index;
      const copyIndices = (start: number, count: number): void => {
        for (let i = start; i < start + count; i++) indices.push(index ? index.getX(i) : i);
      };
      if (Array.isArray(object.material)) {
        for (const section of geometry.groups) {
          const surface = object.material[section.materialIndex ?? 0];
          if (surface && opaque(surface)) copyIndices(section.start, section.count);
        }
      } else if (opaque(object.material)) {
        copyIndices(0, index?.count ?? attribute.count);
      }
      if (indices.length === 0) return;
      if (object instanceof THREE.InstancedMesh) {
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, matrix);
          transforms.push(...matrix.premultiply(object.matrixWorld).elements);
        }
        instances += object.count;
      } else {
        transforms.push(...object.matrixWorld.elements);
        instances++;
      }
      if (transforms.length > 0) parts.push({ positions, indices, transforms });
    });
    statistics[label] = instances;
    return parts;
  });

  const body = JSON.stringify({
    grid: BUILDING_SUN,
    basis: [BUILDING_SUN_RIGHT, BUILDING_SUN_UP, BUILDING_SUN_DIRECTION].map((axis) => axis.toArray()),
    statistics,
    buildings: world.blocks.length,
    meshes,
  });
  const response = await fetch('/building-sun-scene', { method: 'POST', body });
  if (!response.ok) throw new Error(`Could not save the Blender scene (HTTP ${response.status})`);
}
void capture().catch(async (error: unknown) => {
  await fetch('/building-sun-error', { method: 'POST', body: String(error) });
});
