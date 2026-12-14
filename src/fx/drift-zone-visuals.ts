import * as THREE from 'three';
import { freezeStaticTransforms } from '../three-kit/freeze-static.ts';
import type { World } from '../../sim/world/world.ts';
import type { LooseProp } from '../../sim/world/loose-props.ts';
import { SIDEWALK } from '../../sim/world/street-dimensions.ts';
import { loosePoseMatrix } from '../world/open-world/loose-prop-pose.ts';
import type { DriftGateNode, DriftZoneNode } from '../../sim/drift-zones.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const DRIFT_ZONE_FX = {
  poleSegments: 18,
  enamel: 0x29343e, stainless: 0xa4a69f, gasket: 0x15191b, worn: 0x685f50, trim: 0x596368,
  paneRadius: 0.118, paneStart: 1.89, paneHeight: 0.30, paneStep: 0.34, panes: 4,
  plateLift: 0.04, chamfer: 0.008, postRadius: 0.112,
  beaconRadiusTop: 0.16,
  beaconRadiusBottom: 0.42,
  beaconHeight: 28,
  idleColor: 0xff5cb8,
  activeExitColor: 0x34d399,
  cooldownColor: 0x475569,
  pulseSpeed: 3.8,
  pulseMin: 0.65,
  pulseSwing: 0.35,
  beaconOpacity: 0.18,
  cooldownOpacity: 0.35,
} as const;

export interface DriftZoneVisuals {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  update(activeIndex: number | null, exitSide: 'A' | 'B', cooldowns: readonly number[], seconds: number): void;
}

interface GatePairMeshes {
  readonly stripMat: THREE.MeshBasicMaterial;
  readonly beacon: THREE.Mesh;
}

function markerShell() {
  const { poleSegments, enamel, stainless, gasket, worn, trim, postRadius, paneStart, paneStep, paneHeight, panes, chamfer, plateLift } = DRIFT_ZONE_FX;
  const [foot, height] = SIDEWALK.timingPost;
  const profile: THREE.Vector2[] = [];
  const colours: THREE.Color[] = [];
  const ring = (radius: number, y: number, finish: number) => {
    profile.push(new THREE.Vector2(radius, y));
    colours.push(new THREE.Color(finish));
  };
  ring(0, 0, worn);
  ring(foot, 0, worn);
  ring(foot, plateLift - chamfer, trim);
  ring(foot - chamfer, plateLift, stainless);
  ring(0.135, plateLift, gasket);
  ring(0.135, 0.215, trim);
  ring(0.131, 0.234, stainless);
  ring(postRadius, 0.245, worn);
  ring(postRadius, 0.26, enamel);
  ring(postRadius, paneStart - 0.08, enamel);
  ring(0.124, paneStart - 0.076, stainless);
  ring(0.124, paneStart - 0.036, trim);
  for (let i = 0; i < panes; i++) {
    const y = paneStart + i * paneStep;
    ring(0.125, y - chamfer, trim);
    ring(0.125, y, gasket);
    ring(postRadius, y, gasket);
    ring(postRadius, y + paneHeight, gasket);
    ring(0.125, y + paneHeight, gasket);
    ring(0.125, y + paneHeight + chamfer, stainless);
  }
  ring(0.125, height - 0.068, enamel);
  ring(0.13, height - 0.061, gasket);
  ring(0.13, height - 0.04, trim);
  ring(postRadius, height - 0.02, stainless);
  ring(0, height, trim);
  const shell = new THREE.LatheGeometry(profile, poleSegments);
  const rgb = new THREE.BufferAttribute(new Float32Array(shell.getAttribute('position').count * 3), 3);
  for (let i = 0; i < rgb.count; i++) {
    const c = colours[i % colours.length];
    if (c) rgb.setXYZ(i, c.r, c.g, c.b);
  }
  return shell.setAttribute('color', rgb);
}

