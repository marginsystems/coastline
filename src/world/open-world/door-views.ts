import * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';
import { doorAngle, DOOR_SPEC, type DoorDef, type DoorRegistry } from '../../../sim/world/doors.ts';
import type { Knockable, LooseMotion } from '../../../sim/world/loose-props.ts';
import type { Storefront } from '../../../sim/world/storefront.ts';
import { interiorGlass, interiorSurface } from './interior-materials.ts';
import { facingStreet, streetSided } from './street-side.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';

const DOOR_VIEW = {
  brass: 0xc8a464,
  steel: 0x8b959e,
  handleOffset: 0.14,
  handleY: 1.02,
  trimReach: 52,
  drawReach: 260,
} as const;

const GLASS_FRAME_PARTS = 5;

interface DoorBinding {
  readonly def: DoorDef;
  readonly root: THREE.Group;
  readonly pivot?: THREE.Group;
  readonly leftLeaf?: THREE.Group;
  readonly rightLeaf?: THREE.Group;
  readonly shutterLeaf?: THREE.Group;
  readonly storefront?: Storefront;
  readonly trim?: readonly THREE.Object3D[];
  lastOpen: number;
  lastBroken: boolean;
}

export interface DoorViews {
  readonly group: THREE.Group;
  update(x: number, z: number): void;
  dispose(): void;
}

function makeUnitBox(geo: THREE.BufferGeometry, w: number, h: number, d: number, mat: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(w, h, d);
  return mesh;
}

function makeWoodLeaf(geo: THREE.BufferGeometry, def: DoorDef, bodyMat: THREE.Material, trimMat: THREE.Material, glassMat: THREE.Material, brassMat: THREE.Material): THREE.Group {
  const leaf = new THREE.Group();
  const w = def.width;
  const h = def.height;
  const t = def.thickness;
  const slab = makeUnitBox(geo, w, h, t * 0.8, bodyMat);
  slab.position.y = h * 0.5;
  leaf.add(slab);

  const liteW = Math.min(w * 0.56, 0.56);
  const liteH = Math.min(h * 0.22, 0.44);
  const lite = makeUnitBox(geo, liteW, liteH, t * 0.92, glassMat);
  lite.position.y = h * 0.72;
  leaf.add(lite);

  const frameStrip = makeUnitBox(geo, liteW + 0.06, 0.04, t * 1.05, trimMat);
  frameStrip.position.y = h * 0.72 - liteH * 0.5;
  leaf.add(frameStrip);

  const lowerPanel = makeUnitBox(geo, w * 0.68, h * 0.34, t * 0.98, trimMat);
  lowerPanel.position.y = h * 0.28;
  leaf.add(lowerPanel);

  const handleX = -def.hingeSide * (w * 0.5 - DOOR_VIEW.handleOffset);
  for (const side of [-1, 1]) {
    const knob = makeUnitBox(geo, 0.05, 0.16, 0.06, brassMat);
    knob.position.set(handleX, DOOR_VIEW.handleY, side * (t * 0.55));
    leaf.add(knob);
  }
  return leaf;
}

function makeGlassLeaf(geo: THREE.BufferGeometry, width: number, height: number, thickness: number, frameMat: THREE.Material, glassMat: THREE.Material, steelMat: THREE.Material, handleSide: number): THREE.Group {
  const leaf = new THREE.Group();
  const stile = 0.07;
  const topRail = 0.08;
  const bottomRail = 0.14;
  const paneW = Math.max(0.1, width - stile * 2);
  const paneH = Math.max(0.2, height - topRail - bottomRail);
  const pane = makeUnitBox(geo, paneW, paneH, Math.max(0.02, thickness * 0.35), glassMat);
  pane.position.y = bottomRail + paneH * 0.5;
  leaf.add(pane);

  const top = makeUnitBox(geo, width, topRail, thickness, frameMat);
  top.position.y = height - topRail * 0.5;
  const bot = makeUnitBox(geo, width, bottomRail, thickness, frameMat);
  bot.position.y = bottomRail * 0.5;
  const left = makeUnitBox(geo, stile, height, thickness, frameMat);
  left.position.set(-width * 0.5 + stile * 0.5, height * 0.5, 0);
  const right = makeUnitBox(geo, stile, height, thickness, frameMat);
  right.position.set(width * 0.5 - stile * 0.5, height * 0.5, 0);
  leaf.add(top, bot, left, right);

  const bar = makeUnitBox(geo, paneW * 0.84, 0.045, thickness + 0.06, steelMat);
  bar.position.y = DOOR_VIEW.handleY;
  leaf.add(bar);

  if (handleSide !== 0) {
    const pull = makeUnitBox(geo, 0.032, 0.32, thickness + 0.08, steelMat);
    pull.position.set(handleSide * (width * 0.5 - 0.13), DOOR_VIEW.handleY, 0);
    leaf.add(pull);
  }
  return leaf;
}

