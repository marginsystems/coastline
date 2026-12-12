import * as THREE from 'three';
import { looseBox, looseResting, type Knockable, type LooseMotion } from '../../../sim/world/loose-props.ts';
import { horizontalFootprint } from '../../../sim/world/oriented-box.ts';
import { obstaclesNear, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { contactShadowTexture } from '../textures.ts';
import { groundLift, onGround } from '../ground-layers.ts';

const SHADE = {
  radius: 42, refresh: 4, fadeStep: 0.24, limit: 600, fadeStart: 28, opacity: 0.47, size: 2.83, penumbra: 0.12, lift: groundLift('contact'),
} as const;

export function shadowFootprint(prop: Knockable, motion?: LooseMotion) {
  const shaft = prop.kind === 'loose' && prop.release?.shapes()[0];
  const foot = motion ? horizontalFootprint(shaft || looseBox(prop, motion)) : prop;
  const y = (motion?.grade ?? prop.y) + SHADE.lift;
  return { x: foot.x, z: foot.z, y, yaw: foot.yaw, width: foot.halfWidth * SHADE.size + SHADE.penumbra, depth: foot.halfLength * SHADE.size + SHADE.penumbra };
}

export function propShadows(world: World, texture: THREE.Texture = contactShadowTexture()) {
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: SHADE.opacity, depthWrite: false });
  const plane = new THREE.PlaneGeometry().rotateX(-Math.PI / 2);
  const mesh = onGround(new THREE.InstancedMesh(plane, material, SHADE.limit), 'contact');
  mesh.name = 'Street furniture contact shadows';
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  let lastX = Infinity, lastZ = Infinity;
  const pose = new THREE.Matrix4(), size = new THREE.Vector3();
  const nearby = new Set<Knockable>();
  const settled = new WeakSet<LooseMotion>();
  let drawnX = Infinity, drawnZ = Infinity, drawnMotions = 0;
  function needsUpdate(x: number, z: number) {
    if ((drawnX - x) ** 2 + (drawnZ - z) ** 2 > SHADE.fadeStep ** 2 || drawnMotions !== world.looseMotions.size) return true;
    for (const motion of world.looseMotions.values()) if (!settled.has(motion)) return true;
    return false;
  }
  return {
    mesh,
    update(x: number, z: number) {
      if (!needsUpdate(x, z)) return;
      drawnMotions = world.looseMotions.size;
      drawnX = x;
      drawnZ = z;
      const refresh = (lastX - x) ** 2 + (lastZ - z) ** 2 > SHADE.refresh ** 2;
      if (refresh) {
        nearby.clear();
        for (const i of obstaclesNear(world, x, z, SHADE.radius + SHADE.refresh)) {
          const prop = world.scenery.obstacles[i];
          if (prop?.kind === 'loose' || prop?.kind === 'bin') nearby.add(prop);
        }
        lastX = x;
        lastZ = z;
      }
      let count = 0;
      function add(prop: Knockable, motion?: LooseMotion) {
        if (prop.kind === 'loose' && prop.model === 'fallen-log') return;
        const anchor = motion ?? prop;
        const d = Math.hypot(anchor.x - x, anchor.z - z);
        if (d >= SHADE.radius || count >= SHADE.limit) return;
        const foot = shadowFootprint(prop, motion);
        const fade = 1 - THREE.MathUtils.smoothstep(d, SHADE.fadeStart, SHADE.radius);
        pose.makeRotationY(foot.yaw).scale(size.set(foot.width * fade, 1, foot.depth * fade));
        mesh.setMatrixAt(count++, pose.setPosition(foot.x, foot.y, foot.z));
      }
      for (const [prop, motion] of world.looseMotions) {
        add(prop, motion);
        if (looseResting(motion)) settled.add(motion);
      }
      for (const prop of nearby) if (!world.looseMotions.has(prop)) add(prop);
      mesh.count = count;
      mesh.instanceMatrix.clearUpdateRanges();
      if (count) mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
