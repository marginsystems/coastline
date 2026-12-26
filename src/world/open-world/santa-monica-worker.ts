import { decodeMountainSurface } from './santa-monica-data.ts';

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  const surface = decodeMountainSurface(event.data);
  const { positions, uv, indices, normal, sunlight, skylight } = surface;
  self.postMessage(surface, { transfer: [positions.buffer, uv.buffer, indices.buffer, normal.buffer, sunlight.buffer, skylight.buffer] });
};
