import {
  computeCoupeSpecs,
  COUPE_SPEC_TUNE,
  type CoupeSpecs,
  type CoupeSpecsPreview,
} from './garage-cosmetics.ts';
import { CAR_TUNES, type CarTune } from './tuning.ts';
import type { GarageUpgradeId } from './world/garage-upgrades.ts';
import { VEHICLES, type VehicleKind } from './world/vehicle-contact.ts';

export type PlayerVehicleId = 'coupe' | 'vantage' | 'gt4rs' | 'gts911' | 'gt' | 'suv' | 'supercar';

export const PLAYER_VEHICLE_IDS: readonly PlayerVehicleId[] = ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt', 'suv', 'supercar'];

export const STARTER_VEHICLE_ID: PlayerVehicleId = 'gt4rs';

export const STARTER_OWNED_VEHICLES: readonly PlayerVehicleId[] = ['coupe', 'gt4rs', 'vantage', 'gts911'];

export type SpecialVehicleId = 'jet' | 'ufo' | 'cart' | 'banana' | 'duck' | 'couch';

export const SPECIAL_VEHICLE_IDS: readonly SpecialVehicleId[] = ['jet', 'ufo', 'cart', 'banana', 'duck', 'couch'];

export type HeroVehicleId = PlayerVehicleId | SpecialVehicleId;

export interface SpecialVehicleDef {
  readonly id: SpecialVehicleId;
  readonly name: string;
  readonly category: string;
  readonly tagline: string;
  readonly defaultPaint: string;
  readonly maxHp: number;
  readonly enginePitchScale: number;
  readonly hoodMount: readonly [number, number, number];
}

export const SPECIAL_VEHICLES: Record<SpecialVehicleId, SpecialVehicleDef> = {
  jet: {
    id: 'jet',
    name: 'Sunset Viper Jet',
    category: 'COASTAL JET',
    tagline: 'Hold W to roll, Space to lift off and climb, C to dive, Shift for afterburner, F mid-air to skydive',
    defaultPaint: 'white',
    maxHp: 460,
    enginePitchScale: 1.85,
    hoodMount: [0, 1.38, 1.45],
  },
  ufo: {
    id: 'ufo',
    name: 'Malibu Saucer UFO',
    category: 'VTOL SAUCER',
    tagline: 'Anti-gravity flying saucer: Space hover up, C descend, Shift warp surge, hovers over roads and ocean',
    defaultPaint: 'silver',
    maxHp: 520,
    enginePitchScale: 2.15,
    hoodMount: [0, 1.52, 1.25],
  },
  cart: {
    id: 'cart',
    name: 'Turbo Shopping Cart',
    category: 'MEME RIDE',
    tagline: 'Twin-rocket supermarket basket with rogue caster wheels and zero regard for physics',
    defaultPaint: 'red',
    maxHp: 260,
    enginePitchScale: 1.55,
    hoodMount: [0, 1.18, 0.35],
  },
  banana: {
    id: 'banana',
    name: 'Malibu Banana Mobile',
    category: 'MEME RIDE',
    tagline: 'Giant aerodynamic potassium cruiser engineered for buttery peel drifts down PCH',
    defaultPaint: 'cream',
    maxHp: 320,
    enginePitchScale: 1.16,
    hoodMount: [0, 1.12, 0.95],
  },
  duck: {
    id: 'duck',
    name: 'S.S. Quack',
    category: 'AMPHIBIOUS MEME',
    tagline: 'Giant sunglasses-wearing rubber duck that drives on roads and floats across Malibu ocean water',
    defaultPaint: 'cream',
    maxHp: 440,
    enginePitchScale: 0.88,
    hoodMount: [0, 1.68, 0.72],
  },
  couch: {
    id: 'couch',
    name: 'Malibu Lounge Couch',
    category: 'COUCH MEME',
    tagline: 'Motorized velvet living-room sofa with throw pillows, coffee table hood ornament, and twin V8 exhausts',
    defaultPaint: 'red',
    maxHp: 380,
    enginePitchScale: 0.82,
    hoodMount: [0, 1.24, 0.72],
  },
};

