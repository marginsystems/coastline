import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHASSIS, type Chassis, type Panel } from '../../sim/chassis.ts';
import { DT } from '../../sim/clock.ts';
import { clamp } from '../../sim/math.ts';

export type Section = Panel | 'hood' | 'windshield' | 'fixed';
const TRIM = {
  end: 0.824, edge: 0.745, sill: 0.31, upper: 0.63, sideTop: 0.88,
  hoodMinZ: 0.62, hoodMinY: 0.56, hoodMaxX: 0.76, hoodHingeY: 0.86, hoodHingeZ: 0.58,
  hoodCrushStart: 0.14, hoodMaxPitch: 0.92, hoodLift: 0.08,
  height: 0.39, sag: 0.23, tilt: 0.14, trail: 0.08, flare: 0.26, crease: 0.1,
  rail: 0x282830, low: 0.235, width: 0.58, railLength: 3.78, crossbar: 1.75,
} as const;

export function frameGeometry() {
  const rails: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    rails.push(new THREE.BoxGeometry(0.106, 0.121, TRIM.railLength).translate(s * TRIM.width, TRIM.low, 0));
    rails.push(new THREE.BoxGeometry(TRIM.crossbar, 0.132, 0.128).translate(0, 0.346, s * 1.91));
    rails.push(new THREE.BoxGeometry(1.48, 0.096, 0.178).translate(0, TRIM.low, s * 1.23));
    rails.push(new THREE.BoxGeometry(0.092, 0.138, 2.08).translate(s * 0.786, 0.335, 0));
    rails.push(new THREE.BoxGeometry(1.29, 0.175, 0.065).translate(0, 0.509, s * 1.738));
  }
  const geometry = mergeGeometries(rails);
  for (const rail of rails) rail.dispose();
  return geometry;
}

export function splitBody(geometry: THREE.BufferGeometry, glass: boolean, length: number) {
  const index = geometry.index, pos = geometry.getAttribute('position');
  const groups = new Map<Section, number[]>();
  for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
    const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    let tag: Section = 'fixed';
    if (glass) {
      if (z > 0 && Math.abs(x) < 0.76) tag = 'windshield';
    } else if (Math.abs(z) > length * TRIM.end && y < TRIM.upper) tag = z > 0 ? 'nose' : 'tail';
    else if (z > TRIM.hoodMinZ && y >= TRIM.hoodMinY && Math.abs(x) < TRIM.hoodMaxX) tag = 'hood';
    else if (Math.abs(x) > TRIM.edge && y > TRIM.sill && y < TRIM.sideTop && z < -0.29 && z > -1.03) tag = x > 0 ? 'left' : 'right';
    const list = groups.get(tag) ?? [];
    list.push(a, b, c);
    groups.set(tag, list);
  }
  return Array.from(groups, ([tag, faces]) => {
    if (groups.size === 1) return { tag, geometry };
    const part = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geometry.attributes)) part.setAttribute(name, attr);
    part.setIndex(faces);
    return { tag, geometry: part };
  });
}

