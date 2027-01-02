import type { ArmoryOfferId } from '../../sim/garage-armory.ts';
import type { CosmeticCategory, CosmeticOptionId, CoupeSpecs, GarageCosmetics } from '../../sim/garage-cosmetics.ts';
import type { Inventory } from '../../sim/inventory.ts';
import type { CarTuneId } from '../../sim/tuning.ts';
import type { PlayerVehicleId, VehicleCollectionState } from '../../sim/vehicle-catalog.ts';
import type { Road } from '../../sim/world/roads.ts';
import type { GarageProgress, GarageUpgradeId } from '../../sim/world/garage-upgrades.ts';
import type { World } from '../../sim/world/world.ts';
import { clamp, lerp } from '../../sim/math.ts';
import type { GpsCue } from '../open-world/gps-guidance.ts';
import { stepSpring, UI_SPRINGS, type SpringState } from '../ui-spring.ts';
import { createCoupeSpecBars, createGarageArmoryPanel, createGarageStylePanel } from './garage-customizer.ts';
import { createGarageShop } from './garage-shop.ts';
import { createGarageVehiclesPanel } from './garage-vehicles.ts';
import { createHudIcon } from './icons.ts';
import { formatMapDistance } from './world-map-math.ts';
import { createSwapText } from './swap-text.ts';
import { TOUCH } from './touch-text.ts';
import { arrestVisual, clampMinimapObjective, starVisual } from './world-hud-visuals.ts';
export { arrestVisual, clampMinimapObjective, starVisual } from './world-hud-visuals.ts';
import '../styles/world.css';

export const MINIMAP = {
  size: 196,
  metresAcross: 520,
  atlasPixelsPerMetre: 0.5,
  atlasMargin: 60,
  roadColour: { highway: '#c9ccd2', street: '#8b9099', canyon: '#b59d78', pier: '#9b8466' },
  roadScale: 1.6,
  sandColour: 'rgba(170, 150, 110, 0.35)',
  seaColour: 'rgba(40, 70, 95, 0.55)',
  routeColour: '#62e4ff',
  routeHaloColour: 'rgba(5, 8, 16, 0.85)',
  routeWidth: 4,
  turnNowMetres: 12,
  turnMarkerRadius: 5,
  turnMarkerClearance: 56,
  routeHaloWidth: 7,
  garageColour: '#ffb648',
  garageSize: 5.5,
  playerColour: '#f3f6fb',
  playerHaloColour: 'rgba(5, 8, 16, 0.9)',
  playerHaloWidth: 2,
  visionConeLength: 42,
  visionConeHalfAngle: 0.42,
  copRed: '#ff4a3d',
  copBlue: '#4aa3ff',
  friendColour: '#7dffb0',
  radarColour: '#f59e0b',
  radarFlashColour: '#fef08a',
  radarSizeScale: 0.82,
  driftColour: '#ff5cb8',
  driftFlashColour: '#fbcfe8',
  driftSizeScale: 0.92,
  chestColour: '#facc15',
  chestSpecialColour: '#fef9c3',
  chestSizeScale: 0.68,
  eventColour: '#fbbf24',
  eventFlashColour: '#fef08a',
  eventSizeScale: 1.18,
  rampColour: '#34d399',
  rampSizeScale: 0.86,
  rampTriWidth: 0.92,
  rampTriBase: 0.78,
  dotRadius: 4,
  dotHaloWidth: 1.5,
  rimWidth: 2.5,
  rimInset: 2,
  rimClampInsetMetres: 28,
  rimIdleRgb: [220, 232, 248],
  rimIdleAlpha: 0.22,
  rimRedRgb: [255, 74, 61],
  rimBlueRgb: [74, 163, 255],
  rimEvadeRgb: [125, 255, 176],
  rimHotAlpha: 0.88,
  rimPulseHz: 3.2,
  northBoxSize: 16,
  northCornerRadius: 3,
  northFontSize: 10,
  northInset: 10,
  redrawSeconds: 1 / 30,
  arrestShowFrom: 0.01,
  arrestUrgentFrom: 0.65,
  evadeShowFrom: 0.05,
  evadeHideBelow: 0.015,
  stars: 5,
  lkpFill: 'rgba(98, 228, 255, 0.11)',
  lkpStroke: 'rgba(98, 228, 255, 0.78)',
  lkpDashMetres: 8,
  lkpGapMetres: 5,
  lkpLineWidth: 1.8,
  roadblockActiveColour: '#ff5a4a',
  roadblockSpentColour: '#ffb648',
  roadblockBarWidth: 3.4,
  chopperBeamFill: 'rgba(255, 242, 191, 0.22)',
  chopperBeamStroke: 'rgba(255, 182, 72, 0.72)',
  chopperIconColour: '#f8fafc',
  chopperLockedColour: '#ffb648',
  chopperIconRadius: 6.5,
  chopperBladeWidth: 2,
} as const;