export interface VehicleSeatLayout {
  readonly centered: boolean;
  readonly seatX: number;
  readonly seatY: number;
  readonly hipHeight: number;
  readonly hipZ: number;
  readonly wheelX: number;
  readonly wheelY: number;
  readonly wheelZ: number;
  readonly wheelRadius?: number;
  readonly wheelRake?: number;
  readonly pedalX: number;
  readonly pedalY: number;
  readonly pedalZ: number;
}

const DEFAULT_SEAT: VehicleSeatLayout = {
  centered: false,
  seatX: 0.42,
  seatY: 0,
  hipHeight: 0.438,
  hipZ: -0.22,
  wheelX: 0.365,
  wheelY: 0.745,
  wheelZ: 0.175,
  pedalX: 0.37,
  pedalY: 0.345,
  pedalZ: 0.385,
} as const;

type CabinPoint = readonly [x: number, y: number, z: number];

function roadSeat(
  [seatX, hipHeight, hipZ]: CabinPoint,
  [wheelX, wheelY, wheelZ, wheelRadius, wheelRake]: readonly [...CabinPoint, radius: number, rake: number],
  [pedalX, pedalY, pedalZ]: CabinPoint,
): VehicleSeatLayout {
  return {
    centered: false,
    seatX,
    seatY: Math.max(0, hipHeight - DEFAULT_SEAT.hipHeight),
    hipHeight, hipZ, wheelX, wheelY, wheelZ, wheelRadius, wheelRake, pedalX, pedalY, pedalZ,
  };
}

export const VEHICLE_SEATS: Readonly<Record<VehicleKind, VehicleSeatLayout>> = {
  coupe: DEFAULT_SEAT,
  gt4rs: roadSeat([0.375, 0.36, -0.245], [0.355, 0.735, 0.15, 0.18, 0.24], [0.375, 0.285, 0.37]),
  vantage: roadSeat([0.42, 0.445, -0.355], [0.425, 0.79, -0.025, 0.195, 0.41], [0.41, 0.335, 0.25]),
  gts911: roadSeat([0.365, 0.425, -0.105], [0.345, 0.81, 0.24, 0.17, 0.28], [0.365, 0.33, 0.50]),
  gt: roadSeat([0.345, 0.465, -0.06], [0.315, 0.835, 0.33, 0.165, 0.37], [0.345, 0.35, 0.545]),
  suv: roadSeat([0.41, 0.755, 0.165], [0.39, 1.08, 0.44, 0.17, 0.35], [0.41, 0.57, 0.74]),
  supercar: roadSeat([0.37, 0.385, 0.06], [0.345, 0.79, 0.34, 0.165, 0.4], [0.37, 0.275, 0.665]),
  sedan: roadSeat([0.38, 0.51, 0.065], [0.34, 0.775, 0.305, 0.155, 0.5], [0.38, 0.40, 0.67]),
  cruiser: roadSeat([0.38, 0.51, 0.028], [0.34, 0.775, 0.268, 0.155, 0.5], [0.38, 0.40, 0.633]),
  ambulance: roadSeat([0.49, 0.975, 0.925], [0.49, 1.31, 1.28, 0.18, 0.4], [0.49, 0.785, 1.50]),
  jet: { centered: true, seatX: 0, seatY: 0.34, hipHeight: 0.76, hipZ: 0.48, wheelX: 0, wheelY: 1.04, wheelZ: 0.92, pedalX: 0, pedalY: 0.66, pedalZ: 1.08 },
  ufo: { centered: true, seatX: 0, seatY: 0.48, hipHeight: 0.92, hipZ: -0.1, wheelX: 0, wheelY: 1.22, wheelZ: 0.34, pedalX: 0, pedalY: 0.82, pedalZ: 0.48 },
  cart: { centered: true, seatX: 0, seatY: 0.22, hipHeight: 0.62, hipZ: -0.15, wheelX: 0, wheelY: 0.94, wheelZ: 0.34, pedalX: 0, pedalY: 0.52, pedalZ: 0.45 },
  banana: { centered: true, seatX: 0, seatY: 0.14, hipHeight: 0.56, hipZ: -0.2, wheelX: 0, wheelY: 0.86, wheelZ: 0.24, pedalX: 0, pedalY: 0.46, pedalZ: 0.46 },
  duck: { centered: true, seatX: 0, seatY: 0.68, hipHeight: 1.18, hipZ: -0.22, wheelX: 0, wheelY: 1.48, wheelZ: 0.22, pedalX: 0, pedalY: 1.02, pedalZ: 0.36 },
  couch: { centered: true, seatX: 0, seatY: 0.36, hipHeight: 0.9, hipZ: -0.22, wheelX: 0, wheelY: 1.16, wheelZ: 0.28, pedalX: 0, pedalY: 0.68, pedalZ: 0.48 },
} as const;

