import { M } from './dmath.ts';
import { clamp } from './math.ts';
import type { Rng } from './rng.ts';

export type WorldEventKind = 'king-of-the-pier' | 'armored-convoy' | 'street-heist';
export type WorldEventPhase = 'cooldown' | 'announce' | 'active' | 'resolved';

export const WORLD_EVENT_KINDS: readonly [WorldEventKind, WorldEventKind, WorldEventKind] = [
  'king-of-the-pier',
  'armored-convoy',
  'street-heist',
];

export const WORLD_EVENTS = {
  initialDelaySeconds: 28,
  cooldownSeconds: 55,
  announceSeconds: 10,
  resolvedHoldSeconds: 3,
  pier: {
    title: 'KING OF THE PIER',
    subtitle: 'Malibu Pier Deck',
    captureRadius: 18,
    durationSeconds: 95,
    holdTargetSeconds: 22,
    onFootCaptureRate: 1.25,
    drivingCaptureRate: 1.0,
    decayRate: 0.25,
    cashReward: 950,
    repReward: 220,
    rallyBots: 3,
    wantedPulse: 0,
    spawnLootChest: false,
    fallbackX: 700,
    fallbackZ: 740,
    pierLengthShare: 0.8,
  },
  convoy: {
    title: 'ARMORED CONVOY',
    subtitle: 'Pacific Coast Highway',
    convoySpeed: 17,
    stalledSpeedFactor: 0.15,
    maxHp: 520,
    interceptRadius: 16,
    durationSeconds: 110,
    stallSeconds: 5.5,
    laneWidthShare: 0.42,
    pchMinZ: 300,
    pchMinX: -650,
    pchMaxX: 650,
    fallbackSampleSpacing: 4,
    cashReward: 1200,
    repReward: 280,
    rallyBots: 2,
    wantedPulse: 1,
    spawnLootChest: true,
  },
  heist: {
    title: 'MALIBU VAULT HEIST',
    subtitle: 'Civic Center Plaza',
    crackRadius: 12,
    durationSeconds: 100,
    crackTargetSeconds: 14,
    onFootCrackRate: 1.0,
    drivingCrackRate: 0.35,
    decayRate: 0.3,
    cashReward: 1100,
    repReward: 250,
    rallyBots: 4,
    wantedPulse: 2,
    spawnLootChest: false,
  },
} as const;

export interface WorldEventRoadSample {
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly nx: number;
  readonly nz: number;
  readonly s: number;
}

export interface WorldEventRoad {
  readonly id: string;
  readonly kind?: string;
  readonly closed?: boolean;
  readonly halfWidth?: number;
  readonly length?: number;
  readonly spacing?: number;
  readonly samples: readonly WorldEventRoadSample[];
}

export interface WorldEventWorld {
  readonly malibu?: WorldEventWorld;
  readonly roads?: readonly WorldEventRoad[];
  readonly loop?: WorldEventRoad;
  readonly map?: {
    readonly parks?: readonly (readonly [number, number])[];
    readonly shoreCafes?: readonly { readonly x: number; readonly z: number }[];
  };
  readonly garages?: readonly { readonly id?: string; readonly name?: string; readonly x: number; readonly z: number }[];
}

export interface WorldEventActor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly alive: boolean;
  readonly driving: boolean;
}

export interface WorldEventContestant {
  readonly x: number;
  readonly z: number;
  readonly alive: boolean;
}

export type WorldEventSimEvent =
  | { readonly kind: 'world-event-announced'; readonly eventKind: WorldEventKind; readonly title: string; readonly subtitle: string; readonly x: number; readonly z: number; readonly countdown: number }
  | { readonly kind: 'world-event-started'; readonly eventKind: WorldEventKind; readonly title: string; readonly x: number; readonly z: number; readonly rallyBots: number }
  | { readonly kind: 'world-event-completed'; readonly eventKind: WorldEventKind; readonly title: string; readonly cash: number; readonly rep: number; readonly x: number; readonly z: number; readonly spawnLootChest: boolean; readonly wantedPulse: number }
  | { readonly kind: 'world-event-expired'; readonly eventKind: WorldEventKind; readonly title: string }
  | { readonly kind: 'world-event-convoy-stalled'; readonly duration: number; readonly x: number; readonly z: number };

