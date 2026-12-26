import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  const { data, width, height } = new HDRLoader().parse(event.data);
  if (!(data instanceof Uint16Array)) throw new Error('Expected a half-float panorama');
  self.postMessage({ data, width, height }, { transfer: [data.buffer] });
};
