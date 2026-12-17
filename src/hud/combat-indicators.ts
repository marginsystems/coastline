import { seenFrom } from '../render/relief.ts';
import * as THREE from 'three';

export const COMBAT_IND = {
  maxArcs: 4,
  arcFadeSeconds: 1.15,
  edgePadPx: 78,
  topPadPx: 92,
  bottomPadPx: 108,
  minimapClearX: 244,
  minimapClearY: 258,
  minimapRampPx: 96,
  waypointHeight: 3.4,
  behindCamZ: -0.05,
  minDirLen: 1e-4,
  minDistanceSq: 0.01,
  fallbackWidth: 1280,
  fallbackHeight: 720,
  clearGapPx: 8,
  clearRampPx: 48,
  clearRefreshSeconds: 0.25,
  arcadeChipId: 'owa-chip',
} as const;

export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface WaypointTarget {
  readonly kind: 'drop' | 'bounty' | 'sprint' | 'drift' | 'gps' | 'event';
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ProjectedWaypoint {
  readonly x: number;
  readonly y: number;
  readonly offscreen: boolean;
  readonly angleDeg: number;
}

export interface CombatIndicators {
  readonly element: HTMLElement;
  pushDamage(fromX: number, fromZ: number): void;
  update(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    camera: THREE.Camera,
    waypoint: WaypointTarget | null,
    dt: number,
  ): void;
}

interface DamageArcSlot {
  readonly el: HTMLElement;
  fromX: number;
  fromZ: number;
  remaining: number;
  lastOpacity: string;
  lastTransform: string;
}

export function computeDamageBearing(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  fromX: number,
  fromZ: number,
): number {
  const dx = fromX - playerX;
  const dz = fromZ - playerZ;
  if (dx * dx + dz * dz < COMBAT_IND.minDistanceSq) return 0;
  const sinY = Math.sin(playerYaw);
  const cosY = Math.cos(playerYaw);
  const fwd = dx * sinY + dz * cosY;
  const right = -dx * cosY + dz * sinY;
  return Math.atan2(right, fwd);
}

const camLocal = new THREE.Vector3();
const ndcPos = new THREE.Vector3();

function pushBelowMinimap(sx: number, sy: number, maxY: number): number {
  const rampEnd = COMBAT_IND.minimapClearX + COMBAT_IND.minimapRampPx;
  if (sx >= rampEnd || sy >= COMBAT_IND.minimapClearY) return sy;
  const blend = Math.min(1, (rampEnd - sx) / COMBAT_IND.minimapRampPx);
  const pushed = Math.min(maxY, COMBAT_IND.minimapClearY);
  return sy + blend * (pushed - sy);
}

export function keepClearOf(x: number, y: number, halfW: number, halfH: number, box: ScreenBox, width: number): number {
  const gap = COMBAT_IND.clearGapPx;
  const above = box.top - gap - (y + halfH);
  const below = y - halfH - (box.bottom + gap);
  const blend = Math.min(1, Math.max(0, 1 - Math.max(above, below, 0) / COMBAT_IND.clearRampPx));
  if (blend <= 0) return x;
  const onLeft = box.left + box.right < width;
  const needed = onLeft ? box.right + gap - (x - halfW) : (x + halfW) - (box.left - gap);
  if (needed <= 0) return x;
  return x + (onLeft ? 1 : -1) * needed * blend;
}

export function projectWaypoint(
  worldX: number,
  worldY: number,
  worldZ: number,
  camera: THREE.Camera,
  width: number,
  height: number,
): ProjectedWaypoint {
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  seenFrom(camLocal.set(worldX, worldY + COMBAT_IND.waypointHeight, worldZ)).applyMatrix4(camera.matrixWorldInverse);
  const behind = camLocal.z >= COMBAT_IND.behindCamZ;
  const minX = COMBAT_IND.edgePadPx;
  const maxX = Math.max(minX, width - COMBAT_IND.edgePadPx);
  const minY = COMBAT_IND.topPadPx;
  const maxY = Math.max(minY, height - COMBAT_IND.bottomPadPx);
  let dx: number;
  let dy: number;
  if (!behind) {
    seenFrom(ndcPos.set(worldX, worldY + COMBAT_IND.waypointHeight, worldZ)).project(camera);
    const sx = (ndcPos.x * 0.5 + 0.5) * width;
    const sy = (0.5 - ndcPos.y * 0.5) * height;
    const inside = sx >= minX && sx <= maxX && sy >= minY && sy <= maxY;
    if (inside) {
      return { x: sx, y: pushBelowMinimap(sx, sy, maxY), offscreen: false, angleDeg: 0 };
    }
    dx = sx - halfW;
    dy = sy - halfH;
  } else {
    dx = camLocal.x;
    dy = -camLocal.y;
    if (Math.hypot(dx, dy) < COMBAT_IND.minDirLen) {
      dx = 0;
      dy = 1;
    }
  }
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const tx = Math.abs(ux) > 1e-4 ? ((ux > 0 ? maxX : minX) - halfW) / ux : Number.POSITIVE_INFINITY;
  const ty = Math.abs(uy) > 1e-4 ? ((uy > 0 ? maxY : minY) - halfH) / uy : Number.POSITIVE_INFINITY;
  const t = Math.min(tx, ty);
  const cx = Math.min(maxX, Math.max(minX, halfW + ux * t));
  const cy = pushBelowMinimap(cx, Math.min(maxY, Math.max(minY, halfH + uy * t)), maxY);
  const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI + 90;
  return { x: cx, y: cy, offscreen: true, angleDeg };
}

export function createCombatIndicators(root: HTMLElement): CombatIndicators {
  const wrap = document.createElement('div');
  wrap.className = 'combat-ind-layer';

  const slots: DamageArcSlot[] = [];
  for (let i = 0; i < COMBAT_IND.maxArcs; i++) {
    const arc = document.createElement('div');
    arc.className = 'of-dmg-arc';
    arc.style.opacity = '0';
    wrap.append(arc);
    slots.push({ el: arc, fromX: 0, fromZ: 0, remaining: 0, lastOpacity: '0', lastTransform: '' });
  }

  const wp = document.createElement('div');
  wp.className = 'of-waypoint';
  const wpArrow = document.createElement('span');
  wpArrow.className = 'of-wp-arrow';
  const wpText = document.createElement('span');
  wpText.className = 'of-wp-text';
  wp.append(wpArrow, wpText);
  wrap.append(wp);
  root.append(wrap);

  let width = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : COMBAT_IND.fallbackWidth;
  let height = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : COMBAT_IND.fallbackHeight;
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        width = rect.width;
        height = rect.height;
      }
    }).observe(wrap);
  } else if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      width = window.innerWidth;
      height = window.innerHeight;
    });
  }

  let cursor = 0;
  let lastWpShow = false;
  let lastWpKind = '';
  let lastWpOffscreen = false;
  let lastWpTransform = '';
  let lastArrowTransform = '';
  let lastWpText = '';
  let clearIn = 0;
  let chipBox: ScreenBox | null = null;
  let pillHalfW = 0;
  let pillHalfH = 0;

  return {
    element: wrap,
    pushDamage(fromX, fromZ) {
      const slot = slots[cursor % slots.length];
      cursor++;
      if (!slot) return;
      slot.fromX = fromX;
      slot.fromZ = fromZ;
      slot.remaining = COMBAT_IND.arcFadeSeconds;
    },
    update(playerX, playerZ, playerYaw, camera, waypoint, dt) {
      for (const slot of slots) {
        if (slot.remaining <= 0) {
          if (slot.lastOpacity !== '0') {
            slot.lastOpacity = '0';
            slot.el.style.opacity = '0';
          }
          continue;
        }
        slot.remaining = Math.max(0, slot.remaining - dt);
        const alpha = slot.remaining / COMBAT_IND.arcFadeSeconds;
        const deg = (computeDamageBearing(playerX, playerZ, playerYaw, slot.fromX, slot.fromZ) * 180) / Math.PI;
        const nextOpacity = alpha.toFixed(3);
        if (nextOpacity !== slot.lastOpacity) {
          slot.lastOpacity = nextOpacity;
          slot.el.style.opacity = nextOpacity;
        }
        const nextTransform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
        if (nextTransform !== slot.lastTransform) {
          slot.lastTransform = nextTransform;
          slot.el.style.transform = nextTransform;
        }
      }

      if (!waypoint) {
        if (lastWpShow) {
          lastWpShow = false;
          wp.classList.remove('show');
        }
        return;
      }
      const proj = projectWaypoint(waypoint.x, waypoint.y, waypoint.z, camera, width, height);
      clearIn -= dt;
      if (clearIn <= 0) {
        clearIn = COMBAT_IND.clearRefreshSeconds;
        const chip = typeof document === 'undefined' ? null : document.getElementById(COMBAT_IND.arcadeChipId);
        const rect = chip?.getBoundingClientRect();
        chipBox = rect && rect.width > 0 ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null;
        pillHalfW = wp.offsetWidth * 0.5;
        pillHalfH = wp.offsetHeight * 0.5;
      }
      const pinX = chipBox ? keepClearOf(proj.x, proj.y, pillHalfW, pillHalfH, chipBox, width) : proj.x;
      const dist = Math.round(Math.hypot(waypoint.x - playerX, waypoint.z - playerZ));
      if (waypoint.kind !== lastWpKind) {
        lastWpKind = waypoint.kind;
        wp.dataset['kind'] = waypoint.kind;
      }
      if (proj.offscreen !== lastWpOffscreen) {
        lastWpOffscreen = proj.offscreen;
        wp.classList.toggle('offscreen', proj.offscreen);
      }
      if (!lastWpShow) {
        lastWpShow = true;
        wp.classList.add('show');
      }
      const nextWpTransform = `translate(${Math.round(pinX)}px, ${Math.round(proj.y)}px) translate(-50%, -50%)`;
      if (nextWpTransform !== lastWpTransform) {
        lastWpTransform = nextWpTransform;
        wp.style.transform = nextWpTransform;
      }
      const nextArrowTransform = proj.offscreen ? `rotate(${Math.round(proj.angleDeg)}deg)` : '';
      if (nextArrowTransform !== lastArrowTransform) {
        lastArrowTransform = nextArrowTransform;
        wpArrow.style.transform = nextArrowTransform;
      }
      const nextText = `${waypoint.label} · ${dist}m`;
      if (nextText !== lastWpText) {
        lastWpText = nextText;
        wpText.textContent = nextText;
      }
    },
  };
}
