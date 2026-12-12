import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { onGround } from '../world/ground-layers.ts';
import { ankleBone, FOOT_SIDES } from './gait.ts';
import type { FootPlanter } from './foot-plant.ts';

const CONTACT = { width: 0.27, length: 0.49, lift: 0.004, forward: 0.067, alpha: 0.52, fade: 0.19 } as const;

export function createFootShadow(scene: THREE.Scene, root: THREE.Object3D, texture: THREE.Texture) {
  const geometry = new THREE.PlaneGeometry(CONTACT.width, CONTACT.length).rotateX(-Math.PI / 2);
  const feet = FOOT_SIDES.map((side) => {
    const ankle = ankleBone(root, side);
    const mesh = onGround(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: texture, transparent: true, depthWrite: false, toneMapped: false,
    })), 'contact');
    mesh.layers.set(UNREFLECTED_LAYER);
    mesh.visible = false;
    scene.add(mesh);
    return { side, ankle, mesh };
  });
  return {
    update(active: boolean, planter: FootPlanter, yaw: number) {
      for (const { side, ankle, mesh } of feet) {
        mesh.visible = active;
        if (!active) continue;
        const floor = planter.floor(side);
        const p = ankle.getWorldPosition(mesh.position);
        const height = Math.max(0, p.y - floor - planter.restLift);
        mesh.material.opacity = CONTACT.alpha * Math.max(0, 1 - height / CONTACT.fade);
        mesh.rotation.y = yaw;
        p.y = floor + CONTACT.lift;
        p.x += Math.sin(yaw) * CONTACT.forward;
        p.z += Math.cos(yaw) * CONTACT.forward;
      }
    },
    dispose() {
      for (const { mesh } of feet) {
        scene.remove(mesh);
        mesh.material.dispose();
      }
      geometry.dispose();
    },
  };
}
