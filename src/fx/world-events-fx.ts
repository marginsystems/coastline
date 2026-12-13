import * as THREE from 'three';
import { clamp } from '../../sim/math.ts';
import type { WorldEventMarker } from '../../sim/world-events.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const WORLD_EVENTS_FX = {
  amberColor: 0xfbbf24,
  emeraldColor: 0x34d399,
  crimsonColor: 0xff4a3d,
  cyanColor: 0x38bdf8,
  cyanCoreColor: 0xbaf2ff,
  whiteColor: 0xf8fafc,
  hullColor: 0x1b2029,
  armorPlateColor: 0x2d3645,
  glassColor: 0x1e3a52,
  wheelColor: 0x12151c,
  hubColor: 0x64748b,
  vaultBodyColor: 0x242c3a,
  vaultTrimColor: 0xf59e0b,
  beaconHeight: 74,
  beaconTopRadius: 0.45,
  beaconBottomRadius: 1.45,
  beaconCoreHeight: 54,
  beaconCoreTopRadius: 0.16,
  beaconCoreBottomRadius: 0.42,
  beaconSegments: 20,
  ringSegments: 48,
  ringInnerRatio: 0.91,
  ringOuterRatio: 1.0,
  pulseRingInnerRatio: 0.85,
  pulseRingOuterRatio: 0.93,
  ringLift: 0.15,
  discLift: 0.09,
  zoneBeaconOpacity: 0.22,
  zoneCoreOpacity: 0.36,
  zoneAnnounceOpacityScale: 0.65,
  zoneRingOpacity: 0.78,
  zoneDiscOpacity: 0.16,
  zonePulseSpeed: 2.6,
  zoneContestedPulseSpeed: 8.5,
  capturingHoldSeconds: 0.35,
  vaultWidth: 2.1,
  vaultHeight: 1.55,
  vaultDepth: 1.5,
  vaultBandHeight: 0.18,
  convoyLength: 6.8,
  convoyWidth: 2.5,
  convoyHullHeight: 1.65,
  convoyWheelRadius: 0.56,
  convoyWheelWidth: 0.38,
  convoyWheelOffsetX: 1.24,
  convoyWheelZ: [-2.25, 0.15, 2.2] as readonly number[],
  convoyGroundLift: 0.48,
  convoyBeaconHeight: 58,
  convoyBeaconTopRadius: 0.22,
  convoyBeaconBottomRadius: 0.62,
  convoyGroundRingInner: 3.9,
  convoyGroundRingOuter: 4.5,
  convoyOverheadY: 4.9,
  convoyOverheadRingInner: 1.35,
  convoyOverheadRingOuter: 1.72,
  convoyHpBarWidth: 3.1,
  convoyHpBarHeight: 0.28,
  convoyHpBarDepth: 0.08,
  convoyHpBarY: 5.55,
  convoyChevronSize: 0.52,
  convoyChevronY: 6.25,
  convoyStrobeSpeed: 9.5,
  convoyEmissiveOn: 3.2,
  convoyEmissiveOff: 0.25,
  convoyWheelSpinRate: 17 / 0.56,
  empHaloInner: 4.2,
  empHaloOuter: 5.1,
  empArcRadius: 3.6,
  empArcHeight: 2.6,
  empPulseSpeed: 10.5,
} as const;

export interface WorldEventsFx {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  update(marker: WorldEventMarker | null, groundAt: (x: number, z: number) => number, elapsed: number, dt: number): void;
  dispose(): void;
}

function setLayerRecursive(object: THREE.Object3D, layer: number): void {
  object.traverse((child) => {
    child.layers.set(layer);
  });
}

