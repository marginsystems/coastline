import type { MedalRecords, MedalTier } from '../../sim/activity-medals.ts';
import { clamp } from '../../sim/math.ts';
import type { Road } from '../../sim/world/roads.ts';
import { shoreAt, type World as MalibuWorld } from '../../sim/world/world.ts';
import { boxesOverlap, claimLabel, labelBox, MAP_AREAS, placeStreetLabels, streetShare, type LabelBox } from './map-labels.ts';
import type { MapDot } from './world-hud.ts';
import {
  WORLD_MAP,
  basePixelsPerMetre,
  buildMapPois,
  clampMapCenter,
  describeCustomPin,
  findClosestPoi,
  fitMapRoute,
  formatDriveEta,
  formatMapDistance,
  mapPixelToWorld,
  matchesMapFilter,
  playerMapHeadingRadians,
  worldToMapPixel,
  type MapFilter,
  type MapPoi,
  type MapRoute,
  type MapViewState,
} from './world-map-math.ts';
import '../styles/world-map.css';

export { WORLD_MAP, type MapFilter, type MapPoi } from './world-map-math.ts';

export interface WorldMapFrame extends MapRoute {
  readonly yaw: number;
  readonly destination: string;
  readonly metres: number | null;
  readonly dots: readonly MapDot[];
  readonly elapsed: number;
  readonly medals?: Readonly<MedalRecords>;
}

export interface WorldMapHooks {
  onSelectPin(x: number, z: number, label: string, presetId?: string): void;
  onClearPin(): void;
  onClickSound(): void;
  onClose?(): void;
}

