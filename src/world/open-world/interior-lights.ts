import * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';

export interface InteriorLampAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly floorY?: number;
  readonly color: number;
  readonly intensity: number;
}

export interface InteriorLightRig {
  readonly group: THREE.Group;
  readonly lights: readonly THREE.PointLight[];
  readonly anchorCount: number;
  setNight(night: number): void;
  update(x: number, y: number, z: number, sheltered: boolean): void;
  roomLight(x: number, y: number, z: number): number;
  dispose(): void;
}

const RIG = {
  poolSize: 2,
  cellSize: 16,
  maxDist: 11.5,
  doorSpillDist: 5.5,
  maxFloorDeltaY: 1.35,
  defaultCeilingOffset: 2.8,
  maxLightHeadroom: 4.2,
  lightDistance: 15,
  lightDecay: 2,
  baseIntensity: 11.5,
  followLerp: 0.25,
  intensityLerp: 0.22,
  snapDistSq: 36,
  minLampThickness: 0.1,
  minHeadroom: 0.4,
  floorPenalty: 8,
  roomFade: [7, 11.5],
} as const;

export function lightsRoom(width: number, depth: number): boolean {
  return Math.min(width, depth) >= RIG.minLampThickness;
}

function cellKey(cx: number, cz: number): number {
  return (cx + 16384) * 32768 + (cz + 16384);
}

export function buildInteriorLightRig(anchors: readonly InteriorLampAnchor[]): InteriorLightRig {
  const group = new THREE.Group();
  group.name = 'Interior dynamic point lights';

  const cells = new Map<number, InteriorLampAnchor[]>();
  for (const anchor of anchors) {
    const cx = Math.floor(anchor.x / RIG.cellSize);
    const cz = Math.floor(anchor.z / RIG.cellSize);
    const key = cellKey(cx, cz);
    const bucket = cells.get(key);
    if (bucket) bucket.push(anchor);
    else cells.set(key, [anchor]);
  }

  const lights: THREE.PointLight[] = [];
  for (let i = 0; i < RIG.poolSize; i++) {
    const light = new THREE.PointLight(0xffe4b8, 0, RIG.lightDistance, RIG.lightDecay);
    light.name = `Interior point light ${i}`;
    light.castShadow = false;
    group.add(light);
    lights.push(light);
  }

  const targetColor = new THREE.Color();
  const warmNightColor = new THREE.Color(0xffd29b);
  const maxDistSq = RIG.maxDist * RIG.maxDist;
  let nightMix = 0;

  function lampsNear(x: number, y: number, z: number, visit: (anchor: InteriorLampAnchor, d2: number, floorDy: number) => void): void {
    const cx = Math.floor(x / RIG.cellSize), cz = Math.floor(z / RIG.cellSize);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const anchor of cells.get(cellKey(cx + dx, cz + dz)) ?? []) {
          const floorDy = y - (anchor.floorY ?? Math.max(0, anchor.y - RIG.defaultCeilingOffset));
          if (Math.abs(floorDy) > RIG.maxFloorDeltaY || anchor.y < y + RIG.minHeadroom) continue;
          const d2 = (anchor.x - x) ** 2 + (anchor.z - z) ** 2;
          if (d2 <= maxDistSq) visit(anchor, d2, floorDy);
        }
      }
    }
  }

  return {
    group,
    lights,
    anchorCount: anchors.length,
    setNight(night) {
      nightMix = Math.max(0, Math.min(1, Number.isFinite(night) ? night : 0));
    },
    update(x, y, z, sheltered) {
      const picks: [InteriorLampAnchor | null, InteriorLampAnchor | null] = [null, null], scores: [number, number] = [Infinity, Infinity];
      lampsNear(x, y, z, (anchor, d2, floorDy) => {
        const score = d2 + floorDy * floorDy * RIG.floorPenalty;
        if (score < scores[0]) {
          picks[1] = picks[0];
          scores[1] = scores[0];
          picks[0] = anchor;
          scores[0] = score;
        } else if (score < scores[1]) {
          picks[1] = anchor;
          scores[1] = score;
        }
      });

      for (let i = 0; i < lights.length; i++) {
        const light = lights[i];
        if (!light) continue;
        const pick = picks[i] ?? null;
        if (!pick) {
          light.intensity += (0 - light.intensity) * RIG.intensityLerp;
          if (light.intensity < 0.02) {
            light.intensity = 0;
          }
          continue;
        }

        const dist = Math.hypot(pick.x - x, pick.z - z);
        const indoorGain = sheltered
          ? 1
          : Math.max(0, 1 - dist / RIG.doorSpillDist) * 0.65;
        const radialGain = Math.max(0, 1 - dist / RIG.maxDist);
        const nightBoost = 1 + nightMix * 0.28;
        const targetIntensity = RIG.baseIntensity * pick.intensity * indoorGain * nightBoost * (0.45 + 0.55 * radialGain);
        const ty = Math.min(Math.max(y + 0.6, pick.y - 0.18), y + RIG.maxLightHeadroom);

        targetColor.setHex(pick.color);
        if (nightMix > 0.01) targetColor.lerp(warmNightColor, nightMix * 0.16);
        const moveSq = (light.position.x - pick.x) ** 2 + (light.position.y - ty) ** 2 + (light.position.z - pick.z) ** 2;
        if (light.intensity < 0.05 || moveSq > RIG.snapDistSq) {
          light.position.set(pick.x, ty, pick.z);
          light.color.copy(targetColor);
        } else {
          light.position.x += (pick.x - light.position.x) * RIG.followLerp;
          light.position.y += (ty - light.position.y) * RIG.followLerp;
          light.position.z += (pick.z - light.position.z) * RIG.followLerp;
          light.color.lerp(targetColor, RIG.followLerp);
        }

        light.intensity += (targetIntensity - light.intensity) * RIG.intensityLerp;
        if (light.intensity < 0.02) {
          light.intensity = 0;
        }
      }
    },
    roomLight(x, y, z) {
      let nearest = Infinity;
      lampsNear(x, y, z, (_, d2) => { nearest = Math.min(nearest, d2); });
      return 1 - smoothstep(...RIG.roomFade, Math.sqrt(nearest));
    },
    dispose() {
      for (const light of lights) light.dispose();
    },
  };
}
