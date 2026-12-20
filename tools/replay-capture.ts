import { readFileSync, writeFileSync } from 'node:fs';
import { parseOwaCitizensPacket } from '../net/citizen-wire.ts';
import { createWorldPlayback } from '../net/world-playback.ts';

const [, , input, output, fpsArg] = process.argv;
const fps = Number(fpsArg ?? 18);
if (!input || !output || !Number.isFinite(fps) || fps <= 0 || fps > 240) throw Error('Expected input.json output.json fps');
const data: unknown = JSON.parse(readFileSync(input, 'utf8'));
if (!Array.isArray(data) || data.length > 320) throw Error('Invalid motion capture');
const frames = data.map(item => {
  const packet = parseOwaCitizensPacket(item.packet);
  const arrival: unknown = item.arrival;
  if (!packet || typeof arrival !== 'number' || !Number.isFinite(arrival) || arrival < 0) throw Error('Invalid motion frame');
  return { packet, arrival };
});
const city = createWorldPlayback();
let i = frames.findIndex(frame => frame.packet.keyframe !== false);
const start = frames[i]?.arrival, end = frames.at(-1)?.arrival;
if (start === undefined || end === undefined || end < start || end - start > 120000) throw Error('No usable keyframe or capture too long');
const results = [];
let ids: number[] = [];
for (let frameIndex = 0; frameIndex < (end - start) * fps / 1000; frameIndex++) {
  const now = start + frameIndex * 1000 / fps;
  for (let frame = frames[i]; frame && frame.arrival <= now; frame = frames[++i]) city.push(frame.packet, frame.arrival);
  city.advance(now, packet => {
    ids = packet.list.map(row => row[0] ?? 0);
    for (const row of packet.ambulances ?? []) ids.push(-1 - (row[0] ?? 0));
  });
  results.push({ now, ...city.stats, poses: ids.map(id => [id, city.pose(id, { x: 0, z: 0, yaw: 0, speed: 0, steer: 0 })]) });
}
writeFileSync(output, JSON.stringify(results));
console.log({ outputFrames: results.length, fps, ...city.stats });