export interface WorldEventMarker {
  readonly kind: WorldEventKind;
  readonly phase: WorldEventPhase;
  readonly title: string;
  readonly subtitle?: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly progress: number;
  readonly timeRemaining: number;
  readonly contested: boolean;
  readonly convoyYaw: number;
  readonly convoyHpRatio: number;
  readonly convoyStalled: boolean;
}

export interface ConvoyDamageResult {
  readonly hit: boolean;
  readonly destroyed: boolean;
  readonly remainingHp: number;
  readonly x: number;
  readonly z: number;
}

interface AnchorSite {
  readonly x: number;
  readonly z: number;
  readonly subtitle: string;
}

interface ConvoyRoute {
  readonly samples: readonly WorldEventRoadSample[];
  readonly length: number;
  readonly spacing: number;
  readonly closed: boolean;
  readonly laneOffset: number;
  readonly pchStartIndices: readonly number[];
}

export interface WorldEventState {
  readonly pierSite: AnchorSite;
  readonly heistSites: readonly [AnchorSite, ...AnchorSite[]];
  readonly convoyRoute: ConvoyRoute;
  phase: WorldEventPhase;
  eventKind: WorldEventKind | null;
  lastEventKind: WorldEventKind | null;
  queuedKind: WorldEventKind | null;
  phaseTimer: number;
  cooldownAfterResolved: number;
  title: string;
  subtitle: string;
  x: number;
  z: number;
  radius: number;
  progressSeconds: number;
  targetSeconds: number;
  timeRemaining: number;
  contested: boolean;
  convoyDistance: number;
  convoyYaw: number;
  convoyHp: number;
  convoyMaxHp: number;
  convoyStallTimer: number;
  completedCount: number;
  expiredCount: number;
  readonly pendingEvents: WorldEventSimEvent[];
}

const FALLBACK_HEIST_SITES: readonly [AnchorSite, ...AnchorSite[]] = [
  { x: 100, z: 20, subtitle: 'Civic Center Plaza' },
  { x: -300, z: 220, subtitle: 'Cross Creek Plaza' },
  { x: 200, z: 120, subtitle: 'Colony & Civic Plaza' },
  { x: 0, z: 320, subtitle: 'Main & Surfrider Plaza' },
];

const FALLBACK_CONVOY_CORNERS: readonly (readonly [number, number])[] = [
  [-400, 520],
  [400, 520],
  [400, -80],
  [-400, -80],
];

const wrapMod = (value: number, period: number): number => (period <= 0 ? 0 : ((value % period) + period) % period);

function buildFallbackConvoyRoute(): ConvoyRoute {
  const samples: WorldEventRoadSample[] = [];
  const spacing = WORLD_EVENTS.convoy.fallbackSampleSpacing;
  let total = 0;
  for (let i = 0; i < FALLBACK_CONVOY_CORNERS.length; i++) {
    const a = FALLBACK_CONVOY_CORNERS[i];
    const b = FALLBACK_CONVOY_CORNERS[(i + 1) % FALLBACK_CONVOY_CORNERS.length];
    if (!a || !b) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], segLen = M.hypot(dx, dz);
    if (segLen <= 1e-6) continue;
    const tx = dx / segLen, tz = dz / segLen, nx = tz, nz = -tx;
    const steps = Math.max(1, Math.round(segLen / spacing));
    const stepLen = segLen / steps;
    for (let k = 0; k < steps; k++) {
      const frac = k / steps;
      samples.push({ x: a[0] + dx * frac, z: a[1] + dz * frac, tx, tz, nx, nz, s: total });
      total += stepLen;
    }
  }
  const pchStartIndices: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    if (sample && sample.z >= WORLD_EVENTS.convoy.pchMinZ) pchStartIndices.push(i);
  }
  return { samples, length: total, spacing, closed: true, laneOffset: 0, pchStartIndices };
}

