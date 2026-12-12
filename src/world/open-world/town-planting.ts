import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { lerp } from '../../../sim/math.ts';
import { binPadGrade, along, PLANTING, type Site, type Yard } from '../../../sim/world/town-planting.ts';
import type { World } from '../../../sim/world/world.ts';
import { looseTilt, type Knockable } from '../../../sim/world/loose-props.ts';
import { looseDelta } from './loose-prop-pose.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { coastalRosette } from './coastal-rosette.ts';
import { surfaceMaps } from '../surfaces.ts';

const CASTING = {
  bevel: 0.028, lip: 0.038, overhang: 0.007, footing: 0.044, oxide: 0x706d62,
  light: 0xc1b8a6, drainRadius: 0.021, drainInset: 0.29, drainLift: 0.097,
} as const;

interface Part { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly size: readonly [number, number, number]; readonly tint: number; readonly reach: number; readonly owner?: Knockable }

function renderParts(world: World, yard: Yard): { stone: Part[]; steel: Part[]; plants: Part[] } {
  const stone: Part[] = [], steel: Part[] = [], plants: Part[] = [];
  const owners = new Map(world.scenery.obstacles.flatMap((obstacle) => obstacle.kind === 'bin' ? [[`${obstacle.x},${obstacle.z}`, obstacle] as const] : []));
  let owner: Knockable | undefined;
  const add = (batch: Part[], site: Site, y: number, size: Part['size'], tint: number, reach = Infinity): void => {
    batch.push({ ...site, y, size, tint, reach, owner: batch === stone && owner?.kind === 'bin' ? undefined : owner });
  };
  for (const [index, bed] of yard.beds.entries()) {
    owner = world.scenery.beds[index];
    if (!owner) throw new Error('Unregistered concrete planter');
    const g = owner.y;
    const [frame, depth] = [PLANTING.bedFrame, PLANTING.bedDepth];
    const material = PLANTING.concrete[Math.floor(bed.shade * PLANTING.concrete.length)] ?? PLANTING.concrete[0];
    const height = bed.height;
    const top = g + bed.height;
    const lip = CASTING.lip, flare = CASTING.overhang;
    const foot = CASTING.footing;
    const middle = height - lip - foot;
    const bodyY = top - lip - middle / 2;
    add(stone, bed, g + foot / 2, [bed.width - frame, foot, depth - frame], CASTING.oxide);
    for (const side of [-1, 1]) {
      const long = along(bed, 0, side * (depth - frame) / 2);
      const end = along(bed, side * (bed.width - frame) / 2, 0);
      add(stone, long, bodyY, [bed.width, middle, frame], material);
      add(stone, end, bodyY, [frame, middle, depth - 2 * frame], material);
      add(stone, long, top - lip / 2, [bed.width + 2 * flare, lip, frame + 2 * flare], CASTING.light);
      add(stone, end, top - lip / 2, [frame + 2 * flare, lip, depth - 2 * frame - 2 * flare], CASTING.light);
      const r = CASTING.drainRadius;
      for (const u of [-1, 1]) {
        const port = along(bed, u * bed.width * CASTING.drainInset, side * depth / 2);
        add(steel, port, g + CASTING.drainLift, [r * 2, r, r * 0.45], CASTING.oxide);
      }
    }
    add(stone, bed, top - frame * 0.8, [bed.width - 2 * frame, frame, depth - 2 * frame], PLANTING.mulch);
    for (const [i, fraction] of PLANTING.shrubRows.entries()) {
      const patch = (bed.shade + (i + 1) * PLANTING.shrubMix) % 1;
      const shrub = lerp(...PLANTING.shrubScale, patch);
      const spot = along(bed, fraction * bed.width, (patch - 0.5) * depth * PLANTING.shrubSpread);
      const colour = PLANTING.shrubs[Math.floor(patch * PLANTING.shrubs.length)] ?? PLANTING.shrubs[0];
      add(plants, { ...spot, yaw: spot.yaw + patch * Math.PI }, top - frame * 0.45, [shrub * PLANTING.shrubWidth, shrub, shrub * PLANTING.shrubDepth], colour);
    }
  }
  for (const bin of yard.bins) {
    owner = owners.get(`${bin.x},${bin.z}`);
    const g = binPadGrade(world, bin.x, bin.z);
    const pad = PLANTING.refusePad;
    const colour = PLANTING.binTints[Math.floor(bin.shade * PLANTING.binTints.length)] ?? PLANTING.binTints[0];
    add(stone, bin, g + pad[1] / 2 - PLANTING.groundSink / 2, pad, PLANTING.concrete[1]);
    const cap = g + pad[1] - PLANTING.groundSink / 2;
    const base = PLANTING.binBase, foot = PLANTING.binFoot, lid = PLANTING.binLid;
    add(steel, bin, cap + foot[1] * 0.5, foot, PLANTING.binLidTint);
    add(steel, bin, cap + foot[1] + base[1] * 0.5, base, colour);
    add(steel, bin, cap + foot[1] + base[1] + lid[1] * 0.5, lid, PLANTING.binLidTint);
    add(steel, along(bin, 0, base[2] / 2), cap + base[1] * PLANTING.binLabelHeight, PLANTING.binLabel, PLANTING.binLabelTint, PLANTING.binLabelReach);
  }
  return { stone, steel, plants };
}

