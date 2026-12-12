import { rayHitsBuildPiece, type BuildPiece } from '../../sim/building.ts';
import { rayHitsVehicleOBB } from '../../sim/combat.ts';
import { FOOT_VIEW } from '../../sim/foot-view.ts';
import type { CoastlineSim } from '../../sim/game.ts';
import { clamp } from '../../sim/math.ts';
import { WEAPONS } from '../../sim/weapons.ts';
import { VEHICLES } from '../../sim/world/vehicle-contact.ts';

export const SNIPER_SCOPE = {
  breathDrainPerSec: 1 / 3.8,
  breathRecoverPerSec: 0.58,
  exhaustedClearThreshold: 0.3,
  swayFreqXHz: 0.78,
  swayFreqYHz: 1.56,
  swayStandingPx: 14,
  swayCrouchShare: 0.52,
  swaySteadyShare: 0.1,
  swayMoveGainPerMps: 1.4,
  swayMaxPx: 26,
  bracketSteadyPx: 10,
  bracketCrouchPx: 15,
  bracketStandPx: 22,
  bracketMoveGainPx: 1.8,
  bracketMaxPx: 34,
  baseFov: 64,
  minFov: 8,
  maxRangeMetres: WEAPONS.sniper.range,
  skyCutoffMetres: WEAPONS.sniper.range - 2,
  botAimRadius: 0.95,
  botCenterHeight: 1.05,
  rangeUpdateSeconds: 0.08,
} as const;

export interface ScopeState {
  readonly breath: number;
  readonly exhausted: boolean;
  readonly steady: boolean;
  readonly swayX: number;
  readonly swayY: number;
  readonly bracketPx: number;
  readonly phase: number;
}

export interface ScopeStepInput {
  readonly active: boolean;
  readonly holdingBreath: boolean;
  readonly crouched: boolean;
  readonly speed: number;
  readonly dt: number;
}

export interface ScopeRangeSample {
  readonly metres: number | null;
  readonly onTarget: boolean;
}

export interface SniperScopeOverlay {
  readonly element: HTMLElement;
  update(
    active: boolean,
    holdingBreath: boolean,
    crouched: boolean,
    speed: number,
    fov: number,
    sim: CoastlineSim,
    dt: number,
  ): void;
}

export function createScopeState(): ScopeState {
  return {
    breath: 1,
    exhausted: false,
    steady: false,
    swayX: 0,
    swayY: 0,
    bracketPx: SNIPER_SCOPE.bracketStandPx,
    phase: 0,
  };
}

export function stepScopeState(prev: ScopeState, input: ScopeStepInput): ScopeState {
  const dt = Math.max(0, Math.min(0.2, input.dt));
  let breath = prev.breath;
  let exhausted = prev.exhausted;
  const wantsHold = input.active && input.holdingBreath && !exhausted && breath > 0;
  if (wantsHold) {
    breath = clamp(breath - SNIPER_SCOPE.breathDrainPerSec * dt, 0, 1);
    if (breath <= 0) exhausted = true;
  } else {
    breath = clamp(breath + SNIPER_SCOPE.breathRecoverPerSec * dt, 0, 1);
    if (exhausted && !input.holdingBreath && breath >= SNIPER_SCOPE.exhaustedClearThreshold) exhausted = false;
  }
  const steady = wantsHold && breath > 0;
  if (!input.active) {
    return {
      breath,
      exhausted,
      steady: false,
      swayX: 0,
      swayY: 0,
      bracketPx: SNIPER_SCOPE.bracketStandPx,
      phase: prev.phase,
    };
  }
  const phase = prev.phase + dt;
  const safeSpeed = Number.isFinite(input.speed) && input.speed > 0 ? input.speed : 0;
  const baseAmp = SNIPER_SCOPE.swayStandingPx * (input.crouched ? SNIPER_SCOPE.swayCrouchShare : 1) + safeSpeed * SNIPER_SCOPE.swayMoveGainPerMps;
  const amp = Math.min(SNIPER_SCOPE.swayMaxPx, baseAmp) * (steady ? SNIPER_SCOPE.swaySteadyShare : 1);
  const swayX = Math.sin(phase * SNIPER_SCOPE.swayFreqXHz * Math.PI * 2) * amp;
  const swayY = Math.sin(phase * SNIPER_SCOPE.swayFreqYHz * Math.PI * 2) * amp * 0.62;
  const rawBracket = steady
    ? SNIPER_SCOPE.bracketSteadyPx
    : (input.crouched ? SNIPER_SCOPE.bracketCrouchPx : SNIPER_SCOPE.bracketStandPx) + safeSpeed * SNIPER_SCOPE.bracketMoveGainPx;
  const bracketPx = clamp(rawBracket, SNIPER_SCOPE.bracketSteadyPx, SNIPER_SCOPE.bracketMaxPx);
  return { breath, exhausted, steady, swayX, swayY, bracketPx, phase };
}