function resolvePierSite(layout: WorldEventWorld): AnchorSite {
  const pier = (layout.roads ?? []).find((road) => road.id === 'pier' || road.kind === 'pier');
  if (pier && pier.samples.length > 0) {
    const idx = clamp(Math.floor((pier.samples.length - 1) * WORLD_EVENTS.pier.pierLengthShare), 0, pier.samples.length - 1);
    const sample = pier.samples[idx];
    if (sample) return { x: sample.x, z: sample.z, subtitle: WORLD_EVENTS.pier.subtitle };
  }
  return { x: WORLD_EVENTS.pier.fallbackX, z: WORLD_EVENTS.pier.fallbackZ, subtitle: WORLD_EVENTS.pier.subtitle };
}

function resolveHeistSites(layout: WorldEventWorld): readonly [AnchorSite, ...AnchorSite[]] {
  const resolved: AnchorSite[] = [];
  const parkNames = ['Civic Center Plaza', 'Cross Creek Plaza'];
  const parks = layout.map?.parks ?? [];
  for (let i = 0; i < parks.length; i++) {
    const park = parks[i];
    if (park) resolved.push({ x: park[0], z: park[1], subtitle: parkNames[i] ?? `Malibu Park Plaza ${i + 1}` });
  }
  const roads = layout.roads ?? [];
  if (roads.some((r) => r.id === 'street-120') && roads.some((r) => r.id === 'avenue-200')) {
    resolved.push({ x: 200, z: 120, subtitle: 'Colony & Civic Plaza' });
  }
  if (roads.some((r) => r.id === 'street-320') && roads.some((r) => r.id === 'avenue-0')) {
    resolved.push({ x: 0, z: 320, subtitle: 'Main & Surfrider Plaza' });
  }
  if (roads.some((r) => r.id === 'pelican') && roads.some((r) => r.id === 'paradise')) {
    resolved.push({ x: 880, z: -268, subtitle: 'Paradise Cove Crossing' });
  }
  const first = resolved[0];
  return first ? [first, ...resolved.slice(1)] : FALLBACK_HEIST_SITES;
}

function resolveConvoyRoute(layout: WorldEventWorld): ConvoyRoute {
  const roads = layout.roads ?? [];
  const candidate =
    layout.loop ??
    roads.find((r) => r.id === 'coast-loop') ??
    roads.find((r) => r.closed && r.samples.length >= 4) ??
    roads.find((r) => r.samples.length >= 4);
  if (!candidate || candidate.samples.length < 2) return buildFallbackConvoyRoute();

  const samples = candidate.samples;
  const closed = candidate.closed !== false;
  let length = candidate.length ?? 0;
  if (!(length > 0)) {
    let accum = 0;
    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1], cur = samples[i];
      if (prev && cur) accum += M.hypot(cur.x - prev.x, cur.z - prev.z);
    }
    if (closed) {
      const first = samples[0], last = samples[samples.length - 1];
      if (first && last) accum += M.hypot(first.x - last.x, first.z - last.z);
    }
    length = accum;
  }
  if (!(length > 1e-3)) return buildFallbackConvoyRoute();

  const intervals = closed ? samples.length : Math.max(1, samples.length - 1);
  const spacing = candidate.spacing && candidate.spacing > 0 ? candidate.spacing : length / intervals;
  const halfWidth = candidate.halfWidth ?? 0;
  const laneOffset = halfWidth > 0 ? -halfWidth * WORLD_EVENTS.convoy.laneWidthShare : 0;
  const pchStartIndices: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    if (sample && sample.z >= WORLD_EVENTS.convoy.pchMinZ && sample.x >= WORLD_EVENTS.convoy.pchMinX && sample.x <= WORLD_EVENTS.convoy.pchMaxX) {
      pchStartIndices.push(i);
    }
  }
  return { samples, length, spacing, closed, laneOffset, pchStartIndices };
}

