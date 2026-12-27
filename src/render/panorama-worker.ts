import { decodePanorama, type PanoramaSource } from './panorama-rgbe.ts';

self.onmessage = (event: MessageEvent<PanoramaSource>) => {
  void decodePanorama(event.data).then(({ data, width, height }) => {
    self.postMessage({ data, width, height }, { transfer: [data.buffer] });
  }).catch(() => self.postMessage(null));
};
