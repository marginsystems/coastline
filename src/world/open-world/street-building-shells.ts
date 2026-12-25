import * as THREE from 'three';
import type { BuildingSolid } from '../../../sim/world/storefront.ts';
import { STANDALONE_SPEC, type StandaloneInterior } from '../../../sim/world/standalone-interiors.ts';

export const STREET_SHELL = {
  skin: 0.05, roof: 0.1, thin: 0.01, beyond: 0.3, brickWall: 0.34, plate: 0.09,
  brick: { jamb: 0.1, inner: 0.02, outer: 0.12, colour: 0x24282a },
  abandoned: { jamb: 0.17, inner: 0.02, outer: 0.17, colour: 0x5c6467 },
} as const;

export interface ShellTrim {
  readonly u: number;
  readonly y: number;
  readonly v: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly colour: number;
}

export interface StreetShell {
  readonly lining: readonly BuildingSolid[];
  readonly trim: readonly ShellTrim[];
  readonly cuts: readonly THREE.Box3[];
  readonly floor: Pick<ShellTrim, 'v' | 'width' | 'depth'>;
}

interface Opening { readonly side: number; readonly back: number; readonly front: number; readonly middle: number; readonly door: number; readonly sill: number; readonly head: number }

function openingOf(st: StandaloneInterior): Opening | null {
  const spec = STANDALONE_SPEC, hw = st.width / 2, hd = st.depth / 2;
  if (st.kind === 'brick-shop') {
    const scale = st.width / spec.brickShopScale;
    return { side: hw - STREET_SHELL.brickWall, back: hd - STREET_SHELL.brickWall, front: spec.brickDoor * scale, middle: 0, door: spec.brickReveal * scale, sill: spec.brickStep * scale, head: spec.brickHeader * scale };
  }
  if (st.kind === 'abandoned') {
    return { side: hw - spec.abandonedWall, back: hd - spec.abandonedWall, front: hd - spec.abandonedFront, middle: spec.abandonedDoorU, door: spec.abandonedDoorWidth / 2, sill: 0, head: spec.abandonedDoorHeight };
  }
  return null;
}

export function streetShell(st: StandaloneInterior): StreetShell | null {
  const opening = openingOf(st);
  if (!opening) return null;
  const { skin, roof, thin, beyond } = STREET_SHELL, { side, back, front, middle, door, sill, head } = opening;
  const look = st.kind === 'brick-shop' ? STREET_SHELL.brick : STREET_SHELL.abandoned;
  const cos = Math.cos(st.yaw), sin = Math.sin(st.yaw), near = front + skin, far = back + skin, reach = side + skin, top = st.height - roof;
  const xs = [-reach * cos - far * sin, reach * cos + near * sin], zs = [reach * sin - far * cos, -reach * sin + near * cos];
  const core = {
    minX: st.x + Math.min(...xs), maxX: st.x + Math.max(...xs), minY: 0, maxY: top,
    minZ: st.z + Math.min(...zs), maxZ: st.z + Math.max(...zs),
  };
  const lining = st.shell.flatMap((solid): BuildingSolid[] => {
    const kept = {
      ...solid,
      minX: Math.max(solid.minX, core.minX), maxX: Math.min(solid.maxX, core.maxX),
      minY: Math.max(solid.minY, core.minY), maxY: Math.min(solid.maxY, core.maxY),
      minZ: Math.max(solid.minZ, core.minZ), maxZ: Math.min(solid.maxZ, core.maxZ),
    };
    return kept.maxX - kept.minX > thin && kept.maxY - kept.minY > thin && kept.maxZ - kept.minZ > thin ? [kept] : [];
  });
  const depth = look.inner + look.outer, v = front + (look.outer - look.inner) / 2, { jamb, colour } = look;
  const trim: ShellTrim[] = [-1, 1].map((hand) => ({ u: middle + hand * (door + jamb / 2), y: (sill + head + jamb) / 2, v, width: jamb, height: head + jamb - sill, depth, colour }));
  trim.push({ u: middle, y: head + jamb / 2, v, width: door * 2, height: jamb, depth, colour });
  const step = sill > thin ? sill - thin : STREET_SHELL.plate;
  trim.push({ u: middle, y: step / 2, v, width: door * 2, height: step, depth, colour });
  const unit = 1 / st.width;
  const cuts = [
    new THREE.Box3(new THREE.Vector3(-reach, thin, -far), new THREE.Vector3(reach, top, near)),
    new THREE.Box3(new THREE.Vector3(middle - door, sill, front - beyond), new THREE.Vector3(middle + door, head, st.depth / 2 + beyond)),
  ].map((box) => new THREE.Box3(box.min.multiplyScalar(unit), box.max.multiplyScalar(unit)));
  return { lining, trim, cuts, floor: { v: (near - far) / 2, width: reach * 2, depth: near + far } };
}
