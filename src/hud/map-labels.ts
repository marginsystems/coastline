export const MAP_LABELS = {
  streetMinPixelsPerMetre: 0.42,
  streetFullPixelsPerMetre: 0.5,
  sampleStrideMetres: 6,
  spacingPx: 440,
  edgePadPx: 10,
  paddingPx: 6,
  heightPx: 14,
  straightness: 0.97,
  gapPx: 3,
} as const;

export const MAP_AREAS: readonly { readonly name: string; readonly x: number; readonly z: number }[] = [
  { name: 'Downtown', x: 0, z: 210 },
  { name: 'Paradise Cove', x: 880, z: -330 },
  { name: 'Wavecrest', x: 900, z: 370 },
  { name: 'Las Flores', x: -820, z: 360 },
];

export interface LabelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface StreetLabel {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly box: LabelBox;
}

export interface LabelledRoad {
  readonly name: string;
  readonly kind: string;
  readonly closed: boolean;
  readonly samples: readonly { readonly x: number; readonly z: number }[];
  readonly spacing: number;
}

interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export function streetShare(pixelsPerMetre: number): number {
  const t = (pixelsPerMetre - MAP_LABELS.streetMinPixelsPerMetre) / (MAP_LABELS.streetFullPixelsPerMetre - MAP_LABELS.streetMinPixelsPerMetre);
  return Math.min(1, Math.max(0, t));
}

export function boxesOverlap(a: LabelBox, b: LabelBox, gap: number = MAP_LABELS.gapPx): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
}

export function labelBox(x: number, y: number, width: number, height: number, angle: number): LabelBox {
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const hw = (width * c + height * s) / 2, hh = (width * s + height * c) / 2;
  return { left: x - hw, top: y - hh, right: x + hw, bottom: y + hh };
}

export function claimLabel(box: LabelBox, taken: LabelBox[]): boolean {
  if (taken.some((other) => boxesOverlap(box, other))) return false;
  taken.push(box);
  return true;
}

function pointAt(points: readonly ScreenPoint[], lengths: readonly number[], at: number): ScreenPoint | null {
  const total = lengths[lengths.length - 1] ?? 0;
  if (at < 0 || at > total) return null;
  let i = 1;
  while (i < lengths.length - 1 && (lengths[i] ?? 0) < at) i++;
  const a = points[i - 1], b = points[i], la = lengths[i - 1] ?? 0, lb = lengths[i] ?? 0;
  if (!a || !b) return null;
  const t = lb > la ? (at - la) / (lb - la) : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function placeStreetLabels(
  roads: readonly LabelledRoad[],
  project: (x: number, z: number) => ScreenPoint,
  pixelsPerMetre: number,
  width: number,
  height: number,
  measure: (text: string) => number,
  taken: LabelBox[],
): StreetLabel[] {
  if (pixelsPerMetre < MAP_LABELS.streetMinPixelsPerMetre) return [];
  const placed: StreetLabel[] = [];
  const pad = MAP_LABELS.edgePadPx;
  for (const road of roads) {
    if (!road.name || road.kind === 'pier') continue;
    const stride = Math.max(1, Math.round(MAP_LABELS.sampleStrideMetres / Math.max(road.spacing, 1e-3)));
    const points: ScreenPoint[] = [];
    for (let i = 0; i < road.samples.length; i += stride) {
      const sample = road.samples[i];
      if (sample) points.push(project(sample.x, sample.z));
    }
    const last = road.samples[road.samples.length - 1];
    if (last) points.push(project(last.x, last.z));
    const lengths: number[] = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      lengths.push((lengths[i - 1] ?? 0) + (a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0));
    }
    const total = lengths[lengths.length - 1] ?? 0;
    const textWidth = measure(road.name) + MAP_LABELS.paddingPx * 2;
    for (let at = MAP_LABELS.spacingPx / 2; at < total; at += MAP_LABELS.spacingPx / 4) {
      const head = pointAt(points, lengths, at - textWidth / 2), tail = pointAt(points, lengths, at + textWidth / 2), mid = pointAt(points, lengths, at);
      if (!head || !tail || !mid) continue;
      if (mid.x < pad || mid.x > width - pad || mid.y < pad || mid.y > height - pad) continue;
      if (Math.hypot(tail.x - head.x, tail.y - head.y) < textWidth * MAP_LABELS.straightness) continue;
      let angle = Math.atan2(tail.y - head.y, tail.x - head.x);
      if (angle > Math.PI / 2) angle -= Math.PI;
      else if (angle < -Math.PI / 2) angle += Math.PI;
      const box = labelBox(mid.x, mid.y, textWidth, MAP_LABELS.heightPx, angle);
      if (box.left < 0 || box.top < 0 || box.right > width || box.bottom > height) continue;
      if (!claimLabel(box, taken)) continue;
      placed.push({ text: road.name, x: mid.x, y: mid.y, angle, box });
      at += MAP_LABELS.spacingPx - MAP_LABELS.spacingPx / 4;
    }
  }
  return placed;
}