export function vehicleSeatLayout(kind: VehicleKind | undefined): VehicleSeatLayout {
  return (kind ? VEHICLE_SEATS[kind] : undefined) ?? DEFAULT_SEAT;
}

export function isFlyingVehicleKind(kind: VehicleKind | undefined): boolean {
  return kind === 'jet' || kind === 'ufo';
}

export const VEHICLE_COLLECTION = {
  storageKey: 'coastline:garage-vehicles:v1',
  version: 1,
} as const;

export const VEHICLE_SPEC_SCALE = {
  topSpeedPerMps: 2,
} as const;

export const VEHICLE_DOOR_CLEARANCE = {
  doorSideMargin: 0.54,
  exitSideMargin: 0.70,
  exitEndMargin: 0.92,
  doorBackRatio: 0.25,
  doorBackMax: 0.66,
  passengerBackZ: -0.1,
  defaultMaxHp: 350,
} as const;

export interface PlayerVehicleDef {
  readonly id: PlayerVehicleId;
  readonly name: string;
  readonly category: string;
  readonly tagline: string;
  readonly modelUrl: string;
  readonly price: number;
  readonly minRank: number;
  readonly accelScale: number;
  readonly gripScale: number;
  readonly slideGripScale: number;
  readonly lateralLimitScale: number;
  readonly driftYawScale: number;
  readonly brakeScale: number;
  readonly boostScale: number;
  readonly offRoadGripBonus: number;
  readonly maxHp: number;
  readonly enginePitchScale: number;
  readonly hoodMount: readonly [number, number, number];
  readonly specBase: CoupeSpecs;
}

