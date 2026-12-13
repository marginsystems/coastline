import { createFieldCase, setOnGround } from './pickup.ts';
import * as THREE from 'three';
import { groundOffset } from '../world/ground-layers.ts';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { whenBootSettled } from '../boot-gate.ts';
import type { BuildKind, BuildPiece, BuildPreview } from '../../sim/building.ts';
import type { LootChest, LootItem } from '../../sim/loot.ts';
import type { FallingDrop } from '../../sim/supply-drops.ts';
import { rarityDef, type Rarity, type WeaponId } from '../../sim/weapons.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import {
  BALLISTIC_FX,
  createBallisticFx,
  MUZZLE_FLASH_SCALE,
  type BallisticFxStats,
  type BulletSurface,
} from './ballistic-fx.ts';
import { createBuildPieceMaterial, createBuildTimberMaps, makeFramedBuildGeometry } from './build-materials.ts';
import { createImpactDecals } from './impact-decals.ts';

export const LOOT_BEAM_TUNE = {
  rareHeight: 2.2,
  epicHeight: 3.1,
  legendaryHeight: 4.2,
  rareOpacity: 0.16,
  epicOpacity: 0.22,
  legendaryOpacity: 0.28,
  topRadius: 0.09,
  bottomRadius: 0.24,
  pulseSpeed: 3.1,
  pulseAmp: 0.24,
  ringOpacity: 0.34,
  ringPulse: 0.064,
} as const;

export interface LootBeamProfile {
  readonly height: number;
  readonly opacity: number;
}

export function lootBeamProfile(rarity: Rarity): LootBeamProfile | null {
  if (rarity === 'legendary') return { height: LOOT_BEAM_TUNE.legendaryHeight, opacity: LOOT_BEAM_TUNE.legendaryOpacity };
  if (rarity === 'epic') return { height: LOOT_BEAM_TUNE.epicHeight, opacity: LOOT_BEAM_TUNE.epicOpacity };
  if (rarity === 'rare') return { height: LOOT_BEAM_TUNE.rareHeight, opacity: LOOT_BEAM_TUNE.rareOpacity };
  return null;
}

export const BUILD_DAMAGE_FX = {
  baseR: 0.71,
  baseG: 0.52,
  baseB: 0.32,
  minShade: 0.34,
  criticalShare: 0.4,
  criticalEmissive: 0x3b1808,
  criticalIntensity: 0.35,
  damagedRoughness: 0.96,
  intactRoughness: 0.84,
} as const;

export const FX_LIMITS = {
  maxTracers: BALLISTIC_FX.maxTracers,
  maxBursts: BALLISTIC_FX.sparkCapacity,
  maxShells: BALLISTIC_FX.maxShells,
  maxRipples: BALLISTIC_FX.maxRipples,
  muzzleFlashSeconds: 0.042,
} as const;

export interface WorldFx {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  spawnTracer(ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, headshot: boolean, weapon?: WeaponId): void;
  spawnMuzzleFlash(x: number, y: number, z: number, weapon?: WeaponId): void;
  spawnShellCasing?(x: number, y: number, z: number, dirX: number, dirZ: number, groundY: number, weapon?: WeaponId, onBounce?: (x: number, z: number) => void): void;
  spawnSurfaceImpact?(x: number, y: number, z: number, dirX: number, dirY: number, dirZ: number, surface: BulletSurface, intense?: boolean, floorY?: number, leaveDecal?: boolean): void;
  spawnScorch?(x: number, groundY: number, z: number, radius?: number): void;
  spawnImpactSparks(x: number, y: number, z: number, count?: number, color?: number): void;
  spawnExplosion(x: number, y: number, z: number): void;
  syncLoot(items: readonly LootItem[], chests: readonly LootChest[], seconds: number, surface?: (x: number, z: number) => number): void;
  syncSupplyDrops(drops: readonly FallingDrop[], seconds: number): void;
  syncBuilds(pieces: readonly BuildPiece[], preview: BuildPreview | null): void;
  update(dt: number): void;
  ballisticStats?(): BallisticFxStats;
}

