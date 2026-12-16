import type { SpecialVehicleId } from '../../sim/vehicle-catalog.ts';
import type { CarVisual } from './car-model.ts';

export type SpecialVehicleFactory = (kind: SpecialVehicleId) => CarVisual;

let cachedFactory: SpecialVehicleFactory | null = null;
let inflightFactory: Promise<SpecialVehicleFactory> | null = null;

export function cachedSpecialVehicleFactory(): SpecialVehicleFactory | null {
  return cachedFactory;
}

export function loadSpecialVehicleFactory(): Promise<SpecialVehicleFactory> {
  if (cachedFactory) return Promise.resolve(cachedFactory);
  if (!inflightFactory) {
    inflightFactory = import('./special-vehicles.ts').then((mod) => {
      cachedFactory = mod.createSpecialVehicleVisual;
      return cachedFactory;
    }).catch((err: unknown) => {
      inflightFactory = null;
      throw err;
    });
  }
  return inflightFactory;
}
