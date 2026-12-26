import { decodeStreetProbes } from './street-probe-data.ts';

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  const result = decodeStreetProbes(event.data);
  self.postMessage(result, { transfer: [result.data.buffer] });
};
