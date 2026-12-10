import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { mod, smoothstep } from '../../../sim/math.ts';
import { surfaceMaps } from '../surfaces.ts';
import { TOWN_TOWERS, type TowerPart, type TownTowerLayout } from './town-tower-plan.ts';

export function towerMotion(seconds: number, period: number, phase: number, dwell: number): number {
  const cycle = mod(seconds / period + phase, 1);
  const leg = 1 - Math.abs(cycle * 2 - 1);
  return smoothstep(dwell, 1 - dwell, leg);
}

export function buildTownTowerDetails(layout: TownTowerLayout): { group: THREE.Group; update(seconds: number): void } {
  const group = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial({ map: surfaceMaps('facade').map, roughness: 0.87 });
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.54, metalness: 0.28 });
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), tint = new THREE.Color();
  const axis = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const set = (mesh: THREE.InstancedMesh, index: number, part: TowerPart, y = part.at[1]): void => {
    const [x, , z] = part.at;
    if (part.axis) rotation.setFromUnitVectors(up, axis.set(...part.axis).normalize());
    else rotation.identity();
    mesh.setMatrixAt(index, matrix.compose(position.set(x, y, z), rotation, scale.set(...part.size)));
  };
  const batch = (name: string, parts: readonly TowerPart[], surface: THREE.Material): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geometry, surface, parts.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parts.forEach((part, index) => {
      set(mesh, index, part);
      mesh.setColorAt(index, tint.setHex(part.tint));
    });
    return mesh;
  };

  const lifts = batch('Malibu exterior elevator cars', layout.lifts.map(({ cabin }) => cabin), metal);
  lifts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lifts.frustumCulled = false;
  group.add(buildingSunSource(batch('Malibu tower architecture and construction', layout.parts, material)), lifts);
  const booms = layout.cranes.map((crane) => {
    const boom = batch('Malibu construction crane jib', crane.jib, metal);
    boom.position.set(...crane.pivot);
    boom.rotation.y = crane.turn;
    group.add(boom);
    return boom;
  });

  const initialTick = -1;
  let tick = initialTick;
  const animationHz = 12;
  return {
    group,
    update(seconds) {
      if (Math.floor(seconds * animationHz) === tick) return;
      tick = Math.floor(seconds * animationHz);
      const lift = TOWN_TOWERS.lift, crane = TOWN_TOWERS.crane;
      layout.lifts.forEach(({ cabin, bottom, travel, phase }, index) => {
        set(lifts, index, cabin, bottom + travel * towerMotion(seconds, lift.period, phase, lift.dwell));
      });
      lifts.instanceMatrix.needsUpdate = layout.lifts.length > 0;
      layout.cranes.forEach(({ turn, phase }, index) => {
        const boom = booms[index];
        if (boom) boom.rotation.y = turn + (towerMotion(seconds, crane.period, phase, crane.dwell) - 0.5) * crane.rotate;
      });
    },
  };
}
