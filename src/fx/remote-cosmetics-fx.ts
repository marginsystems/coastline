import * as THREE from 'three';
import type { RemoteActorView } from '../net-session.ts';
import { computeRemoteUnderglowVisual } from '../mp-loadout-sync.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { radialGlowTexture } from '../world/textures.ts';

export const REMOTE_COSMETICS_FX = {
  maxPools: 16,
  planeWidth: 2.9,
  planeLength: 5.2,
  groundLift: 0.045,
  baseOpacity: 0.56,
  pulseAmp: 0.08,
  pulseHz: 2.6,
} as const;

export interface RemoteCosmeticsFx {
  readonly group: THREE.Group;
  readonly poolSize: number;
  readonly activeCount: number;
  update(remotes: readonly RemoteActorView[], elapsed: number): void;
  dispose(): void;
}

interface GlowSlot {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
}

export function createRemoteCosmeticsFx(): RemoteCosmeticsFx {
  const group = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(REMOTE_COSMETICS_FX.planeWidth, REMOTE_COSMETICS_FX.planeLength);
  geometry.rotateX(-Math.PI / 2);
  const texture = typeof document !== 'undefined' ? radialGlowTexture() : null;
  const slots: GlowSlot[] = [];

  for (let i = 0; i < REMOTE_COSMETICS_FX.maxPools; i++) {
    const material = new THREE.MeshBasicMaterial({
      ...(texture ? { map: texture } : {}),
      color: 0xffffff,
      transparent: true,
      opacity: REMOTE_COSMETICS_FX.baseOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    group.add(mesh);
    slots.push({ mesh, material });
  }

  let activeCount = 0;

  return {
    group,
    poolSize: slots.length,
    get activeCount() {
      return activeCount;
    },
    update(remotes, elapsed) {
      let used = 0;
      const pulse = REMOTE_COSMETICS_FX.baseOpacity + Math.sin(elapsed * REMOTE_COSMETICS_FX.pulseHz) * REMOTE_COSMETICS_FX.pulseAmp;
      for (let i = 0; i < remotes.length && used < slots.length; i++) {
        const remote = remotes[i];
        if (!remote || !remote.driving || !remote.player.alive || !remote.loadout) continue;
        const glow = computeRemoteUnderglowVisual(remote.loadout);
        if (!glow.active) continue;
        const slot = slots[used];
        if (!slot) break;
        slot.mesh.visible = true;
        slot.mesh.position.set(remote.player.x, remote.player.y + REMOTE_COSMETICS_FX.groundLift, remote.player.z);
        slot.mesh.rotation.set(0, remote.player.yaw, 0);
        slot.material.color.setHex(glow.hex);
        slot.material.opacity = pulse;
        used += 1;
      }
      for (let i = used; i < slots.length; i++) {
        const slot = slots[i];
        if (slot) slot.mesh.visible = false;
      }
      activeCount = used;
    },
    dispose() {
      geometry.dispose();
      texture?.dispose();
      for (const slot of slots) slot.material.dispose();
    },
  };
}
