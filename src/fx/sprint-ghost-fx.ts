import * as THREE from 'three';
import type { GhostPose } from '../../sim/sprint-ghost.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const SPRINT_GHOST_FX = {
  bodyWidth: 1.92,
  bodyHeight: 0.62,
  bodyLength: 4.35,
  cabinWidth: 1.48,
  cabinHeight: 0.52,
  cabinLength: 1.85,
  wheelRadius: 0.34,
  wheelWidth: 0.24,
  cyanHex: 0x38e8ff,
  edgeHex: 0xa5f3fc,
  tailHex: 0x62e4ff,
  baseOpacity: 0.28,
  pulseAmp: 0.06,
  pulseSpeed: 3.4,
  liftY: 0.04,
} as const;

const GHOST_LAYOUT = {
  clearanceY: 0.24,
  frontChinZRatio: 0.94,
  frontChinYOffset: 0.04,
  frontNoseYOffset: 0.22,
  frontHoodZRatio: 0.91,
  frontHoodYRatio: 0.74,
  cowlZRatio: 0.32,
  rearDeckZRatio: -0.56,
  rearLipZRatio: -0.96,
  rearLipYRatio: 0.94,
  rearFasciaYRatio: 0.62,
  rearDiffuserZRatio: -0.93,
  rearDiffuserYOffset: 0.06,
  underbodySpanRatio: 0.78,
  cabinCenterZ: -0.18,
  cabinFrontTopRatio: 0.14,
  cabinRearTopRatio: -0.22,
  cabinRearHeightRatio: 0.96,
  spoilerWidthRatio: 0.86,
  spoilerHeight: 0.06,
  spoilerDepth: 0.28,
  spoilerZRatio: -0.89,
  spoilerYOffset: 0.14,
  spoilerStrutWidth: 0.06,
  spoilerStrutHeight: 0.16,
  spoilerStrutDepth: 0.14,
  spoilerStrutX: 0.52,
  frontAxleZ: 1.34,
  rearAxleZ: -1.32,
  wheelInsetRatio: 0.42,
  wheelSegments: 16,
  wheelRingInnerRatio: 0.58,
  wheelRingOuterRatio: 0.84,
  wheelRingOutset: 0.01,
  tailBarWidth: 0.56,
  tailBarHeight: 0.08,
  tailBarDepth: 0.04,
  tailBarOffsetX: 0.54,
  tailBarOffsetZ: -0.02,
  tailBarYRatio: 0.68,
  tailBridgeWidth: 0.54,
  tailBridgeHeight: 0.032,
  tailHaloWidth: 1.72,
  tailHaloHeight: 0.2,
  tailHaloOffsetZ: -0.05,
  headBarWidth: 0.42,
  headBarHeight: 0.055,
  headBarDepth: 0.03,
  headBarOffsetX: 0.62,
  headBarOffsetZ: 0.01,
  headBarYRatio: 0.5,
  groundOutlineY: 0.02,
  groundPadX: 0.12,
  groundPadZ: 0.14,
  groundBorderWidth: 0.08,
  edgeThresholdDeg: 18,
  cabinOpacity: 0.22,
  cabinPulseScale: 0.75,
  wheelOpacity: 0.34,
  wheelPulseScale: 0.6,
  edgeBaseOpacity: 0.72,
  edgePulseAmp: 0.14,
  tailBaseOpacity: 0.86,
  tailPulseAmp: 0.12,
  tailHaloOpacity: 0.28,
  tailHaloPulseAmp: 0.08,
  groundBaseOpacity: 0.22,
  groundPulseAmp: 0.06,
} as const;

export interface SprintGhostFx {
  readonly group: THREE.Group;
  sync(pose: GhostPose | null, elapsed: number): void;
}

function buildExtrudedProfile(shape: THREE.Shape, width: number): THREE.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
    curveSegments: 1,
  });
  geometry.translate(0, 0, -width * 0.5);
  geometry.rotateY(-Math.PI * 0.5);
  return geometry;
}