export const PLAYER_VEHICLES: Record<PlayerVehicleId, PlayerVehicleDef> = {
  coupe: {
    id: 'coupe',
    name: 'Kaldera GT-5',
    category: 'SPORTS COUPE',
    tagline: 'Balanced coastal street coupe tuned for slide control and canyon runs',
    modelUrl: 'models/car.glb',
    price: 0,
    minRank: 1,
    accelScale: 1,
    gripScale: 1,
    slideGripScale: 1,
    lateralLimitScale: 1,
    driftYawScale: 1,
    brakeScale: 1,
    boostScale: 1,
    offRoadGripBonus: 0,
    maxHp: 350,
    enginePitchScale: 1,
    hoodMount: [0, 1.1, 0.78],
    specBase: { topSpeed: 0, accel: 0, grip: 0, brakes: 0, nitro: 0, armor: 0 },
  },
  gt4rs: {
    id: 'gt4rs',
    name: 'Weissach GT4 RS',
    category: 'TRACK SUPERCAR',
    tagline: 'Swan-neck aero track supercar with razor grip, carbon hood vents, and CAD twin-cam internals',
    modelUrl: 'models/vehicles/gt4rs.glb',
    price: 0,
    minRank: 1,
    accelScale: 1.20,
    gripScale: 1.24,
    slideGripScale: 0.84,
    lateralLimitScale: 1.16,
    driftYawScale: 1.14,
    brakeScale: 1.24,
    boostScale: 1.16,
    offRoadGripBonus: 0,
    maxHp: 385,
    enginePitchScale: 1.22,
    hoodMount: [0, 1.08, 0.72],
    specBase: { topSpeed: 18, accel: 20, grip: 24, brakes: 22, nitro: 12, armor: 6 },
  },
  vantage: {
    id: 'vantage',
    name: 'Solara V12 GT',
    category: 'SUPERCAR COUPE',
    tagline: 'Sleek grand-touring V12 coupe with full-width LED tailbar and balanced drift poise',
    modelUrl: 'models/vehicles/vantage.glb',
    price: 0,
    minRank: 1,
    accelScale: 1.16,
    gripScale: 1.16,
    slideGripScale: 0.88,
    lateralLimitScale: 1.12,
    driftYawScale: 1.12,
    brakeScale: 1.18,
    boostScale: 1.14,
    offRoadGripBonus: 0.02,
    maxHp: 390,
    enginePitchScale: 1.06,
    hoodMount: [0, 1.10, 0.74],
    specBase: { topSpeed: 14, accel: 16, grip: 18, brakes: 16, nitro: 10, armor: 8 },
  },
  gts911: {
    id: 'gts911',
    name: 'Apex 991 GTS',
    category: 'MODERN 911 GT',
    tagline: 'Widebody flat-six sports coupe with full-width red lightbar and ceramic brakes',
    modelUrl: 'models/vehicles/gts911.glb',
    price: 0,
    minRank: 1,
    accelScale: 1.18,
    gripScale: 1.20,
    slideGripScale: 0.86,
    lateralLimitScale: 1.14,
    driftYawScale: 1.14,
    brakeScale: 1.22,
    boostScale: 1.12,
    offRoadGripBonus: 0.02,
    maxHp: 380,
    enginePitchScale: 1.16,
    hoodMount: [0, 1.11, 0.74],
    specBase: { topSpeed: 16, accel: 18, grip: 20, brakes: 20, nitro: 8, armor: 6 },
  },
  gt: {
    id: 'gt',
    name: 'Apex 930 Turbo',
    category: 'GERMAN GT',
    tagline: 'Rear-biased German grand tourer with razor turn-in and carbon stopping power',
    modelUrl: 'models/vehicles/gt.glb',
    price: 2800,
    minRank: 3,
    accelScale: 1.12,
    gripScale: 1.14,
    slideGripScale: 0.90,
    lateralLimitScale: 1.08,
    driftYawScale: 1.14,
    brakeScale: 1.20,
    boostScale: 1.08,
    offRoadGripBonus: 0.02,
    maxHp: 370,
    enginePitchScale: 1.12,
    hoodMount: [0, 1.12, 0.76],
    specBase: { topSpeed: 8, accel: 10, grip: 14, brakes: 16, nitro: 4, armor: 4 },
  },
  suv: {
    id: 'suv',
    name: 'Malibu SRT-8 4x4',
    category: 'PERFORMANCE 4×4',
    tagline: 'Heavy-chassis 4x4 bruiser built for Zuma sand, curbs, and pursuit rams',
    modelUrl: 'models/vehicles/suv.glb',
    price: 4200,
    minRank: 5,
    accelScale: 0.85,
    gripScale: 0.88,
    slideGripScale: 0.94,
    lateralLimitScale: 0.88,
    driftYawScale: 0.76,
    brakeScale: 0.86,
    boostScale: 0.96,
    offRoadGripBonus: 0.34,
    maxHp: 520,
    enginePitchScale: 0.78,
    hoodMount: [0, 1.56, 0.88],
    specBase: { topSpeed: -8, accel: -8, grip: -4, brakes: -8, nitro: -2, armor: 30 },
  },
  supercar: {
    id: 'supercar',
    name: 'Monza 458 GT',
    category: 'EXOTIC SUPERCAR',
    tagline: 'Mid-engine V8 exotic with blistering straight-line pace and high-downforce aero',
    modelUrl: 'models/vehicles/supercar.glb',
    price: 7800,
    minRank: 8,
    accelScale: 1.24,
    gripScale: 1.24,
    slideGripScale: 0.76,
    lateralLimitScale: 1.16,
    driftYawScale: 1.12,
    brakeScale: 1.08,
    boostScale: 1.18,
    offRoadGripBonus: -0.04,
    maxHp: 340,
    enginePitchScale: 1.28,
    hoodMount: [0, 1.04, 0.72],
    specBase: { topSpeed: 20, accel: 22, grip: 22, brakes: 10, nitro: 12, armor: -4 },
  },
};