export function createWorldEventsFx(scene: THREE.Scene): WorldEventsFx {
  const group = new THREE.Group();
  group.name = 'WorldEventsFx';
  const overlays: THREE.Object3D[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    geometries.push(geo);
    return geo;
  };
  const trackMat = <T extends THREE.Material>(mat: T): T => {
    materials.push(mat);
    return mat;
  };
  const makeAdditiveMat = (color: number, opacity: number): THREE.MeshBasicMaterial =>
    trackMat(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const makeStdMat = (color: number, roughness: number, metalness: number, emissive = 0, emissiveIntensity = 0): THREE.MeshStandardMaterial =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...(emissiveIntensity > 0 ? { emissive, emissiveIntensity } : {}) }));
  const makeFlatRing = (inner: number, outer: number, segments: number): THREE.RingGeometry =>
    trackGeo(new THREE.RingGeometry(inner, outer, segments).rotateX(-Math.PI * 0.5));
  const makeColumn = (topR: number, botR: number, h: number, segs: number): THREE.CylinderGeometry => {
    const geo = trackGeo(new THREE.CylinderGeometry(topR, botR, h, segs, 1, true));
    geo.translate(0, h * 0.5, 0);
    return geo;
  };
  const placeMesh = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    if (name) mesh.name = name;
    mesh.position.set(x, y, z);
    return mesh;
  };

  const zoneGroup = new THREE.Group();
  zoneGroup.name = 'WorldEventZoneRig';
  const fx = WORLD_EVENTS_FX;

  const zoneBeaconMat = makeAdditiveMat(fx.amberColor, fx.zoneBeaconOpacity);
  const zoneCoreMat = makeAdditiveMat(fx.amberColor, fx.zoneCoreOpacity);
  const zoneRingMat = makeAdditiveMat(fx.amberColor, fx.zoneRingOpacity);
  const zonePulseMat = makeAdditiveMat(fx.amberColor, fx.zoneRingOpacity * 0.65);
  const zoneDiscMat = makeAdditiveMat(fx.amberColor, fx.zoneDiscOpacity);

  const zoneBeacon = placeMesh('WorldEventZoneBeacon', makeColumn(fx.beaconTopRadius, fx.beaconBottomRadius, fx.beaconHeight, fx.beaconSegments), zoneBeaconMat);
  const zoneCore = placeMesh('WorldEventZoneBeaconCore', makeColumn(fx.beaconCoreTopRadius, fx.beaconCoreBottomRadius, fx.beaconCoreHeight, fx.beaconSegments), zoneCoreMat);
  const zoneRing = placeMesh('WorldEventZoneRing', makeFlatRing(fx.ringInnerRatio, fx.ringOuterRatio, fx.ringSegments), zoneRingMat, 0, fx.ringLift, 0);
  const zonePulseRing = placeMesh('WorldEventZonePulseRing', makeFlatRing(fx.pulseRingInnerRatio, fx.pulseRingOuterRatio, fx.ringSegments), zonePulseMat, 0, fx.ringLift + 0.02, 0);
  const zoneProgressDisc = placeMesh('WorldEventZoneProgressDisc', trackGeo(new THREE.CircleGeometry(1, fx.ringSegments).rotateX(-Math.PI * 0.5)), zoneDiscMat, 0, fx.discLift, 0);

  const vaultGroup = new THREE.Group();
  vaultGroup.name = 'WorldEventVaultCore';
  const vaultBodyMat = makeStdMat(fx.vaultBodyColor, 0.42, 0.72);
  const vaultTrimMat = makeStdMat(fx.vaultTrimColor, 0.3, 0.65, fx.vaultTrimColor, 0.6);
  const vaultLockMat = makeStdMat(fx.amberColor, 0.25, 0.2, fx.amberColor, 2.0);
  vaultGroup.add(
    placeMesh('', trackGeo(new THREE.BoxGeometry(fx.vaultWidth, fx.vaultHeight, fx.vaultDepth)), vaultBodyMat, 0, fx.vaultHeight * 0.5, 0),
    placeMesh('', trackGeo(new THREE.BoxGeometry(fx.vaultWidth + 0.08, fx.vaultBandHeight, fx.vaultDepth + 0.08)), vaultTrimMat, 0, fx.vaultHeight * 0.62, 0),
    placeMesh('', trackGeo(new THREE.BoxGeometry(0.62, 0.14, 0.62)), vaultLockMat, 0, fx.vaultHeight + 0.07, 0),
  );
  vaultGroup.visible = false;

  zoneGroup.add(zoneBeacon, zoneCore, zoneRing, zonePulseRing, zoneProgressDisc, vaultGroup);
  zoneGroup.visible = false;
  group.add(zoneGroup);
  overlays.push(zoneBeacon, zoneCore, zoneRing, zonePulseRing, zoneProgressDisc);

  const convoyGroup = new THREE.Group();
  convoyGroup.name = 'WorldEventConvoyRig';
  const lift = fx.convoyGroundLift;

  const hullMat = makeStdMat(fx.hullColor, 0.62, 0.48);
  const plateMat = makeStdMat(fx.armorPlateColor, 0.48, 0.64);
  const glassMat = makeStdMat(fx.glassColor, 0.18, 0.78);
  const wheelMat = makeStdMat(fx.wheelColor, 0.85, 0.15);
  const hubMat = makeStdMat(fx.hubColor, 0.35, 0.8);
  const stripeMat = makeStdMat(fx.vaultTrimColor, 0.35, 0.45, fx.vaultTrimColor, 0.35);
  const headlightMat = makeStdMat(fx.whiteColor, 0.2, 0.2, fx.whiteColor, 2.2);
  const taillightMat = makeStdMat(fx.crimsonColor, 0.25, 0.2, fx.crimsonColor, 2.0);
  const hazardLeftMat = makeStdMat(fx.amberColor, 0.25, 0.2, fx.amberColor, fx.convoyEmissiveOn);
  const hazardRightMat = makeStdMat(fx.crimsonColor, 0.25, 0.2, fx.crimsonColor, fx.convoyEmissiveOff);

  const convoyChassis = new THREE.Group();
  convoyChassis.name = 'WorldEventConvoyHull';
  const visor = placeMesh('', trackGeo(new THREE.BoxGeometry(2.14, 0.54, 0.18)), glassMat, 0, lift + 1.48, 2.05);
  visor.rotation.x = -0.22;
  const sideSkirtGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.55, 6.1));
  const lampGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.18, 0.1));
  const hazardLensGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.22, 0.26));

  convoyChassis.add(
    placeMesh('', trackGeo(new THREE.BoxGeometry(fx.convoyWidth, fx.convoyHullHeight, fx.convoyLength)), hullMat, 0, lift + fx.convoyHullHeight * 0.5, 0),
    placeMesh('', trackGeo(new THREE.BoxGeometry(2.26, 1.05, 1.85)), plateMat, 0, lift + 0.92, 2.75),
    visor,
    placeMesh('', trackGeo(new THREE.BoxGeometry(2.62, 1.42, 4.35)), plateMat, 0, lift + 1.56, -0.82),
    placeMesh('', trackGeo(new THREE.BoxGeometry(2.68, 0.2, 4.15)), stripeMat, 0, lift + 1.38, -0.82),
    placeMesh('', trackGeo(new THREE.BoxGeometry(2.66, 0.52, 0.42)), plateMat, 0, lift + 0.34, 3.68),
    placeMesh('', sideSkirtGeo, plateMat, 1.26, lift + 0.34, 0),
    placeMesh('', sideSkirtGeo, plateMat, -1.26, lift + 0.34, 0),
    placeMesh('', trackGeo(new THREE.BoxGeometry(1.56, 0.12, 0.32)), hullMat, 0, lift + 2.34, 0.85),
    placeMesh('', hazardLensGeo, hazardLeftMat, -0.42, lift + 2.48, 0.85),
    placeMesh('', hazardLensGeo, hazardRightMat, 0.42, lift + 2.48, 0.85),
  );
  for (const side of [-1, 1]) {
    convoyChassis.add(
      placeMesh('', lampGeo, headlightMat, side * 0.86, lift + 0.92, 3.68),
      placeMesh('', lampGeo, taillightMat, side * 0.92, lift + 0.96, -3.42),
    );
  }

  const wheelGeo = trackGeo(new THREE.CylinderGeometry(fx.convoyWheelRadius, fx.convoyWheelRadius, fx.convoyWheelWidth, 14).rotateZ(Math.PI * 0.5));
  const hubGeo = trackGeo(new THREE.CylinderGeometry(fx.convoyWheelRadius * 0.48, fx.convoyWheelRadius * 0.48, fx.convoyWheelWidth + 0.04, 8).rotateZ(Math.PI * 0.5));
  const wheels: THREE.Group[] = [];
  for (const wz of fx.convoyWheelZ) {
    for (const side of [-1, 1]) {
      const wheelUnit = new THREE.Group();
      wheelUnit.position.set(side * fx.convoyWheelOffsetX, fx.convoyWheelRadius, wz);
      wheelUnit.add(new THREE.Mesh(wheelGeo, wheelMat), new THREE.Mesh(hubGeo, hubMat));
      convoyChassis.add(wheelUnit);
      wheels.push(wheelUnit);
    }
  }

  const convoySkyBeaconMat = makeAdditiveMat(fx.amberColor, 0.16);
  const convoySkyBeacon = placeMesh('WorldEventConvoyBeacon', makeColumn(fx.convoyBeaconTopRadius, fx.convoyBeaconBottomRadius, fx.convoyBeaconHeight, fx.beaconSegments), convoySkyBeaconMat);
  const convoyGroundRingMat = makeAdditiveMat(fx.amberColor, 0.72);
  const convoyGroundRing = placeMesh('WorldEventConvoyGroundRing', makeFlatRing(fx.convoyGroundRingInner, fx.convoyGroundRingOuter, fx.ringSegments), convoyGroundRingMat, 0, fx.ringLift, 0);
  const overheadRingMat = makeAdditiveMat(fx.amberColor, 0.88);
  const overheadRing = placeMesh('WorldEventConvoyOverheadRing', makeFlatRing(fx.convoyOverheadRingInner, fx.convoyOverheadRingOuter, 24), overheadRingMat, 0, fx.convoyOverheadY, 0);

  const hpTrackMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x0b101b, transparent: true, opacity: 0.78, depthWrite: false }));
  const hpTrack = placeMesh('', trackGeo(new THREE.BoxGeometry(fx.convoyHpBarWidth, fx.convoyHpBarHeight, fx.convoyHpBarDepth)), hpTrackMat, 0, fx.convoyHpBarY, 0);
  const hpFillMat = trackMat(new THREE.MeshBasicMaterial({ color: fx.emeraldColor, transparent: true, opacity: 0.94, depthWrite: false }));
  const hpFill = placeMesh('WorldEventConvoyHpFill', trackGeo(new THREE.BoxGeometry(fx.convoyHpBarWidth - 0.12, fx.convoyHpBarHeight - 0.08, fx.convoyHpBarDepth + 0.02)), hpFillMat, 0, fx.convoyHpBarY, 0);

  const chevronMat = makeAdditiveMat(fx.amberColor, 0.9);
  const chevron = placeMesh('WorldEventConvoyChevron', trackGeo(new THREE.OctahedronGeometry(fx.convoyChevronSize, 0)), chevronMat, 0, fx.convoyChevronY, 0);

  const empHaloGroup = new THREE.Group();
  empHaloGroup.name = 'WorldEventConvoyEmpHalo';
  const empHaloRingMat = makeAdditiveMat(fx.cyanColor, 0.85);
  const empHaloRing = placeMesh('', makeFlatRing(fx.empHaloInner, fx.empHaloOuter, fx.ringSegments), empHaloRingMat, 0, fx.ringLift + 0.08, 0);
  const empCageMat = makeAdditiveMat(fx.cyanCoreColor, 0.28);
  const empCage = placeMesh('', makeColumn(fx.empArcRadius, fx.empArcRadius * 1.08, fx.empArcHeight, 16), empCageMat, 0, 0.4, 0);
  empHaloGroup.add(empHaloRing, empCage);
  empHaloGroup.visible = false;

  convoyGroup.add(convoyChassis, convoySkyBeacon, convoyGroundRing, overheadRing, hpTrack, hpFill, chevron, empHaloGroup);
  convoyGroup.visible = false;
  group.add(convoyGroup);
  overlays.push(convoySkyBeacon, convoyGroundRing, overheadRing, hpTrack, hpFill, chevron, empHaloRing, empCage);

  setLayerRecursive(group, UNREFLECTED_LAYER);
  scene.add(group);

  let prevMarkerKind: WorldEventMarker['kind'] | null = null;
  let prevProgress = 0;
  let capturingLatch = 0;
  let wheelAngle = 0;
  let disposed = false;

  return {
    group,
    overlays,
    update(marker, groundAt, elapsed, dt) {
      if (disposed) return;
      const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

      if (!marker || marker.phase === 'cooldown' || marker.phase === 'resolved') {
        zoneGroup.visible = false;
        convoyGroup.visible = false;
        prevMarkerKind = null;
        prevProgress = 0;
        capturingLatch = 0;
        return;
      }

      const groundY = groundAt(marker.x, marker.z);

      if (marker.kind === 'armored-convoy') {
        zoneGroup.visible = false;
        convoyGroup.visible = true;
        convoyGroup.position.set(marker.x, groundY, marker.z);
        convoyGroup.rotation.set(0, marker.convoyYaw, 0);

        const stalled = marker.convoyStalled;
        if (marker.phase === 'active') {
          wheelAngle += safeDt * fx.convoyWheelSpinRate * (stalled ? 0.15 : 1.0);
        }
        for (const wheel of wheels) wheel.rotation.x = wheelAngle;

        if (stalled) {
          const empFlicker = 0.5 + 0.5 * Math.sin(elapsed * fx.empPulseSpeed);
          hazardLeftMat.color.setHex(fx.cyanColor);
          hazardLeftMat.emissive.setHex(fx.cyanColor);
          hazardRightMat.color.setHex(fx.cyanCoreColor);
          hazardRightMat.emissive.setHex(fx.cyanCoreColor);
          hazardLeftMat.emissiveIntensity = 1.2 + empFlicker * 2.4;
          hazardRightMat.emissiveIntensity = 3.6 - empFlicker * 2.4;
        } else {
          const leftOn = Math.sin(elapsed * fx.convoyStrobeSpeed) >= 0;
          hazardLeftMat.color.setHex(fx.amberColor);
          hazardLeftMat.emissive.setHex(fx.amberColor);
          hazardRightMat.color.setHex(fx.crimsonColor);
          hazardRightMat.emissive.setHex(fx.crimsonColor);
          hazardLeftMat.emissiveIntensity = leftOn ? fx.convoyEmissiveOn : fx.convoyEmissiveOff;
          hazardRightMat.emissiveIntensity = leftOn ? fx.convoyEmissiveOff : fx.convoyEmissiveOn;
        }

        const hpRatio = clamp(marker.convoyHpRatio, 0, 1);
        const accentHex = stalled ? fx.cyanColor : hpRatio < 0.35 ? fx.crimsonColor : fx.amberColor;
        const hpHex = stalled ? fx.cyanColor : hpRatio > 0.55 ? fx.emeraldColor : hpRatio > 0.25 ? fx.amberColor : fx.crimsonColor;

        convoySkyBeaconMat.color.setHex(accentHex);
        convoySkyBeaconMat.opacity = marker.phase === 'announce' ? 0.11 : 0.16 + 0.05 * (0.5 + 0.5 * Math.sin(elapsed * 3.4));
        convoyGroundRingMat.color.setHex(accentHex);
        const ringPulse = 1 + 0.06 * Math.sin(elapsed * 4.5);
        convoyGroundRing.scale.set(ringPulse, 1, ringPulse);

        overheadRingMat.color.setHex(accentHex);
        overheadRing.rotation.y = elapsed * 1.4;
        chevronMat.color.setHex(accentHex);
        chevron.position.y = fx.convoyChevronY + 0.22 * Math.sin(elapsed * 4.2);
        chevron.rotation.y = elapsed * 2.1;

        hpFillMat.color.setHex(hpHex);
        const barWidth = fx.convoyHpBarWidth - 0.12;
        const clampedRatio = Math.max(0.001, hpRatio);
        hpFill.scale.set(clampedRatio, 1, 1);
        hpFill.position.x = -barWidth * (1 - clampedRatio) * 0.5;
        hpFill.visible = hpRatio > 0;

        empHaloGroup.visible = stalled;
        if (stalled) {
          const empWave = 0.5 + 0.5 * Math.sin(elapsed * fx.empPulseSpeed);
          const haloScale = 0.94 + 0.16 * empWave;
          empHaloRing.scale.set(haloScale, 1, haloScale);
          empHaloRingMat.opacity = 0.55 + 0.38 * empWave;
          empCage.rotation.y = -elapsed * 3.8;
          empCageMat.opacity = 0.18 + 0.22 * empWave;
        }

        prevMarkerKind = marker.kind;
        prevProgress = marker.progress;
        capturingLatch = 0;
        return;
      }

      convoyGroup.visible = false;
      zoneGroup.visible = true;
      zoneGroup.position.set(marker.x, groundY, marker.z);

      if (prevMarkerKind !== marker.kind) {
        prevMarkerKind = marker.kind;
        prevProgress = marker.progress;
        capturingLatch = marker.phase === 'active' && marker.progress > 0 && !marker.contested ? fx.capturingHoldSeconds : 0;
      } else if (marker.phase === 'active' && !marker.contested) {
        if (marker.progress > prevProgress + 1e-5) capturingLatch = fx.capturingHoldSeconds;
        else if (marker.progress < prevProgress - 1e-5) capturingLatch = 0;
        else capturingLatch = Math.max(0, capturingLatch - safeDt);
        prevProgress = marker.progress;
      } else {
        capturingLatch = 0;
        prevProgress = marker.progress;
      }

      const isAnnounce = marker.phase === 'announce';
      const isContested = !isAnnounce && marker.contested;
      const isCapturing = !isAnnounce && !isContested && capturingLatch > 0;
      const zoneColor = isContested ? fx.crimsonColor : isCapturing ? fx.emeraldColor : fx.amberColor;

      const radius = Math.max(2, marker.radius);
      const wave = 0.5 + 0.5 * Math.sin(elapsed * (isContested ? fx.zoneContestedPulseSpeed : fx.zonePulseSpeed));
      const alphaScale = isAnnounce ? fx.zoneAnnounceOpacityScale : 1.0;

      zoneBeaconMat.color.setHex(zoneColor);
      zoneBeaconMat.opacity = (fx.zoneBeaconOpacity + 0.08 * wave) * alphaScale;
      zoneCoreMat.color.setHex(zoneColor);
      zoneCoreMat.opacity = (fx.zoneCoreOpacity + 0.12 * wave) * alphaScale;

      zoneRingMat.color.setHex(zoneColor);
      zoneRingMat.opacity = (fx.zoneRingOpacity - 0.14 * (1 - wave)) * alphaScale;
      zoneRing.scale.set(radius, 1, radius);

      const expandCycle = ((elapsed * (isContested ? 1.4 : 0.65)) % 1 + 1) % 1;
      const expandRadius = radius * (0.25 + 0.75 * expandCycle);
      zonePulseMat.color.setHex(zoneColor);
      zonePulseMat.opacity = (1 - expandCycle) * fx.zoneRingOpacity * 0.7 * alphaScale;
      zonePulseRing.scale.set(expandRadius, 1, expandRadius);

      const progressScale = radius * (0.08 + 0.92 * clamp(marker.progress, 0, 1));
      zoneDiscMat.color.setHex(zoneColor);
      zoneDiscMat.opacity = isAnnounce ? fx.zoneDiscOpacity * 0.4 : fx.zoneDiscOpacity + 0.12 * clamp(marker.progress, 0, 1);
      zoneProgressDisc.scale.set(progressScale, 1, progressScale);

      const isVault = marker.kind === 'street-heist';
      vaultGroup.visible = isVault;
      if (isVault) {
        vaultLockMat.color.setHex(zoneColor);
        vaultLockMat.emissive.setHex(zoneColor);
        vaultLockMat.emissiveIntensity = 1.4 + wave * 1.8;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      geometries.length = 0;
      materials.length = 0;
    },
  };
}