function sampleConvoyPose(route: ConvoyRoute, distance: number): { readonly x: number; readonly z: number; readonly yaw: number } {
  const count = route.samples.length;
  if (count === 0) return { x: 0, z: 0, yaw: 0 };
  const clamped = route.closed ? wrapMod(distance, route.length) : clamp(distance, 0, route.length);
  const scaled = clamped / Math.max(1e-4, route.spacing);
  const i0 = Math.floor(scaled), frac = scaled - i0;
  const idx0 = route.closed ? wrapMod(i0, count) : clamp(i0, 0, count - 1);
  const idx1 = route.closed ? wrapMod(i0 + 1, count) : clamp(i0 + 1, 0, count - 1);
  const a = route.samples[idx0], b = route.samples[idx1];
  if (!a || !b) return { x: 0, z: 0, yaw: 0 };
  const rawTx = a.tx + (b.tx - a.tx) * frac, rawTz = a.tz + (b.tz - a.tz) * frac;
  const len = M.hypot(rawTx, rawTz) || 1;
  const ux = rawTx / len, uz = rawTz / len;
  return {
    x: a.x + (b.x - a.x) * frac + uz * route.laneOffset,
    z: a.z + (b.z - a.z) * frac - ux * route.laneOffset,
    yaw: M.atan2(ux, uz),
  };
}

function pickNextEventKind(previous: WorldEventKind | null, rng: Rng): WorldEventKind {
  const candidates = WORLD_EVENT_KINDS.filter((kind) => kind !== previous);
  return candidates[rng.int(0, candidates.length)] ?? WORLD_EVENT_KINDS[0];
}

function enterResolvedPhase(state: WorldEventState): void {
  state.phase = 'resolved';
  state.phaseTimer = WORLD_EVENTS.resolvedHoldSeconds;
  state.cooldownAfterResolved = Math.max(0, WORLD_EVENTS.cooldownSeconds - WORLD_EVENTS.resolvedHoldSeconds);
  state.timeRemaining = 0;
  state.contested = false;
  state.convoyStallTimer = 0;
}

function beginAnnounce(state: WorldEventState, rng: Rng): WorldEventSimEvent {
  const nextKind = state.queuedKind ?? pickNextEventKind(state.lastEventKind, rng);
  state.queuedKind = null;
  state.lastEventKind = nextKind;
  state.eventKind = nextKind;
  state.phase = 'announce';
  state.phaseTimer = WORLD_EVENTS.announceSeconds;
  state.timeRemaining = WORLD_EVENTS.announceSeconds;
  state.progressSeconds = 0;
  state.contested = false;
  state.convoyStallTimer = 0;

  if (nextKind === 'king-of-the-pier') {
    state.title = WORLD_EVENTS.pier.title;
    state.subtitle = state.pierSite.subtitle;
    state.x = state.pierSite.x;
    state.z = state.pierSite.z;
    state.radius = WORLD_EVENTS.pier.captureRadius;
    state.targetSeconds = WORLD_EVENTS.pier.holdTargetSeconds;
    state.convoyYaw = 0;
    state.convoyHp = 0;
    state.convoyMaxHp = WORLD_EVENTS.convoy.maxHp;
  } else if (nextKind === 'armored-convoy') {
    state.title = WORLD_EVENTS.convoy.title;
    state.subtitle = WORLD_EVENTS.convoy.subtitle;
    state.radius = WORLD_EVENTS.convoy.interceptRadius;
    state.targetSeconds = WORLD_EVENTS.convoy.durationSeconds;
    state.convoyMaxHp = WORLD_EVENTS.convoy.maxHp;
    state.convoyHp = WORLD_EVENTS.convoy.maxHp;
    const pch = state.convoyRoute.pchStartIndices;
    if (pch.length > 0) {
      const startIndex = pch[rng.int(0, pch.length)] ?? 0;
      const startSample = state.convoyRoute.samples[startIndex];
      state.convoyDistance = startSample ? startSample.s : startIndex * state.convoyRoute.spacing;
    } else {
      state.convoyDistance = rng.range(0, state.convoyRoute.length);
    }
    const pose = sampleConvoyPose(state.convoyRoute, state.convoyDistance);
    state.x = pose.x;
    state.z = pose.z;
    state.convoyYaw = pose.yaw;
  } else {
    const site = state.heistSites[rng.int(0, state.heistSites.length)] ?? state.heistSites[0];
    state.title = WORLD_EVENTS.heist.title;
    state.subtitle = site.subtitle;
    state.x = site.x;
    state.z = site.z;
    state.radius = WORLD_EVENTS.heist.crackRadius;
    state.targetSeconds = WORLD_EVENTS.heist.crackTargetSeconds;
    state.convoyYaw = 0;
    state.convoyHp = 0;
    state.convoyMaxHp = WORLD_EVENTS.convoy.maxHp;
  }

  return {
    kind: 'world-event-announced',
    eventKind: nextKind,
    title: state.title,
    subtitle: state.subtitle,
    x: state.x,
    z: state.z,
    countdown: WORLD_EVENTS.announceSeconds,
  };
}

