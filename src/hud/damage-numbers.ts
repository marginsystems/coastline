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
  risePx: 28,
  killLife: 1.15,
  normalLife: 0.9,
  headInitialPop: 0.28,
  baseInitialPop: 0.15,
  mergePopBump: 0.16,
  maxPop: 0.42,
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
  camLocal.set(worldX, worldY, worldZ).applyMatrix4(camera.matrixWorldInverse);
  if (camLocal.z >= DAMAGE_NUM_TUNE.behindCamZ) return null;
  projVec.set(worldX, worldY, worldZ).project(camera);
  if (projVec.z > 1 || projVec.z < -1 || !Number.isFinite(projVec.x) || !Number.isFinite(projVec.y)) return null;
  return {
    sx: (projVec.x * 0.5 + 0.5) * width,
    sy: (-projVec.y * 0.5 + 0.5) * height,
  };
}

interface FloatingNumber {
  readonly el: HTMLDivElement;
  readonly key: string;
  x: number;
  y: number;
  z: number;
  t: number;
  life: number;
  total: number;
  shown: number;
  tier: DamageTier;
  pop: number;
  lastHitAt: number;
}

export interface DamageNumbers {
  spawn(key: string, x: number, y: number, z: number, amount: number, tier: DamageTier): void;
  update(dt: number): void;
}

export function createDamageNumbers(camera: THREE.Camera): DamageNumbers {
  const layer = document.createElement('div');
  layer.className = 'dn-layer';
  document.body.appendChild(layer);

  const live: FloatingNumber[] = [];
  let time = 0;

  return {
    spawn(key, x, y, z, amount, tier) {
      if (amount <= 0) return;
      const open = live.find((d) => d.key === key && time - d.lastHitAt < DAMAGE_NUM_TUNE.mergeWithinSeconds);
      if (open) {
        open.total += amount;
        open.x = x;
        open.y = y + 0.22;
        open.z = z;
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
      live.push({
        el,
        key,
        x,
        y: y + 0.22,
        z,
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
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (let i = live.length - 1; i >= 0; i--) {
        const d = live[i];
        if (!d) continue;
        d.t += dt;
        const u = d.t / d.life;
        if (u >= 1) {
          d.el.remove();
          live.splice(i, 1);
          continue;
        }
        const screen = projectDamagePoint(d.x, d.y, d.z, camera, w, h);
        if (!screen) {
          d.el.style.opacity = '0';
          continue;
        }
        d.shown += (d.total - d.shown) * (1 - Math.exp(-DAMAGE_NUM_TUNE.countUpRate * dt));
        const text = String(Math.max(1, Math.round(d.shown)));
        if (d.el.textContent !== text) d.el.textContent = text;
        d.pop *= Math.exp(-10 * dt);
        const popScale = (u < 0.12 ? 0.65 + (u / 0.12) * 0.5 : u < 0.25 ? 1.15 - ((u - 0.12) / 0.13) * 0.15 : 1) + d.pop;
        const sx = screen.sx;
        const sy = screen.sy - DAMAGE_NUM_TUNE.risePx * Math.min(1, u * 1.45);
        d.el.style.opacity = String(u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3);
        d.el.style.transform = `translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(${(popScale * sizeFor(d.total, d.tier)).toFixed(3)})`;
      }
    },
  };
}
