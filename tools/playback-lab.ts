import { readFileSync, writeFileSync } from 'node:fs';
import { decodeCitizenSnapshot } from '../sim/world/citizen-sync.ts';
import { groundTruth, LAB, recordTraffic, type Recording } from './playback-trace.ts';
import { stepRemoteCitizenRenders, upsertRemoteCitizenRender, type RemoteCitizenRender } from '../src/world/open-world/citizen-remote-views.ts';
import { buildCitizenWorld } from '../sim/world/citizens.ts';
import { buildWorld } from '../sim/world/world.ts';
import { MALIBU } from '../sim/world/malibu.ts';

import { createWorldPlayback } from '../net/world-playback.ts';
import { createCityStream } from '../net/city-stream.ts';
import { parseOwaCitizensPacket, type OwaCitizensPacket } from '../net/citizen-wire.ts';

import { cityRecording } from './playback-city.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);
const config = { kerbSide: -1.65, stepBack: -0.35, pauseSeconds: 0.7, walkSpeed: 1.38, legMetres: 6, stalledSeconds: 3, lifetimeSeconds: 24, drawnMetres: 165, mostDrivers: 16 };
const percentile = (x: number[]) => +(x.sort((a, b) => a - b)[Math.floor(x.length * 0.95)] ?? NaN).toFixed(4);
function replay(trace: Recording, mode: 'legacy' | 'full' | 'sparse') {
  const city = createWorldPlayback(), stream = createCityStream();
  const lookup = new Map(trace.frames[0]?.list.map((r, i) => [r[0], i]));
  function reference(id: number, t: number) {
    if (!trace.city) return groundTruth(id, t);
    const k = Math.floor(t * trace.hz), f = t * trace.hz - k;
    const index = lookup.get(id);
    if (index === undefined) throw Error('Unknown citizen');
    const a = trace.frames[k]?.list[index], b = trace.frames[k + 1]?.list[index] ?? a;
    if (!a || !b) throw Error('Missing reference');
    return { x: a[2] + (b[2] - a[2]) * f, z: a[3] + (b[3] - a[3]) * f, vx: a[12], vz: a[13], driving: Boolean(a[11] & 1) };
  }
  const ages: number[] = [];
  const positions: number[][][] = [];
  const remotes = new Map<number, RemoteCitizenRender>();
  const ids = new Set<number>();
  const previous = new Map<number, { x: number; z: number; vx: number; vz: number }>();
  const groups = [true, false].map(car => ({ car, jumps: [] as number[], error: [] as number[], live: [] as number[], lateral: [] as number[] }));
  let index = 0, bytes = 0, lastStamp = 0;
  const dt = 1 / trace.fps;
  for (let f = 0; f < trace.duration * trace.fps; f++) {
    const t = f * dt;
    function deliver(packet: OwaCitizensPacket) {
      for (const row of packet.list) {
        const snap = decodeCitizenSnapshot(row);
        if (!snap) throw Error('Invalid row');
        upsertRemoteCitizenRender(remotes, new Set(), new Map(), registry, config, snap, t, undefined, undefined, packet.simMs);
        if (snap.inVehicle) ids.add(snap.id);
      }
    }
    for (let frame = trace.frames[index]; frame && frame.arrival <= t * 1000; frame = trace.frames[++index]) {
      const { tick, ms, list } = frame;
      const rows = mode === 'sparse' ? stream(tick, ms, list, 0, 0, id => {
        const dest = reference(id, ms / 1000);
        return [dest.x + dest.vx * 0.4, dest.z + dest.vz * 0.4, ('driving' in dest ? dest.driving : id < LAB.cars) ? id : -1];
      }) : mode === 'full' ? { tick, simMs: ms, keyframe: true, list } : { list };
      const encoded = JSON.stringify({ t: 'citizens', minute: 500, ...rows });
      bytes += Buffer.byteLength(encoded);
      const packet = parseOwaCitizensPacket(JSON.parse(encoded));
      if (!packet) throw Error('Parser rejected frame');
      lastStamp = ms;
      if (!city.push(packet, frame.arrival)) deliver(packet);
    }
    city.advance(t * 1000, deliver);
    stepRemoteCitizenRenders(remotes, ids, 3.5, t, dt, undefined, city.active ? city.pose : undefined);
    const stamp = city.active ? city.stats.cursor / 1000 : (lastStamp + dt * 1000) / 1000;
    if (t >= LAB.warmup) ages.push((t - stamp) * 1000);
    if (t >= LAB.warmup && remotes.size !== trace.citizens) throw Error('Missing entities');
    if (process.argv[2] === '--plot') positions.push(Array.from(remotes, ([id, r]) => [id, +r.x.toFixed(3), +r.z.toFixed(3), +r.yaw.toFixed(4)]));
    for (const [id, r] of remotes) {
      const prev = previous.get(id);
      const vx = (r.x - (prev?.x ?? r.x)) / dt, vz = (r.z - (prev?.z ?? r.z)) / dt;
      previous.set(id, { x: r.x, z: r.z, vx, vz });
      if (!prev || t < LAB.warmup) continue;
      const group = groups[Number(!r.inVehicle)];
      if (!group) throw Error('Missing group');
      const truth = reference(id, stamp), live = reference(id, t);
      group.jumps.push(Math.hypot(vx - prev.vx, vz - prev.vz));
      group.lateral.push(Math.abs(vx * Math.cos(r.yaw) - vz * Math.sin(r.yaw)));
      group.error.push(Math.hypot(r.x - truth.x, r.z - truth.z));
      group.live.push(Math.hypot(r.x - live.x, r.z - live.z));
    }
  }
  if (process.argv[2] === '--plot' && process.argv[3]) writeFileSync(process.argv[3] + mode + Number(trace.stall) + '.json', JSON.stringify(positions));
  return { mode, city: !!trace.city, stall: trace.stall, bytes, underruns: city.stats.underruns, ageMs: percentile(ages), groups: groups.map(g => ({ car: g.car, deltaVelocity: percentile(g.jumps), sideways: percentile(g.lateral), error: percentile(g.error), live: percentile(g.live) })) };
}
const path = process.argv[3];
const traces: Recording[] = process.argv[2] === '--city' ? [cityRecording(world, registry)] : process.argv[2] === '--replay' && path ? JSON.parse(readFileSync(path, 'utf8')) : [recordTraffic(), recordTraffic(true)];
if ((process.argv[2] === '--record' || process.argv[2] === '--city') && path) writeFileSync(path, JSON.stringify(traces));
for (const trace of traces) {
  const old = replay(trace, 'legacy'), full = replay(trace, 'full'), sparse = replay(trace, 'sparse');
  for (const run of [old, full, sparse]) console.log(JSON.stringify(run));
  if (sparse.bytes > old.bytes * 0.6 || !trace.stall && sparse.underruns > 3 || sparse.ageMs > (trace.stall ? 550 : 260)) process.exitCode = 1;
  for (const [i, group] of sparse.groups.entries()) {
    const before = old.groups[i];
    if (!before || !(group.deltaVelocity < before.deltaVelocity * 0.4 && group.error < 0.15 && group.sideways < (trace.city && group.car ? 0.15 : before.sideways))) process.exitCode = 1;
  }
}
