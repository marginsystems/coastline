import type { ContactPose } from './contact-playback.ts';
import { PHASE_CODES } from '../sim/world/citizen-sync.ts';

const REPORT = { moving: 0.15, stale: 1200, correction: 0.5, window: 1000, displayExpiry: 500 } as const;

type Point = { x: number; z: number };
type Track<T extends ContactPose> = {
  received: number; ms: number; server: T; phase: string; driving: boolean;
  rendered?: Point & { at: number }; error?: number; corrections: number; predictions: number;
  updates: { at: number; bytes: number }[];
};

export function motionDiagnostics<T extends ContactPose>() {
  const tracks = new Map<number, Track<T>>();
  const packets: { at: number; bytes: number }[] = [];
  const encoder = new TextEncoder();
  function trim(items: typeof packets, now: number) {
    while (items[0] && items[0].at <= now - REPORT.window) items.shift();
    return items.reduce((sum, v) => sum + v.bytes, 0);
  }
  return {
    clear() { tracks.clear(); packets.length = 0; },
    frame(now: number, present: ReadonlyMap<number, unknown>, raw?: string) {
      for (const id of tracks.keys()) if (!present.has(id)) tracks.delete(id);
      const bytes = raw ? encoder.encode(raw).length : 0;
      packets.push({ at: now, bytes });
      trim(packets, now);
      return bytes;
    },
    previous(id: number) { return tracks.get(id)?.server; },
    sample(id: number, received: number, ms: number, row: readonly number[], server: T, predicted?: Point) {
      const old = tracks.get(id);
      const driving = !!((row[11] ?? 0) & 1);
      const error = old && predicted && old.driving === driving && ms > old.ms && ms - old.ms <= REPORT.stale
        ? Math.hypot(server.x - predicted.x, server.z - predicted.z) : undefined;
      const updates = old?.updates ?? [];
      updates.push({ at: received, bytes: encoder.encode(JSON.stringify(row)).length });
      trim(updates, received);
      tracks.set(id, { received, ms, server, driving, phase: PHASE_CODES[row[1] ?? -1] ?? 'unknown',
        rendered: old?.rendered, updates, error, predictions: (old?.predictions ?? 0) + Number(error !== undefined),
        corrections: (old?.corrections ?? 0) + Number(error !== undefined && error >= REPORT.correction) });
    },
    render(now: number, actors: ReadonlyMap<number, Point>) {
      for (const [id, t] of tracks) {
        const p = actors.get(id);
        t.rendered = p ? { x: p.x, z: p.z, at: now } : undefined;
      }
    },
    read(now: number) {
      return { bytes: trim(packets, now), actors: Array.from(tracks, ([id, t]) => {
        const age = Math.max(0, now - t.received);
        const rendered = t.rendered && now - t.rendered.at <= REPORT.displayExpiry ? t.rendered : undefined;
        const state = age > REPORT.stale ? 'stale' : Math.abs(t.server.speed) < REPORT.moving ? 'stopped' : 'moving';
        return { id, age, state, rendered, server: t.server, phase: t.phase, ms: t.ms, driving: t.driving,
          gap: rendered && Math.hypot(rendered.x - t.server.x, rendered.z - t.server.z),
          error: t.error, corrections: t.corrections, predictions: t.predictions,
          decodedBytes: trim(t.updates, now), updates: t.updates.length };
      }) };
    },
  };
}
