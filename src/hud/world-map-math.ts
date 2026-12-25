import { DRIFT_ZONES } from '../../sim/drift-zones.ts';
import { clamp } from '../../sim/math.ts';
import { SPEED_TRAPS } from '../../sim/speed-traps.ts';
import { STOREFRONT } from '../../sim/world/storefront.ts';
import { nearestRoadTo, surfaceAt, type World as MalibuWorld } from '../../sim/world/world.ts';

export const WORLD_MAP = {
  atlasScale: 0.72,
  atlasMargin: 120,
  minZoom: 1,
  maxZoom: 4.5,
  openZoom: 1.35,
  focusZoom: 1.9,
  wheelZoomStep: 1.16,
  buttonZoomStep: 1.35,
  dragThresholdPx: 6,
  poiSnapPx: 20,
  driveEtaSpeedMps: 26,
  redrawSeconds: 1 / 30,
  listRefreshSeconds: 1.2,
  roadScale: 1.65,
  roadColour: { highway: '#d6dbe4', street: '#8e96a3', canyon: '#bfa57d', pier: '#a88d6b' },
  poiColours: {
    garage: '#ffb648',
    hospital: '#fb7185',
    landmark: '#38bdf8',
    drift: '#ff5cb8',
    radar: '#f59e0b',
    ramp: '#34d399',
  },
  dotColours: {
    cop: '#ff4a3d',
    copBlue: '#4aa3ff',
    friend: '#7dffb0',
    bot: '#f87171',
    drop: '#facc15',
    bounty: '#f43f5e',
    checkpoint: '#38bdf8',
    car: '#e2e8f0',
  },
  routeHaloColour: 'rgba(6, 10, 18, 0.88)',
  routeColour: '#62e4ff',
  routeHaloWidth: 8,
  routeWidth: 4,
  routePaddingPx: 32,
  playerLabelGapPx: 22,
  pinLabelGapPx: 20,
  pinLabelRadiusPx: 16,
  pinPulseHz: 2.2,
  labelZoomThreshold: 1.75,
  pierX: 700,
  pierZ: 760,
  canyonX: -900,
  canyonZ: -10,
} as const;

const RAMP_LABELS: Readonly<Record<string, string>> = {
  'beach-ramp': 'Ramp · Beach',
  'beach-kicker': 'Ramp · Pier Beach',
  'park-ramp': 'Ramp · Civic Park',
  'dolphin-kicker': 'Ramp · Dolphin Way',
} as const;

export type MapPoiKind = keyof typeof WORLD_MAP.poiColours;
export type MapFilter = 'all' | 'garages' | 'landmarks' | 'activities';

export interface MapPoi {
  readonly id: string;
  readonly kind: MapPoiKind;
  readonly label: string;
  readonly x: number;
  readonly z: number;
}

export interface MapViewState {
  readonly centerX: number;
  readonly centerZ: number;
  readonly zoom: number;
  readonly width: number;
  readonly height: number;
  readonly worldSpanX: number;
  readonly worldSpanZ: number;
}

export interface MapBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface MapRoute {
  readonly x: number;
  readonly z: number;
  readonly pinX: number | null;
  readonly pinZ: number | null;
  readonly route: readonly (readonly [number, number])[] | null;
}

export function fitMapRoute(
  view: MapViewState,
  frame: MapRoute,
  insets: { readonly left: number; readonly top: number; readonly bottom: number },
): MapViewState | null {
  if (frame.pinX === null || frame.pinZ === null) return null;
  let minX = Math.min(frame.x, frame.pinX), maxX = Math.max(frame.x, frame.pinX);
  let minZ = Math.min(frame.z, frame.pinZ), maxZ = Math.max(frame.z, frame.pinZ);
  for (const [x, z] of frame.route ?? []) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const padded = (span: number): number => Math.max(1, span - Math.min(span / 2, WORLD_MAP.routePaddingPx * 2));
  const width = padded(view.width - insets.left);
  const height = padded(view.height - insets.top - insets.bottom);
  const base = basePixelsPerMetre({ ...view, zoom: 1 });
  const zoom = Math.min(WORLD_MAP.maxZoom, width / Math.max(1, maxX - minX) / base, height / Math.max(1, maxZ - minZ) / base);
  const ppm = base * zoom;
  return {
    ...view,
    centerX: (minX + maxX - insets.left / ppm) * 0.5,
    centerZ: (minZ + maxZ - (insets.top - insets.bottom) / ppm) * 0.5,
    zoom,
  };
}

export function basePixelsPerMetre(view: MapViewState): number {
  const safeSpanX = Math.max(1, view.worldSpanX);
  const safeSpanZ = Math.max(1, view.worldSpanZ);
  return Math.min(view.width / safeSpanX, view.height / safeSpanZ) * view.zoom;
}