export interface WorldMapOverlay {
  readonly element: HTMLElement;
  readonly open: boolean;
  toggle(): void;
  close(): void;
  update(frame: WorldMapFrame): void;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function drawStaticAtlas(world: MalibuWorld): { readonly canvas: HTMLCanvasElement; readonly minX: number; readonly minZ: number } {
  const { minX, maxX, minZ, maxZ } = world.map.bounds;
  const margin = WORLD_MAP.atlasMargin;
  const scale = WORLD_MAP.atlasScale;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((maxX - minX + margin * 2) * scale);
  canvas.height = Math.ceil((maxZ - minZ + margin * 2) * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, minX: minX - margin, minZ: minZ - margin };
  const px = (x: number): number => (x - minX + margin) * scale;
  const pz = (z: number): number => (z - minZ + margin) * scale;

  ctx.fillStyle = '#121923';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const mound of world.mounds) {
    ctx.fillStyle = 'rgba(56, 82, 62, 0.36)';
    ctx.beginPath();
    ctx.ellipse(px(mound.x), pz(mound.z), mound.rx * scale, mound.rz * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  const stepX = 24;
  ctx.moveTo(0, canvas.height);
  for (let wx = minX - margin; wx <= maxX + margin; wx += stepX) {
    ctx.lineTo(px(wx), pz(shoreAt(world.map, wx) - 24));
  }
  ctx.lineTo(canvas.width, canvas.height);
  ctx.closePath();
  ctx.fillStyle = 'rgba(184, 158, 114, 0.28)';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, canvas.height);
  for (let wx = minX - margin; wx <= maxX + margin; wx += stepX) {
    ctx.lineTo(px(wx), pz(shoreAt(world.map, wx)));
  }
  ctx.lineTo(canvas.width, canvas.height);
  ctx.closePath();
  const seaGrad = ctx.createLinearGradient(0, pz(world.map.shoreZ - 30), 0, canvas.height);
  seaGrad.addColorStop(0, 'rgba(32, 92, 126, 0.72)');
  seaGrad.addColorStop(1, 'rgba(12, 42, 68, 0.92)');
  ctx.fillStyle = seaGrad;
  ctx.fill();

  ctx.fillStyle = 'rgba(218, 228, 242, 0.11)';
  for (const block of world.blocks) {
    ctx.fillRect(px(block.minX), pz(block.minZ), (block.maxX - block.minX) * scale, (block.maxZ - block.minZ) * scale);
  }

  const drawRoad = (road: Road): void => {
    ctx.strokeStyle = WORLD_MAP.roadColour[road.kind];
    ctx.lineWidth = Math.max(1.5, road.halfWidth * 2 * scale * WORLD_MAP.roadScale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    road.samples.forEach((sample, i) => (i === 0 ? ctx.moveTo(px(sample.x), pz(sample.z)) : ctx.lineTo(px(sample.x), pz(sample.z))));
    if (road.closed) ctx.closePath();
    ctx.stroke();
  };
  for (const road of world.roads) if (road.kind !== 'highway') drawRoad(road);
  for (const road of world.roads) if (road.kind === 'highway') drawRoad(road);
  return { canvas, minX: minX - margin, minZ: minZ - margin };
}

function clampLabel(x: number, y: number, width: number, viewWidth: number, viewHeight: number): readonly [number, number] {
  return [clamp(x, 2, Math.max(2, viewWidth - 2 - width)), clamp(y, 9, Math.max(9, viewHeight - 9))];
}

export function createWorldMap(world: MalibuWorld, parent: HTMLElement, hooks: WorldMapHooks): WorldMapOverlay {
  const pois = buildMapPois(world);
  const bounds = world.map.bounds;
  const worldSpanX = bounds.maxX - bounds.minX + WORLD_MAP.atlasMargin * 2;
  const worldSpanZ = bounds.maxZ - bounds.minZ + WORLD_MAP.atlasMargin * 2;
  let atlas: { readonly canvas: HTMLCanvasElement; readonly minX: number; readonly minZ: number } | null = null;

  const root = make('div', 'wm-backdrop');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Malibu World Map');
  root.setAttribute('aria-hidden', 'true');
  root.inert = true;

  const shell = make('div', 'wm-shell');
  const stageWrap = make('div', 'wm-stage');
  const canvas = make('canvas', 'wm-canvas');
  const controlsBar = make('div', 'wm-controls');
  const zoomInBtn = make('button', 'wm-ctrl-btn', '+');
  const zoomOutBtn = make('button', 'wm-ctrl-btn', '−');
  const centerBtn = make('button', 'wm-ctrl-btn', '◎');
  zoomInBtn.type = zoomOutBtn.type = centerBtn.type = 'button';
  zoomInBtn.title = 'Zoom in';
  zoomOutBtn.title = 'Zoom out';
  centerBtn.title = 'Center on player';
  controlsBar.append(zoomInBtn, zoomOutBtn, centerBtn);

  const compass = make('div', 'wm-compass', 'N');
  const cursorTag = make('div', 'wm-cursor-tag', 'Malibu');
  const hintBar = make('div', 'wm-hint', 'LEFT CLICK · SET GPS PIN  ·  RIGHT CLICK · CLEAR  ·  DRAG · PAN  ·  SCROLL · ZOOM');
  stageWrap.append(canvas, controlsBar, compass, cursorTag, hintBar);

  const sidebar = make('aside', 'wm-sidebar');
  const head = make('div', 'wm-head');
  const titleWrap = make('div', 'wm-title-wrap');
  titleWrap.append(make('div', 'wm-kicker', 'MALIBU NAVIGATION'), make('h2', 'wm-title', 'COASTLINE MAP'));
  const closeBtn = make('button', 'wm-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close map');
  head.append(titleWrap, closeBtn);

  const activeBox = make('div', 'wm-active');
  const activeTitle = make('div', 'wm-active-name', 'No GPS route set');
  const activeMeta = make('div', 'wm-active-meta', 'Click anywhere on the map or pick a spot below');
  const actions = make('div', 'wm-actions');
  const showBtn = make('button', 'wm-show-route', 'Show route');
  const clearBtn = make('button', 'wm-clear', 'Clear GPS');
  showBtn.type = clearBtn.type = 'button';
  actions.hidden = true;
  actions.append(showBtn, clearBtn);
  activeBox.append(activeTitle, activeMeta, actions);

  const filterRow = make('div', 'wm-filters');
  const filters: readonly (readonly [MapFilter, string])[] = [
    ['all', 'All'],
    ['garages', 'Services'],
    ['landmarks', 'Places'],
    ['activities', 'Events'],
  ];
  let activeFilter: MapFilter = 'all';
  const filterBtns = filters.map(([id, label]) => {
    const btn = make('button', 'wm-filter', label);
    btn.type = 'button';
    btn.classList.toggle('active', id === activeFilter);
    btn.addEventListener('click', () => {
      activeFilter = id;
      for (const b of filterBtns) b.btn.classList.toggle('active', b.id === activeFilter);
      syncList(true);
      drawNow();
      hooks.onClickSound();
    });
    filterRow.append(btn);
    return { id, btn };
  });

  const list = make('div', 'wm-list');
  const listRows = pois.map((poi) => {
    const btn = make('button', 'wm-item');
    btn.type = 'button';
    const dot = make('span', 'wm-item-dot');
    dot.style.background = WORLD_MAP.poiColours[poi.kind];
    const name = make('span', 'wm-item-name', poi.label);
    const medalEl = make('span', 'wm-item-medal', '');
    const distEl = make('span', 'wm-item-dist', '');
    btn.append(dot, name, medalEl, distEl);
    btn.addEventListener('click', () => {
      overview = 'pending';
      hooks.onSelectPin(poi.x, poi.z, poi.label, poi.id);
    });
    list.append(btn);
    return { poi, btn, medalEl, distEl, lastDistText: '', lastMedal: 'none' as MedalTier };
  });
  sidebar.append(head, activeBox, filterRow, list);
  shell.append(stageWrap, sidebar);
  root.append(shell);
  parent.append(root);

  let isOpen = false;
  let overview: 'pending' | 'active' | 'off' = 'off';
  let zoom: number = WORLD_MAP.minZoom;
  let centerX = (bounds.minX + bounds.maxX) * 0.5;
  let centerZ = (bounds.minZ + bounds.maxZ) * 0.5;
  let lastFrame: WorldMapFrame | null = null;
  let hoveredPoi: MapPoi | null = null;
  let dragging = false;
  let dragMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOriginCenterX = 0;
  let dragOriginCenterZ = 0;
  let lastDrawAt = -1;
  let lastDestKey = '';
  let lastListAt = -1;
  let lastCursorLabel = '';

  const currentView = (): MapViewState => ({
    centerX,
    centerZ,
    zoom,
    width: Math.max(1, canvas.clientWidth || 720),
    height: Math.max(1, canvas.clientHeight || 540),
    worldSpanX,
    worldSpanZ,
  });

  const showRoute = (): void => {
    const view = currentView();
    const fit = lastFrame && fitMapRoute(view, lastFrame, {
      left: controlsBar.offsetLeft + controlsBar.offsetWidth,
      top: Math.max(compass.offsetTop + compass.offsetHeight, cursorTag.offsetTop + cursorTag.offsetHeight),
      bottom: hintBar.offsetHeight ? view.height - hintBar.offsetTop : 0,
    });
    overview = fit ? 'active' : 'off';
    if (!fit) return;
    centerX = fit.centerX;
    centerZ = fit.centerZ;
    zoom = fit.zoom;
  };

  const resizeCanvas = (): void => {
    const w = Math.max(1, Math.round(stageWrap.clientWidth));
    const h = Math.max(1, Math.round(stageWrap.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.round(w * dpr);
    const nextH = Math.round(h * dpr);
    if (canvas.width !== nextW || canvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
      if (overview === 'active') showRoute();
    }
  };

  const syncList = (reorder: boolean): void => {
    const px = lastFrame?.x ?? 0;
    const pz = lastFrame?.z ?? 0;
    const dest = lastFrame?.destination ?? '';
    const entries = listRows.map((row) => ({
      row,
      visible: matchesMapFilter(row.poi.kind, activeFilter),
      dist: Math.hypot(row.poi.x - px, row.poi.z - pz),
    }));
    for (const { row, visible, dist } of entries) {
      row.btn.hidden = !visible;
      row.btn.classList.toggle('active', dest === row.poi.label);
      const medal = lastFrame?.medals?.[row.poi.id] ?? 'none';
      if (medal !== row.lastMedal) {
        row.lastMedal = medal;
        row.medalEl.dataset['tier'] = medal;
        row.medalEl.textContent = medal === 'gold' ? 'G' : medal === 'silver' ? 'S' : medal === 'bronze' ? 'B' : '';
      }
      const distText = formatMapDistance(dist);
      if (distText !== row.lastDistText) {
        row.lastDistText = distText;
        row.distEl.textContent = distText;
      }
    }
    if (reorder) {
      entries.sort((a, b) => a.dist - b.dist);
      for (const { row } of entries) list.append(row.btn);
    }
  };

  const drawNow = (): void => {
    if (!isOpen || !lastFrame) return;
    resizeCanvas();
    if (!atlas) atlas = drawStaticAtlas(world);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const view = currentView();
    const dpr = canvas.width / Math.max(1, view.width);
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0d141d';
    ctx.fillRect(0, 0, view.width, view.height);

    const ppm = basePixelsPerMetre(view);
    const topLeft = worldToMapPixel(atlas.minX, atlas.minZ, view);
    const drawW = (atlas.canvas.width / WORLD_MAP.atlasScale) * ppm;
    const drawH = (atlas.canvas.height / WORLD_MAP.atlasScale) * ppm;
    ctx.drawImage(atlas.canvas, topLeft.x, topLeft.y, drawW, drawH);

    if (lastFrame.route && lastFrame.route.length > 1) {
      const trace = (colour: string, width: number): void => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        lastFrame?.route?.forEach(([rx, rz], idx) => {
          const pt = worldToMapPixel(rx, rz, view);
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
      };
      trace(WORLD_MAP.routeHaloColour, WORLD_MAP.routeHaloWidth);
      trace(WORLD_MAP.routeColour, WORLD_MAP.routeWidth);
    }

    const labelQueue: { readonly text: string; readonly x: number; readonly y: number; readonly r: number; readonly highlight: boolean; readonly rank: number }[] = [];
    const frame = canvas.getBoundingClientRect();
    const chrome: LabelBox[] = [controlsBar, compass, cursorTag, hintBar]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left - frame.left, top: r.top - frame.top, right: r.right - frame.left, bottom: r.bottom - frame.top }));
    const taken: LabelBox[] = [...chrome];
    const mePt = worldToMapPixel(lastFrame.x, lastFrame.z, view);
    const pinPt = lastFrame.pinX !== null && lastFrame.pinZ !== null ? worldToMapPixel(lastFrame.pinX, lastFrame.pinZ, view) : null;
    taken.push(labelBox(mePt.x, mePt.y, WORLD_MAP.playerLabelGapPx, WORLD_MAP.playerLabelGapPx, 0));
    if (pinPt && pinPt.x >= 0 && pinPt.x <= view.width && pinPt.y >= 0 && pinPt.y <= view.height) {
      taken.push(labelBox(pinPt.x, pinPt.y, WORLD_MAP.pinLabelGapPx, WORLD_MAP.pinLabelGapPx, 0));
      labelQueue.push({ text: lastFrame.destination, x: pinPt.x, y: pinPt.y, r: WORLD_MAP.pinLabelRadiusPx, highlight: false, rank: 1 });
    }
    for (const poi of pois) {
      if (!matchesMapFilter(poi.kind, activeFilter)) continue;
      if (poi.x === lastFrame.pinX && poi.z === lastFrame.pinZ) continue;
      const pt = worldToMapPixel(poi.x, poi.z, view);
      if (pt.x < -24 || pt.x > view.width + 24 || pt.y < -24 || pt.y > view.height + 24) continue;
      const isHover = hoveredPoi?.id === poi.id;
      const colour = WORLD_MAP.poiColours[poi.kind];
      const r = isHover ? 7 : 5;
      taken.push({ left: pt.x - r - 2, top: pt.y - r - 2, right: pt.x + r + 2, bottom: pt.y + r + 2 });
      ctx.fillStyle = 'rgba(5, 9, 16, 0.9)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
      if (poi.kind === 'hospital') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(pt.x - 3, pt.y - 1, 6, 2);
        ctx.fillRect(pt.x - 1, pt.y - 3, 2, 6);
      }
      if (isHover || zoom >= WORLD_MAP.labelZoomThreshold || poi.kind === 'garage' || poi.kind === 'hospital') {
        labelQueue.push({ text: poi.label, x: pt.x, y: pt.y, r, highlight: isHover, rank: isHover ? 0 : poi.kind === 'garage' || poi.kind === 'hospital' ? 1 : 2 });
      }
    }

    ctx.font = '700 11px system-ui, sans-serif';
    labelQueue.sort((a, b) => a.rank - b.rank);
    const shown: { readonly text: string; readonly x: number; readonly y: number; readonly highlight: boolean }[] = [];
    for (const lbl of labelQueue) {
      const w = ctx.measureText(lbl.text).width, gap = lbl.r + 5;
      const spots = [[lbl.x + gap, lbl.y], [lbl.x - gap - w, lbl.y], [lbl.x - w / 2, lbl.y - gap - 9], [lbl.x - w / 2, lbl.y + gap + 9]] as const;
      const fits = spots.filter(([sx, sy]) => sx >= 2 && sx + w <= view.width - 2 && sy - 7 >= 2 && sy + 7 <= view.height - 2);
      const clear = fits.find(([sx, sy]) => !chrome.some((box) => boxesOverlap(box, { left: sx, top: sy - 7, right: sx + w, bottom: sy + 7 })));
      const tries = lbl.highlight ? [clear ?? fits[0] ?? clampLabel(spots[0][0], spots[0][1], w, view.width, view.height)] : fits;
      for (const [sx, sy] of tries) {
        const box = { left: sx, top: sy - 7, right: sx + w, bottom: sy + 7 };
        if (lbl.highlight) taken.push(box);
        else if (!claimLabel(box, taken)) continue;
        shown.push({ text: lbl.text, x: sx, y: sy, highlight: lbl.highlight });
        break;
      }
    }

    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(5, 9, 16, 0.92)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const share = streetShare(ppm);
    if (share > 0) {
      ctx.globalAlpha = share;
      ctx.font = '600 10.5px system-ui, sans-serif';
      ctx.lineWidth = 3;
      const streets = placeStreetLabels(world.roads, (x, z) => worldToMapPixel(x, z, view), ppm, view.width, view.height, (text) => ctx.measureText(text).width, taken);
      for (const lbl of streets) {
        ctx.save();
        ctx.translate(lbl.x, lbl.y);
        ctx.rotate(lbl.angle);
        ctx.strokeText(lbl.text, 0, 0.5);
        ctx.fillStyle = '#b8c4d4';
        ctx.fillText(lbl.text, 0, 0.5);
        ctx.restore();
      }
    }
    if (share < 1) {
      ctx.globalAlpha = 1 - share;
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.lineWidth = 3;
      for (const area of MAP_AREAS) {
        const pt = worldToMapPixel(area.x, area.z, view);
        const text = area.name.toUpperCase();
        const box = labelBox(pt.x, pt.y, ctx.measureText(text).width + 8, 16, 0);
        if (box.left < 0 || box.right > view.width || box.top < 0 || box.bottom > view.height || !claimLabel(box, taken)) continue;
        ctx.strokeText(text, pt.x, pt.y);
        ctx.fillStyle = 'rgba(214, 224, 238, 0.62)';
        ctx.fillText(text, pt.x, pt.y);
      }
    }
    ctx.globalAlpha = 1;

    for (const dot of lastFrame.dots) {
      if (dot.kind === 'radar' || dot.kind === 'drift' || dot.kind === 'ramp' || dot.kind === 'chest') continue;
      const pt = worldToMapPixel(dot.x, dot.z, view);
      if (pt.x < -16 || pt.x > view.width + 16 || pt.y < -16 || pt.y > view.height + 16) continue;
      const colour = dot.kind === 'cop'
        ? (dot.flash && Math.floor(lastFrame.elapsed * 6) % 2 === 0 ? WORLD_MAP.dotColours.copBlue : WORLD_MAP.dotColours.cop)
        : dot.kind === 'bounty'
          ? WORLD_MAP.dotColours.bounty
          : dot.kind === 'drop'
            ? WORLD_MAP.dotColours.drop
            : dot.kind === 'friend'
              ? WORLD_MAP.dotColours.friend
              : dot.kind === 'checkpoint'
                ? WORLD_MAP.dotColours.checkpoint
                : dot.kind === 'car'
                  ? WORLD_MAP.dotColours.car
                  : WORLD_MAP.dotColours.bot;
      const r = dot.kind === 'bounty' || dot.kind === 'drop' ? 6 : 4;
      ctx.fillStyle = 'rgba(5, 9, 16, 0.9)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r + 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.lineWidth = 3.2;
    for (const lbl of shown) {
      ctx.strokeText(lbl.text, lbl.x, lbl.y);
      ctx.fillStyle = lbl.highlight ? '#ffffff' : lbl.text === lastFrame.destination ? WORLD_MAP.routeColour : '#dbe6f5';
      ctx.fillText(lbl.text, lbl.x, lbl.y);
    }

    if (pinPt) {
      const pulse = 0.5 + 0.5 * Math.sin(lastFrame.elapsed * WORLD_MAP.pinPulseHz * Math.PI * 2);
      ctx.strokeStyle = `rgba(98, 228, 255, ${(0.85 - pulse * 0.5).toFixed(2)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pinPt.x, pinPt.y, 9 + pulse * 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#050810';
      ctx.beginPath();
      ctx.arc(pinPt.x, pinPt.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = WORLD_MAP.routeColour;
      ctx.beginPath();
      ctx.arc(pinPt.x, pinPt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(mePt.x, mePt.y);
    ctx.rotate(playerMapHeadingRadians(lastFrame.yaw));
    ctx.fillStyle = '#050810';
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(8, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  };

  const applyZoom = (factor: number, pivotPx?: { readonly x: number; readonly y: number }): void => {
    overview = 'off';
    const view = currentView();
    const before = pivotPx ? mapPixelToWorld(pivotPx.x, pivotPx.y, view) : null;
    zoom = clamp(zoom * factor, Math.min(zoom, WORLD_MAP.minZoom), WORLD_MAP.maxZoom);
    if (before && pivotPx) {
      const after = mapPixelToWorld(pivotPx.x, pivotPx.y, { ...view, zoom });
      const clamped = clampMapCenter(centerX + (before.x - after.x), centerZ + (before.z - after.z), bounds);
      centerX = clamped.x;
      centerZ = clamped.z;
    }
    drawNow();
  };

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    applyZoom(e.deltaY < 0 ? WORLD_MAP.wheelZoomStep : 1 / WORLD_MAP.wheelZoomStep, {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    dragMoved = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragOriginCenterX = centerX;
    dragOriginCenterZ = centerZ;
    canvas.setPointerCapture?.(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const view = currentView();
    if (dragging) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (Math.hypot(dx, dy) >= WORLD_MAP.dragThresholdPx) dragMoved = true;
      if (dragMoved) {
        overview = 'off';
        const ppm = Math.max(1e-5, basePixelsPerMetre(view));
        const clamped = clampMapCenter(dragOriginCenterX - dx / ppm, dragOriginCenterZ - dy / ppm, bounds);
        centerX = clamped.x;
        centerZ = clamped.z;
        drawNow();
      }
      return;
    }
    const worldPt = mapPixelToWorld(px, py, view);
    const snapMetres = WORLD_MAP.poiSnapPx / Math.max(1e-5, basePixelsPerMetre(view));
    const visiblePois = pois.filter((p) => matchesMapFilter(p.kind, activeFilter));
    const nextHover = findClosestPoi(visiblePois, worldPt.x, worldPt.z, snapMetres);
    const nextLabel = nextHover ? nextHover.label : describeCustomPin(world, worldPt.x, worldPt.z).replace(/^Pin · /, '');
    if (nextLabel !== lastCursorLabel) {
      lastCursorLabel = nextLabel;
      cursorTag.textContent = nextLabel;
    }
    if (nextHover?.id !== hoveredPoi?.id) {
      hoveredPoi = nextHover;
      canvas.style.cursor = nextHover ? 'pointer' : 'crosshair';
      drawNow();
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    if (dragMoved || e.button !== 0) return;
    overview = 'off';
    const rect = canvas.getBoundingClientRect();
    const view = currentView();
    const worldPt = mapPixelToWorld(e.clientX - rect.left, e.clientY - rect.top, view);
    const snapMetres = WORLD_MAP.poiSnapPx / Math.max(1e-5, basePixelsPerMetre(view));
    const visiblePois = pois.filter((p) => matchesMapFilter(p.kind, activeFilter));
    const snapped = findClosestPoi(visiblePois, worldPt.x, worldPt.z, snapMetres);
    if (snapped) {
      hooks.onSelectPin(snapped.x, snapped.z, snapped.label, snapped.id);
    } else {
      hooks.onSelectPin(worldPt.x, worldPt.z, describeCustomPin(world, worldPt.x, worldPt.z));
    }
    drawNow();
  });

  canvas.addEventListener('pointercancel', () => {
    dragging = false;
  });

  canvas.addEventListener('pointerleave', () => {
    hoveredPoi = null;
    cursorTag.textContent = lastCursorLabel = 'Malibu';
    canvas.style.cursor = 'crosshair';
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    hooks.onClearPin();
    drawNow();
  });

  zoomInBtn.addEventListener('click', () => { applyZoom(WORLD_MAP.buttonZoomStep); hooks.onClickSound(); });
  zoomOutBtn.addEventListener('click', () => { applyZoom(1 / WORLD_MAP.buttonZoomStep); hooks.onClickSound(); });
  centerBtn.addEventListener('click', () => {
    overview = 'off';
    if (lastFrame) {
      const clamped = clampMapCenter(lastFrame.x, lastFrame.z, bounds);
      centerX = clamped.x;
      centerZ = clamped.z;
      zoom = Math.max(zoom, WORLD_MAP.focusZoom);
      drawNow();
    }
    hooks.onClickSound();
  });
  showBtn.addEventListener('click', () => { showRoute(); drawNow(); hooks.onClickSound(); });
  clearBtn.addEventListener('click', () => { hooks.onClearPin(); drawNow(); });
  closeBtn.addEventListener('click', () => setOpen(false));
  root.addEventListener('click', (e) => { if (e.target === root) setOpen(false); });

  const setOpen = (next: boolean): void => {
    if (isOpen === next) return;
    isOpen = next;
    root.classList.toggle('open', isOpen);
    root.setAttribute('aria-hidden', String(!isOpen));
    root.inert = !isOpen;
    hooks.onClickSound();
    if (isOpen) {
      if (typeof document !== 'undefined') document.exitPointerLock?.();
      if (lastFrame) {
        const clamped = clampMapCenter(lastFrame.x, lastFrame.z, bounds);
        centerX = clamped.x;
        centerZ = clamped.z;
      }
      zoom = WORLD_MAP.openZoom;
      syncList(true);
      showRoute();
      drawNow();
    } else {
      dragging = false;
      hoveredPoi = null;
      hooks.onClose?.();
    }
  };

  return {
    element: root,
    get open() { return isOpen; },
    toggle() { setOpen(!isOpen); },
    close() { setOpen(false); },
    update(frame) {
      lastFrame = frame;
      if (!isOpen) return;
      const destKey = `${frame.destination}|${frame.metres !== null ? Math.round(frame.metres / 10) : -1}|${frame.pinX !== null ? Math.round(frame.pinX) : 'x'}|${frame.pinZ !== null ? Math.round(frame.pinZ) : 'z'}|${frame.route?.length ?? 0}`;
      let forceDraw = overview === 'pending';
      if (forceDraw) showRoute();
      if (destKey !== lastDestKey) {
        lastDestKey = destKey;
        forceDraw = true;
        const hasRoute = frame.destination.length > 0 && frame.metres !== null;
        activeTitle.textContent = hasRoute ? frame.destination : 'No GPS route set';
        activeMeta.textContent = hasRoute && frame.metres !== null
          ? `${formatMapDistance(frame.metres)}  ·  ~${formatDriveEta(frame.metres)} drive`
          : 'Click anywhere on the map or pick a spot below';
        actions.hidden = !hasRoute;
        if (!hasRoute) overview = 'off';
        syncList(false);
      }
      if (frame.elapsed - lastListAt > WORLD_MAP.listRefreshSeconds) {
        lastListAt = frame.elapsed;
        syncList(false);
      }
      if (forceDraw || frame.elapsed - lastDrawAt >= WORLD_MAP.redrawSeconds) {
        lastDrawAt = frame.elapsed;
        drawNow();
      }
    },
  };
}
