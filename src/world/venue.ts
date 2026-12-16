import type * as THREE from 'three';
import type { Terrain } from '../../sim/body.ts';
import { COAST_HIGHWAY, DUSK_CIRCUIT, type Track, type TrackLayout } from '../../sim/track.ts';
import type { Sky } from '../render/sky.ts';
import type { RoadSurface } from './road-material.ts';

export type VenueId = 'world' | 'coast' | 'city' | 'beaver';

export type TrafficMode = 'none' | 'kicks' | 'ram';

export interface VenueInfo {
  readonly id: VenueId;
  readonly name: string;
  readonly tagline: string;
  readonly layout: TrackLayout;
  readonly traffic: TrafficMode;
}

export const VENUES: readonly VenueInfo[] = [
  { id: 'world', name: 'Malibu', tagline: 'Open world · cops, garages, ramps and other drivers', layout: COAST_HIGHWAY, traffic: 'ram' },
  { id: 'coast', name: 'Coast Highway', tagline: 'Coast highway · two-way traffic, tunnel and bridge', layout: COAST_HIGHWAY, traffic: 'ram' },
  { id: 'city', name: 'Night Circuit', tagline: 'Night circuit · rain, drift and street traffic', layout: DUSK_CIRCUIT, traffic: 'ram' },
  { id: 'beaver', name: 'Beaver Run', tagline: 'Motorcycle · Z bumps left, C bumps right', layout: COAST_HIGHWAY, traffic: 'kicks' },
];

export const DEFAULT_VENUE: VenueId = 'world';
export const VENUE_STORAGE_KEY = 'rainline.track';
export const VENUE_QUERY = 'track';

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
  readonly terrain: Terrain;
  update(view: VenueView): number;
  dispose?(): void;
}

const isVenueId = (value: string | null): value is VenueId => VENUES.some((venue) => venue.id === value);

export function chooseVenue(search: string, stored: string | null, fallback: VenueId = DEFAULT_VENUE): VenueId {
  const asked = new URLSearchParams(search).get(VENUE_QUERY);
  if (isVenueId(asked)) return asked;
  return isVenueId(stored) ? stored : fallback;
}

export function venueAddress(path: string, id: string, search = ''): string {
  const params = new URLSearchParams(search);
  params.set(VENUE_QUERY, id);
  return `${path}?${params.toString()}`;
}

export function venueInfo(id: VenueId): VenueInfo {
  const found = VENUES.find((venue) => venue.id === id) ?? VENUES[0];
  if (!found) throw new Error('no venues are defined');
  return found;
}
