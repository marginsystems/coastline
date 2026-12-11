import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BUILD_GRID, type BuildKind, type BuildPiece, type BuildPreview } from '../../sim/building.ts';
import type { LootChest, LootItem } from '../../sim/loot.ts';
import type { FallingDrop } from '../../sim/supply-drops.ts';
import { rarityDef, type Rarity, type WeaponId } from '../../sim/weapons.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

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
  maxTracers: 48,
  maxBursts: 120,
  sparkMinLife: 0.22,
  sparkLifeSpan: 0.18,
  explosionMinLife: 0.7,
  explosionLifeSpan: 0.45,
} as const;

interface Tracer {
  readonly line: THREE.Line;
  readonly material: THREE.LineBasicMaterial;
  life: number;
}

interface BurstOrb {
  readonly mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  readonly maxLife: number;
  readonly startScale: number;
  readonly endScale: number;
  readonly gravity: number;
}

export interface WorldFx {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  spawnTracer(ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, headshot: boolean): void;
  spawnMuzzleFlash(x: number, y: number, z: number): void;
  spawnImpactSparks(x: number, y: number, z: number, count?: number, color?: number): void;
  spawnExplosion(x: number, y: number, z: number): void;
  syncLoot(items: readonly LootItem[], chests: readonly LootChest[], seconds: number): void;
  syncSupplyDrops(drops: readonly FallingDrop[], seconds: number): void;
  syncBuilds(pieces: readonly BuildPiece[], preview: BuildPreview | null): void;
  update(dt: number): void;
}

function makeBuildGeometry(kind: BuildKind): THREE.BufferGeometry {
  const c = BUILD_GRID.cell;
  const h = BUILD_GRID.height;
  const t = BUILD_GRID.thickness;
  if (kind === 'floor') {
    return new THREE.BoxGeometry(c, t, c);
  }
  if (kind === 'wall') {
    const geo = new THREE.BoxGeometry(c, h, t);
    geo.translate(0, h * 0.5, c * 0.5);
    return geo;
  }
  const len = Math.hypot(c, h);
  const angle = Math.atan2(h, c);
  const geo = new THREE.BoxGeometry(c, t, len);
  geo.rotateX(-angle);
  geo.translate(0, h * 0.5, 0);
  return geo;
}