function createBodyGeometry(): THREE.ExtrudeGeometry {
  const halfL = SPRINT_GHOST_FX.bodyLength * 0.5;
  const h = SPRINT_GHOST_FX.bodyHeight;
  const c = GHOST_LAYOUT.clearanceY;

  const profile = new THREE.Shape();
  profile.moveTo(halfL * GHOST_LAYOUT.underbodySpanRatio, c);
  profile.lineTo(halfL * GHOST_LAYOUT.frontChinZRatio, c + GHOST_LAYOUT.frontChinYOffset);
  profile.lineTo(halfL, c + GHOST_LAYOUT.frontNoseYOffset);
  profile.lineTo(halfL * GHOST_LAYOUT.frontHoodZRatio, c + h * GHOST_LAYOUT.frontHoodYRatio);
  profile.lineTo(halfL * GHOST_LAYOUT.cowlZRatio, c + h);
  profile.lineTo(halfL * GHOST_LAYOUT.rearDeckZRatio, c + h);
  profile.lineTo(halfL * GHOST_LAYOUT.rearLipZRatio, c + h * GHOST_LAYOUT.rearLipYRatio);
  profile.lineTo(-halfL, c + h * GHOST_LAYOUT.rearFasciaYRatio);
  profile.lineTo(halfL * GHOST_LAYOUT.rearDiffuserZRatio, c + GHOST_LAYOUT.rearDiffuserYOffset);
  profile.lineTo(-halfL * GHOST_LAYOUT.underbodySpanRatio, c);
  profile.closePath();

  return buildExtrudedProfile(profile, SPRINT_GHOST_FX.bodyWidth);
}

function createCabinGeometry(): THREE.ExtrudeGeometry {
  const beltY = GHOST_LAYOUT.clearanceY + SPRINT_GHOST_FX.bodyHeight;
  const cz = GHOST_LAYOUT.cabinCenterZ;
  const len = SPRINT_GHOST_FX.cabinLength;
  const ch = SPRINT_GHOST_FX.cabinHeight;

  const profile = new THREE.Shape();
  profile.moveTo(cz + len * 0.5, beltY);
  profile.lineTo(cz + len * GHOST_LAYOUT.cabinFrontTopRatio, beltY + ch);
  profile.lineTo(cz + len * GHOST_LAYOUT.cabinRearTopRatio, beltY + ch * GHOST_LAYOUT.cabinRearHeightRatio);
  profile.lineTo(cz - len * 0.5, beltY);
  profile.closePath();

  return buildExtrudedProfile(profile, SPRINT_GHOST_FX.cabinWidth);
}

function createGroundFrameGeometry(): THREE.ShapeGeometry {
  const hw = SPRINT_GHOST_FX.bodyWidth * 0.5 + GHOST_LAYOUT.groundPadX;
  const hl = SPRINT_GHOST_FX.bodyLength * 0.5 + GHOST_LAYOUT.groundPadZ;
  const bw = GHOST_LAYOUT.groundBorderWidth;

  const outer = new THREE.Shape();
  outer.moveTo(-hw, -hl);
  outer.lineTo(hw, -hl);
  outer.lineTo(hw, hl);
  outer.lineTo(-hw, hl);
  outer.closePath();

  const inner = new THREE.Path();
  inner.moveTo(-(hw - bw), -(hl - bw));
  inner.lineTo(hw - bw, -(hl - bw));
  inner.lineTo(hw - bw, hl - bw);
  inner.lineTo(-(hw - bw), hl - bw);
  inner.closePath();
  outer.holes.push(inner);

  const geo = new THREE.ShapeGeometry(outer);
  geo.rotateX(-Math.PI * 0.5);
  return geo;
}