export interface MinimapPursuitOverlay {
  readonly lkp: { readonly active: boolean; readonly x: number; readonly z: number; readonly radius: number };
  readonly roadblocks: readonly { readonly x: number; readonly z: number; readonly yaw: number; readonly halfWidth: number; readonly spikeStripActive: boolean }[];
  readonly chopper: { readonly active: boolean; readonly x: number; readonly z: number; readonly beamX: number; readonly beamZ: number; readonly beamRadius: number; readonly locked: boolean };
}

export interface MapDot {
  readonly x: number;
  readonly z: number;
  readonly kind: 'cop' | 'friend' | 'bot' | 'drop' | 'car' | 'bounty' | 'checkpoint' | 'radar' | 'drift' | 'chest' | 'ramp' | 'event';
  readonly flash: boolean;
  readonly pinToRim?: boolean;
}

export interface WorldHudView {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly wanted: number;
  readonly evade: number;
  readonly bust: number;
  readonly pullOver: number;
  readonly driving?: boolean;
  readonly route: readonly (readonly [number, number])[] | null;
  readonly destination: string;
  readonly cue: GpsCue | null;
  readonly metres: number | null;
  readonly road: string;
  readonly dots: readonly MapDot[];
  readonly online: string;
  readonly garagePrompt: string | null;
  readonly pursuit?: MinimapPursuitOverlay;
}

export interface GarageChoice {
  readonly id: string;
  readonly label: string;
}