function beginActive(state: WorldEventState): WorldEventSimEvent {
  const kind = state.eventKind ?? WORLD_EVENT_KINDS[0];
  state.phase = 'active';
  state.progressSeconds = 0;
  state.contested = false;
  state.convoyStallTimer = 0;
  let rallyBots = 0;
  if (kind === 'king-of-the-pier') {
    state.timeRemaining = WORLD_EVENTS.pier.durationSeconds;
    rallyBots = WORLD_EVENTS.pier.rallyBots;
  } else if (kind === 'armored-convoy') {
    state.timeRemaining = WORLD_EVENTS.convoy.durationSeconds;
    state.convoyHp = state.convoyMaxHp;
    rallyBots = WORLD_EVENTS.convoy.rallyBots;
  } else {
    state.timeRemaining = WORLD_EVENTS.heist.durationSeconds;
    rallyBots = WORLD_EVENTS.heist.rallyBots;
  }
  state.phaseTimer = state.timeRemaining;
  return { kind: 'world-event-started', eventKind: kind, title: state.title, x: state.x, z: state.z, rallyBots };
}

function stepZoneEvent(
  state: WorldEventState,
  actor: WorldEventActor,
  contestants: readonly WorldEventContestant[],
  dt: number,
  cfg: { readonly radius: number; readonly onFootRate: number; readonly drivingRate: number; readonly decayRate: number; readonly cashReward: number; readonly repReward: number; readonly spawnLootChest: boolean; readonly wantedPulse: number },
  eventKind: 'king-of-the-pier' | 'street-heist',
): WorldEventSimEvent | null {
  const playerInside = actor.alive && M.hypot(actor.x - state.x, actor.z - state.z) <= cfg.radius;
  let rivalsInside = 0;
  for (let i = 0; i < contestants.length; i++) {
    const c = contestants[i];
    if (c && c.alive && M.hypot(c.x - state.x, c.z - state.z) <= cfg.radius) rivalsInside++;
  }
  state.contested = playerInside && rivalsInside > 0;
  if (playerInside && !state.contested) {
    const rate = actor.driving ? cfg.drivingRate : cfg.onFootRate;
    state.progressSeconds = Math.min(state.targetSeconds, state.progressSeconds + dt * rate);
  } else if (!playerInside) {
    state.progressSeconds = Math.max(0, state.progressSeconds - dt * cfg.decayRate);
  }
  if (state.progressSeconds < state.targetSeconds) return null;
  state.completedCount++;
  const completed: WorldEventSimEvent = {
    kind: 'world-event-completed',
    eventKind,
    title: state.title,
    cash: cfg.cashReward,
    rep: cfg.repReward,
    x: state.x,
    z: state.z,
    spawnLootChest: cfg.spawnLootChest,
    wantedPulse: cfg.wantedPulse,
  };
  enterResolvedPhase(state);
  return completed;
}

export function createWorldEventState(world: WorldEventWorld, rng: Rng): WorldEventState {
  const layout = world.malibu ?? world;
  return {
    pierSite: resolvePierSite(layout),
    heistSites: resolveHeistSites(layout),
    convoyRoute: resolveConvoyRoute(layout),
    phase: 'cooldown',
    eventKind: null,
    lastEventKind: null,
    queuedKind: pickNextEventKind(null, rng),
    phaseTimer: WORLD_EVENTS.initialDelaySeconds,
    cooldownAfterResolved: 0,
    title: '',
    subtitle: '',
    x: 0,
    z: 0,
    radius: 0,
    progressSeconds: 0,
    targetSeconds: 1,
    timeRemaining: 0,
    contested: false,
    convoyDistance: 0,
    convoyYaw: 0,
    convoyHp: 0,
    convoyMaxHp: WORLD_EVENTS.convoy.maxHp,
    convoyStallTimer: 0,
    completedCount: 0,
    expiredCount: 0,
    pendingEvents: [],
  };
}

