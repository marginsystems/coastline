import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { onGround } from '../world/ground-layers.ts';
import { ankleBone, FOOT_SIDES } from './gait.ts';
import type { FootPlanter, GroundProbe } from './foot-plant.ts';

const CONTACT = { probe: 0.42, rise: 0.34, width: 0.44, length: 0.67, lift: 0.008, forward: 0.069, alpha: 0.69, fade: 0.22, spread: 1.8, bodyOpacity: 0.26, bodyWidth: 1.32, bodyLength: 1.05 } as const;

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
  const body = onGround(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, toneMapped: false, opacity: CONTACT.bodyOpacity,
  })), 'contact');
  body.scale.set(CONTACT.bodyWidth / CONTACT.width, 1, CONTACT.bodyLength / CONTACT.length);
  body.layers.set(UNREFLECTED_LAYER);
  body.visible = false;
  scene.add(body);
  return {
    update(active: boolean, planter: FootPlanter, yaw: number, ground: GroundProbe | null = null, base = 0) {
      body.visible = active;
      if (active) {
        body.rotation.y = yaw;
        const floor = Math.min(planter.floor('L'), planter.floor('R'));
        body.position.set(root.position.x, floor + CONTACT.lift, root.position.z);
      }
      for (const { side, ankle, mesh } of feet) {
        mesh.visible = active || ground !== null;
        if (!mesh.visible) continue;
        const p = ankle.getWorldPosition(mesh.position);
        const surface = ground?.(p.x, base + CONTACT.probe, p.z);
        const floor = ground ? surface != null && surface <= base + CONTACT.rise ? surface : base : planter.floor(side);
        const height = Math.max(0, p.y - floor - planter.restLift);
        mesh.scale.setScalar(1 + height * CONTACT.spread);
        mesh.material.opacity = CONTACT.alpha * Math.max(0, 1 - height / CONTACT.fade);
        mesh.rotation.y = yaw;
        p.y = floor + CONTACT.lift;
        p.x += Math.sin(yaw) * CONTACT.forward;
        p.z += Math.cos(yaw) * CONTACT.forward;
      }
    },
    hide() {
      body.visible = false;
      for (const { mesh } of feet) mesh.visible = false;
    },
    dispose() {
      for (const { mesh } of feet) {
        scene.remove(mesh);
        mesh.material.dispose();
      }
      scene.remove(body);
      body.material.dispose();
      geometry.dispose();
    },
  };
}