export function formatScopeRange(metres: number | null): string {
  if (metres === null || !Number.isFinite(metres) || metres <= 0 || metres >= SNIPER_SCOPE.skyCutoffMetres) return '--- M';
  return `${Math.max(1, Math.round(metres))} M`;
}

export function formatScopeZoom(fov: number, baseFov: number = SNIPER_SCOPE.baseFov): string {
  const safeFov = Number.isFinite(fov) ? Math.max(SNIPER_SCOPE.minFov, fov) : baseFov;
  return `${Math.max(1, baseFov / safeFov).toFixed(1)}×`;
}

export interface ScopeVehicleBox {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly halfLength: number;
}

export interface ScopeRangeQuery {
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly worldDist: number;
  readonly builds: readonly BuildPiece[];
  readonly vehicles?: readonly ScopeVehicleBox[];
  readonly targets: readonly { readonly alive: boolean; readonly x: number; readonly y: number; readonly z: number }[];
}

export function resolveScopeRange(q: ScopeRangeQuery): ScopeRangeSample {
  const origin = { x: q.ox, y: q.oy, z: q.oz };
  const dir = { x: q.dx, y: q.dy, z: q.dz };
  let bestDist = Math.min(SNIPER_SCOPE.maxRangeMetres, q.worldDist);
  for (const piece of q.builds) {
    const t = rayHitsBuildPiece(origin, dir, bestDist, piece);
    if (t !== null && t < bestDist) bestDist = t;
  }
  if (q.vehicles) {
    for (const v of q.vehicles) {
      const t = rayHitsVehicleOBB(origin, dir, bestDist, v.x, v.y, v.z, v.yaw, v.halfWidth, v.halfHeight, v.halfLength);
      if (t !== null && t < bestDist) bestDist = t;
    }
  }
  let onTarget = false;
  const radiusSq = SNIPER_SCOPE.botAimRadius * SNIPER_SCOPE.botAimRadius;
  for (const target of q.targets) {
    if (!target.alive) continue;
    const rx = target.x - q.ox;
    const ry = target.y + SNIPER_SCOPE.botCenterHeight - q.oy;
    const rz = target.z - q.oz;
    const proj = rx * q.dx + ry * q.dy + rz * q.dz;
    if (proj <= 1 || proj >= bestDist) continue;
    const px = rx - q.dx * proj;
    const py = ry - q.dy * proj;
    const pz = rz - q.dz * proj;
    if (px * px + py * py + pz * pz <= radiusSq) {
      bestDist = proj;
      onTarget = true;
    }
  }
  return {
    metres: bestDist >= SNIPER_SCOPE.skyCutoffMetres ? null : bestDist,
    onTarget,
  };
}

