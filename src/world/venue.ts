import type * as THREE from 'three';
import { COAST_HIGHWAY, type Track, type TrackLayout } from '../../sim/track.ts';
import type { Sky } from '../render/sky.ts';
import type { RoadSurface } from './road-material.ts';

export type VenueId = 'world';

export interface VenueInfo {
  readonly id: VenueId;
  readonly name: string;
  readonly tagline: string;
  readonly layout: TrackLayout;
}

const MALIBU_VENUE: VenueInfo = {
  id: 'world',
  name: 'Malibu',
  tagline: 'Open world · cops, garages, ramps and other drivers',
  layout: COAST_HIGHWAY,
};

export interface VenueView {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  readonly yaw: number;
  readonly trackIndex: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly treeDetailMetres: number;
  readonly hillOakMetres: number;
  readonly townDetailMetres?: number;
  readonly grassDensity?: number;
}

export interface Venue {
  readonly info: VenueInfo;
  readonly track: Track;
  readonly sky: Sky;
  readonly road: RoadSurface;
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  readonly rainColour: readonly [number, number, number];
  readonly rainAmount: number;
  readonly rainDensity: number;
  update(view: VenueView): number;
  dispose?(): void;
}

export function venueInfo(_id: VenueId = 'world'): VenueInfo {
  return MALIBU_VENUE;
}