export function resetWorldEvents(state: WorldEventState, rng: Rng): void {
  state.phase = 'cooldown';
  state.eventKind = null;
  state.lastEventKind = null;
  state.queuedKind = pickNextEventKind(null, rng);
  state.phaseTimer = WORLD_EVENTS.initialDelaySeconds;
  state.cooldownAfterResolved = 0;
  state.title = '';
  state.subtitle = '';
  state.x = 0;
  state.z = 0;
  state.radius = 0;
  state.progressSeconds = 0;
  state.targetSeconds = 1;
  state.timeRemaining = 0;
  state.contested = false;
  state.convoyDistance = 0;
  state.convoyYaw = 0;
  state.convoyHp = 0;
  state.convoyMaxHp = WORLD_EVENTS.convoy.maxHp;
  state.convoyStallTimer = 0;
  state.completedCount = 0;
  state.expiredCount = 0;
  state.pendingEvents.length = 0;
}

export function damageWorldEventConvoy(state: WorldEventState, amount: number, empStallSeconds = 0): ConvoyDamageResult {
  if (state.phase !== 'active' || state.eventKind !== 'armored-convoy' || state.convoyHp <= 0) {
    return { hit: false, destroyed: false, remainingHp: 0, x: state.x, z: state.z };
  }
  const dmg = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const stall = Number.isFinite(empStallSeconds) && empStallSeconds > 0 ? empStallSeconds : 0;
  if (dmg <= 0 && stall <= 0) {
    return { hit: false, destroyed: false, remainingHp: state.convoyHp, x: state.x, z: state.z };
  }
  state.convoyHp = Math.max(0, state.convoyHp - dmg);
  if (stall > 0 && state.convoyHp > 0) {
    state.convoyStallTimer = Math.max(state.convoyStallTimer, stall);
    state.pendingEvents.push({ kind: 'world-event-convoy-stalled', duration: state.convoyStallTimer, x: state.x, z: state.z });
  }
  if (state.convoyHp <= 0) {
    const cx = state.x, cz = state.z;
    state.completedCount++;
    state.pendingEvents.push({
      kind: 'world-event-completed',
      eventKind: 'armored-convoy',
      title: WORLD_EVENTS.convoy.title,
      cash: WORLD_EVENTS.convoy.cashReward,
      rep: WORLD_EVENTS.convoy.repReward,
      x: cx,
      z: cz,
      spawnLootChest: WORLD_EVENTS.convoy.spawnLootChest,
      wantedPulse: WORLD_EVENTS.convoy.wantedPulse,
    });
    enterResolvedPhase(state);
    return { hit: true, destroyed: true, remainingHp: 0, x: cx, z: cz };
  }
  return { hit: true, destroyed: false, remainingHp: state.convoyHp, x: state.x, z: state.z };
}