export interface WorldHud {
  readonly element: HTMLElement;
  update(view: WorldHudView, dt: number): void;
  openGarage(name: string, destinations: readonly GarageChoice[], current: string, progress: GarageProgress): void;
  updateGarage(progress: GarageProgress): void;
  onUpgrade(handler: (id: GarageUpgradeId) => void): void;
  onUpgradeHover(handler: (id: GarageUpgradeId | null) => void): void;
  updateSpecs(current: CoupeSpecs, preview?: CoupeSpecs | null): void;
  setGarageTune(id: CarTuneId): void;
  onGarageTune(handler: (id: CarTuneId) => void): void;
  updateCosmetics(cosmetics: GarageCosmetics, cash: number): void;
  onCosmetic(handler: (category: CosmeticCategory, id: CosmeticOptionId) => void): void;
  updateArmory(inv: Inventory, materials: number, cash: number): void;
  onArmory(handler: (id: ArmoryOfferId) => void): void;
  updateVehicles(state: VehicleCollectionState, cash: number, careerRank: number): void;
  onVehicleSelect(handler: (id: PlayerVehicleId) => void): void;
  onVehicleHover(handler: (id: PlayerVehicleId | null) => void): void;
  closeGarage(): void;
  onDriveOut(handler: () => void): void;
  onHatch(handler: () => void): void;
  setHatchOpen(open: boolean): void;
  onDestination(handler: (id: string) => void): void;
  setActiveDestination(id: string): void;
  onMapClick(handler: () => void): void;
  flash(text: string, tone: 'wanted' | 'clear' | 'busted' | 'ticket'): void;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function drawAtlas(world: World): { canvas: HTMLCanvasElement; minX: number; minZ: number } {
  const { minX, maxX, minZ, maxZ } = world.map.bounds;
  const margin = MINIMAP.atlasMargin, scale = MINIMAP.atlasPixelsPerMetre;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((maxX - minX + margin * 2) * scale);
  canvas.height = Math.ceil((maxZ - minZ + margin * 2) * scale);
  const context = canvas.getContext('2d');
  if (!context) return { canvas, minX: minX - margin, minZ: minZ - margin };
  const px = (x: number): number => (x - minX + margin) * scale, pz = (z: number): number => (z - minZ + margin) * scale;
  context.fillStyle = MINIMAP.seaColour;
  context.fillRect(0, pz(world.map.shoreZ), canvas.width, canvas.height);
  for (const mound of world.mounds) {
    context.fillStyle = 'rgba(70, 90, 60, 0.45)';
    context.beginPath();
    context.ellipse(px(mound.x), pz(mound.z), mound.rx * scale, mound.rz * scale, 0, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = 'rgba(255, 255, 255, 0.08)';
  for (const block of world.blocks) context.fillRect(px(block.minX), pz(block.minZ), (block.maxX - block.minX) * scale, (block.maxZ - block.minZ) * scale);
  const stroke = (road: Road): void => {
    context.strokeStyle = MINIMAP.roadColour[road.kind];
    context.lineWidth = Math.max(1.5, road.halfWidth * 2 * scale * MINIMAP.roadScale);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    road.samples.forEach((sample, i) => (i === 0 ? context.moveTo(px(sample.x), pz(sample.z)) : context.lineTo(px(sample.x), pz(sample.z))));
    if (road.closed) context.closePath();
    context.stroke();
  };
  for (const road of world.roads) if (road.kind !== 'highway') stroke(road);
  for (const road of world.roads) if (road.kind === 'highway') stroke(road);
  return { canvas, minX: minX - margin, minZ: minZ - margin };
}

function roundedRectPath(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.min(radius, w / 2, h / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + w - r, y);
  context.quadraticCurveTo(x + w, y, x + w, y + r);
  context.lineTo(x + w, y + h - r);
  context.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  context.lineTo(x + r, y + h);
  context.quadraticCurveTo(x, y + h, x, y + h - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

export function createWorldHud(world: World): WorldHud {
  const root = make('div', 'world-hud');
  const wanted = make('div', 'panel wanted');
  const stars = make('div', 'stars');
  const starElements: HTMLElement[] = [];
  for (let i = 0; i < MINIMAP.stars; i++) {
    const star = make('i', 'star', '★');
    stars.append(star);
    starElements.push(star);
  }
  const heatLabel = createSwapText('heat', '');
  const heatLine = make('div', 'heat-line');
  const escapeValue = make('span', 'escape-value');
  heatLine.append(heatLabel.element, escapeValue);
  wanted.append(stars, heatLine);
  const arrest = make('div', 'panel arrest');
  const arrestHead = make('div', 'arrest-head');
  const arrestLabel = createSwapText('arrest-label', 'ARREST');
  arrestHead.append(createHudIcon('siren', 'hud-icon arrest-icon'), arrestLabel.element);
  const bustBar = make('div', 'bar bust'), bustFill = make('i', '');
  bustBar.append(bustFill);
  arrest.append(arrestHead, bustBar);

  const map = make('div', 'panel minimap');
  const mapTrigger = make('button', 'map-trigger');
  mapTrigger.type = 'button';
  mapTrigger.setAttribute('aria-label', 'Open Malibu World Map');
  mapTrigger.title = 'Open Malibu Map (O)';
  const canvas = make('canvas', 'map');
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(MINIMAP.size * ratio);
  canvas.height = Math.round(MINIMAP.size * ratio);
  const mapBadge = make('span', 'map-badge', TOUCH ? 'MAP' : 'O · MAP');
  mapTrigger.append(canvas, mapBadge);
  const where = createSwapText('where', '');
  const gpsRow = make('div', 'gps-row');
  const manoeuvre = make('div', 'gps-turn');
  const arrow = make('span', 'gps-arrow');
  const instruction = createSwapText('gps-instruction');
  const nextRoad = createSwapText('gps-road');
  manoeuvre.append(arrow, instruction.element, nextRoad.element);
  const finish = make('div', 'gps-finish');
  const destination = createSwapText('gps');
  const remaining = createSwapText('gps-remaining');
  finish.append(createHudIcon('pin'), destination.element, remaining.element);
  gpsRow.append(manoeuvre, finish);
  const updateGps = ({ cue, metres, destination: label }: WorldHudView): void => {
    gpsRow.classList.toggle('active', metres !== null);
    if (metres === null) return;
    destination.set(label);
    remaining.set(formatMapDistance(metres));
    if (manoeuvre.hidden !== !cue) manoeuvre.hidden = !cue;
    if (!cue) return;
    if (arrow.dataset['turn'] !== cue.kind) {
      arrow.dataset['turn'] = cue.kind;
      arrow.replaceChildren(createHudIcon(cue.kind));
    }
    const now = cue.kind === 'reverse' || cue.metres <= MINIMAP.turnNowMetres;
    manoeuvre.classList.toggle('immediate', now);
    const text = cue.kind === 'reverse' ? 'Turn around' : now ? 'Turn ' + cue.kind : formatMapDistance(cue.metres);
    instruction.set(text);
    nextRoad.set(cue.road);
  };
  const online = createSwapText('online', '');
  map.append(mapTrigger, where.element, gpsRow, online.element);

  const prompt = createSwapText('garage-prompt', '');
  const banner = createSwapText('world-banner', '');

  const garage = make('section', 'garage');
  const garageHead = make('div', 'garage-head');
  garageHead.append(createHudIcon('garage', 'hud-icon garage-icon'), make('div', 'label', 'Garage'));
  const garageTitle = createSwapText('garage-title', '');
  const routeList = make('div', 'garage-routes');
  const shop = createGarageShop();
  const vehiclesPanel = createGarageVehiclesPanel();
  const specBars = createCoupeSpecBars();
  const stylePanel = createGarageStylePanel();
  const armoryPanel = createGarageArmoryPanel();
  const garageContent = make('div', 'garage-content');
  garageContent.append(specBars.element, vehiclesPanel.element, shop.element, stylePanel.element, armoryPanel.element, routeList);
  const garageTabs = make('div', 'garage-tabs');
  const vehiclesTab = make('button', 'route-choice', 'Vehicles');
  const upgradesTab = make('button', 'route-choice', 'Upgrades');
  const styleTab = make('button', 'route-choice', 'Style');
  const armoryTab = make('button', 'route-choice', 'Armory');
  const gpsTab = make('button', 'route-choice', 'GPS');
  type GarageTab = 'vehicles' | 'upgrades' | 'style' | 'armory' | 'gps';
  const showTab = (tab: GarageTab): void => {
    specBars.element.hidden = tab !== 'upgrades' && tab !== 'vehicles';
    vehiclesPanel.element.hidden = tab !== 'vehicles';
    shop.element.hidden = tab !== 'upgrades';
    stylePanel.element.hidden = tab !== 'style';
    armoryPanel.element.hidden = tab !== 'armory';
    routeList.hidden = tab !== 'gps';
    vehiclesTab.setAttribute('aria-pressed', String(tab === 'vehicles'));
    upgradesTab.setAttribute('aria-pressed', String(tab === 'upgrades'));
    styleTab.setAttribute('aria-pressed', String(tab === 'style'));
    armoryTab.setAttribute('aria-pressed', String(tab === 'armory'));
    gpsTab.setAttribute('aria-pressed', String(tab === 'gps'));
  };
  vehiclesTab.type = upgradesTab.type = styleTab.type = armoryTab.type = gpsTab.type = 'button';
  vehiclesTab.addEventListener('click', () => showTab('vehicles'));
  upgradesTab.addEventListener('click', () => showTab('upgrades'));
  styleTab.addEventListener('click', () => showTab('style'));
  armoryTab.addEventListener('click', () => showTab('armory'));
  gpsTab.addEventListener('click', () => showTab('gps'));
  garageTabs.append(vehiclesTab, upgradesTab, styleTab, armoryTab, gpsTab);
  garage.inert = true;
  const driveOut = make('button', 'start drive-out', 'Drive out');
  driveOut.type = 'button';
  const hatch = make('button', 'route-choice garage-hatch', 'Rear hatch');
  hatch.type = 'button';
  const garageActions = make('div', 'garage-actions');
  garageActions.append(hatch, driveOut);
  garage.append(garageHead, garageTitle.element, garageTabs, garageContent, garageActions);
  root.append(wanted, arrest, map, prompt.element, banner.element, garage);

  const atlas = drawAtlas(world);
  const context = canvas.getContext('2d');
  const driveHandlers: (() => void)[] = [];
  const hatchHandlers: (() => void)[] = [];
  hatch.addEventListener('click', () => {
    for (const handler of hatchHandlers) handler();
  });
  const destinationHandlers: ((id: string) => void)[] = [];
  const mapClickHandlers: (() => void)[] = [];
  mapTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    mapTrigger.blur();
    for (const handler of mapClickHandlers) handler();
  });
  driveOut.addEventListener('click', () => {
    driveOut.blur();
    for (const handler of driveHandlers) handler();
  });
  const fills: SpringState[] = starElements.map(() => ({ x: 0, v: 0 }));
  const bust: SpringState = { x: 0, v: 0 };
  const arrestShown: SpringState = { x: 0, v: 0 };
  const wantedGlow: SpringState = { x: 0, v: 0 };
  let escaping = false;
  const evadeBlend: SpringState = { x: 0, v: 0 };
  const lastStarOpacity: string[] = starElements.map(() => '');
  const lastStarTransform: string[] = starElements.map(() => '');
  let lastBustTransform = '', lastArrestOpacity = '', lastArrestTransform = '';
  let coneGrad: CanvasGradient | null = null, coneGradLen = -1;
  let cachedClientWidth = 0;
  let redrawIn = 0, bannerTimer = 0, seconds = 0;
  window.addEventListener('resize', () => { cachedClientWidth = 0; });

  const draw = (view: WorldHudView): void => {
    if (!context) return;
    const size = canvas.width, half = size / 2;
    if (cachedClientWidth === 0) {
      const measured = canvas.clientWidth;
      if (measured > 0) cachedClientWidth = measured;
    }
    const unit = size / (cachedClientWidth || MINIMAP.size);
    const scale = size / MINIMAP.metresAcross;
    const mapAngle = view.yaw + Math.PI;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, size, size);
    context.save();
    context.beginPath();
    context.arc(half, half, half - MINIMAP.rimInset * unit, 0, Math.PI * 2);
    context.clip();
    context.fillStyle = 'rgba(8, 10, 18, 0.72)';
    context.fillRect(0, 0, size, size);
    context.translate(half, half);
    context.rotate(mapAngle);
    context.scale(scale, scale);
    context.translate(-view.x, -view.z);
    const atlasScale = 1 / MINIMAP.atlasPixelsPerMetre;
    context.drawImage(atlas.canvas, atlas.minX, atlas.minZ, atlas.canvas.width * atlasScale, atlas.canvas.height * atlasScale);
    if (view.route && view.route.length > 1) {
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.beginPath();
      for (let i = 0; i < view.route.length; i++) {
        const pt = view.route[i];
        if (!pt) continue;
        if (i === 0) context.moveTo(pt[0], pt[1]);
        else context.lineTo(pt[0], pt[1]);
      }
      context.strokeStyle = MINIMAP.routeHaloColour;
      context.lineWidth = (MINIMAP.routeHaloWidth * unit) / scale;
      context.stroke();
      context.strokeStyle = MINIMAP.routeColour;
      context.lineWidth = (MINIMAP.routeWidth * unit) / scale;
      context.stroke();
    }
    const diamond = (x: number, z: number, colour: string, radius: number): void => {
      const r = (radius * unit) / scale;
      context.beginPath();
      context.moveTo(x, z - r);
      context.lineTo(x + r, z);
      context.lineTo(x, z + r);
      context.lineTo(x - r, z);
      context.closePath();
      context.fillStyle = colour;
      context.fill();
      context.strokeStyle = MINIMAP.playerHaloColour;
      context.lineWidth = (MINIMAP.dotHaloWidth * unit) / scale;
      context.stroke();
    };
    const square = (x: number, z: number, colour: string, radius: number): void => {
      const r = (radius * unit) / scale;
      context.fillStyle = colour;
      context.fillRect(x - r, z - r, r * 2, r * 2);
      context.strokeStyle = MINIMAP.playerHaloColour;
      context.lineWidth = (MINIMAP.dotHaloWidth * unit) / scale;
      context.strokeRect(x - r, z - r, r * 2, r * 2);
    };
    const triangle = (x: number, z: number, colour: string, radius: number): void => {
      const r = (radius * unit) / scale;
      context.beginPath();
      context.moveTo(x, z - r);
      context.lineTo(x + r * MINIMAP.rampTriWidth, z + r * MINIMAP.rampTriBase);
      context.lineTo(x - r * MINIMAP.rampTriWidth, z + r * MINIMAP.rampTriBase);
      context.closePath();
      context.fillStyle = colour;
      context.fill();
      context.strokeStyle = MINIMAP.playerHaloColour;
      context.lineWidth = (MINIMAP.dotHaloWidth * unit) / scale;
      context.stroke();
    };
    const dot = (x: number, z: number, colour: string, radius: number): void => {
      context.beginPath();
      context.arc(x, z, (radius * unit) / scale, 0, Math.PI * 2);
      context.fillStyle = colour;
      context.fill();
      context.strokeStyle = MINIMAP.playerHaloColour;
      context.lineWidth = (MINIMAP.dotHaloWidth * unit) / scale;
      context.stroke();
    };
    for (const garageSpot of world.garages) diamond(garageSpot.x, garageSpot.z, MINIMAP.garageColour, MINIMAP.garageSize);
    const blink = Math.floor(seconds * 6) % 2 === 0;
    const rimRadius = MINIMAP.metresAcross * 0.5 - MINIMAP.rimClampInsetMetres;
    if (view.pursuit) {
      const { lkp, roadblocks, chopper } = view.pursuit;
      if (lkp.active) {
        context.save();
        context.beginPath();
        context.arc(lkp.x, lkp.z, lkp.radius, 0, Math.PI * 2);
        context.fillStyle = MINIMAP.lkpFill;
        context.fill();
        context.setLineDash([MINIMAP.lkpDashMetres, MINIMAP.lkpGapMetres]);
        context.strokeStyle = MINIMAP.lkpStroke;
        context.lineWidth = (MINIMAP.lkpLineWidth * unit) / scale;
        context.stroke();
        context.restore();
      }
      for (const rb of roadblocks) {
        const ax = Math.cos(rb.yaw) * rb.halfWidth;
        const az = -Math.sin(rb.yaw) * rb.halfWidth;
        context.beginPath();
        context.moveTo(rb.x - ax, rb.z - az);
        context.lineTo(rb.x + ax, rb.z + az);
        context.strokeStyle = MINIMAP.playerHaloColour;
        context.lineWidth = ((MINIMAP.roadblockBarWidth + 2) * unit) / scale;
        context.lineCap = 'round';
        context.stroke();
        context.strokeStyle = rb.spikeStripActive ? (blink ? MINIMAP.roadblockActiveColour : MINIMAP.roadblockSpentColour) : MINIMAP.roadblockSpentColour;
        context.lineWidth = (MINIMAP.roadblockBarWidth * unit) / scale;
        context.stroke();
      }
      if (chopper.active) {
        context.beginPath();
        context.arc(chopper.beamX, chopper.beamZ, Math.max(4, chopper.beamRadius), 0, Math.PI * 2);
        context.fillStyle = MINIMAP.chopperBeamFill;
        context.fill();
        context.strokeStyle = MINIMAP.chopperBeamStroke;
        context.lineWidth = (MINIMAP.dotHaloWidth * unit) / scale;
        context.stroke();
        const pos = clampMinimapObjective(view.x, view.z, chopper.x, chopper.z, rimRadius);
        const r = (MINIMAP.chopperIconRadius * unit) / scale;
        const spin = seconds * 8;
        const c = Math.cos(spin) * r, s = Math.sin(spin) * r;
        context.strokeStyle = chopper.locked && blink ? MINIMAP.chopperLockedColour : MINIMAP.chopperIconColour;
        context.lineWidth = (MINIMAP.chopperBladeWidth * unit) / scale;
        context.beginPath();
        context.moveTo(pos.x - c, pos.z - s);
        context.lineTo(pos.x + c, pos.z + s);
        context.moveTo(pos.x + s, pos.z - c);
        context.lineTo(pos.x - s, pos.z + c);
        context.stroke();
        dot(pos.x, pos.z, chopper.locked ? MINIMAP.chopperLockedColour : MINIMAP.chopperIconColour, MINIMAP.dotRadius * 0.72);
      }
    }
    for (const mark of view.dots) {
      const shouldPin =
        mark.pinToRim === true ||
        mark.kind === 'drop' ||
        mark.kind === 'bounty' ||
        mark.kind === 'checkpoint' ||
        mark.kind === 'car' ||
        mark.kind === 'event';
      const pos = shouldPin ? clampMinimapObjective(view.x, view.z, mark.x, mark.z, rimRadius) : mark;
      if (mark.kind === 'event') {
        diamond(pos.x, pos.z, mark.flash && blink ? MINIMAP.eventFlashColour : MINIMAP.eventColour, MINIMAP.garageSize * MINIMAP.eventSizeScale);
      } else if (mark.kind === 'drop') {
        diamond(pos.x, pos.z, blink ? '#fde047' : '#f59e0b', MINIMAP.garageSize);
      } else if (mark.kind === 'car') {
        diamond(pos.x, pos.z, '#38bdf8', MINIMAP.garageSize * 0.9);
      } else if (mark.kind === 'bounty') {
        diamond(pos.x, pos.z, blink ? '#f43f5e' : '#fbbf24', MINIMAP.garageSize * 1.05);
      } else if (mark.kind === 'checkpoint') {
        diamond(pos.x, pos.z, blink ? '#38bdf8' : '#e0f2fe', MINIMAP.garageSize * 1.12);
      } else if (mark.kind === 'radar') {
        diamond(pos.x, pos.z, mark.flash && blink ? MINIMAP.radarFlashColour : MINIMAP.radarColour, MINIMAP.garageSize * MINIMAP.radarSizeScale);
      } else if (mark.kind === 'drift') {
        diamond(pos.x, pos.z, mark.flash && blink ? MINIMAP.driftFlashColour : MINIMAP.driftColour, MINIMAP.garageSize * MINIMAP.driftSizeScale);
      } else if (mark.kind === 'chest') {
        square(pos.x, pos.z, mark.flash && blink ? MINIMAP.chestSpecialColour : MINIMAP.chestColour, MINIMAP.garageSize * MINIMAP.chestSizeScale);
      } else if (mark.kind === 'ramp') {
        triangle(pos.x, pos.z, MINIMAP.rampColour, MINIMAP.garageSize * MINIMAP.rampSizeScale);
      } else {
        const colour = mark.kind === 'friend'
          ? MINIMAP.friendColour
          : mark.kind === 'bot'
            ? '#fb7185'
            : mark.flash && blink
              ? MINIMAP.copBlue
              : MINIMAP.copRed;
        dot(pos.x, pos.z, colour, MINIMAP.dotRadius);
      }
    }
    const turn = view.cue;
    if (turn && turn.kind !== 'reverse') {
      const distance = Math.hypot(turn.x - view.x, turn.z - view.z);
      if (distance > MINIMAP.turnMarkerClearance && distance < rimRadius) {
        dot(turn.x, turn.z, MINIMAP.routeColour, MINIMAP.turnMarkerRadius);
        dot(turn.x, turn.z, MINIMAP.playerColour, MINIMAP.turnMarkerRadius / 2);
      }
    }
    context.restore();

    context.save();
    context.translate(half, half);
    const coneLen = MINIMAP.visionConeLength * unit;
    if (!coneGrad || Math.abs(coneLen - coneGradLen) > 1e-3) {
      coneGradLen = coneLen;
      coneGrad = context.createRadialGradient(0, 0, 0, 0, 0, coneLen);
      coneGrad.addColorStop(0, 'rgba(243, 246, 251, 0.22)');
      coneGrad.addColorStop(1, 'rgba(243, 246, 251, 0)');
    }
    context.fillStyle = coneGrad;
    context.beginPath();
    context.moveTo(0, 0);
    context.arc(0, 0, coneLen, -Math.PI / 2 - MINIMAP.visionConeHalfAngle, -Math.PI / 2 + MINIMAP.visionConeHalfAngle);
    context.closePath();
    context.fill();

    context.fillStyle = MINIMAP.playerColour;
    context.strokeStyle = MINIMAP.playerHaloColour;
    context.lineWidth = MINIMAP.playerHaloWidth * unit;
    context.lineJoin = 'round';
    context.beginPath();
    const arrow = 9 * unit;
    context.moveTo(0, -arrow);
    context.lineTo(arrow * 0.7, arrow * 0.8);
    context.lineTo(0, arrow * 0.4);
    context.lineTo(-arrow * 0.7, arrow * 0.8);
    context.closePath();
    context.stroke();
    context.fill();
    context.restore();

    const hot = clamp(wantedGlow.x, 0, 1);
    const evade = clamp(evadeBlend.x, 0, 1);
    const strobe = 0.5 + 0.5 * Math.sin(seconds * MINIMAP.rimPulseHz * Math.PI * 2);
    const chaseR = lerp(MINIMAP.rimRedRgb[0], MINIMAP.rimBlueRgb[0], strobe);
    const chaseG = lerp(MINIMAP.rimRedRgb[1], MINIMAP.rimBlueRgb[1], strobe);
    const chaseB = lerp(MINIMAP.rimRedRgb[2], MINIMAP.rimBlueRgb[2], strobe);
    const activeR = lerp(chaseR, MINIMAP.rimEvadeRgb[0], evade);
    const activeG = lerp(chaseG, MINIMAP.rimEvadeRgb[1], evade);
    const activeB = lerp(chaseB, MINIMAP.rimEvadeRgb[2], evade);
    const rimR = Math.round(lerp(MINIMAP.rimIdleRgb[0], activeR, hot));
    const rimG = Math.round(lerp(MINIMAP.rimIdleRgb[1], activeG, hot));
    const rimB = Math.round(lerp(MINIMAP.rimIdleRgb[2], activeB, hot));
    const rimA = lerp(MINIMAP.rimIdleAlpha, MINIMAP.rimHotAlpha, hot);
    context.save();
    context.beginPath();
    context.arc(half, half, half - MINIMAP.rimInset * unit, 0, Math.PI * 2);
    context.strokeStyle = `rgba(${rimR}, ${rimG}, ${rimB}, ${rimA.toFixed(3)})`;
    context.lineWidth = MINIMAP.rimWidth * unit;
    context.stroke();

    const northRadius = half - MINIMAP.northInset * unit;
    const northX = half + Math.sin(mapAngle) * northRadius;
    const northY = half - Math.cos(mapAngle) * northRadius;
    const box = MINIMAP.northBoxSize * unit;
    roundedRectPath(context, northX - box / 2, northY - box / 2, box, box, MINIMAP.northCornerRadius * unit);
    context.fillStyle = 'rgba(8, 11, 20, 0.92)';
    context.fill();
    context.strokeStyle = 'rgba(243, 246, 251, 0.32)';
    context.lineWidth = unit;
    context.stroke();
    context.fillStyle = MINIMAP.playerColour;
    context.font = `800 ${Math.round(MINIMAP.northFontSize * unit)}px system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('N', northX, northY + 0.5 * unit);
    context.restore();
  };

  return {
    element: root,
    update(view, dt) {
      seconds += dt;
      fills.forEach((fill, i) => {
        stepSpring(fill, view.wanted > i ? 1 : 0, UI_SPRINGS.bouncy, dt);
        const star = starElements[i];
        if (!star) return;
        const next = starVisual(fill.x);
        if (next.opacity !== lastStarOpacity[i]) {
          lastStarOpacity[i] = next.opacity;
          star.style.opacity = next.opacity;
        }
        if (next.transform !== lastStarTransform[i]) {
          lastStarTransform[i] = next.transform;
          star.style.transform = next.transform;
        }
      });
      const stopping = view.driving && view.wanted === 1 && view.pullOver > MINIMAP.arrestShowFrom;
      const stopProgress = stopping ? view.pullOver : view.bust;
      stepSpring(bust, stopProgress, UI_SPRINGS.snappy, dt);
      const bustTransform = `scaleX(${clamp(bust.x, 0, 1).toFixed(3)})`;
      if (bustTransform !== lastBustTransform) {
        lastBustTransform = bustTransform;
        bustFill.style.transform = bustTransform;
      }
      stepSpring(arrestShown, view.wanted > 0 && stopProgress > MINIMAP.arrestShowFrom ? 1 : 0, UI_SPRINGS.bouncy, dt);
      stepSpring(wantedGlow, view.wanted > 0 ? 1 : 0, UI_SPRINGS.smooth, dt);
      escaping = view.wanted > 0 && !stopping && view.bust <= MINIMAP.evadeShowFrom
        && view.evade > (escaping ? MINIMAP.evadeHideBelow : MINIMAP.evadeShowFrom);
      stepSpring(evadeBlend, escaping ? 1 : 0, UI_SPRINGS.smooth, dt);
      const arrestStyle = arrestVisual(arrestShown.x);
      if (arrestStyle.opacity !== lastArrestOpacity) {
        lastArrestOpacity = arrestStyle.opacity;
        arrest.style.opacity = arrestStyle.opacity;
      }
      if (arrestStyle.transform !== lastArrestTransform) {
        lastArrestTransform = arrestStyle.transform;
        arrest.style.transform = arrestStyle.transform;
      }
      arrest.classList.toggle('pullover', stopping);
      arrest.classList.toggle('urgent', !stopping && view.bust > MINIMAP.arrestUrgentFrom);
      wanted.classList.toggle('hot', view.wanted > 0);
      wanted.classList.toggle('pullover', view.wanted === 1);
      wanted.classList.toggle('evading', escaping);
      redrawIn -= dt;
      if (redrawIn > 0) return;
      redrawIn = MINIMAP.redrawSeconds;
      arrestLabel.set(stopping ? 'PULLING OVER' : 'ARREST');
      const percent = escaping ? `${Math.round(view.evade * 100)}%` : '';
      if (escapeValue.textContent !== percent) escapeValue.textContent = percent;
      heatLabel.set(
        view.wanted === 0
          ? ''
          : stopping
            ? 'STOPPING FOR TICKET'
            : view.bust > MINIMAP.evadeShowFrom
              ? 'PULL OVER'
              : escaping
                ? 'LOSING THEM'
                : view.driving && view.wanted === 1
                  ? 'PULL OVER  ·  STOP FOR TICKET'
                  : 'WANTED',
      );
      where.set(view.road);
      updateGps(view);
      online.element.classList.toggle('active', view.online.length > 0);
      online.set(view.online);
      prompt.set(view.garagePrompt ?? '');
      draw(view);
    },
    openGarage(name, destinations, current, progress) {
      garageTitle.set(name);
      shop.set(progress);
      showTab('upgrades');
      garage.inert = false;
      hatch.setAttribute('aria-pressed', 'false');
      routeList.replaceChildren(...destinations.map((choice) => {
        const button = make('button', 'route-choice', choice.label);
        button.type = 'button';
        button.dataset['destId'] = choice.id;
        button.classList.toggle('active', choice.id === current);
        button.addEventListener('click', () => {
          button.blur();
          for (const handler of destinationHandlers) handler(choice.id);
        });
        return button;
      }));
      root.dataset['garage'] = 'open';
    },
    updateGarage(progress) { shop.set(progress); },
    onUpgrade(handler) { shop.onSelect(handler); },
    onUpgradeHover(handler) { shop.onHover(handler); },
    updateSpecs(current, preview = null) { specBars.setSpecs(current, preview); },
    setGarageTune(id) { specBars.setTune(id); },
    onGarageTune(handler) { specBars.onTune(handler); },
    updateCosmetics(cosmetics, cash) { stylePanel.set(cosmetics, cash); },
    onCosmetic(handler) { stylePanel.onSelect(handler); },
    updateArmory(inv, materials, cash) { armoryPanel.set(inv, materials, cash); },
    onArmory(handler) { armoryPanel.onSelect(handler); },
    updateVehicles(state, cash, careerRank) { vehiclesPanel.set(state, cash, careerRank); },
    onVehicleSelect(handler) { vehiclesPanel.onSelect(handler); },
    onVehicleHover(handler) { vehiclesPanel.onHover(handler); },
    closeGarage() {
      garage.inert = true;
      delete root.dataset['garage'];
      routeList.replaceChildren();
    },
    onDriveOut(handler) { driveHandlers.push(handler); },
    onHatch(handler) { hatchHandlers.push(handler); },
    setHatchOpen(open) { hatch.setAttribute('aria-pressed', String(open)); },
    onDestination(handler) { destinationHandlers.push(handler); },
    onMapClick(handler) { mapClickHandlers.push(handler); },
    setActiveDestination(id) {
      for (const child of routeList.children) {
        if (child instanceof HTMLElement) child.classList.toggle('active', id.length > 0 && child.dataset['destId'] === id);
      }
    },
    flash(text, tone) {
      banner.element.dataset['tone'] = tone;
      banner.set(text);
      window.clearTimeout(bannerTimer);
      bannerTimer = window.setTimeout(() => banner.set(''), 2600);
    },
  };
}