export function buildTownPlanting(world: World) {
  const yard = world.scenery.planting;
  const parts = renderParts(world, yard);
  const group = new THREE.Group(), matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), axis = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.17 });
  const batches = [
    { name: 'planters', parts: parts.stone, material: new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk'), roughness: 0.96 }), geometry: new RoundedBoxGeometry(1, 1, 1, 1, CASTING.bevel) },
    { name: 'service bins', parts: parts.steel, material: metal, geometry: new THREE.BoxGeometry() },
    { name: 'planter shrubs', parts: parts.plants, material: new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 }), geometry: coastalRosette() },
  ].map(({ name, parts, material, geometry }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    mesh.name = `Malibu ${name}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.receiveShadow = true;
    mesh.count = 0;
    group.add(mesh);
    return { parts, mesh };
  });
  const foliage = batches.flatMap((batch) => batch.parts === parts.plants ? [batch.mesh] : []);
  for (const mesh of foliage) mesh.layers.set(UNREFLECTED_LAYER);
  let lastX = Infinity, lastZ = Infinity, lastRange = -1, lastKnocks = '';
  const delta = new THREE.Matrix4();
  return {
    group, foliage,
    update(x: number, z: number, range: number): void {
      let knocks = '';
      for (const [prop, motion] of world.looseMotions) if (prop.kind === 'bin' || prop.model === 'concrete-planter') knocks += `${motion.x},${motion.z},${motion.yaw},${motion.grade},${looseTilt(motion)};`;
      if (knocks === lastKnocks && range === lastRange && Math.hypot(x - lastX, z - lastZ) < PLANTING.refresh) return;
      lastKnocks = knocks;
      lastX = x; lastZ = z; lastRange = range;
      const visibleReach = Math.max(PLANTING.minimumRange, range) + PLANTING.farExtra;
      for (const { parts, mesh } of batches) {
        mesh.count = 0;
        for (const part of parts) {
          const cutoff = Math.min(visibleReach, part.reach + PLANTING.refresh);
          const current = part.owner && world.looseMotions.get(part.owner);
          if (((current?.x ?? part.x) - x) ** 2 + ((current?.z ?? part.z) - z) ** 2 >= cutoff * cutoff) continue;
          rotation.setFromAxisAngle(axis, part.yaw);
          matrix.compose(position.set(part.x, part.y, part.z), rotation, scale.set(...part.size));
          if (part.owner && current) matrix.premultiply(looseDelta(part.owner, current, delta));
          mesh.setMatrixAt(mesh.count, matrix);
          mesh.setColorAt(mesh.count++, tint.setHex(part.tint));
        }
        mesh.visible = mesh.count > 0;
        if (mesh.visible) mesh.computeBoundingSphere();
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