export function createDriftZoneVisuals(zones: readonly DriftZoneNode[], world: World): DriftZoneVisuals {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const posts = new Map<LooseProp, THREE.Group>();
  const poleGeo = markerShell();
  const { paneRadius, paneHeight, paneStart, paneStep, panes, poleSegments } = DRIFT_ZONE_FX;
  const stripGeo = new THREE.CylinderGeometry(paneRadius, paneRadius, paneHeight, poleSegments, 1, true);
  const beaconGeo = new THREE.CylinderGeometry(
    DRIFT_ZONE_FX.beaconRadiusTop,
    DRIFT_ZONE_FX.beaconRadiusBottom,
    DRIFT_ZONE_FX.beaconHeight,
    DRIFT_ZONE_FX.poleSegments,
    1,
    true,
  );
  beaconGeo.translate(0, DRIFT_ZONE_FX.beaconHeight * 0.5, 0);
  const poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.5 });

  const buildGate = ({ x, y, z }: DriftGateNode, pair: readonly LooseProp[]): GatePairMeshes => {
    const stripMat = new THREE.MeshBasicMaterial({
      color: DRIFT_ZONE_FX.idleColor,
      transparent: true,
      opacity: 0.9,
    });
    const beaconMat = new THREE.MeshBasicMaterial({
      color: DRIFT_ZONE_FX.activeExitColor,
      transparent: true,
      opacity: DRIFT_ZONE_FX.beaconOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });

    for (const prop of pair) {
      const unit = new THREE.Group();
      unit.name = 'Drift timing post';
      unit.matrixAutoUpdate = false;
      loosePoseMatrix(prop, world.looseMotions.get(prop), unit.matrix);
      posts.set(prop, unit);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.receiveShadow = true;
      const strip = new THREE.InstancedMesh(stripGeo, stripMat, panes);
      for (let i = 0; i < panes; i++) {
        strip.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, paneStart + paneHeight / 2 + paneStep * i, 0));
      }
      unit.add(pole, strip);
      unit.traverse((child) => child.layers.set(UNREFLECTED_LAYER));
      overlays.push(strip);
      group.add(unit);
    }

    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(x, y, z);
    beacon.layers.set(UNREFLECTED_LAYER);
    beacon.visible = false;
    overlays.push(beacon);
    group.add(beacon);

    return { stripMat, beacon };
  };

  const pairs = zones.map((zone) => {
    const owners = world.scenery.sidewalk.timing.find(pair => pair.id === zone.id);
    if (!owners) throw new Error('Missing timing posts for ' + zone.id);
    return { a: buildGate(zone.gateA, owners.a), b: buildGate(zone.gateB, owners.b) };
  });

  freezeStaticTransforms(group);

  return {
    group,
    overlays,
    update(activeIndex, exitSide, cooldowns, seconds) {
      for (const [prop, unit] of posts) {
        const motion = world.looseMotions.get(prop);
        if (!motion) continue;
        loosePoseMatrix(prop, motion, unit.matrix);
        unit.updateMatrixWorld(true);
      }
      const pulse = DRIFT_ZONE_FX.pulseMin + DRIFT_ZONE_FX.pulseSwing * (0.5 + 0.5 * Math.sin(seconds * DRIFT_ZONE_FX.pulseSpeed));
      for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i];
        if (!pair) continue;
        const isActive = activeIndex === i;
        const onCooldown = (cooldowns[i] ?? 0) > 0;
        const updateSide = (gate: GatePairMeshes, isExit: boolean): void => {
          gate.beacon.visible = isActive && isExit;
          if (isActive && isExit) {
            gate.stripMat.color.setHex(DRIFT_ZONE_FX.activeExitColor);
            gate.stripMat.opacity = 1;
          } else if (onCooldown || (activeIndex !== null && !isActive)) {
            gate.stripMat.color.setHex(DRIFT_ZONE_FX.cooldownColor);
            gate.stripMat.opacity = DRIFT_ZONE_FX.cooldownOpacity;
          } else {
            gate.stripMat.color.setHex(DRIFT_ZONE_FX.idleColor);
            gate.stripMat.opacity = pulse;
          }
        };
        updateSide(pair.a, exitSide === 'A');
        updateSide(pair.b, exitSide === 'B');
      }
    },
  };
}