export function createWorldFx(
  weaponTemplates: ReadonlyMap<WeaponId, THREE.Object3D>,
  itemTemplates: ReadonlyMap<string, THREE.Object3D>,
): WorldFx {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const tracers: Tracer[] = [];
  const bursts: BurstOrb[] = [];
  const orbGeo = new THREE.SphereGeometry(0.18, 8, 6);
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

  const lootEntries = new Map<number, { readonly root: THREE.Group; readonly spin: THREE.Object3D; readonly ring: THREE.Mesh; readonly beam: THREE.Mesh | null; readonly beamOpacity: number }>();
  const chestEntries = new Map<number, { readonly root: THREE.Group; lid: THREE.Object3D | null; opened: boolean; beacon: THREE.Object3D | null; readonly fallbackMat: THREE.Material | null }>();
  const dropEntries = new Map<number, { readonly root: THREE.Group; readonly flare: THREE.Mesh; readonly fallbackMat: THREE.Material | null }>();
  const buildMeshes = new Map<number, THREE.Mesh>();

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
    const loader = new GLTFLoader();
    loader.load('models/chest.glb', (gltf) => {
      chestTemplate = gltf.scene;
      clearChestEntries();
    });
    loader.load('models/supply_drop.glb', (gltf) => {
      supplyDropTemplate = gltf.scene;
      clearDropEntries();
    });
  }

  const ammoGeo = new THREE.BoxGeometry(0.36, 0.24, 0.26);
  const ammoMat = new THREE.MeshStandardMaterial({ color: 0x4b5d3f, roughness: 0.62, metalness: 0.35 });
  const ringGeo = new THREE.RingGeometry(0.34, 0.48, 24).rotateX(-Math.PI / 2);
  const beamGeo = new THREE.CylinderGeometry(LOOT_BEAM_TUNE.topRadius, LOOT_BEAM_TUNE.bottomRadius, 1, 12, 1, true);
  beamGeo.translate(0, 0.5, 0);
  const chestFallbackGeo = new THREE.BoxGeometry(0.95, 0.58, 0.55);
  const dropFallbackGeo = new THREE.BoxGeometry(1.15, 1.15, 1.15);

  const buildGeos: Readonly<Record<BuildKind, THREE.BufferGeometry>> = {
    wall: makeBuildGeometry('wall'),
    ramp: makeBuildGeometry('ramp'),
    floor: makeBuildGeometry('floor'),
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

  const pushBurst = (entry: BurstOrb): void => {
    while (bursts.length >= FX_LIMITS.maxBursts) {
      const oldest = bursts.shift();
      if (!oldest) break;
      group.remove(oldest.mesh);
      if (oldest.mesh.material instanceof THREE.Material) oldest.mesh.material.dispose();
    }
    bursts.push(entry);
  };

  return {
    group,
    overlays,
    spawnTracer(ox, oy, oz, tx, ty, tz, headshot) {
      while (tracers.length >= FX_LIMITS.maxTracers) {
        const oldest = tracers.shift();
        if (!oldest) break;
        group.remove(oldest.line);
        oldest.line.geometry.dispose();
        oldest.material.dispose();
      }
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ox, oy, oz), new THREE.Vector3(tx, ty, tz)]);
      const mat = new THREE.LineBasicMaterial({ color: headshot ? 0xf59e0b : 0xfef08a, transparent: true, opacity: 0.92 });
      const line = new THREE.Line(geo, mat);
      line.layers.set(UNREFLECTED_LAYER);
      group.add(line);
      tracers.push({ line, material: mat, life: 0.085 });
    },
    syncLoot(items, chests, seconds) {
      const activeIds = new Set<number>();
      for (const item of items) {
        activeIds.add(item.id);
        let entry = lootEntries.get(item.id);
        if (!entry) {
          const root = new THREE.Group();
          const spin = new THREE.Group();
          let ringColor = '#fbbf24';

          if (item.payload.kind === 'weapon') {
            ringColor = rarityDef(item.payload.rarity).color;
            const tpl = weaponTemplates.get(item.payload.weapon);
            if (tpl) {
              const mesh = tpl.clone(true);
              mesh.scale.setScalar(1.35);
              spin.add(mesh);
            } else {
              spin.add(new THREE.Mesh(ammoGeo, ammoMat));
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
              mesh.scale.setScalar(1.45);
              spin.add(mesh);
            } else {
              spin.add(new THREE.Mesh(ammoGeo, ammoMat));
            }
          } else {
            const crate = new THREE.Mesh(ammoGeo, ammoMat);
            crate.castShadow = true;
            spin.add(crate);
          }

          const ring = new THREE.Mesh(
            ringGeo,
            new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide }),
          );
          ring.position.y = 0.04;
          ring.layers.set(UNREFLECTED_LAYER);
          overlays.push(ring);
          root.add(spin, ring);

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

          lootGroup.add(root);
          entry = { root, spin, ring, beam, beamOpacity };
          lootEntries.set(item.id, entry);
        }
        entry.root.position.set(item.x, item.y, item.z);
        entry.spin.position.y = 0.44 + Math.sin(seconds * 2.6 + item.id) * 0.09;
        entry.spin.rotation.y = seconds * 1.4 + item.id;
        if (entry.beam && entry.beam.material instanceof THREE.MeshBasicMaterial) {
          entry.beam.material.opacity = entry.beamOpacity * (1 + Math.sin(seconds * LOOT_BEAM_TUNE.pulseSpeed + item.id) * LOOT_BEAM_TUNE.pulseAmp);
        }
      }

      for (const [id, entry] of lootEntries.entries()) {
        if (!activeIds.has(id)) {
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

      const activeChestIds = new Set<number>();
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
      const activeIds = new Set<number>();
      for (const d of drops) {
        activeIds.add(d.id);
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
        if (!activeIds.has(id)) {
          dropGroup.remove(entry.root);
          removeOverlay(entry.flare);
          entry.fallbackMat?.dispose();
          dropEntries.delete(id);
        }
      }
    },
    syncBuilds(pieces, preview) {
      const activeIds = new Set<number>();
      for (const p of pieces) {
        activeIds.add(p.id);
        let mesh = buildMeshes.get(p.id);
        if (!mesh) {
          const mat = new THREE.MeshStandardMaterial({ color: 0xb68652, roughness: 0.84, metalness: 0.04 });
          mesh = new THREE.Mesh(buildGeos[p.kind], mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          buildGroup.add(mesh);
          buildMeshes.set(p.id, mesh);
        }
        mesh.position.set(p.x, p.y, p.z);
        mesh.rotation.set(0, p.yaw, 0);
        const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
        const shade = BUILD_DAMAGE_FX.minShade + (1 - BUILD_DAMAGE_FX.minShade) * hpRatio;
        if (mesh.material instanceof THREE.MeshStandardMaterial) {
          mesh.material.color.setRGB(
            BUILD_DAMAGE_FX.baseR * shade,
            BUILD_DAMAGE_FX.baseG * shade,
            BUILD_DAMAGE_FX.baseB * shade,
            THREE.SRGBColorSpace,
          );
          mesh.material.roughness = hpRatio < 1 ? BUILD_DAMAGE_FX.damagedRoughness : BUILD_DAMAGE_FX.intactRoughness;
          if (hpRatio <= BUILD_DAMAGE_FX.criticalShare) {
            mesh.material.emissive.setHex(BUILD_DAMAGE_FX.criticalEmissive);
            mesh.material.emissiveIntensity = BUILD_DAMAGE_FX.criticalIntensity * (1 - hpRatio / BUILD_DAMAGE_FX.criticalShare);
          } else if (mesh.material.emissiveIntensity > 0) {
            mesh.material.emissiveIntensity = 0;
          }
        }
      }
      for (const [id, mesh] of buildMeshes.entries()) {
        if (!activeIds.has(id)) {
          buildGroup.remove(mesh);
          if (mesh.material instanceof THREE.MeshStandardMaterial) mesh.material.dispose();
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
    spawnMuzzleFlash(x, y, z) {
      muzzleMesh.position.set(x, y, z);
      muzzleMesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      muzzleMesh.scale.setScalar(0.65 + Math.random() * 0.45);
      muzzleMesh.visible = true;
      muzzleTimer = 0.038;
    },
    spawnImpactSparks(x, y, z, count = 6, color = 0xffcf5c) {
      for (let i = 0; i < count; i++) {
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
        const mesh = new THREE.Mesh(orbGeo, mat);
        mesh.position.set(x, y, z);
        mesh.layers.set(UNREFLECTED_LAYER);
        group.add(mesh);
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.5 + Math.random() * 5.5;
        const life = FX_LIMITS.sparkMinLife + Math.random() * FX_LIMITS.sparkLifeSpan;
        pushBurst({
          mesh,
          vx: Math.cos(ang) * spd,
          vy: 1.5 + Math.random() * 4.2,
          vz: Math.sin(ang) * spd,
          life,
          maxLife: life,
          startScale: 0.35,
          endScale: 0.04,
          gravity: 14,
        });
      }
    },
    spawnExplosion(x, y, z) {
      const fireMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
      const fire = new THREE.Mesh(orbGeo, fireMat);
      fire.position.set(x, y, z);
      fire.layers.set(UNREFLECTED_LAYER);
      group.add(fire);
      pushBurst({ mesh: fire, vx: 0, vy: 2.2, vz: 0, life: 0.55, maxLife: 0.55, startScale: 3.5, endScale: 16.5, gravity: -1.5 });
      for (let i = 0; i < 16; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffb347 : 0x333740, transparent: true, opacity: 0.9, depthWrite: false });
        const mesh = new THREE.Mesh(orbGeo, mat);
        mesh.position.set(x, y, z);
        mesh.layers.set(UNREFLECTED_LAYER);
        group.add(mesh);
        const ang = Math.random() * Math.PI * 2;
        const spd = 4 + Math.random() * 9;
        const life = FX_LIMITS.explosionMinLife + Math.random() * FX_LIMITS.explosionLifeSpan;
        pushBurst({
          mesh,
          vx: Math.cos(ang) * spd,
          vy: 4 + Math.random() * 8,
          vz: Math.sin(ang) * spd,
          life,
          maxLife: life,
          startScale: 0.9,
          endScale: 3.2,
          gravity: 11,
        });
      }
    },
    update(dt) {
      if (muzzleTimer > 0) {
        muzzleTimer -= dt;
        if (muzzleTimer <= 0) muzzleMesh.visible = false;
      }
      for (let i = tracers.length - 1; i >= 0; i--) {
        const t = tracers[i];
        if (!t) continue;
        t.life -= dt;
        if (t.life <= 0) {
          group.remove(t.line);
          t.line.geometry.dispose();
          t.material.dispose();
          tracers.splice(i, 1);
        }
      }
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        if (!b) continue;
        b.life -= dt;
        if (b.life <= 0) {
          group.remove(b.mesh);
          if (b.mesh.material instanceof THREE.Material) b.mesh.material.dispose();
          bursts.splice(i, 1);
          continue;
        }
        b.vy -= b.gravity * dt;
        b.mesh.position.x += b.vx * dt;
        b.mesh.position.y += b.vy * dt;
        b.mesh.position.z += b.vz * dt;
        const u = 1 - b.life / b.maxLife;
        b.mesh.scale.setScalar(b.startScale + (b.endScale - b.startScale) * u);
        if (b.mesh.material instanceof THREE.MeshBasicMaterial) {
          b.mesh.material.opacity = Math.max(0, 1 - u);
        }
      }
    },
  };
}
