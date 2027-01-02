const SVG_NS = 'http://www.w3.org/2000/svg';

export type HudIconName = 'nitro' | 'rpm' | 'chassis' | 'slipstream' | 'lap' | 'score' | 'radio' | 'skip' | 'left' | 'right' | 'reverse' | 'pin' | 'garage' | 'siren' | 'reset' | 'camera' | 'phone' | 'exit';

interface SvgShape {
  readonly tag: 'path' | 'circle' | 'rect' | 'line';
  readonly attrs: Readonly<Record<string, string>>;
}

const SHAPES: Record<HudIconName, readonly SvgShape[]> = {
  reset: [
    { tag: 'path', attrs: { d: 'M5 12a7.2 7.2 0 1 0 2.4-5.4L4.8 9' } },
    { tag: 'path', attrs: { d: 'M4.6 4.4V9h4.6' } },
  ],
  camera: [
    { tag: 'path', attrs: { d: 'M4 8.2h3.6L9.2 6h5.6l1.6 2.2H20v10.3H4z' } },
    { tag: 'circle', attrs: { cx: '12', cy: '13.1', r: '3' } },
  ],
  phone: [
    { tag: 'rect', attrs: { x: '7', y: '3', width: '10', height: '18', rx: '2.2' } },
    { tag: 'path', attrs: { d: 'M10.8 18h2.4' } },
  ],
  exit: [
    { tag: 'path', attrs: { d: 'M13 4H5.5v16H13' } },
    { tag: 'path', attrs: { d: 'M10 12h10m-3.6-3.8L20 12l-3.6 3.8' } },
  ],
  nitro: [
    { tag: 'path', attrs: { d: 'M9 3h6M12 3v3' } },
    { tag: 'path', attrs: { d: 'M9.5 6h5a2.5 2.5 0 0 1 2.5 2.5v9.5a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3V8.5A2.5 2.5 0 0 1 9.5 6z' } },
    { tag: 'path', attrs: { d: 'M12.6 9.5l-2.4 4.2h2.2l-1 4 3.2-4.8h-2.2l.2-3.4z', fill: 'currentColor', stroke: 'none' } },
  ],
  rpm: [
    { tag: 'path', attrs: { d: 'M4.5 17.5a8.5 8.5 0 1 1 15 0' } },
    { tag: 'path', attrs: { d: 'M12 14.5l4.4-4.4' } },
    { tag: 'circle', attrs: { cx: '12', cy: '14.5', r: '1.5', fill: 'currentColor', stroke: 'none' } },
    { tag: 'path', attrs: { d: 'M17.2 8.2l1.3-1.1' } },
  ],
  chassis: [
    { tag: 'path', attrs: { d: 'M8.5 3.5h7l2 3.5v10.5l-1.5 3h-8l-1.5-3V7l2-3.5z' } },
    { tag: 'path', attrs: { d: 'M8.8 9.2h6.4l-.8 4.8H9.6l-.8-4.8z' } },
    { tag: 'path', attrs: { d: 'M5.2 7.2v2.6M18.8 7.2v2.6M5.2 14.4v2.6M18.8 14.4v2.6' } },
  ],
  slipstream: [
    { tag: 'path', attrs: { d: 'M5 6.5l5.5 5.5L5 17.5' } },
    { tag: 'path', attrs: { d: 'M12.5 6.5L18 12l-5.5 5.5' } },
  ],
  lap: [
    { tag: 'path', attrs: { d: 'M9.5 3h5M12 3v2.5' } },
    { tag: 'circle', attrs: { cx: '12', cy: '13.5', r: '7.5' } },
    { tag: 'path', attrs: { d: 'M12 13.5V9.5M12 13.5l2.8 1.8' } },
  ],
  score: [
    { tag: 'path', attrs: { d: 'M12 3.5l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8L12 3.5z' } },
  ],
  radio: [
    { tag: 'circle', attrs: { cx: '12', cy: '12', r: '2', fill: 'currentColor', stroke: 'none' } },
    { tag: 'path', attrs: { d: 'M8.2 15.8a5.4 5.4 0 0 1 0-7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6' } },
    { tag: 'path', attrs: { d: 'M5.2 18.8a9.6 9.6 0 0 1 0-13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6' } },
  ],
  skip: [
    { tag: 'path', attrs: { d: 'M6 6.5l8 5.5-8 5.5V6.5z', fill: 'currentColor', stroke: 'none' } },
    { tag: 'path', attrs: { d: 'M17.5 6.5v11' } },
  ],
  left: [
    { tag: 'path', attrs: { d: 'M19 21v-8a5 5 0 0 0-5-5H3m5-5L3 8l5 5' } },
  ],
  right: [
    { tag: 'path', attrs: { d: 'M5 21v-8a5 5 0 0 1 5-5h11m-5-5 5 5-5 5' } },
  ],
  reverse: [
    { tag: 'path', attrs: { d: 'M19 21V9a6 6 0 0 0-12 0v9m-5-5 5 5 5-5' } },
  ],
  pin: [
    { tag: 'path', attrs: { d: 'M12 21s-6-5.6-6-10.5a6 6 0 1 1 12 0C18 15.4 12 21 12 21z' } },
    { tag: 'circle', attrs: { cx: '12', cy: '10.5', r: '2.2' } },
  ],
  garage: [
    { tag: 'path', attrs: { d: 'M3.5 10.5L12 4.5l8.5 6v9h-3.5v-6.5h-10v6.5H3.5v-9z' } },
    { tag: 'path', attrs: { d: 'M9.5 16h5M9.5 18.8h5' } },
  ],
  siren: [
    { tag: 'path', attrs: { d: 'M7.5 17.5v-3.5a4.5 4.5 0 0 1 9 0v3.5M5 17.5h14' } },
    { tag: 'path', attrs: { d: 'M12 4v2.2M5.6 7.4l1.6 1.5M18.4 7.4l-1.6 1.5' } },
  ],
};

export function createHudIcon(name: HudIconName, className = 'hud-icon'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  for (const shape of SHAPES[name]) {
    const node = document.createElementNS(SVG_NS, shape.tag);
    for (const [key, value] of Object.entries(shape.attrs)) node.setAttribute(key, value);
    svg.append(node);
  }
  return svg;
}