export function worldToMapPixel(wx: number, wz: number, view: MapViewState): { readonly x: number; readonly y: number } {
  const ppm = basePixelsPerMetre(view);
  return {
    x: view.width * 0.5 + (wx - view.centerX) * ppm,
    y: view.height * 0.5 + (wz - view.centerZ) * ppm,
  };
}

export function mapPixelToWorld(px: number, py: number, view: MapViewState): { readonly x: number; readonly z: number } {
  const ppm = Math.max(1e-5, basePixelsPerMetre(view));
  return {
    x: view.centerX + (px - view.width * 0.5) / ppm,
    z: view.centerZ + (py - view.height * 0.5) / ppm,
  };
}

export function clampMapCenter(centerX: number, centerZ: number, bounds: MapBounds): { readonly x: number; readonly z: number } {
  return {
    x: clamp(centerX, bounds.minX - WORLD_MAP.atlasMargin, bounds.maxX + WORLD_MAP.atlasMargin),
    z: clamp(centerZ, bounds.minZ - WORLD_MAP.atlasMargin, bounds.maxZ + WORLD_MAP.atlasMargin),
  };
}

export function playerMapHeadingRadians(yaw: number): number {
  return Math.atan2(Math.sin(yaw), -Math.cos(yaw));
}

export function formatMapDistance(metres: number): string {
  if (!Number.isFinite(metres) || metres <= 0) return '0 m';
  if (metres < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

export function estimateEtaSeconds(metres: number): number {
  if (!Number.isFinite(metres) || metres <= 0) return 0;
  return Math.max(1, Math.round(metres / WORLD_MAP.driveEtaSpeedMps));
}

export function formatDriveEta(metres: number): string {
  const seconds = estimateEtaSeconds(metres);
  if (seconds < 60) return `${seconds} sec`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`;
}

export function matchesMapFilter(kind: MapPoiKind, filter: MapFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'garages') return kind === 'garage' || kind === 'hospital';
  if (filter === 'landmarks') return kind === 'landmark';
  return kind === 'drift' || kind === 'radar' || kind === 'ramp';
}

export function buildMapPois(world: MalibuWorld): readonly MapPoi[] {
  const pois: MapPoi[] = [];
  for (const g of world.garages) {
    pois.push({ id: g.id, kind: 'garage', label: g.name, x: g.x, z: g.z });
  }
  for (const h of world.hospitals.values()) {
    pois.push({ id: `hosp-${h.name.toLowerCase().replace(/\s+/g, '-')}`, kind: 'hospital', label: `${h.name} Hospital`, x: h.x, z: h.z });
  }
  for (const sf of world.storefronts.values()) {
    pois.push({
      id: sf.id,
      kind: 'landmark',
      label: sf.label,
      x: sf.x + sf.nx * STOREFRONT.approach,
      z: sf.z + sf.nz * STOREFRONT.approach,
    });
  }
  pois.push({ id: 'pier', kind: 'landmark', label: 'Malibu Pier', x: WORLD_MAP.pierX, z: WORLD_MAP.pierZ });
  pois.push({ id: 'latigo-canyon', kind: 'landmark', label: 'Latigo Canyon', x: WORLD_MAP.canyonX, z: WORLD_MAP.canyonZ });
  for (const z of DRIFT_ZONES) {
    pois.push({ id: `dz-${z.id}`, kind: 'drift', label: `Drift · ${z.name}`, x: z.gateA.x, z: z.gateA.z });
  }
  for (const t of SPEED_TRAPS) {
    pois.push({ id: `trap-${t.id}`, kind: 'radar', label: `Trap · ${t.name}`, x: t.x, z: t.z });
  }
  for (const r of world.ramps) {
    pois.push({ id: r.id, kind: 'ramp', label: RAMP_LABELS[r.id] ?? `Ramp · ${r.id}`, x: r.x, z: r.z });
  }
  return pois;
}

export function findClosestPoi(pois: readonly MapPoi[], wx: number, wz: number, maxMetres: number): MapPoi | null {
  let best: MapPoi | null = null;
  let bestDist = maxMetres;
  for (const poi of pois) {
    const d = Math.hypot(poi.x - wx, poi.z - wz);
    if (d <= bestDist) {
      bestDist = d;
      best = poi;
    }
  }
  return best;
}

export function describeCustomPin(world: MalibuWorld, x: number, z: number): string {
  const near = nearestRoadTo(world, x, z);
  if (near && near.distance < near.road.halfWidth + 14) return `Pin · ${near.road.name}`;
  const surf = surfaceAt(world, x, z);
  if (surf === 'water') return 'Pin · Pacific Ocean';
  if (surf === 'sand') return 'Pin · Zuma Beach';
  return 'Pin · Malibu';
}