function makeShutterLeaf(geo: THREE.BufferGeometry, def: DoorDef, bodyMat: THREE.Material, trimMat: THREE.Material): THREE.Group {
  const leaf = new THREE.Group();
  const panel = makeUnitBox(geo, def.width, def.height, def.thickness * 0.85, bodyMat);
  panel.position.y = -def.height * 0.5;
  leaf.add(panel);

  const slats = Math.max(4, Math.min(10, Math.round(def.height / 0.35)));
  for (let i = 1; i < slats; i++) {
    const rib = makeUnitBox(geo, def.width + 0.02, 0.024, def.thickness * 1.05, trimMat);
    rib.position.y = -def.height * (i / slats);
    leaf.add(rib);
  }
  const foot = makeUnitBox(geo, def.width + 0.04, 0.09, def.thickness * 1.2, trimMat);
  foot.position.y = -def.height + 0.045;
  leaf.add(foot);
  return leaf;
}

export function buildDoorViews(
  registry: DoorRegistry,
  storefronts?: ReadonlyMap<unknown, Storefront>,
  looseMotions?: ReadonlyMap<Knockable, LooseMotion>,
): DoorViews {
  const group = new THREE.Group();
  group.name = 'Interactive building doors';
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const materials = new Map<string, THREE.Material>();
  const getMat = (key: string, make: () => THREE.Material): THREE.Material => {
    const existing = materials.get(key);
    if (existing) return existing;
    const created = make();
    materials.set(key, created);
    return created;
  };
  const brassMat = getMat('brass', () => streetSided(interiorSurface(DOOR_VIEW.brass, 0.32, 0.72)));
  const steelMat = getMat('steel', () => streetSided(interiorSurface(DOOR_VIEW.steel, 0.35, 0.75)));
  const glassMat = getMat('glass', () => interiorGlass(0x98b7bd, 0.3));
  const byStorefrontId = new Map<string, Storefront>();
  if (storefronts) {
    for (const sf of storefronts.values()) byStorefrontId.set(sf.id, sf);
  }

  const bindings: DoorBinding[] = [], geometries: THREE.BufferGeometry[] = [boxGeo];
  for (const def of registry.defs) {
    if (def.visual !== 'managed') continue;
    const root = new THREE.Group(), sided = facingStreet(boxGeo, def.yaw);
    geometries.push(sided);
    root.position.set(def.x, def.y, def.z);
    root.rotation.y = def.yaw;

    const bodyMat = getMat(`body:${def.color}`, () => streetSided(interiorSurface(def.color, def.style === 'shutter' ? 0.52 : 0.72, def.style === 'shutter' ? 0.45 : 0.06)));
    const trimMat = getMat(`trim:${def.trimColor}`, () => streetSided(interiorSurface(def.trimColor, 0.56, 0.25)));
    const sf = def.storefrontId ? byStorefrontId.get(def.storefrontId) : undefined;

    if (def.kind === 'elevator') {
      const frame = makeUnitBox(sided, def.width + 0.16, def.height + 0.1, def.thickness, trimMat);
      frame.position.set(0, def.height * 0.5, -0.05);
      const panel = makeUnitBox(sided, def.width, def.height, def.thickness * 0.7, steelMat);
      panel.position.set(0, def.height * 0.5, 0);
      const buttonBox = makeUnitBox(sided, 0.14, 0.24, 0.05, trimMat);
      buttonBox.position.set(def.width * 0.5 + 0.18, 1.18, 0.05);
      const callLed = makeUnitBox(sided, 0.05, 0.05, 0.06, getMat('elev-led', () => interiorSurface(0x64f0b4, 0.2, 0, 0x64f0b4, 1.1)));
      callLed.position.set(def.width * 0.5 + 0.18, 1.18, 0.06);
      root.add(frame, panel, buttonBox, callLed);
      group.add(root);
      bindings.push({ def, root, storefront: sf, lastOpen: -2, lastBroken: false });
      continue;
    }

    if (def.kind === 'rollup') {
      const drum = makeUnitBox(sided, def.width + 0.2, 0.34, 0.32, trimMat);
      drum.position.set(0, def.height + 0.14, -0.04);
      const shutterLeaf = makeShutterLeaf(sided, def, bodyMat, trimMat);
      shutterLeaf.position.set(0, def.height, 0);
      root.add(drum, shutterLeaf);
      group.add(root);
      bindings.push({ def, root, shutterLeaf, trim: shutterLeaf.children.slice(1), storefront: sf, lastOpen: -2, lastBroken: false });
      continue;
    }

    if (def.kind === 'sliding') {
      if (def.doubleLeaf) {
        const w = def.width * 0.5;
        const leftLeaf = makeGlassLeaf(sided, w, def.height, def.thickness, trimMat, glassMat, steelMat, 1);
        const rightLeaf = makeGlassLeaf(sided, w, def.height, def.thickness, trimMat, glassMat, steelMat, -1);
        leftLeaf.position.x = -w * 0.5;
        rightLeaf.position.x = w * 0.5;
        root.add(leftLeaf, rightLeaf);
        group.add(root);
        bindings.push({ def, root, leftLeaf, rightLeaf, trim: [leftLeaf, rightLeaf].flatMap((leaf) => leaf.children.slice(GLASS_FRAME_PARTS)), storefront: sf, lastOpen: -2, lastBroken: false });
      } else {
        const leftLeaf = makeGlassLeaf(sided, def.width, def.height, def.thickness, trimMat, glassMat, steelMat, -def.hingeSide);
        root.add(leftLeaf);
        group.add(root);
        bindings.push({ def, root, leftLeaf, trim: leftLeaf.children.slice(GLASS_FRAME_PARTS), storefront: sf, lastOpen: -2, lastBroken: false });
      }
      continue;
    }

    const pivot = new THREE.Group();
    const hingeX = def.hingeSide * def.width * 0.5;
    pivot.position.set(hingeX, 0, 0);
    const leaf = def.style === 'glass'
      ? makeGlassLeaf(sided, def.width, def.height, def.thickness, trimMat, glassMat, steelMat, -def.hingeSide)
      : makeWoodLeaf(sided, def, bodyMat, trimMat, glassMat, brassMat);
    leaf.position.x = -hingeX;
    pivot.add(leaf);
    root.add(pivot);
    group.add(root);
    bindings.push({ def, root, pivot, trim: leaf.children.slice(def.style === 'glass' ? GLASS_FRAME_PARTS : 1), storefront: sf, lastOpen: -2, lastBroken: false });
  }

  freezeStaticTransforms(group);

  let lastVersion = -1;
  let lastCullX = Infinity;
  let lastCullZ = Infinity;
  let lastLooseCount = -1;
  let lastBrokenStorefronts = -1;
  const reachSq = DOOR_VIEW.drawReach ** 2, trimSq = DOOR_VIEW.trimReach ** 2;

  return {
    group,
    update(x, z) {
      const dirty = registry.version !== lastVersion;
      if (dirty) lastVersion = registry.version;
      const moved = (x - lastCullX) ** 2 + (z - lastCullZ) ** 2 > 144;
      const looseCount = looseMotions?.size ?? 0;
      let brokenStorefronts = 0;
      if (storefronts) {
        for (const sf of storefronts.values()) {
          if (sf.impact) brokenStorefronts++;
        }
      }
      if (!dirty && !moved && looseCount === lastLooseCount && brokenStorefronts === lastBrokenStorefronts) return;
      if (moved) {
        lastCullX = x;
        lastCullZ = z;
      }
      lastLooseCount = looseCount;
      lastBrokenStorefronts = brokenStorefronts;
      for (const b of bindings) {
        const dx = b.def.x - x;
        const dz = b.def.z - z;
        const distanceSq = dx * dx + dz * dz, inRange = distanceSq <= reachSq;
        const state = registry.states[b.def.id];
        const broken = Boolean(state?.shattered) || Boolean(b.storefront?.impact) || Boolean(b.def.ownerProp && looseMotions?.has(b.def.ownerProp as Knockable));
        b.root.visible = inRange && !broken;
        if (!b.root.visible) {
          b.lastBroken = broken;
          continue;
        }
        for (const part of b.trim ?? []) part.visible = distanceSq <= trimSq;
        const open = state?.open ?? 0;
        const swingSign = state?.swingSign ?? b.def.swingDir;
        const signedOpen = open * swingSign;
        if (signedOpen === b.lastOpen && broken === b.lastBroken) continue;
        b.lastOpen = signedOpen;
        b.lastBroken = broken;
        const eased = smoothstep(0, 1, open);
        if (b.pivot) {
          b.pivot.rotation.y = doorAngle(b.def, open, swingSign);
          b.pivot.updateMatrix();
          b.root.updateMatrixWorld(true);
        } else if (b.shutterLeaf) {
          const scaleY = Math.max(0.03, 1 - eased * 0.96);
          b.shutterLeaf.scale.y = scaleY;
          b.shutterLeaf.visible = eased < DOOR_SPEC.rollupClearFraction;
          b.shutterLeaf.updateMatrix();
          b.root.updateMatrixWorld(true);
        } else if (b.leftLeaf && b.rightLeaf) {
          const w = b.def.width * 0.5;
          const slide = eased * w * DOOR_SPEC.slideShare;
          b.leftLeaf.position.x = -w * 0.5 - slide;
          b.rightLeaf.position.x = w * 0.5 + slide;
          b.leftLeaf.updateMatrix();
          b.rightLeaf.updateMatrix();
          b.root.updateMatrixWorld(true);
        } else if (b.leftLeaf) {
          b.leftLeaf.position.x = b.def.hingeSide * eased * b.def.width * DOOR_SPEC.slideShare;
          b.leftLeaf.updateMatrix();
          b.root.updateMatrixWorld(true);
        }
      }
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const mat of materials.values()) mat.dispose();
    },
  };
}