export const STREET_VEHICLE_TUNES = {
  sedan: {
    id: 'street',
    name: 'Street',
    accelScale: 0.78,
    gripScale: 0.90,
    slideGripScale: 1.08,
    lateralLimitScale: 0.86,
    driftYawScale: 0.84,
    brakeScale: 0.92,
    boostScale: 0.85,
  },
  cruiser: {
    id: 'street',
    name: 'Street',
    accelScale: 0.94,
    gripScale: 1.05,
    slideGripScale: 1.02,
    lateralLimitScale: 0.96,
    driftYawScale: 0.95,
    brakeScale: 1.26,
    boostScale: 1.04,
  },
  ambulance: {
    id: 'street',
    name: 'Street',
    accelScale: 0.58,
    gripScale: 0.78,
    slideGripScale: 1.02,
    lateralLimitScale: 0.74,
    driftYawScale: 0.68,
    brakeScale: 0.72,
    boostScale: 0.75,
  },
  jet: {
    id: 'street',
    name: 'Street',
    accelScale: 1.55,
    gripScale: 1.05,
    slideGripScale: 0.95,
    lateralLimitScale: 1.05,
    driftYawScale: 0.9,
    brakeScale: 1.15,
    boostScale: 1.45,
  },
  cart: {
    id: 'drift',
    name: 'Drift',
    accelScale: 1.18,
    gripScale: 0.88,
    slideGripScale: 0.72,
    lateralLimitScale: 1.18,
    driftYawScale: 1.48,
    brakeScale: 1.12,
    boostScale: 1.42,
  },
  banana: {
    id: 'drift',
    name: 'Drift',
    accelScale: 1.14,
    gripScale: 0.92,
    slideGripScale: 0.64,
    lateralLimitScale: 1.24,
    driftYawScale: 1.42,
    brakeScale: 0.98,
    boostScale: 1.24,
  },
  duck: {
    id: 'street',
    name: 'Street',
    accelScale: 0.96,
    gripScale: 0.94,
    slideGripScale: 0.92,
    lateralLimitScale: 0.94,
    driftYawScale: 1.06,
    brakeScale: 0.96,
    boostScale: 1.12,
  },
  ufo: {
    id: 'street',
    name: 'Street',
    accelScale: 1.45,
    gripScale: 1.18,
    slideGripScale: 1.05,
    lateralLimitScale: 1.12,
    driftYawScale: 1.0,
    brakeScale: 1.25,
    boostScale: 1.38,
  },
  couch: {
    id: 'drift',
    name: 'Drift',
    accelScale: 1.06,
    gripScale: 0.96,
    slideGripScale: 0.72,
    lateralLimitScale: 1.16,
    driftYawScale: 1.34,
    brakeScale: 1.02,
    boostScale: 1.32,
  },
} as const satisfies Record<Exclude<VehicleKind, PlayerVehicleId>, CarTune>;

export interface VehicleCollectionState {
  readonly owned: readonly PlayerVehicleId[];
  readonly active: PlayerVehicleId;
}

export interface VehiclePurchaseCheck {
  readonly ok: boolean;
  readonly reason?: 'owned' | 'rank' | 'cash';
  readonly price: number;
  readonly minRank: number;
}

export interface VehicleActionResult {
  readonly next: VehicleCollectionState;
  readonly cost: number;
  readonly action: 'equipped' | 'bought' | 'locked';
  readonly message: string;
}

export interface VehicleDoorLayout {
  readonly doorX: number;
  readonly doorZ: number;
  readonly exitFallbacks: readonly (readonly [number, number])[];
}

export function isPlayerVehicleId(value: unknown): value is PlayerVehicleId {
  return typeof value === 'string' && PLAYER_VEHICLE_IDS.some((id) => id === value);
}

export function isSpecialVehicleId(value: unknown): value is SpecialVehicleId {
  return typeof value === 'string' && SPECIAL_VEHICLE_IDS.some((id) => id === value);
}

export function isHeroVehicleId(value: unknown): value is HeroVehicleId {
  return isPlayerVehicleId(value) || isSpecialVehicleId(value);
}

export function vehicleMaxHp(kind: VehicleKind): number {
  if (isPlayerVehicleId(kind)) return PLAYER_VEHICLES[kind].maxHp;
  if (isSpecialVehicleId(kind)) return SPECIAL_VEHICLES[kind].maxHp;
  return VEHICLE_DOOR_CLEARANCE.defaultMaxHp;
}

