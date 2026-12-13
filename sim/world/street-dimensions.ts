export const STREET_REALISM = {
  signSpacing: 34,
  drainSpacing: 26,
  benchSpacing: 38,
  flagSpacing: 32,
  maxTiltRad: 0.068,
  minTiltRad: 0.022,
  poleRadius: 0.028,
  signHeight: 2.38,
  flagPoleHeight: 5.8,
  flagWidth: 1.38,
  flagHeight: 0.84,
  fenceSpacing: 3,
  seed: 4131,
} as const;

export const WALK_HEAD = {
  y: 1.93, pitch: 0.354, depth: 0.136, width: 0.742, height: 0.452, pole: 0.054,
  foot: 0.096, footing: 0.22, rear: 0.137, hood: 0.241, call: 0.183,
} as const;

export const SIDEWALK = {
  cell: 5, gap: 0.055, treeWell: 0.72, palmRadius: 0.46, palmHeight: 9,
  meter: [0.155, 1.52, 0.124], bench: [0.87, 0.93, 0.33], newsbox: [0.24, 1.04, 0.24],
  mailbox: [0.26, 1.3, 0.32], utility: [0.43, 1.3, 0.33], board: [0.31, 0.97, 0.27],
  pedestrian: [0.11, 2.18, 0.11], sign: [0.098, STREET_REALISM.signHeight + 0.38, 0.098],
  pole: [0.068, STREET_REALISM.flagPoleHeight, 0.068], marker: [0.074, 1.22, 0.074],
  timingSetback: 0.42, timingPad: 2.67, timingAdjust: [0, -1.7, 1.7], timingVerge: -0.05, timingPost: [0.148, 3.4, 0.148],
  cameraInset: 0.8, camera: [0.13, 3.58, 0.13], bollard: [0.086, 0.92, 0.086], doorSide: 4.92, standOff: 0.52,
  guide: [0.18, 5.15, 0.18], guideOffset: 0.26, guideAlong: -16, guideFromRoad: 2.45,
  highwayFromRoad: 3.6, highwayAlong: 0.22, signalAlong: 0.75,
  potRadius: 0.33, potHeight: 0.67, rackHeight: 2.08,
} as const;