export function createWorldFx(
  weaponTemplates: ReadonlyMap<WeaponId, THREE.Object3D>,
  itemTemplates: ReadonlyMap<string, THREE.Object3D>,
): WorldFx {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const ballistic = createBallisticFx();
  const decals = createImpactDecals();
  group.add(ballistic.group, decals.group);
  overlays.push(...ballistic.overlays, ...decals.overlays);
  const flashCoreGeo = new THREE.SphereGeometry(0.048, 10, 8);
  const flashStarGeo = new THREE.PlaneGeometry(0.17, 0.042);
  const muzzleMat = new THREE.MeshBasicMaterial({ color: 0xfff1be, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const muzzleMesh = new THREE.Group();
  const flashCore = new THREE.Mesh(flashCoreGeo, muzzleMat);
  const flashA = new THREE.Mesh(flashStarGeo, muzzleMat);
  const flashB = new THREE.Mesh(flashStarGeo, muzzleMat);
  flashB.rotation.z = Math.PI * 0.5;
  const flashC = new THREE.Mesh(flashStarGeo, muzzleMat);
  flashC.rotation.y = Math.PI * 0.5;
  muzzleMesh.add(flashCore, flashA, flashB, flashC);
  muzzleMesh.visible = false;
  muzzleMesh.traverse((o) => o.layers.set(UNREFLECTED_LAYER));
  group.add(muzzleMesh);
  overlays.push(muzzleMesh);
  let muzzleTimer = 0;

  const lootGroup = new THREE.Group();
  const chestGroup = new THREE.Group();
  const dropGroup = new THREE.Group();
  const buildGroup = new THREE.Group();
  group.add(lootGroup, chestGroup, dropGroup, buildGroup);

  const removeOverlay = (obj: THREE.Object3D): void => {
    const idx = overlays.indexOf(obj);
    if (idx >= 0) overlays.splice(idx, 1);
  };

  const lootEntries = new Map<number, { readonly root: THREE.Group; readonly ring: THREE.Mesh; readonly beam: THREE.Mesh | null; readonly beamOpacity: number }>();
  const chestEntries = new Map<number, { readonly root: THREE.Group; lid: THREE.Object3D | null; opened: boolean; beacon: THREE.Object3D | null; readonly fallbackMat: THREE.Material | null }>();
  const dropEntries = new Map<number, { readonly root: THREE.Group; readonly flare: THREE.Mesh; readonly fallbackMat: THREE.Material | null }>();
  const buildMeshes = new Map<number, { readonly mesh: THREE.Mesh; lastHpRatio: number }>();
  const activeLootIds = new Set<number>();
  const activeChestIds = new Set<number>();
  const activeDropIds = new Set<number>();
  const activeBuildIds = new Set<number>();

  const clearChestEntries = (): void => {
    for (const entry of chestEntries.values()) {
      if (entry.beacon) removeOverlay(entry.beacon);
      entry.fallbackMat?.dispose();
    }
    chestEntries.clear();
    chestGroup.clear();
  };

  const clearDropEntries = (): void => {
    for (const entry of dropEntries.values()) {
      removeOverlay(entry.flare);
      entry.fallbackMat?.dispose();
    }
    dropEntries.clear();
    dropGroup.clear();
  };

  let chestTemplate: THREE.Group | null = null;
  let supplyDropTemplate: THREE.Group | null = null;

  if (typeof window !== 'undefined') {
    void whenBootSettled().then(() => {
      const loader = new GLTFLoader();
      loader.load('models/chest.glb', (gltf) => {
        chestTemplate = gltf.scene;
        clearChestEntries();
      });
      loader.load('models/supply_drop.glb', (gltf) => {
        supplyDropTemplate = gltf.scene;
        clearDropEntries();
      });
    });
  }

  const fieldCase = createFieldCase();
  const ringGeo = new THREE.RingGeometry(0.241, 0.256, 44).rotateX(-Math.PI / 2);
  const beamGeo = new THREE.CylinderGeometry(LOOT_BEAM_TUNE.topRadius, LOOT_BEAM_TUNE.bottomRadius, 1, 12, 1, true);
  beamGeo.translate(0, 0.5, 0);
  const chestFallbackGeo = new THREE.BoxGeometry(0.95, 0.58, 0.55);
  const dropFallbackGeo = new THREE.BoxGeometry(1.15, 1.15, 1.15);

  const buildMaps = createBuildTimberMaps();
  const buildGeos: Readonly<Record<BuildKind, THREE.BufferGeometry>> = {
    wall: makeFramedBuildGeometry('wall'),
    ramp: makeFramedBuildGeometry('ramp'),
    floor: makeFramedBuildGeometry('floor'),
  };

  const ghostMatValid = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ghostMatInvalid = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ghostMesh = new THREE.Mesh(buildGeos.wall, ghostMatValid);
  ghostMesh.visible = false;
  ghostMesh.layers.set(UNREFLECTED_LAYER);
  buildGroup.add(ghostMesh);
  overlays.push(ghostMesh);

  const flareGeo = new THREE.CylinderGeometry(0.28, 0.72, 65, 16, 1, true);
  flareGeo.translate(0, 32.5, 0);
  const flareMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return {
    group,
    overlays,
    spawnTracer(ox, oy, oz, tx, ty, tz, headshot, weapon = 'ar') {
      ballistic.spawnTracer(ox, oy, oz, tx, ty, tz, headshot, weapon);
    },
    syncLoot(items, chests, seconds, surface) {
      activeLootIds.clear();
      for (const item of items) {
        activeLootIds.add(item.id);
        let entry = lootEntries.get(item.id);
        if (!entry) {
          const root = new THREE.Group();
          const pickup = new THREE.Group();
          let ringColor = '#fbbf24';

          if (item.payload.kind === 'weapon') {
            ringColor = rarityDef(item.payload.rarity).color;
            const tpl = weaponTemplates.get(item.payload.weapon);
            if (tpl) {
              const mesh = tpl.clone(true);
              mesh.rotation.z = Math.PI / 2;
              pickup.add(mesh);
            } else {
              pickup.add(fieldCase.clone());
            }
          } else if (item.payload.kind === 'heal') {
            ringColor = item.payload.heal.includes('shield') ? '#38bdf8' : '#34d399';
            const key = item.payload.heal === 'medkit'
              ? 'Medkit'
              : item.payload.heal === 'large_shield' || item.payload.heal === 'large_hp'
                ? 'Potion_Large'
                : 'Potion_Small';
            const tpl = itemTemplates.get(key);
            if (tpl) {
              const mesh = tpl.clone(true);
              mesh.scale.setScalar(1.12);
              pickup.add(mesh);
            } else {
              pickup.add(fieldCase.clone());
            }
          } else {
            const crate = fieldCase.clone();
            crate.castShadow = true;
            pickup.add(crate);
          }

          const ring = new THREE.Mesh(
            ringGeo,
            new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: LOOT_BEAM_TUNE.ringOpacity, depthWrite: false, ...groundOffset('contact'), side: THREE.DoubleSide }),
          );
          setOnGround(pickup, item.id);
          ring.position.y = 0.021;
          ring.layers.set(UNREFLECTED_LAYER);
          overlays.push(ring);
          root.add(pickup, ring);

          let beam: THREE.Mesh | null = null;
          let beamOpacity = 0;
          if (item.payload.kind === 'weapon') {
            const profile = lootBeamProfile(item.payload.rarity);
            if (profile) {
              beamOpacity = profile.opacity;
              beam = new THREE.Mesh(
                beamGeo,
                new THREE.MeshBasicMaterial({
                  color: ringColor,
                  transparent: true,
                  opacity: profile.opacity,
                  depthWrite: false,
                  side: THREE.DoubleSide,
                  blending: THREE.AdditiveBlending,
                }),
              );
              beam.scale.y = profile.height;
              beam.position.y = 0.04;
              beam.layers.set(UNREFLECTED_LAYER);
              overlays.push(beam);
              root.add(beam);
            }
          }

          root.position.set(item.x, Math.max(item.y, surface?.(item.x, item.z) ?? item.y), item.z);
          lootGroup.add(root);
          entry = { root, ring, beam, beamOpacity };
          lootEntries.set(item.id, entry);
        }
        const pulse = Math.sin(seconds * LOOT_BEAM_TUNE.pulseSpeed + item.id);
        if (entry.ring.material instanceof THREE.MeshBasicMaterial) {
          entry.ring.material.opacity = LOOT_BEAM_TUNE.ringOpacity + pulse * LOOT_BEAM_TUNE.ringPulse;
        }
        if (entry.beam && entry.beam.material instanceof THREE.MeshBasicMaterial) {
          entry.beam.material.opacity = entry.beamOpacity * (1 + pulse * LOOT_BEAM_TUNE.pulseAmp);
        }
      }

      for (const [id, entry] of lootEntries.entries()) {
        if (!activeLootIds.has(id)) {
          lootGroup.remove(entry.root);
          removeOverlay(entry.ring);
          if (entry.ring.material instanceof THREE.MeshBasicMaterial) entry.ring.material.dispose();
          if (entry.beam) {
            removeOverlay(entry.beam);
            if (entry.beam.material instanceof THREE.MeshBasicMaterial) entry.beam.material.dispose();
          }
          lootEntries.delete(id);
        }
      }

      activeChestIds.clear();
      for (const chest of chests) {
        activeChestIds.add(chest.id);
        let entry = chestEntries.get(chest.id);
        if (!entry) {
          const root = new THREE.Group();
          let lid: THREE.Object3D | null = null;
          let fallbackMat: THREE.Material | null = null;
          if (chestTemplate) {
            const clone = chestTemplate.clone(true);
            clone.traverse((o) => {
              if (o instanceof THREE.Mesh) {
                o.castShadow = true;
                o.receiveShadow = true;
              }
            });
            lid = clone.getObjectByName('lid') ?? null;
            root.add(clone);
          } else {
            fallbackMat = new THREE.MeshStandardMaterial({ color: chest.special ? 0xf59e0b : 0xb45309, roughness: 0.45 });
            const box = new THREE.Mesh(chestFallbackGeo, fallbackMat);
            box.position.y = 0.29;
            box.castShadow = true;
            box.receiveShadow = true;
            root.add(box);
          }
          let beacon: THREE.Object3D | null = null;
          if (chest.special && !chest.opened) {
            beacon = new THREE.Mesh(flareGeo, flareMat);
            beacon.layers.set(UNREFLECTED_LAYER);
            root.add(beacon);
            overlays.push(beacon);
          }
          root.position.set(chest.x, chest.y, chest.z);
          root.rotation.y = chest.yaw;
          chestGroup.add(root);
          entry = { root, lid, opened: false, beacon, fallbackMat };
          chestEntries.set(chest.id, entry);
        }
        if (chest.opened && !entry.opened) {
          entry.opened = true;
          if (entry.beacon) {
            entry.root.remove(entry.beacon);
            removeOverlay(entry.beacon);
            entry.beacon = null;
          }
          if (entry.lid) entry.lid.rotation.x = -1.85;
          else entry.root.scale.setScalar(0.72);
        }
      }
      for (const [id, entry] of chestEntries.entries()) {
        if (!activeChestIds.has(id)) {
          chestGroup.remove(entry.root);
          if (entry.beacon) removeOverlay(entry.beacon);
          entry.fallbackMat?.dispose();
          chestEntries.delete(id);
        }
      }
    },
    syncSupplyDrops(drops, seconds) {
      activeDropIds.clear();
      for (const d of drops) {
        activeDropIds.add(d.id);
        let entry = dropEntries.get(d.id);
        if (!entry) {
          const obj = new THREE.Group();
          let fallbackMat: THREE.Material | null = null;
          if (supplyDropTemplate) {
            const clone = supplyDropTemplate.clone(true);
            clone.traverse((o) => {
              if (o instanceof THREE.Mesh) {
                o.castShadow = true;
                o.receiveShadow = true;
              }
            });
            obj.add(clone);
          } else {
            fallbackMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.42, metalness: 0.2 });
            const crate = new THREE.Mesh(dropFallbackGeo, fallbackMat);
            crate.position.y = 0.58;
            crate.castShadow = true;
            obj.add(crate);
          }
          const flare = new THREE.Mesh(flareGeo, flareMat);
          flare.layers.set(UNREFLECTED_LAYER);
          obj.add(flare);
          overlays.push(flare);
          dropGroup.add(obj);
          entry = { root: obj, flare, fallbackMat };
          dropEntries.set(d.id, entry);
        }
        entry.root.position.set(d.x, d.y, d.z);
        entry.root.rotation.set(Math.sin(seconds * 1.4 + d.id) * 0.08, d.yaw, Math.cos(seconds * 1.1 + d.id) * 0.08);
      }
      for (const [id, entry] of dropEntries.entries()) {
        if (!activeDropIds.has(id)) {
          dropGroup.remove(entry.root);
          removeOverlay(entry.flare);
          entry.fallbackMat?.dispose();
          dropEntries.delete(id);
        }
      }
    },
    syncBuilds(pieces, preview) {
      activeBuildIds.clear();
      for (const p of pieces) {
        activeBuildIds.add(p.id);
        let entry = buildMeshes.get(p.id);
        if (!entry) {
          const mat = createBuildPieceMaterial(buildMaps);
          const mesh = new THREE.Mesh(buildGeos[p.kind], mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          buildGroup.add(mesh);
          entry = { mesh, lastHpRatio: -1 };
          buildMeshes.set(p.id, entry);
        }
        entry.mesh.position.set(p.x, p.y, p.z);
        entry.mesh.rotation.set(0, p.yaw, 0);
        const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
        if (Math.abs(hpRatio - entry.lastHpRatio) > 0.002 && entry.mesh.material instanceof THREE.MeshStandardMaterial) {
          entry.lastHpRatio = hpRatio;
          const shade = BUILD_DAMAGE_FX.minShade + (1 - BUILD_DAMAGE_FX.minShade) * hpRatio;
          const baseR = buildMaps ? 1 : BUILD_DAMAGE_FX.baseR;
          const baseG = buildMaps ? 1 : BUILD_DAMAGE_FX.baseG;
          const baseB = buildMaps ? 1 : BUILD_DAMAGE_FX.baseB;
          entry.mesh.material.color.setRGB(
            baseR * shade,
            baseG * shade,
            baseB * shade,
            THREE.SRGBColorSpace,
          );
          entry.mesh.material.roughness = hpRatio < 1 ? BUILD_DAMAGE_FX.damagedRoughness : BUILD_DAMAGE_FX.intactRoughness;
          if (hpRatio <= BUILD_DAMAGE_FX.criticalShare) {
            entry.mesh.material.emissive.setHex(BUILD_DAMAGE_FX.criticalEmissive);
            entry.mesh.material.emissiveIntensity = BUILD_DAMAGE_FX.criticalIntensity * (1 - hpRatio / BUILD_DAMAGE_FX.criticalShare);
          } else if (entry.mesh.material.emissiveIntensity > 0) {
            entry.mesh.material.emissiveIntensity = 0;
          }
        }
      }
      for (const [id, entry] of buildMeshes.entries()) {
        if (!activeBuildIds.has(id)) {
          buildGroup.remove(entry.mesh);
          if (entry.mesh.material instanceof THREE.MeshStandardMaterial) entry.mesh.material.dispose();
          buildMeshes.delete(id);
        }
      }

      if (preview) {
        ghostMesh.visible = true;
        ghostMesh.geometry = buildGeos[preview.kind];
        ghostMesh.material = preview.valid ? ghostMatValid : ghostMatInvalid;
        ghostMesh.position.set(preview.x, preview.y, preview.z);
        ghostMesh.rotation.set(0, preview.yaw, 0);
      } else {
        ghostMesh.visible = false;
      }
    },
    spawnMuzzleFlash(x, y, z, weapon = 'ar') {
      const scale = MUZZLE_FLASH_SCALE[weapon];
      muzzleMesh.position.set(x, y, z);
      muzzleMesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      muzzleMesh.scale.setScalar((0.68 + Math.random() * 0.42) * scale);
      muzzleMesh.visible = true;
      muzzleTimer = FX_LIMITS.muzzleFlashSeconds;
      ballistic.flashMuzzleLight(x, y, z, weapon);
    },
    spawnShellCasing(x, y, z, dirX, dirZ, groundY, weapon = 'ar', onBounce) {
      ballistic.spawnShellCasing(x, y, z, dirX, dirZ, groundY, weapon, onBounce);
    },
    spawnSurfaceImpact(x, y, z, dirX, dirY, dirZ, surface, intense = false, floorY, leaveDecal = true) {
      ballistic.spawnSurfaceImpact(x, y, z, dirX, dirY, dirZ, surface, intense, floorY);
      if (leaveDecal && floorY !== undefined) {
        decals.spawnBulletHole(x, y, z, dirX, dirY, dirZ, surface, Math.max(0, y - floorY), intense);
      }
    },
    spawnScorch(x, groundY, z, radius) {
      decals.spawnScorch(x, groundY, z, radius);
    },
    spawnImpactSparks(x, y, z, count = 6, color = 0xffcf5c) {
      ballistic.spawnSparks(x, y, z, count, color);
    },
    spawnExplosion(x, y, z) {
      ballistic.spawnExplosionBurst(x, y, z);
    },
    update(dt) {
      if (muzzleTimer > 0) {
        muzzleTimer -= dt;
        if (muzzleTimer <= 0) muzzleMesh.visible = false;
      }
      ballistic.update(dt);
      decals.update(dt);
    },
    ballisticStats() {
      return ballistic.stats();
    },
  };
}