export function defaultVehicleCollection(): VehicleCollectionState {
  return { owned: [...STARTER_OWNED_VEHICLES], active: STARTER_VEHICLE_ID };
}

function normalizeOwned(value: unknown): PlayerVehicleId[] {
  const list = Array.isArray(value) ? value : [];
  return PLAYER_VEHICLE_IDS.filter((id) => STARTER_OWNED_VEHICLES.includes(id) || list.includes(id));
}

export function parseVehicleCollection(raw: string | null): VehicleCollectionState {
  if (!raw) return defaultVehicleCollection();
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || !('version' in saved) || saved.version !== VEHICLE_COLLECTION.version) {
      return defaultVehicleCollection();
    }
    const owned = normalizeOwned('owned' in saved ? saved.owned : []);
    const active = 'active' in saved && isPlayerVehicleId(saved.active) && owned.includes(saved.active)
      ? saved.active
      : STARTER_VEHICLE_ID;
    return { owned, active };
  } catch {
    return defaultVehicleCollection();
  }
}

export function serializeVehicleCollection(state: VehicleCollectionState): string {
  const owned = normalizeOwned(state.owned);
  const active = owned.includes(state.active) ? state.active : STARTER_VEHICLE_ID;
  return JSON.stringify({ version: VEHICLE_COLLECTION.version, owned, active });
}

function safeCashAmount(cash: number): number {
  return Number.isFinite(cash) ? Math.max(0, Math.floor(cash)) : 0;
}

function safeCareerRank(rank: number): number {
  return Number.isFinite(rank) ? Math.max(1, Math.floor(rank)) : 1;
}

export function canPurchaseVehicle(
  state: VehicleCollectionState,
  id: PlayerVehicleId,
  cash: number,
  careerRank: number,
): VehiclePurchaseCheck {
  const def = PLAYER_VEHICLES[id];
  if (state.owned.includes(id)) {
    return { ok: false, reason: 'owned', price: def.price, minRank: def.minRank };
  }
  const rank = safeCareerRank(careerRank);
  if (rank < def.minRank) {
    return { ok: false, reason: 'rank', price: def.price, minRank: def.minRank };
  }
  const balance = safeCashAmount(cash);
  if (balance < def.price) {
    return { ok: false, reason: 'cash', price: def.price, minRank: def.minRank };
  }
  return { ok: true, price: def.price, minRank: def.minRank };
}

export function purchaseOrSelectVehicle(
  state: VehicleCollectionState,
  id: PlayerVehicleId,
  cash: number,
  careerRank: number,
): VehicleActionResult {
  const def = PLAYER_VEHICLES[id];
  if (state.owned.includes(id)) {
    const next = state.active === id ? state : { owned: normalizeOwned(state.owned), active: id };
    const message = state.active === id ? `${def.name} already active` : `Equipped ${def.name}`;
    return { next, cost: 0, action: 'equipped', message };
  }
  const check = canPurchaseVehicle(state, id, cash, careerRank);
  if (!check.ok) {
    if (check.reason === 'rank') {
      return { next: state, cost: 0, action: 'locked', message: `Requires Rank ${def.minRank} for ${def.name}` };
    }
    const shortfall = Math.max(1, def.price - safeCashAmount(cash));
    return {
      next: state,
      cost: 0,
      action: 'locked',
      message: `Need $${shortfall.toLocaleString('en-US')} more for ${def.name}`,
    };
  }
  const owned = PLAYER_VEHICLE_IDS.filter((vid) => STARTER_OWNED_VEHICLES.includes(vid) || vid === id || state.owned.includes(vid));
  return {
    next: { owned, active: id },
    cost: def.price,
    action: 'bought',
    message: `Purchased & equipped ${def.name}`,
  };
}

export function applyVehicleClassTune(baseTune: CarTune, id: PlayerVehicleId): CarTune {
  if (id === 'coupe') return baseTune;
  const def = PLAYER_VEHICLES[id];
  return {
    ...baseTune,
    accelScale: baseTune.accelScale * def.accelScale,
    gripScale: baseTune.gripScale * def.gripScale,
    slideGripScale: baseTune.slideGripScale * def.slideGripScale,
    lateralLimitScale: baseTune.lateralLimitScale * def.lateralLimitScale,
    driftYawScale: baseTune.driftYawScale * def.driftYawScale,
    brakeScale: (baseTune.brakeScale ?? 1) * def.brakeScale,
    boostScale: (baseTune.boostScale ?? 1) * def.boostScale,
  };
}

