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

const MERGE_WITHIN_SECONDS = 0.36;
const COUNT_UP_RATE = 22;
const MAX_SIZE_BOOST = 44 / 30;
const RISE_PX = 28;
const lifeOf = (tier: DamageTier): number => (tier === 'kill' || tier === 'headKill' ? 1.15 : 0.9);
const sizeFor = (total: number, tier: DamageTier): number => {
  const base = tier === 'headKill' ? 44 / 30 : tier === 'kill' ? 40 / 30 : 1;
  return Math.max(base, Math.min(MAX_SIZE_BOOST, 1 + (2 * Math.log2(Math.max(1, total / 20))) / 30));
};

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
  const proj = new THREE.Vector3();
  let time = 0;

  return {
    spawn(key, x, y, z, amount, tier) {
      if (amount <= 0) return;
      const open = live.find((d) => d.key === key && time - d.lastHitAt < MERGE_WITHIN_SECONDS);
      if (open) {
        open.total += amount;
        open.x = x;
        open.y = y + 0.22;
        open.z = z;
        open.lastHitAt = time;
        open.t = Math.min(open.t, 0.12);
        open.pop += 0.28;
        if (TIER_RANK[tier] > TIER_RANK[open.tier]) {
          open.tier = tier;
          open.el.className = `dn ${tier}`;
          open.life = Math.max(open.life, lifeOf(tier));
        }
        return;
      }
      const el = document.createElement('div');
      el.className = `dn ${tier}`;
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
        pop: 0.15,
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
        proj.set(d.x, d.y, d.z).project(camera);
        if (proj.z > 1) {
          d.el.style.opacity = '0';
          continue;
        }
        d.shown += (d.total - d.shown) * (1 - Math.exp(-COUNT_UP_RATE * dt));
        const text = String(Math.max(1, Math.round(d.shown)));
        if (d.el.textContent !== text) d.el.textContent = text;
        d.pop *= Math.exp(-10 * dt);
        const popScale = (u < 0.12 ? 0.65 + (u / 0.12) * 0.5 : u < 0.25 ? 1.15 - ((u - 0.12) / 0.13) * 0.15 : 1) + d.pop;
        const sx = (proj.x * 0.5 + 0.5) * w;
        const sy = (-proj.y * 0.5 + 0.5) * h - RISE_PX * Math.min(1, u * 1.45);
        d.el.style.opacity = String(u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3);
        d.el.style.transform = `translate(-50%,-50%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) scale(${(popScale * sizeFor(d.total, d.tier)).toFixed(3)})`;
      }
    },
  };
}
