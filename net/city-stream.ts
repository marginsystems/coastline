import { packRows } from './city-codec.ts';
import type { OwaCitizensPacket } from './citizen-wire.ts';

export const STREAM = { keyTicks: 20, near: 45, middle: 100, criticalSeconds: 2, moving: 0.15, farTicks: 3, walkerTicks: 3, idleTicks: 15, angle: 0.22, impact: 3, precision: 100 } as const;
type Row = readonly number[];
type Entry = { row: Row; tick: number };
export type Intent = (id: number) => readonly [number, number, number] | undefined;

export function createCityStream() {
  const sent = new Map<number, Entry>();
  let lastKey = -Infinity, lastTick = -1;
  return (tick: number, simMs: number, rows: readonly Row[], x: number, z: number, intent?: Intent, congested = false) => {
    const keyframe = tick < lastTick || tick - lastKey >= STREAM.keyTicks;
    lastTick = tick;
    if (keyframe) lastKey = tick;
    const list: Row[] = [], removals: number[] = [], hints: number[][] = [];
    const present = new Set<number>();
    for (const row of rows) {
      const id = row[0];
      if (id === undefined) continue;
      present.add(id);
      const prev = sent.get(id), a = prev?.row;
      const speed = Math.abs(row[5] ?? 0);
      const driving = ((row[11] ?? 0) & 1) !== 0;
      const range = Math.hypot((row[2] ?? 0) - x, (row[3] ?? 0) - z);
      const critical = range < STREAM.near + speed * STREAM.criticalSeconds;
      const interval = speed < STREAM.moving ? STREAM.idleTicks : critical ? 1 :
        range < STREAM.middle ? 2 : driving ? STREAM.farTicks : STREAM.walkerTicks;
      const changed = a && (a[1] !== row[1] || ((a[11] ?? 0) & 15) !== ((row[11] ?? 0) & 15) ||
        Math.abs((a[4] ?? 0) - (row[4] ?? 0)) > STREAM.angle ||
        Math.hypot((a[12] ?? 0) - (row[12] ?? 0), (a[13] ?? 0) - (row[13] ?? 0)) > STREAM.impact ||
        Math.hypot((a[2] ?? 0) - (row[2] ?? 0), (a[3] ?? 0) - (row[3] ?? 0)) > speed * interval / STREAM.keyTicks + 0.5);
      if (!keyframe && prev && !changed && tick - prev.tick < (congested && !critical ? interval * 2 : interval)) continue;
      sent.set(id, { row, tick });
      list.push(row);
      const aim = intent?.(id);
      if (aim) hints.push([id, ...aim.map(v => Math.round(v * STREAM.precision) / STREAM.precision)]);
    }
    for (const id of sent.keys()) if (!present.has(id)) {
      sent.delete(id);
      if (!keyframe) removals.push(id);
    }
    return { tick, simMs, keyframe, ...packRows(list, x, z), ...(removals.length ? { removals } : {}), ...(hints.length ? { intent: hints } : {}) } satisfies Partial<OwaCitizensPacket>;
  };
}
