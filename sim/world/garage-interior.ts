import { M } from '../dmath.ts';
import type { DoorInput } from './doors.ts';
import { garageWall } from './garage-site.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Block, Garage } from './world.ts';

export const GARAGE_INTERIOR = {
  wall: 0.34,
  bayWidth: 9.0,
  bayHeight: 4.15,
  recess: 0.42,
  sillY: 0.04,
  serviceWidth: 1.08,
  serviceHeight: 2.26,
  roofThickness: 0.3,
  liftX: -2.4,
  liftZ: -8.6,
  benchWidth: 4.6,
  benchDepth: 0.85,
  benchHeight: 0.96,
  chestWidth: 1.5,
  chestDepth: 0.72,
  chestHeight: 1.35,
} as const;

export interface GarageInteriorLayout {
  readonly garage: Garage;
  readonly block: Block;
  readonly yaw: number;
  readonly x: number;
  readonly z: number;
  readonly span: number;
  readonly depth: number;
  readonly height: number;
  readonly shell: readonly BuildingSolid[];
  readonly solids: readonly BuildingSolid[];
  readonly doors: readonly DoorInput[];
}

export function planGarageInterior(garage: Garage, index: number): GarageInteriorLayout {
  const g = GARAGE_INTERIOR;
  const wall = garageWall(garage);
  const { x, z, yaw, span, depth } = wall;
  const height = garage.building.height;
  const nx = M.sin(yaw);
  const nz = M.cos(yaw);

  const box = (u0: number, u1: number, v0: number, v1: number, minY: number, maxY: number): BuildingSolid => {
    const x0 = x + u0 * nz + v0 * nx;
    const x1 = x + u1 * nz + v1 * nx;
    const z0 = z - u0 * nx + v0 * nz;
    const z1 = z - u1 * nx + v1 * nz;
    return {
      minX: Math.min(x0, x1),
      maxX: Math.max(x0, x1),
      minZ: Math.min(z0, z1),
      maxZ: Math.max(z0, z1),
      minY,
      maxY,
    };
  };

  const half = span * 0.5;
  const bayHalf = g.bayWidth * 0.5;
  const pier = (span - g.bayWidth) * 0.5;
  const serviceCenter = -(g.bayWidth + pier) * 0.5;
  const sLo = Math.max(-half + g.wall + 0.1, serviceCenter - g.serviceWidth * 0.5);
  const sHi = Math.min(-bayHalf - 0.15, serviceCenter + g.serviceWidth * 0.5);
  const frontV0 = -g.recess;
  const frontV1 = 0;
  const bayHead = g.sillY + g.bayHeight;

  const shell: BuildingSolid[] = [
    box(-half, half, -depth, -depth + g.wall, 0, height),
    box(-half, -half + g.wall, -depth + g.wall, frontV0, 0, height),
    box(half - g.wall, half, -depth + g.wall, frontV0, 0, height),
    box(-half, half, -depth, frontV1, height - g.roofThickness, height),
    box(-half, half, frontV0, frontV1, bayHead, height - g.roofThickness),
    box(bayHalf, half, frontV0, frontV1, 0, bayHead),
  ];

  if (sLo > -half) shell.push(box(-half, sLo, frontV0, frontV1, 0, bayHead));
  if (sHi < -bayHalf) shell.push(box(sHi, -bayHalf, frontV0, frontV1, 0, bayHead));
  shell.push(box(sLo, sHi, frontV0, frontV1, g.sillY + g.serviceHeight, bayHead));

  const fixtures: BuildingSolid[] = [
    box(-g.benchWidth * 0.5, g.benchWidth * 0.5, -depth + g.wall, -depth + g.wall + g.benchDepth, 0, g.benchHeight),
    box(half - g.wall - g.chestDepth, half - g.wall, -depth * 0.55 - g.chestWidth * 0.5, -depth * 0.55 + g.chestWidth * 0.5, 0, g.chestHeight),
    box(g.liftX - 0.25, g.liftX + 0.25, g.liftZ - 0.25, g.liftZ + 0.25, 0, 3.6),
    box(g.liftX + 3.0, g.liftX + 3.5, g.liftZ - 0.25, g.liftZ + 0.25, 0, 3.6),
  ];

  const pt = (u: number, v: number) => ({ x: x + u * nz + v * nx, z: z - u * nx + v * nz });
  const bayPos = pt(0, -g.recess + 0.06);
  const sidePos = pt((sLo + sHi) * 0.5, -g.recess * 0.5);

  const doors: DoorInput[] = [
    {
      tag: `garage:${index}:bay`,
      kind: 'rollup',
      label: `${garage.name} Bay Shutter`,
      x: bayPos.x,
      y: g.sillY,
      z: bayPos.z,
      yaw,
      width: g.bayWidth - 0.08,
      height: g.bayHeight - 0.04,
      thickness: 0.14,
      openSeconds: 0.72,
      interactRadius: 4.5,
      style: 'shutter',
      color: 0x576063,
      trimColor: 0x363c3d,
    },
    {
      tag: `garage:${index}:side`,
      kind: 'hinged',
      label: `${garage.name} Service Door`,
      x: sidePos.x,
      y: g.sillY,
      z: sidePos.z,
      yaw,
      width: Math.max(0.85, sHi - sLo - 0.04),
      height: g.serviceHeight - 0.04,
      thickness: 0.08,
      hingeSide: -1,
      swingDir: -1,
      style: 'wood',
      color: 0x4b5351,
      trimColor: 0x2c3236,
    },
  ];

  return {
    garage,
    block: garage.building,
    yaw,
    x,
    z,
    span,
    depth,
    height,
    shell,
    solids: [...shell, ...fixtures],
    doors,
  };
}
