import type { CarState } from '../../sim/car.ts';
import { smoothstep, lerp } from '../../sim/math.ts';
import { CarDamage } from '../world/car-damage.ts';

export const SCRAPE = {
  fromSpeed: 6,
  fullSpeed: 38,
  slowInterval: 0.15,
  fastInterval: 0.055,
  count: 2,
  scatter: 3.6,
  colour: [3.2, 1.6, 0.4],
} as const;

export function bodyContact(car: CarState, nx: number, nz: number): { x: number; z: number; sideways: number; forwards: number } {
  const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
  const sideways = nx * cos - nz * sin, forwards = nx * sin + nz * cos;
  const contact = CarDamage.contact(sideways, forwards);
  return { x: car.x + contact.x * cos + contact.z * sin, z: car.z - contact.x * sin + contact.z * cos, sideways, forwards };
}

export class WallScrape {
  private cooldown = 0;

  step(car: CarState, dt: number, crashThreshold: number): boolean {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.cooldown > 0 || car.impact > crashThreshold) return false;
    const along = Math.abs(car.vx * car.wallNz - car.vz * car.wallNx);
    if (along <= SCRAPE.fromSpeed) return false;
    this.cooldown = lerp(SCRAPE.slowInterval, SCRAPE.fastInterval, smoothstep(SCRAPE.fromSpeed, SCRAPE.fullSpeed, along));
    return true;
  }
}
