import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from '../../sim/math.ts';

export const LENS_RAIN = {
  width: 1024, height: 576, heightCodes: 22,
  capacity: 320, seed: 136241,
  initialDensity: 102, impactsPerSecond: 18, speedImpacts: 1.9,
  dryThreshold: 0.05,
  lifetime: [3.2, 10], arriveSeconds: 0.12, drySeconds: 1.6,
  radius: [1.45, 7.9], maxRadius: 10, pinRadius: [4.1, 6.9],
  gravitySpeed: 95, slipWind: 210, speedRange: [7, 48],
  adhesion: 11, drift: 0.12, wobble: 0.085, elongation: 0.57,
  asymmetry: 0.085, lean: 0.09, taper: 0.13, minRadius: 0.25,
  shedDistance: 14, shedRatio: 0.34, trailLifetime: 1.4,
  join: 0.84, maxFrame: 0.1, step: 1 / 60,
  clearRadius: [0.13, 0.46], lowerClearance: 0.07,
  maxShift: 0.043, minShift: 0.015, softFocus: 0.0025,
  transmission: 0.9, rimShade: 0.49, glint: 0.74, caustic: 0.58, skyReach: 0.135,
} as const;

const cfg = LENS_RAIN;

function bead() {
  return { x: 0, y: 0, vx: 0, vy: 0, r: 0, age: 0, life: 0, pin: 0, phase: 0, distance: 0 };
}

export type LensBead = ReturnType<typeof bead>;

export function joinBeads(a: LensBead, b: LensBead): void {
  const ma = a.r ** 3, mb = b.r ** 3;
  if (mb === 0) return;
  const weight = mb / (ma + mb);
  a.x = lerp(a.x, b.x, weight);
  a.y = lerp(a.y, b.y, weight);
  a.vx = lerp(a.vx, b.vx, weight);
  a.vy = lerp(a.vy, b.vy, weight);
  a.r = Math.min(cfg.maxRadius, Math.cbrt(ma + mb));
  a.life = Math.max(a.life, a.age + b.life - b.age);
  b.r = 0;
}

export class LensRain {
  readonly pixels = new Uint8Array(cfg.width * cfg.height);
  readonly texture = new THREE.DataTexture(this.pixels, cfg.width, cfg.height, THREE.RedFormat);
  readonly drops = Array.from({ length: cfg.capacity }, bead);
  private seed: number = cfg.seed;
  private credit = 0;
  private active = false;

  constructor() {
    this.texture.name = 'Rain on lens';
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private add(span: number, old: boolean, source?: LensBead): void {
    const d = this.drops.find(d => d.r === 0);
    if (!d) return;
    d.life = source ? cfg.trailLifetime : lerp(...cfg.lifetime, this.random());
    d.age = old ? this.random() * d.life : 0;
    d.distance = 0;
    if (source) {
      const lag = cfg.shedDistance / Math.max(1, Math.hypot(source.vx, source.vy));
      d.x = source.x - source.vx * lag;
      d.y = source.y - source.vy * lag;
      d.r = source.r * cfg.shedRatio;
      source.r *= Math.cbrt(1 - cfg.shedRatio ** 3);
    } else {
      d.x = (this.random() - 0.5) * span;
      d.y = this.random() * cfg.height;
      d.r = lerp(...cfg.radius, this.random() ** 2);
    }
    d.vx = d.vy = 0;
    d.phase = this.random() * Math.PI * 2;
    d.pin = source ? cfg.maxRadius : lerp(...cfg.pinRadius, this.random());
  }

  private move(d: LensBead, dt: number, wind: number, span: number, exposure: number): void {
    d.age += dt;
    if (!exposure) d.life = Math.min(d.life, d.age + cfg.drySeconds);
    if (d.age >= d.life || Math.abs(d.x) > span * 0.5 + d.r || d.y < -d.r * 2 || d.y > cfg.height + d.r * 2) {
      d.r = 0;
      return;
    }
    const slip = smoothstep(d.pin - wind * 2, d.pin + 2, d.r);
    if (!slip && d.vx === 0 && d.vy === 0) return;
    const flow = cfg.slipWind * wind * slip;
    const wander = Math.sin(d.phase + d.y * cfg.wobble);
    const outward = clamp(d.x / (cfg.height * 0.43), -1, 1);
    const vx = flow * outward + slip * cfg.gravitySpeed * cfg.drift * wander;
    const vy = flow * (d.y / cfg.height - 0.4) - cfg.gravitySpeed * slip * (0.75 + 0.25 * wander);
    d.vx = damp(d.vx, vx, cfg.adhesion, dt);
    d.vy = damp(d.vy, vy, cfg.adhesion, dt);
    d.distance += Math.hypot(d.vx, d.vy) * dt;
    if (exposure && d.distance >= cfg.shedDistance && d.r > d.pin - wind) {
      this.add(span, false, d);
      d.distance = 0;
    }
    d.x += d.vx * dt;
    d.y += d.vy * dt;
  }

  private merge(): void {
    for (let i = 0; i < this.drops.length; i++) {
      const a = this.drops[i];
      if (!a?.r) continue;
      for (let j = i + 1; j < this.drops.length; j++) {
        const b = this.drops[j];
        if (!b?.r || Math.abs(a.x - b.x) > cfg.maxRadius * 2) continue;
        const touch = (a.r + b.r) * cfg.join;
        if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 >= touch * touch) continue;
        if (a.r >= b.r) joinBeads(a, b);
        else {
          joinBeads(b, a);
          break;
        }
      }
    }
  }