export function panelMotion() {
  const delta = new THREE.Matrix4(), local = new THREE.Matrix4(), atRest = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const centre = new THREE.Vector3(), shifted = new THREE.Vector3(), rotation = new THREE.Quaternion(), euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  return (body: THREE.Matrix4, tag: Section, frame: Chassis | undefined, alpha = 1) => {
    if (!frame || tag === 'fixed') return body;
    if (tag === 'windshield') return frame.glass ? hidden : body;
    if (tag === 'hood') {
      const looseHood = frame.debris.hood;
      if (looseHood) {
        if (looseHood.age >= CHASSIS.debrisLife) return hidden;
        const back = Math.min(looseHood.age, DT * (1 - clamp(alpha, 0, 1)));
        centre.set(0, TRIM.hoodHingeY, TRIM.hoodHingeZ + 0.62);
        shifted.set(
          looseHood.x - looseHood.vx * back,
          looseHood.y - (looseHood.vy ?? 0) * back,
          looseHood.z - looseHood.vz * back,
        );
        rotation.setFromEuler(euler.set(
          (looseHood.pitch ?? 0) - (looseHood.vPitch ?? 0) * back,
          looseHood.yaw - (looseHood.vYaw ?? 0) * back,
          (looseHood.roll ?? 0) - (looseHood.vRoll ?? 0) * back,
          'YXZ',
        ));
        scale.set(1, 1, 1);
        delta.compose(shifted, rotation, scale).multiply(atRest.makeTranslation(-centre.x, -centre.y, -centre.z));
        return delta;
      }
      if (frame.debris.nose) return hidden;
      const noseCrush = frame.crush.nose;
      if (noseCrush <= TRIM.hoodCrushStart) return body;
      const open = clamp((noseCrush - TRIM.hoodCrushStart) / (CHASSIS.release - TRIM.hoodCrushStart), 0, 1);
      centre.set(0, TRIM.hoodHingeY, TRIM.hoodHingeZ);
      shifted.set(0, TRIM.hoodHingeY + open * TRIM.hoodLift, TRIM.hoodHingeZ);
      rotation.setFromEuler(euler.set(-open * TRIM.hoodMaxPitch, 0, open * 0.06));
      scale.set(1, 1, 1 - open * 0.08);
      delta.compose(shifted, rotation, scale).multiply(atRest.makeTranslation(-centre.x, -centre.y, -centre.z));
      return local.multiplyMatrices(body, delta);
    }
    const damage = frame.crush[tag];
    if (!damage) return body;
    const side = tag === 'left' || tag === 'right', sign = tag === 'left' || tag === 'nose' ? 1 : -1;
    const d = clamp((damage - CHASSIS.drag) / (CHASSIS.release - CHASSIS.drag), 0, 1);
    const anchor = frame.kind === 'coupe' ? 2.05 : 2.22;
    centre.set(side ? sign * 0.86 : 0, side ? 0.58 : TRIM.height, side ? -0.66 : sign * anchor);
    const loose = frame.debris[tag];
    if (loose) {
      if (loose.age >= CHASSIS.debrisLife) return hidden;
      const back = Math.min(loose.age, DT * (1 - clamp(alpha, 0, 1)));
      shifted.set(
        loose.x - loose.vx * back,
        loose.y - (loose.vy ?? 0) * back,
        loose.z - loose.vz * back,
      );
      const has3d = loose.pitch !== undefined || loose.roll !== undefined || loose.vy !== undefined;
      rotation.setFromEuler(euler.set(
        has3d ? (loose.pitch ?? 0) - (loose.vPitch ?? 0) * back : 0,
        loose.yaw - (has3d ? (loose.vYaw ?? 0) : sign * CHASSIS.debrisTurn) * back,
        has3d ? (loose.roll ?? 0) - (loose.vRoll ?? 0) * back : (side ? Math.PI * 0.5 : 0),
        'YXZ',
      ));
      scale.set(1, 1, 1);
    } else {
      const sag = d * (side ? 0.36 : TRIM.sag);
      shifted.copy(centre);
      shifted.y -= sag;
      if (side) shifted.x += sign * (TRIM.flare * d - TRIM.crease * damage);
      else shifted.z += sign * (TRIM.flare * d - CHASSIS.buckleTravel * damage);
      shifted.z -= d * TRIM.trail;
      rotation.setFromEuler(euler.set(side ? -d * 0.38 : damage * sign * 0.22, d * sign * 0.17, sign * d * TRIM.tilt));
      scale.set(1 - (side ? damage * 0.16 : 0), 1, 1 - (side ? 0 : damage * 0.34));
    }
    delta.compose(shifted, rotation, scale).multiply(atRest.makeTranslation(-centre.x, -centre.y, -centre.z));
    return loose ? delta : local.multiplyMatrices(body, delta);
  };
}

export function isChassisArticulated(frame: Chassis | undefined): boolean {
  if (!frame) return false;
  if (frame.glass) return true;
  const { crush, debris } = frame;
  return crush.nose > 0 || crush.tail > 0 || crush.left > 0 || crush.right > 0
    || Boolean(debris.nose || debris.tail || debris.left || debris.right || debris.hood);
}

export function articulateBody(body: THREE.Object3D, includeFallbackFrame = true, bodyLength = 2.27) {
  const pieces: { tag: Section; mesh: THREE.Mesh }[] = [];
  const geometry = frameGeometry();
  const rail = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: TRIM.rail, roughness: 0.57, metalness: 0.62 }));
  rail.visible = includeFallbackFrame;
  const intactGroup = new THREE.Group();
  intactGroup.name = 'IntactBody';
  const splitGroup = new THREE.Group();
  splitGroup.name = 'SplitBody';
  splitGroup.visible = false;
  const originals = [...body.children];
  body.add(rail, intactGroup, splitGroup);
  for (const child of originals) {
    if (!(child instanceof THREE.Mesh) || child.geometry === geometry) continue;
    const matName = Array.isArray(child.material) ? child.material[0]?.name : child.material.name;
    const sections = splitBody(child.geometry, matName === 'Glass', bodyLength);
    const [only] = sections;
    if (sections.length === 1 && only) {
      if (only.tag !== 'fixed') { child.matrixAutoUpdate = false; pieces.push({ tag: only.tag, mesh: child }); }
      continue;
    }
    intactGroup.add(child);
    for (const { tag, geometry: part } of sections) {
      const mesh = child.clone(false);
      mesh.geometry = part;
      splitGroup.add(mesh);
      if (tag !== 'fixed') { mesh.matrixAutoUpdate = false; pieces.push({ tag, mesh }); }
    }
  }
  const motion = panelMotion(), inverse = new THREE.Matrix4(), identity = new THREE.Matrix4();
  let displaced = false;
  return (frame: Chassis | undefined, alpha = 1) => {
    const active = isChassisArticulated(frame);
    intactGroup.visible = !active;
    splitGroup.visible = active;
    if (!active && !displaced) return;
    displaced = active;
    body.updateWorldMatrix(true, false);
    inverse.copy(body.matrixWorld).invert();
    for (const { mesh, tag } of pieces) {
      const transform = motion(identity, tag, frame, alpha);
      if (tag !== 'windshield' && tag !== 'fixed' && frame?.debris[tag]) mesh.matrix.multiplyMatrices(inverse, transform);
      else mesh.matrix.copy(transform);
      mesh.matrixWorldNeedsUpdate = true;
    }
  };
}
