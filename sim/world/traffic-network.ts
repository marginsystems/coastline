import { clamp } from '../math.ts';
import { TRAFFIC_WEIGHTS } from './traffic-weights.ts';

const NET = { width: 16, crossing: 32, parking: 8, speedSq: 256, separation: 40, speed: 1.2, wait: 24, restart: 8, crawl: 4 } as const;
const input = new Float32Array(4);
const first = new Float32Array(NET.width);
const second = new Float32Array(NET.width);

function predict(w: Float32Array, a: number, b: number, c: number, d: number) {
  input[0] = a;
  input[1] = b;
  input[2] = c;
  input[3] = d;
  let index = 0;
  let x = input;
  for (const layer of [first, second]) {
    for (let h = 0; h < NET.width; h++) {
      let sum = 0;
      for (let j = 0; j < x.length; j++) sum += (x[j] ?? 0) * (w[index++] ?? 0);
      layer[h] = Math.max(0, sum + (w[index++] ?? 0));
    }
    x = layer;
  }
  let score = 0;
  for (let i = 0; i < NET.width; i++) score += (second[i] ?? 0) * (w[index++] ?? 0);
  return score + (w[index] ?? 0) > 0;
}

export const trafficPolicy = {
  crossing(distance: number, rival: number, speed: number, order: number) {
    return predict(TRAFFIC_WEIGHTS.crossing, distance / NET.crossing, rival / NET.crossing, Math.min(1, speed * speed / NET.speedSq), order);
  },
  parking(along: number, side: number, aligned: number, speed: number) {
    return predict(TRAFFIC_WEIGHTS.parking, clamp(along / NET.crossing, -0.5, 1), Math.min(1, side / NET.parking), aligned, Math.min(1, speed * speed / NET.speedSq));
  },
  overtake(wait: number, separation: number, junction: number, speed: number) {
    return predict(TRAFFIC_WEIGHTS.overtake, Math.min(1, wait / NET.wait), Math.min(1, separation / NET.separation),
      Math.min(1, junction / NET.separation), Math.min(1, speed / NET.speed));
  },
  restart(wait: number, speed: number, offset: number, dynamic: boolean) {
    return predict(TRAFFIC_WEIGHTS.restart, Math.min(1, wait / NET.restart), Math.min(1, speed / NET.crawl),
      Math.min(1, Math.abs(offset) / NET.crawl), Number(dynamic));
  },
};