export function stepWorldEvents(
  state: WorldEventState,
  actor: WorldEventActor,
  contestants: readonly WorldEventContestant[],
  dt: number,
  rng: Rng,
): WorldEventSimEvent[] {
  const events: WorldEventSimEvent[] = [];
  if (state.pendingEvents.length > 0) {
    for (const evt of state.pendingEvents) events.push(evt);
    state.pendingEvents.length = 0;
  }
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (safeDt <= 0) return events;

  let remDt = safeDt;
  if (state.phase === 'resolved') {
    if (remDt < state.phaseTimer) {
      state.phaseTimer -= remDt;
      return events;
    }
    remDt -= state.phaseTimer;
    state.phase = 'cooldown';
    state.phaseTimer = state.cooldownAfterResolved;
    state.cooldownAfterResolved = 0;
  }
  if (state.phase === 'cooldown') {
    state.phaseTimer = Math.max(0, state.phaseTimer - remDt);
    if (state.phaseTimer <= 0) events.push(beginAnnounce(state, rng));
    return events;
  }
  if (state.phase === 'announce') {
    state.phaseTimer = Math.max(0, state.phaseTimer - remDt);
    state.timeRemaining = state.phaseTimer;
    if (state.phaseTimer <= 0) events.push(beginActive(state));
    return events;
  }

  const kind = state.eventKind;
  if (!kind) {
    state.phase = 'cooldown';
    state.phaseTimer = WORLD_EVENTS.cooldownSeconds;
    return events;
  }

  const activeDt = Math.min(remDt, state.timeRemaining);
  state.timeRemaining = Math.max(0, state.timeRemaining - remDt);
  state.phaseTimer = state.timeRemaining;

  if (kind === 'king-of-the-pier') {
    const done = stepZoneEvent(
      state,
      actor,
      contestants,
      activeDt,
      {
        radius: WORLD_EVENTS.pier.captureRadius,
        onFootRate: WORLD_EVENTS.pier.onFootCaptureRate,
        drivingRate: WORLD_EVENTS.pier.drivingCaptureRate,
        decayRate: WORLD_EVENTS.pier.decayRate,
        cashReward: WORLD_EVENTS.pier.cashReward,
        repReward: WORLD_EVENTS.pier.repReward,
        spawnLootChest: WORLD_EVENTS.pier.spawnLootChest,
        wantedPulse: WORLD_EVENTS.pier.wantedPulse,
      },
      'king-of-the-pier',
    );
    if (done) {
      events.push(done);
      return events;
    }
  } else if (kind === 'armored-convoy') {
    state.contested = false;
    const stallSlice = state.convoyStallTimer > 0 ? Math.min(activeDt, state.convoyStallTimer) : 0;
    const normalSlice = activeDt - stallSlice;
    if (state.convoyStallTimer > 0) state.convoyStallTimer = Math.max(0, state.convoyStallTimer - activeDt);
    const speed = WORLD_EVENTS.convoy.convoySpeed;
    const deltaS = stallSlice * speed * WORLD_EVENTS.convoy.stalledSpeedFactor + normalSlice * speed;
    if (state.convoyRoute.length > 0) {
      state.convoyDistance = state.convoyRoute.closed
        ? wrapMod(state.convoyDistance + deltaS, state.convoyRoute.length)
        : clamp(state.convoyDistance + deltaS, 0, state.convoyRoute.length);
      const pose = sampleConvoyPose(state.convoyRoute, state.convoyDistance);
      state.x = pose.x;
      state.z = pose.z;
      state.convoyYaw = pose.yaw;
    }
  } else {
    const done = stepZoneEvent(
      state,
      actor,
      contestants,
      activeDt,
      {
        radius: WORLD_EVENTS.heist.crackRadius,
        onFootRate: WORLD_EVENTS.heist.onFootCrackRate,
        drivingRate: WORLD_EVENTS.heist.drivingCrackRate,
        decayRate: WORLD_EVENTS.heist.decayRate,
        cashReward: WORLD_EVENTS.heist.cashReward,
        repReward: WORLD_EVENTS.heist.repReward,
        spawnLootChest: WORLD_EVENTS.heist.spawnLootChest,
        wantedPulse: WORLD_EVENTS.heist.wantedPulse,
      },
      'street-heist',
    );
    if (done) {
      events.push(done);
      return events;
    }
  }

  if (state.timeRemaining <= 0) {
    state.expiredCount++;
    events.push({ kind: 'world-event-expired', eventKind: kind, title: state.title });
    enterResolvedPhase(state);
  }
  return events;
}

export function worldEventMarker(state: Readonly<WorldEventState>): WorldEventMarker | null {
  if (state.phase === 'cooldown' || state.phase === 'resolved' || state.eventKind === null) return null;
  const isConvoy = state.eventKind === 'armored-convoy';
  const convoyHpRatio = isConvoy ? clamp(state.convoyHp / Math.max(1, state.convoyMaxHp), 0, 1) : 1;
  const progress =
    state.phase === 'announce'
      ? 0
      : isConvoy
        ? clamp(1 - convoyHpRatio, 0, 1)
        : clamp(state.progressSeconds / Math.max(1e-4, state.targetSeconds), 0, 1);

  return {
    kind: state.eventKind,
    phase: state.phase,
    title: state.title,
    subtitle: state.subtitle,
    x: state.x,
    z: state.z,
    radius: state.radius,
    progress,
    timeRemaining: state.timeRemaining,
    contested: state.contested,
    convoyYaw: state.convoyYaw,
    convoyHpRatio,
    convoyStalled: isConvoy && state.convoyStallTimer > 0,
  };
}