  private draw(d: LensBead, xScale: number): void {
    const weight = smoothstep(0, cfg.arriveSeconds, d.age) * smoothstep(0, cfg.drySeconds, d.life - d.age);
    const radius = d.r * Math.sqrt(weight);
    if (radius < cfg.minRadius) return;
    const dx = d.vx / cfg.gravitySpeed, dy = d.vy / cfg.gravitySpeed;
    const drift = Math.hypot(dx, dy);
    const stretch = 1 + cfg.elongation * Math.min(2, drift);
    const axisX = drift > 0 ? -dx / drift : 0, axisY = drift > 0 ? -dy / drift : 1;
    const centre = cfg.width * 0.5 + d.x * xScale;
    const extent = radius * stretch * (1 + cfg.lean + cfg.asymmetry);
    const bottom = Math.max(0, Math.floor(d.y - extent)), top = Math.min(cfg.height - 1, Math.ceil(d.y + extent));
    const left = Math.max(0, Math.floor(centre - extent * xScale)), right = Math.min(cfg.width - 1, Math.ceil(centre + extent * xScale));
    const lean = Math.sin(d.phase) * cfg.lean;
    const taper = cfg.asymmetry - Math.min(2, drift) * cfg.taper;
    for (let y = bottom; y <= top; y++) {
      const py = (y + 0.5 - d.y) / radius;
      for (let x = left; x <= right; x++) {
        const px = (x + 0.5 - centre) / (radius * xScale);
        const v = (px * axisX + py * axisY) / stretch;
        if (Math.abs(v) >= 1) continue;
        const u = (px * axisY - py * axisX - v * lean) / (1 + v * taper);
        const square = u * u + v * v;
        if (square >= 1) continue;
        const height = (1 - square) * (1 + 0.24 * square) * radius * cfg.heightCodes;
        const i = y * cfg.width + x;
        this.pixels[i] = Math.min(255, (this.pixels[i] ?? 0) + height + 0.5);
      }
    }
  }

  update(seconds: number, aspect: number, exposure: number, speed: number): boolean {
    const rain = exposure > cfg.dryThreshold ? Math.min(exposure, 1) : 0;
    if (!this.active && !rain) return false;
    const dt = clamp(seconds, 0, cfg.maxFrame);
    const span = cfg.height * Math.max(0.1, aspect);
    const wind = smoothstep(...cfg.speedRange, Math.abs(speed));
    if (!this.active) this.credit = Math.round(rain * aspect * cfg.initialDensity);
    this.credit += dt * rain * aspect * cfg.impactsPerSecond * (1 + wind * cfg.speedImpacts);
    this.credit = Math.min(this.credit, cfg.capacity);
    while (this.credit >= 1) {
      this.add(span, !this.active);
      this.credit--;
    }
    const steps = Math.ceil(dt / cfg.step);
    for (let i = 0; i < steps; i++) {
      for (const d of this.drops) if (d.r) this.move(d, dt / steps, wind, span, rain);
    }
    this.merge();
    this.active = rain > 0 || this.drops.some(d => d.r > 0);
    this.pixels.fill(0);
    if (this.active) {
      for (const d of this.drops) if (d.r) this.draw(d, cfg.width / span);
      this.texture.needsUpdate = true;
    }
    return this.active;
  }
}