export function measureScopeRange(sim: CoastlineSim): ScopeRangeSample {
  const p = sim.primaryHuman().player;
  const eyeH = p.crouched ? FOOT_VIEW.crouchEyeHeight : FOOT_VIEW.eyeHeight;
  const ox = p.x;
  const oy = p.y + eyeH;
  const oz = p.z;
  const cp = Math.cos(p.pitch);
  const dx = Math.sin(p.yaw) * cp;
  const dy = Math.sin(p.pitch);
  const dz = Math.cos(p.yaw) * cp;
  const worldDist = sim.world.shotRayDist({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, SNIPER_SCOPE.maxRangeMetres);
  const vehicles: ScopeVehicleBox[] = [];
  for (const v of sim.vehicles) {
    const spec = VEHICLES[v.kind];
    vehicles.push({
      x: v.car.x,
      y: v.air.y,
      z: v.car.z,
      yaw: v.car.yaw,
      halfWidth: spec.halfWidth,
      halfHeight: spec.height * 0.5,
      halfLength: spec.halfLength,
    });
  }
  const cruiser = VEHICLES.cruiser;
  for (const cop of sim.police.cops) {
    if (cop.mode === 'wrecked') continue;
    vehicles.push({
      x: cop.x,
      y: sim.world.groundAt(cop.x, cop.z),
      z: cop.z,
      yaw: cop.yaw,
      halfWidth: cruiser.halfWidth,
      halfHeight: cruiser.height * 0.5,
      halfLength: cruiser.halfLength,
    });
  }
  return resolveScopeRange({
    ox,
    oy,
    oz,
    dx,
    dy,
    dz,
    worldDist,
    builds: sim.builds.pieces,
    vehicles,
    targets: sim.bots.map((b) => b.player),
  });
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Readonly<Record<string, string>>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export function createSniperScope(parent: HTMLElement): SniperScopeOverlay {
  const root = document.createElement('div');
  root.className = 'of-sniper-scope';

  const lensRing = document.createElement('div');
  lensRing.className = 'of-scope-lens';

  const reticle = svgEl('svg', { class: 'of-scope-svg', viewBox: '-360 -360 720 720', 'aria-hidden': 'true' });
  const posts = svgEl('g', { class: 'of-scope-posts' });
  posts.append(
    svgEl('line', { x1: '-360', y1: '0', x2: '-78', y2: '0' }),
    svgEl('line', { x1: '78', y1: '0', x2: '360', y2: '0' }),
    svgEl('line', { x1: '0', y1: '78', x2: '0', y2: '360' }),
    svgEl('line', { x1: '0', y1: '-360', x2: '0', y2: '-102' }),
  );
  const hairlines = svgEl('g', { class: 'of-scope-hair' });
  hairlines.append(
    svgEl('line', { x1: '-148', y1: '0', x2: '148', y2: '0' }),
    svgEl('line', { x1: '0', y1: '-148', x2: '0', y2: '148' }),
  );
  const ticks = svgEl('g', { class: 'of-scope-ticks' });
  for (const offset of [-60, -40, -20, 20, 40, 60]) {
    const h = Math.abs(offset) === 40 ? 6 : 4;
    ticks.append(svgEl('line', { x1: String(offset), y1: String(-h), x2: String(offset), y2: String(h) }));
  }
  for (const [y, w] of [[22, 12], [44, 18], [66, 24], [-24, 6], [-48, 8]] as const) {
    ticks.append(svgEl('line', { x1: String(-w), y1: String(y), x2: String(w), y2: String(y) }));
  }
  const ring = svgEl('circle', { class: 'of-scope-ring', cx: '0', cy: '0', r: '148' });
  const centerDot = svgEl('circle', { class: 'of-scope-dot', cx: '0', cy: '0', r: '2.2' });
  reticle.append(ring, posts, hairlines, ticks, centerDot);

  const bracketBox = document.createElement('div');
  bracketBox.className = 'of-scope-brackets';
  for (let i = 0; i < 4; i++) bracketBox.append(document.createElement('i'));

  const readout = document.createElement('div');
  readout.className = 'of-scope-hud';

  const rangeGroup = document.createElement('div');
  rangeGroup.className = 'of-scope-card';
  const rangeTag = document.createElement('span');
  rangeTag.className = 'of-scope-kicker';
  rangeTag.textContent = 'RANGE';
  const rangeVal = document.createElement('span');
  rangeVal.className = 'of-scope-val';
  rangeVal.textContent = '--- M';
  const zoomVal = document.createElement('span');
  zoomVal.className = 'of-scope-zoom';
  zoomVal.textContent = '3.8×';
  rangeGroup.append(rangeTag, rangeVal, zoomVal);

  const breathGroup = document.createElement('div');
  breathGroup.className = 'of-scope-card right';
  const breathTag = document.createElement('span');
  breathTag.className = 'of-scope-kicker';
  breathTag.textContent = '[SHIFT] STEADY';
  const breathTrack = document.createElement('div');
  breathTrack.className = 'of-scope-breath-track';
  const breathFill = document.createElement('div');
  breathFill.className = 'of-scope-breath-fill';
  breathTrack.append(breathFill);
  breathGroup.append(breathTag, breathTrack);

  readout.append(rangeGroup, breathGroup);
  root.append(lensRing, reticle, bracketBox, readout);
  parent.append(root);

  let state = createScopeState();
  let rangeDue = 0;
  let lastShown = false;
  let lastLensTransform = '';
  let lastBracketSize = '';
  let lastBreathScale = '';
  let lastBreathState = '';
  let lastBreathLabel = '';
  let lastRangeText = '--- M';
  let lastRangeLabel = 'RANGE';
  let lastTargetLock = false;
  let lastZoomText = '3.8×';

  return {
    element: root,
    update(active, holdingBreath, crouched, speed, fov, sim, dt) {
      state = stepScopeState(state, { active, holdingBreath, crouched, speed, dt });
      if (active !== lastShown) {
        lastShown = active;
        root.classList.toggle('show', active);
        if (active) rangeDue = 0;
      }
      if (!active) return;

      const lensTransform = `translate(${state.swayX.toFixed(1)}px, ${state.swayY.toFixed(1)}px)`;
      if (lensTransform !== lastLensTransform) {
        lastLensTransform = lensTransform;
        lensRing.style.transform = lensTransform;
      }
      const bracketSize = `${(state.bracketPx * 2).toFixed(1)}px`;
      if (bracketSize !== lastBracketSize) {
        lastBracketSize = bracketSize;
        bracketBox.style.width = bracketSize;
        bracketBox.style.height = bracketSize;
      }
      const breathScale = `scaleX(${state.breath.toFixed(3)})`;
      if (breathScale !== lastBreathScale) {
        lastBreathScale = breathScale;
        breathFill.style.transform = breathScale;
      }
      const breathState = state.steady ? 'steady' : state.exhausted ? 'exhausted' : 'ready';
      if (breathState !== lastBreathState) {
        lastBreathState = breathState;
        root.dataset['breath'] = breathState;
      }
      const breathLabel = state.steady ? 'STEADY' : state.exhausted ? 'RECOVERING' : '[SHIFT] HOLD BREATH';
      if (breathLabel !== lastBreathLabel) {
        lastBreathLabel = breathLabel;
        breathTag.textContent = breathLabel;
      }
      const zoomText = formatScopeZoom(fov);
      if (zoomText !== lastZoomText) {
        lastZoomText = zoomText;
        zoomVal.textContent = zoomText;
      }
      rangeDue -= dt;
      if (rangeDue <= 0) {
        rangeDue = SNIPER_SCOPE.rangeUpdateSeconds;
        const sample = measureScopeRange(sim);
        const rangeText = formatScopeRange(sample.metres);
        if (rangeText !== lastRangeText) {
          lastRangeText = rangeText;
          rangeVal.textContent = rangeText;
        }
        const rangeLabel = sample.onTarget ? 'TARGET' : 'RANGE';
        if (rangeLabel !== lastRangeLabel) {
          lastRangeLabel = rangeLabel;
          rangeTag.textContent = rangeLabel;
        }
        if (sample.onTarget !== lastTargetLock) {
          lastTargetLock = sample.onTarget;
          root.classList.toggle('locked', sample.onTarget);
        }
      }
    },
  };
}
