type Lens = readonly [x: number, y: number, z: number, width: number, height: number];

export interface TrafficLamps {
  readonly head: Lens;
  readonly tail: Lens;
  readonly emergency?: {
    readonly front: Lens;
    readonly rear: Lens;
    readonly secondary: 'blue' | 'red';
  };
}

export const COMPACT_LENGTH = 4.43;
export const COMPACT_URL = 'models/traffic/compact.glb';

export const TRAFFIC_LAMPS = {
  compact: { head: [0.67, 0.77, 2.12, 0.32, 0.16], tail: [0.67, 0.9, -2.08, 0.3, 0.15] },
  sedan: { head: [0.585, 0.681, 2.293, 0.38, 0.21], tail: [0.65, 0.71, -2.373, 0.29, 0.18] },
  wagon: { head: [0.60, 0.677, 2.209, 0.38, 0.22], tail: [0.65, 0.71, -2.364, 0.29, 0.18] },
  hatch: { head: [0.58, 0.64, 2.003, 0.27, 0.22], tail: [0.61, 0.758, -2.052, 0.29, 0.16] },
  pickup: { head: [0.621, 0.66, 2.057, 0.32, 0.27], tail: [0.648, 0.672, -2.214, 0.17, 0.20] },
  van: { head: [0.665, 0.972, 2.405, 0.34, 0.19], tail: [0.755, 0.959, -2.422, 0.26, 0.23] },
  ambulance: {
    head: [0.665, 0.962, 2.467, 0.34, 0.19],
    tail: [0.753, 0.945, -2.365, 0.26, 0.23],
    emergency: {
      front: [0.403, 2.192, 1.138, 0.53, 0.26],
      rear: [0.525, 2.168, -1.979, 0.23, 0.17],
      secondary: 'red',
    },
  },
  taxi: { head: [0.722, 1.004, 2.566, 0.38, 0.28], tail: [0.831, 0.97, -2.526, 0.19, 0.16] },
  police: {
    head: [0.585, 0.681, 2.257, 0.38, 0.21],
    tail: [0.65, 0.71, -2.410, 0.29, 0.18],
    emergency: {
      front: [0.334, 1.444, -0.177, 0.46, 0.23],
      rear: [0.334, 1.444, -0.345, 0.46, 0.23],
      secondary: 'blue',
    },
  },
  truck: { head: [0.665, 0.846, 2.833, 0.43, 0.28], tail: [0.791, 0.613, -2.894, 0.35, 0.19] },
  bus: { head: [0.80, 0.76, 5.110, 0.30, 0.22], tail: [0.738, 1.05, -5.208, 0.23, 0.23] },
} as const satisfies Record<string, TrafficLamps>;

export type TrafficModelName = keyof typeof TRAFFIC_LAMPS;
