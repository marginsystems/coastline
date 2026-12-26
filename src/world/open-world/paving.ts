import type { Crossing } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import { runBootWorker } from '../../boot-worker.ts';
import { unpackPaving, type PavingPacket } from './paving-transfer.ts';
import { planPaving, type RoadBuffers } from './road-surfaces.ts';

export async function preparePaving(world: World, crossings: readonly Crossing[]): Promise<RoadBuffers | null> {
  if (typeof Worker === 'undefined') return null;
  try {
    const plan = planPaving(world, crossings);
    const worker = new Worker(new URL('./paving-worker.ts', import.meta.url), { type: 'module' });
    return unpackPaving(await runBootWorker<PavingPacket>(worker, plan));
  } catch (error: unknown) {
    console.warn('Preparing roads on the main thread.', error);
    return null;
  }
}