const VEHICLE_STOCK_TUNES: Record<VehicleKind, CarTune> = {
  coupe: CAR_TUNES.street,
  vantage: applyVehicleClassTune(CAR_TUNES.street, 'vantage'),
  gt4rs: applyVehicleClassTune(CAR_TUNES.street, 'gt4rs'),
  gts911: applyVehicleClassTune(CAR_TUNES.street, 'gts911'),
  gt: applyVehicleClassTune(CAR_TUNES.street, 'gt'),
  suv: applyVehicleClassTune(CAR_TUNES.street, 'suv'),
  supercar: applyVehicleClassTune(CAR_TUNES.street, 'supercar'),
  sedan: STREET_VEHICLE_TUNES.sedan,
  cruiser: STREET_VEHICLE_TUNES.cruiser,
  ambulance: STREET_VEHICLE_TUNES.ambulance,
  jet: STREET_VEHICLE_TUNES.jet,
  cart: STREET_VEHICLE_TUNES.cart,
  banana: STREET_VEHICLE_TUNES.banana,
  duck: STREET_VEHICLE_TUNES.duck,
  ufo: STREET_VEHICLE_TUNES.ufo,
  couch: STREET_VEHICLE_TUNES.couch,
};

export function vehicleStockTune(kind: VehicleKind): CarTune {
  return VEHICLE_STOCK_TUNES[kind];
}

function clampSpec(value: number): number {
  return Math.min(COUPE_SPEC_TUNE.max, Math.max(COUPE_SPEC_TUNE.min, Math.round(value)));
}

export function computeVehicleSpecs(
  id: PlayerVehicleId,
  tune: CarTune,
  fitted: readonly GarageUpgradeId[],
): CoupeSpecs {
  const base = computeCoupeSpecs(tune, fitted);
  const offset = PLAYER_VEHICLES[id].specBase;
  const topSpeedOffset = Math.round((VEHICLES[id].topSpeed - VEHICLES.coupe.topSpeed) * VEHICLE_SPEC_SCALE.topSpeedPerMps);
  return {
    topSpeed: clampSpec(base.topSpeed + topSpeedOffset),
    accel: clampSpec(base.accel + offset.accel),
    grip: clampSpec(base.grip + offset.grip),
    brakes: clampSpec(base.brakes + offset.brakes),
    nitro: clampSpec(base.nitro + offset.nitro),
    armor: clampSpec(base.armor + offset.armor),
  };
}

export function previewVehicleSpecs(
  activeId: PlayerVehicleId,
  previewId: PlayerVehicleId | null,
  tune: CarTune,
  fitted: readonly GarageUpgradeId[],
): CoupeSpecsPreview {
  const current = computeVehicleSpecs(activeId, tune, fitted);
  if (!previewId || previewId === activeId) return { current, preview: current };
  return { current, preview: computeVehicleSpecs(previewId, tune, fitted) };
}

export function vehicleExitDoorLocal(kind: VehicleKind): VehicleDoorLayout {
  const spec = VEHICLES[kind];
  const doorX = Math.round((spec.halfWidth + VEHICLE_DOOR_CLEARANCE.doorSideMargin) * 1000) / 1000;
  const doorZ = -Math.round(Math.min(VEHICLE_DOOR_CLEARANCE.doorBackMax, spec.halfLength * VEHICLE_DOOR_CLEARANCE.doorBackRatio) * 100) / 100;
  const exitSideX = Math.round((spec.halfWidth + VEHICLE_DOOR_CLEARANCE.exitSideMargin) * 1000) / 1000;
  const exitEndZ = Math.round((spec.halfLength + VEHICLE_DOOR_CLEARANCE.exitEndMargin) * 1000) / 1000;
  return {
    doorX,
    doorZ,
    exitFallbacks: [
      [exitSideX, doorZ],
      [-exitSideX, VEHICLE_DOOR_CLEARANCE.passengerBackZ],
      [0, -exitEndZ],
      [0, exitEndZ],
      [0, 0],
    ],
  };
}