export function createSprintGhostFx(): SprintGhostFx {
  const group = new THREE.Group();
  group.name = 'SprintGhostPaceCar';
  group.visible = false;

  const bodyMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GHOST_FX.cyanHex,
    transparent: true,
    opacity: SPRINT_GHOST_FX.baseOpacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const cabinMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GHOST_FX.cyanHex,
    transparent: true,
    opacity: GHOST_LAYOUT.cabinOpacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const wheelMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GHOST_FX.cyanHex,
    transparent: true,
    opacity: GHOST_LAYOUT.wheelOpacity,
    depthWrite: false,
  });

  const edgeMat = new THREE.LineBasicMaterial({
    color: SPRINT_GHOST_FX.edgeHex,
    transparent: true,
    opacity: GHOST_LAYOUT.edgeBaseOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const tailMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GHOST_FX.tailHex,
    transparent: true,
    opacity: GHOST_LAYOUT.tailBaseOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const tailHaloMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GHOST_FX.tailHex,
    transparent: true,
    opacity: GHOST_LAYOUT.tailHaloOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const groundMat = new THREE.MeshBasicMaterial({
    color: SPRINT_GHOST_FX.cyanHex,
    transparent: true,
    opacity: GHOST_LAYOUT.groundBaseOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const bodyGeo = createBodyGeometry();
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'SprintGhostBody';
  const bodyEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(bodyGeo, GHOST_LAYOUT.edgeThresholdDeg),
    edgeMat,
  );
  bodyEdges.name = 'SprintGhostBodyEdges';
  group.add(bodyMesh, bodyEdges);

  const cabinGeo = createCabinGeometry();
  const cabinMesh = new THREE.Mesh(cabinGeo, cabinMat);
  cabinMesh.name = 'SprintGhostCabin';
  const cabinEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(cabinGeo, GHOST_LAYOUT.edgeThresholdDeg),
    edgeMat,
  );
  cabinEdges.name = 'SprintGhostCabinEdges';
  group.add(cabinMesh, cabinEdges);

  const halfL = SPRINT_GHOST_FX.bodyLength * 0.5;
  const beltY = GHOST_LAYOUT.clearanceY + SPRINT_GHOST_FX.bodyHeight;
  const spoilerGeo = new THREE.BoxGeometry(
    SPRINT_GHOST_FX.bodyWidth * GHOST_LAYOUT.spoilerWidthRatio,
    GHOST_LAYOUT.spoilerHeight,
    GHOST_LAYOUT.spoilerDepth,
  );
  const spoilerMesh = new THREE.Mesh(spoilerGeo, bodyMat);
  spoilerMesh.name = 'SprintGhostSpoiler';
  spoilerMesh.position.set(0, beltY + GHOST_LAYOUT.spoilerYOffset, halfL * GHOST_LAYOUT.spoilerZRatio);
  const spoilerEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(spoilerGeo, GHOST_LAYOUT.edgeThresholdDeg),
    edgeMat,
  );
  spoilerEdges.name = 'SprintGhostSpoilerEdges';
  spoilerEdges.position.copy(spoilerMesh.position);
  group.add(spoilerMesh, spoilerEdges);

  const strutGeo = new THREE.BoxGeometry(
    GHOST_LAYOUT.spoilerStrutWidth,
    GHOST_LAYOUT.spoilerStrutHeight,
    GHOST_LAYOUT.spoilerStrutDepth,
  );
  for (const side of [-1, 1] as const) {
    const strut = new THREE.Mesh(strutGeo, bodyMat);
    strut.name = side < 0 ? 'SprintGhostSpoilerStrutL' : 'SprintGhostSpoilerStrutR';
    strut.position.set(
      side * GHOST_LAYOUT.spoilerStrutX,
      beltY + GHOST_LAYOUT.spoilerStrutHeight * 0.5,
      halfL * GHOST_LAYOUT.spoilerZRatio,
    );
    group.add(strut);
  }

  const wheelGeo = new THREE.CylinderGeometry(
    SPRINT_GHOST_FX.wheelRadius,
    SPRINT_GHOST_FX.wheelRadius,
    SPRINT_GHOST_FX.wheelWidth,
    GHOST_LAYOUT.wheelSegments,
  );
  wheelGeo.rotateZ(Math.PI * 0.5);

  const rimRingGeo = new THREE.RingGeometry(
    SPRINT_GHOST_FX.wheelRadius * GHOST_LAYOUT.wheelRingInnerRatio,
    SPRINT_GHOST_FX.wheelRadius * GHOST_LAYOUT.wheelRingOuterRatio,
    GHOST_LAYOUT.wheelSegments,
  );
  rimRingGeo.rotateY(Math.PI * 0.5);

  const wheelX = SPRINT_GHOST_FX.bodyWidth * 0.5 - SPRINT_GHOST_FX.wheelWidth * GHOST_LAYOUT.wheelInsetRatio;
  const wheelSpecs: readonly { readonly name: string; readonly x: number; readonly z: number }[] = [
    { name: 'SprintGhostWheelFL', x: wheelX, z: GHOST_LAYOUT.frontAxleZ },
    { name: 'SprintGhostWheelFR', x: -wheelX, z: GHOST_LAYOUT.frontAxleZ },
    { name: 'SprintGhostWheelRL', x: wheelX, z: GHOST_LAYOUT.rearAxleZ },
    { name: 'SprintGhostWheelRR', x: -wheelX, z: GHOST_LAYOUT.rearAxleZ },
  ];

  for (const spec of wheelSpecs) {
    const wheelMesh = new THREE.Mesh(wheelGeo, wheelMat);
    wheelMesh.name = spec.name;
    wheelMesh.position.set(spec.x, SPRINT_GHOST_FX.wheelRadius, spec.z);

    const rim = new THREE.Mesh(rimRingGeo, tailMat);
    rim.name = `${spec.name}Rim`;
    const outward = spec.x >= 0 ? 1 : -1;
    rim.position.set(
      outward * (SPRINT_GHOST_FX.wheelWidth * 0.5 + GHOST_LAYOUT.wheelRingOutset),
      0,
      0,
    );
    wheelMesh.add(rim);
    group.add(wheelMesh);
  }

  const tailY = GHOST_LAYOUT.clearanceY + SPRINT_GHOST_FX.bodyHeight * GHOST_LAYOUT.tailBarYRatio;
  const tailZ = -halfL + GHOST_LAYOUT.tailBarOffsetZ;
  const tailBarGeo = new THREE.BoxGeometry(
    GHOST_LAYOUT.tailBarWidth,
    GHOST_LAYOUT.tailBarHeight,
    GHOST_LAYOUT.tailBarDepth,
  );
  for (const side of [-1, 1] as const) {
    const tailBar = new THREE.Mesh(tailBarGeo, tailMat);
    tailBar.name = side < 0 ? 'SprintGhostTailBarL' : 'SprintGhostTailBarR';
    tailBar.position.set(side * GHOST_LAYOUT.tailBarOffsetX, tailY, tailZ);
    group.add(tailBar);
  }

  const tailBridgeGeo = new THREE.BoxGeometry(
    GHOST_LAYOUT.tailBridgeWidth,
    GHOST_LAYOUT.tailBridgeHeight,
    GHOST_LAYOUT.tailBarDepth,
  );
  const tailBridge = new THREE.Mesh(tailBridgeGeo, tailMat);
  tailBridge.name = 'SprintGhostTailBridge';
  tailBridge.position.set(0, tailY, tailZ);
  group.add(tailBridge);

  const tailHaloGeo = new THREE.PlaneGeometry(GHOST_LAYOUT.tailHaloWidth, GHOST_LAYOUT.tailHaloHeight);
  const tailHalo = new THREE.Mesh(tailHaloGeo, tailHaloMat);
  tailHalo.name = 'SprintGhostTailHalo';
  tailHalo.position.set(0, tailY, -halfL + GHOST_LAYOUT.tailHaloOffsetZ);
  group.add(tailHalo);

  const headY = GHOST_LAYOUT.clearanceY + SPRINT_GHOST_FX.bodyHeight * GHOST_LAYOUT.headBarYRatio;
  const headZ = halfL + GHOST_LAYOUT.headBarOffsetZ;
  const headBarGeo = new THREE.BoxGeometry(
    GHOST_LAYOUT.headBarWidth,
    GHOST_LAYOUT.headBarHeight,
    GHOST_LAYOUT.headBarDepth,
  );
  for (const side of [-1, 1] as const) {
    const headBar = new THREE.Mesh(headBarGeo, tailMat);
    headBar.name = side < 0 ? 'SprintGhostHeadBarL' : 'SprintGhostHeadBarR';
    headBar.position.set(side * GHOST_LAYOUT.headBarOffsetX, headY, headZ);
    group.add(headBar);
  }

  const groundFrame = new THREE.Mesh(createGroundFrameGeometry(), groundMat);
  groundFrame.name = 'SprintGhostGroundOutline';
  groundFrame.position.y = GHOST_LAYOUT.groundOutlineY;
  group.add(groundFrame);

  group.traverse((obj) => {
    obj.layers.set(UNREFLECTED_LAYER);
  });

  return {
    group,
    sync(pose, elapsed) {
      if (
        !pose ||
        !Number.isFinite(pose.x) ||
        !Number.isFinite(pose.y) ||
        !Number.isFinite(pose.z) ||
        !Number.isFinite(pose.yaw)
      ) {
        group.visible = false;
        return;
      }

      group.visible = true;
      group.position.set(pose.x, pose.y + SPRINT_GHOST_FX.liftY, pose.z);
      group.rotation.set(0, pose.yaw, 0);

      const t = Number.isFinite(elapsed) ? elapsed : 0;
      const pulse = Math.sin(t * SPRINT_GHOST_FX.pulseSpeed);
      bodyMat.opacity = SPRINT_GHOST_FX.baseOpacity + pulse * SPRINT_GHOST_FX.pulseAmp;
      cabinMat.opacity = GHOST_LAYOUT.cabinOpacity + pulse * SPRINT_GHOST_FX.pulseAmp * GHOST_LAYOUT.cabinPulseScale;
      wheelMat.opacity = GHOST_LAYOUT.wheelOpacity + pulse * SPRINT_GHOST_FX.pulseAmp * GHOST_LAYOUT.wheelPulseScale;
      edgeMat.opacity = GHOST_LAYOUT.edgeBaseOpacity + pulse * GHOST_LAYOUT.edgePulseAmp;
      tailMat.opacity = GHOST_LAYOUT.tailBaseOpacity + pulse * GHOST_LAYOUT.tailPulseAmp;
      tailHaloMat.opacity = GHOST_LAYOUT.tailHaloOpacity + pulse * GHOST_LAYOUT.tailHaloPulseAmp;
      groundMat.opacity = GHOST_LAYOUT.groundBaseOpacity + pulse * GHOST_LAYOUT.groundPulseAmp;
    },
  };
}
