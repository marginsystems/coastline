import { clamp } from '../../sim/math.ts';

export const WORLD_HUD_VISUALS = {
  starBaseOpacity: 0.18,
  starActiveOpacity: 0.82,
  starBaseScale: 0.7,
  starActiveScale: 0.3,
  arrestMaxShown: 1.2,
  arrestOffsetPx: -10,
  arrestBaseScale: 0.94,
  arrestActiveScale: 0.06,
} as const;

export function starVisual(value: number): { readonly opacity: string; readonly transform: string } {
  const safe = Number.isFinite(value) ? value : 0;
  return {
    opacity: (WORLD_HUD_VISUALS.starBaseOpacity + WORLD_HUD_VISUALS.starActiveOpacity * clamp(safe, 0, 1)).toFixed(3),
    transform: `scale(${(WORLD_HUD_VISUALS.starBaseScale + WORLD_HUD_VISUALS.starActiveScale * safe).toFixed(3)})`,
  };
}

export function arrestVisual(value: number): { readonly opacity: string; readonly transform: string } {
  const shown = Number.isFinite(value) ? clamp(value, 0, WORLD_HUD_VISUALS.arrestMaxShown) : 0;
  return {
    opacity: Math.min(1, shown).toFixed(3),
    transform: `translateY(${((1 - shown) * WORLD_HUD_VISUALS.arrestOffsetPx).toFixed(2)}px) scale(${(WORLD_HUD_VISUALS.arrestBaseScale + WORLD_HUD_VISUALS.arrestActiveScale * shown).toFixed(3)})`,
  };
}

export function clampMinimapObjective(
  playerX: number,
  playerZ: number,
  targetX: number,
  targetZ: number,
  maxRadius: number,
): { readonly x: number; readonly z: number; readonly clamped: boolean } {
  if (!Number.isFinite(targetX) || !Number.isFinite(targetZ) || maxRadius <= 0) {
    return { x: playerX, z: playerZ, clamped: false };
  }
  const dx = targetX - playerX;
  const dz = targetZ - playerZ;
  const dist = Math.hypot(dx, dz);
  if (dist <= maxRadius || dist <= 1e-6) {
    return { x: targetX, z: targetZ, clamped: false };
  }
  const ratio = maxRadius / dist;
  return { x: playerX + dx * ratio, z: playerZ + dz * ratio, clamped: true };
}
