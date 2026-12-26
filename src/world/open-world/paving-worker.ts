import { packPaving } from './paving-transfer.ts';
import { paveRoads, type PavingPlan } from './road-surfaces.ts';

self.onmessage = (event: MessageEvent<PavingPlan>) => {
  const { packet, transfer } = packPaving(paveRoads(event.data));
  self.postMessage(packet, { transfer });
};
