import { seenFrom } from '../render/relief.ts';
import { springValue, UI_SPRINGS } from '../ui-spring.ts';
import * as THREE from 'three';

export type DamageTier = 'body' | 'shield' | 'shieldBreak' | 'head' | 'kill' | 'headKill' | 'vehicle';

const TIER_RANK: Readonly<Record<DamageTier, number>> = {
  body: 0,
  vehicle: 1,
  shield: 2,
  shieldBreak: 3,
  head: 4,
  kill: 5,
  headKill: 6,
};

export const DAMAGE_NUM_TUNE = {
  mergeWithinSeconds: 0.36,
  countUpRate: 22,
  maxSizeBoost: 46 / 30,
  shieldBreakBaseScale: 35 / 30,
  headBaseScale: 36 / 30,
  killBaseScale: 40 / 30,
  headKillBaseScale: 46 / 30,
  risePx: 24, liftPx: 29, offsetPx: 34, rowGapPx: 78, settleRate: 11, followLimit: 4,
  scaleIn: 0.63, scaleTime: 1.45, fadeStart: 0.68,
  killLife: 1.15,
  normalLife: 0.9,
  headInitialPop: 0.09,
  baseInitialPop: 0,
  mergePopBump: 0.16,
  maxPop: 0.29,
  behindCamZ: -0.05,
} as const;

export function nextMergedPop(currentPop: number): number {
  return Math.min(DAMAGE_NUM_TUNE.maxPop, Math.max(0, currentPop) + DAMAGE_NUM_TUNE.mergePopBump);
}
const lifeOf = (tier: DamageTier): number => (tier === 'kill' || tier === 'headKill' ? DAMAGE_NUM_TUNE.killLife : DAMAGE_NUM_TUNE.normalLife);
const sizeFor = (total: number, tier: DamageTier): number => {
  const base = tier === 'headKill'
    ? DAMAGE_NUM_TUNE.headKillBaseScale
    : tier === 'kill'
      ? DAMAGE_NUM_TUNE.killBaseScale
      : tier === 'head'
        ? DAMAGE_NUM_TUNE.headBaseScale
        : tier === 'shieldBreak'
          ? DAMAGE_NUM_TUNE.shieldBreakBaseScale
          : 1;
  return Math.max(base, Math.min(DAMAGE_NUM_TUNE.maxSizeBoost, 1 + (2 * Math.log2(Math.max(1, total / 20))) / 30));
};

const camLocal = new THREE.Vector3();
const projVec = new THREE.Vector3();

export function projectDamagePoint(
  worldX: number,
  worldY: number,
  worldZ: number,
  camera: THREE.Camera,
  width: number,
  height: number,
): { readonly sx: number; readonly sy: number } | null {
  seenFrom(camLocal.set(worldX, worldY, worldZ)).applyMatrix4(camera.matrixWorldInverse);
  if (camLocal.z >= DAMAGE_NUM_TUNE.behindCamZ) return null;
  seenFrom(projVec.set(worldX, worldY, worldZ)).project(camera);
  if (projVec.z > 1 || projVec.z < -1 || !Number.isFinite(projVec.x) || !Number.isFinite(projVec.y)) return null;
  return {
    sx: (projVec.x * 0.5 + 0.5) * width,
    sy: (-projVec.y * 0.5 + 0.5) * height,
  };
}

type Anchor = Readonly<THREE.Vector3Like>;

interface FloatingNumber {
  readonly el: HTMLDivElement;
  readonly key: string;
  readonly offset: THREE.Vector3;
  readonly origin: THREE.Vector3;
  anchor: Anchor | undefined;
  readonly lane: number;
  age: number;
  t: number;
  life: number;
  total: number;
  shown: number;
  tier: DamageTier;
  pop: number;
  lastHitAt: number;
}

export interface DamageNumbers {
  spawn(key: string, x: number, y: number, z: number, amount: number, tier: DamageTier, anchor?: Anchor): void;
  update(dt: number): void;
}

export function createDamageNumbers(camera: THREE.Camera): DamageNumbers {
  const layer = document.createElement('div');
  layer.className = 'dn-layer';
  document.body.appendChild(layer);

  const live: FloatingNumber[] = [];
  let time = 0;

  return {
    spawn(key, x, y, z, amount, tier, anchor) {
      if (amount <= 0) return;
      const open = live.find((d) => d.key === key && time - d.lastHitAt < DAMAGE_NUM_TUNE.mergeWithinSeconds);
      if (open) {
        open.total += amount;
        open.lastHitAt = time;
        open.t = Math.min(open.t, 0.12);
        open.pop = nextMergedPop(open.pop);
        if (TIER_RANK[tier] > TIER_RANK[open.tier]) {
          open.tier = tier;
          open.el.className = `dn ${tier}`;
          open.life = Math.max(open.life, lifeOf(tier));
        }
        return;
      }
      const el = document.createElement('div');
      el.className = `dn ${tier}`;
      el.style.opacity = '0';
      el.textContent = String(Math.max(1, Math.round(amount)));
      layer.appendChild(el);
      let lane = 0;
      while (live.some((d) => d.key === key && d.lane === lane)) lane++;
      live.push({
        el,
        key,
        origin: new THREE.Vector3(x, y, z),
        offset: anchor ? new THREE.Vector3(x - anchor.x, y - anchor.y, z - anchor.z) : new THREE.Vector3(),
        anchor, lane, age: 0,
        t: 0,
        life: lifeOf(tier),
        total: amount,
        shown: amount,
        tier,
        pop: tier === 'head' || tier === 'headKill' || tier === 'shieldBreak' ? DAMAGE_NUM_TUNE.headInitialPop : DAMAGE_NUM_TUNE.baseInitialPop,
        lastHitAt: time,
      });
    },
    update(dt) {
      time += dt;
      if (live.length === 0) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (let i = live.length - 1; i >= 0; i--) {
        const d = live[i];
        if (!d) continue;
        d.t += dt;
        d.age += dt;
        const u = d.t / d.life;
        if (u >= 1) {
          d.el.remove();
          live.splice(i, 1);
          continue;
        }
        const C = DAMAGE_NUM_TUNE;
        const at = d.origin;
        if (d.anchor) {
          const point = camLocal.set(d.anchor.x, d.anchor.y, d.anchor.z).add(d.offset);
          if (point.distanceToSquared(at) > C.followLimit ** 2) d.anchor = undefined;
          else at.copy(point);
        }
        const screen = projectDamagePoint(at.x, at.y, at.z, camera, w, h);
        if (!screen) {
          d.el.style.opacity = '0';
          continue;
        }
        d.shown += (d.total - d.shown) * (1 - Math.exp(-DAMAGE_NUM_TUNE.countUpRate * dt));
        const text = String(Math.max(1, Math.round(d.shown)));
        if (d.el.textContent !== text) d.el.textContent = text;
        d.pop *= Math.exp(-C.settleRate * dt);
        const popScale = C.scaleIn + (1 - C.scaleIn) * springValue(UI_SPRINGS.bouncy, d.age * C.scaleTime) + d.pop;
        const sx = screen.sx + (d.lane % 2 === 0 ? C.offsetPx : -C.offsetPx);
        const sy = screen.sy - C.liftPx - Math.floor(d.lane / 2) * C.rowGapPx - C.risePx * (1 - Math.exp(-4 * d.age));
        d.el.style.opacity = String(Math.min(1, (1 - u) / (1 - C.fadeStart)));
        d.el.style.transform = `translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(${(popScale * sizeFor(d.total, d.tier)).toFixed(3)})`;
      }
    },
  };
}
