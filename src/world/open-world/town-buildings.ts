import { rigidFixture } from './instance-views.ts';
import { byContour, celled } from '../../render/contour.ts';
import { shadeWallContacts } from './wall-contact.ts';
import { castScreen, screenFinish } from './cast-screen.ts';
import { condenserBox, condenserFinish } from './condenser.ts';
import { onGround } from '../ground-layers.ts';
import { harborApron, paintLoadingZones, paveHarbor } from './harbor-paving.ts';
import { gardenGeometry, gardenMaterial, displayGarden } from './window-gardens.ts';
import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { buildingFaces, buildingFrontage, facadeCharacter, isProceduralBuilding } from '../../../sim/world/building-facade.ts';
import { STOREFRONT, type GlassImpact } from '../../../sim/world/storefront.ts';
import type { Block, BlockKind, World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { buildSkyline, type SkylinePlan } from '../skyline.ts';
import { bakeGrid, planTownTowers, TOWN_TOWERS } from './town-tower-plan.ts';
import { buildTownTowerDetails } from './town-tower-details.ts';
import { createLodFade, LOD_CLASS_ATTRIBUTE } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { surfaceMaps } from '../surfaces.ts';
import { glassLettering, SHOP_INK } from './shop-glass.ts';
import { attachPaneAttributes, PANE_BROKEN_ATTRIBUTE, ROOM_ACTIVITY_ATTRIBUTE, townWindowMaterials } from './town-window-materials.ts';
import { createFacadeGlassHitTest, FACADE_SHOT_REACH, type FacadeShot } from './facade-glass-hit.ts';
import { createGlassShards } from './glass-shards.ts';
import { beachTimber } from './beach-timber.ts';
import { buildHomeInterior } from './home-interiors.ts';
import { signGlow } from './shop-signs.ts';
import { pavingMaterial, shopApronSlab } from './shop-paving.ts';
import { SHOP_INTERIOR, shopInteriorMaterial } from './shop-interiors.ts';
import { buildShopStreet } from './shop-street.ts';
import { planNeonBlades } from './neon-street.ts';
import { SHOPFRONT, planShopStreet, type ShopUnit } from '../../../sim/world/shopfronts.ts';
import { MASONRY_TILE, townMasonry } from './town-masonry.ts';
import { facadeWearTexture, type FacadeWear } from './town-facade-wear.ts';
import { roofline, type RooflineBlock } from './town-roofline.ts';
import { roofDeckMaterial } from '../roof-deck.ts';
import { pieceStanding, pieceWriter, coastalHomeByForm, coastalRoof, roofGeometry, type ArchitecturePart as Piece, type MaterialKey } from './town-architecture.ts';
import { createVitrineGlassRegistry, hollowShellFor, pushHollowShell } from './town-commercial-shell.ts';
import { buildWarehouseNames } from './warehouse-front.ts';
import { BUILDINGS, facade, isFrame, isPane, isWallBackedPane } from './town-building-facades.ts';

export { BUILDINGS };

interface BuildingDetail {
  readonly block: Block;
  readonly facadePanes: readonly Piece[];
  readonly frame: readonly Piece[];
  readonly nearFrame: readonly Piece[];
  readonly centreX: number; readonly centreZ: number; readonly radius: number;
  readonly pieces: readonly Piece[];
  readonly near: readonly Piece[];
}
type Pieces = Record<MaterialKey, Piece[]>;
const empty = (): Pieces => ({ relief: [], condenser: [], garden: [], wall: [], timber: [], stucco: [], brick: [], sign: [], metal: [], deck: [], glass: [], lit: [], roof: [], 'hip-roof': [], 'shed-roof': [], window: [], interior: [], paving: [], crack: [], mark: [], mural: [] });
const palette = (kind: Exclude<BlockKind, 'roadside'>, tone: number): number => {
  const colours = BUILDINGS.walls[kind];
  return colours[Math.min(colours.length - 1, Math.floor(tone * colours.length))] ?? colours[0];
};
export function detailEnds(reach: number): { readonly facade: number; readonly rooms: number } {
  const middle = BUILDINGS.detailFadeMetres / 2;
  return { facade: reach + middle, rooms: Math.min(BUILDINGS.windowReach, reach * BUILDINGS.windowReachShare) + middle };
}
export function detailUploaded(edgeDistance: number, end: number): boolean {
  return edgeDistance < end + BUILDINGS.refreshMetres;
}
export function buildTownBuildings(world: World, exportBuildingSun = false) {
  const group = new THREE.Group(), shell = empty(), detail: BuildingDetail[] = [];
  const plan: SkylinePlan = { boxes: [], streetBlocks: [], spires: [], billboards: [] };
  const occupiedPanes = new WeakSet<Piece>();
  const contactWalls = new Map<Piece, readonly Piece[]>();
  const windowParts = new Map<Piece, Piece>();
  const vitrineGlass = createVitrineGlassRegistry(world);
  const towerLayout = planTownTowers(world);
  const shops = planShopStreet(world);
  const neonSigns = planNeonBlades(shops.units);
  const shopStreet = buildShopStreet(world);
  group.add(shopStreet.group);
  const interior = shopInteriorMaterial();
  const towerDetails = buildTownTowerDetails(towerLayout);
  group.add(towerDetails.group);
  if (!exportBuildingSun) group.add(buildWarehouseNames(world));
  const stripes: Piece[] = [];
  let homeCount = 0;
  for (const block of world.blocks) {
    const apron = harborApron(world, block);
    if (apron) paveHarbor(apron, shell.paving, stripes);
    if (!isProceduralBuilding(block)) continue;
    const { kind, tone } = block;
    const frontage = buildingFrontage(world, block);
    const { x, z, width: w, depth: d, height, form, yaw: face } = frontage;
    const look = world.facades.get(block);
    const home = kind === 'house' ? coastalHomeByForm(form) : null;
    const tint = new THREE.Color(home?.walls ?? palette(kind, tone))
      .multiply(new THREE.Color(BUILDINGS.finishTints[look?.finish ?? 0] ?? BUILDINGS.finishTints[0])).getHex();
    const hollowWall = hollowShellFor(world, block);
    const homePlan = world.homes.get(block);
    const rooms = homePlan && home ? buildHomeInterior(homePlan, home, form, tint, homeCount++) : null;
    const firedBrick = (kind === 'warehouse' || kind === 'shop') && (look?.finish ?? 0) % 2 === 1;
    const finish = firedBrick ? 'brick' : kind === 'house' || ((kind === 'office' || kind === 'cafe') && (look?.finish ?? 0) % 2 === 0) ? 'stucco' : 'wall';
    if (rooms) {
      for (const part of rooms.porch) shell[part.kind].push(part);
      for (const piece of rooms.shell) shell[finish].push({ ...piece, kind: finish });
    } else if (hollowWall) {
      pushHollowShell(shell[finish], hollowWall, finish, height, tint);
    } else {
      shell[finish].push({ kind: finish, x, y: height / 2, z, yaw: 0, size: [w, height, d], tint });
    }
    let reserved: RooflineBlock['reserved'];
    const placed = towerLayout.sections.get(block);
    if (placed) {
      const punched = facadeCharacter(kind, tone) === 'punched';
      plan.boxes.push(...placed.map((section) => ({ ...section, punched })));
      const [base] = placed;
      if (base) reserved = { x: base.x, z: base.z, width: base.width, depth: base.depth };
      const crown = placed[placed.length - 1];
      if (crown) {
        const roofRandom = seededRandom(Math.round(x * 131 + z * 977) ^ Math.round(tone * 0x9e3779b1));
        const parts = roofline(roofRandom, { kind, x: crown.x, z: crown.z, width: crown.width, depth: crown.depth, height: crown.base + crown.height, face, tint: BUILDINGS.upperRoofTint });
        for (const part of parts) shell[part.kind].push(part);
      }
      const width = Math.min(w * 0.22, 9), depth = Math.min(d * 0.3, 10);
      shell.metal.push({ kind: 'metal', x: x + w * 0.29, y: height + 1.3, z, yaw: 0, size: [width, 2.6, depth], tint: BUILDINGS.roof });
    }
    if (home) {
      const parts: Piece[] = [];
      coastalRoof(parts, home, x, z, height, face, w, d);
      for (const part of parts) shell[part.kind].push(part);
    } else if (kind === 'cafe') {
      const [rise, shedRise, margin] = BUILDINGS.cafeRoof;
      const style = form % 2 === 0 ? 'roof' : 'shed-roof';
      shell[style].push({ kind: style, x, z, y: height, yaw: 0, size: [w + margin, style === 'roof' ? rise : shedRise, d + margin], tint: BUILDINGS.cafeRoofTints[style === 'roof' ? 0 : 1] });
    } else if (kind === 'warehouse' && tone > 0.44) shell.roof.push({ kind: 'roof', x, y: height - 0.08, z, yaw: w > d ? Math.PI / 2 : 0, size: [Math.min(w, d) + 0.55, BUILDINGS.warehouseRoof, Math.max(w, d) + 0.55], tint: BUILDINGS.roof });
    else {
      shell.deck.push({ kind: 'deck', x, y: height - 0.02, z, yaw: 0, size: [w + 0.34, 0.28, d + 0.34], tint: BUILDINGS.roof });
      const roofRandom = seededRandom(Math.round(x * 131 + z * 977) ^ Math.round(tone * 0x9e3779b1));
      if (!towerLayout.sites.has(block)) {
        for (const part of roofline(roofRandom, { kind, x, z, width: w, depth: d, height, face, tint, reserved })) shell[part.kind].push(part);
      }
    }
    const pieces: Piece[] = [...(rooms?.front ?? [])], near: Piece[] = [...(rooms?.interior ?? [])];
    for (const [quarter, side] of buildingFaces(frontage).entries()) {
      const units = world.standaloneInteriors.has(block) ? null : (shops.faces.get(block)?.get(quarter) ?? null);
      const signs = neonSigns.filter(({ unit }) => unit.face.block === block && unit.face.quarter === quarter).map(({ along }) => along);
      facade(pieces, near, windowParts, vitrineGlass, world, block, frontage, side, quarter, tint, units, signs);
      const apron = shops.aprons.get(block)?.get(quarter);
      if (apron) shell.paving.push(shopApronSlab(apron, BUILDINGS.apronTint));
    }
    const baseWall = !rooms && !hollowWall && finish === 'wall' ? shell.wall.at(-1) : undefined;
    if (baseWall) contactWalls.set(baseWall, pieces);
    if (!placed && !towerLayout.sites.has(block)) {
      const activePane = pieces.find((piece) => isPane(piece.kind));
      if (activePane) occupiedPanes.add(activePane);
    }
    detail.push({
      block, centreX: x, centreZ: z, radius: Math.hypot(w, d) / 2, pieces,
      near: exportBuildingSun ? near : displayGarden(near, homePlan, form),
      facadePanes: pieces.filter((piece) => isWallBackedPane(piece, block)),
      frame: pieces.filter(isFrame), nearFrame: near.filter(isFrame),
    });
  }
  const grid = bakeGrid(plan.boxes.length);
  const skyline = plan.boxes.length > 0 ? buildSkyline(plan, {
    ...TOWN_TOWERS.bake,
    ...grid,
  }) : null;
  if (skyline) group.add(skyline);
  const { lit, glass, displayGlass, paneDay, paneSeconds, signs } = townWindowMaterials(homeCount, interior);
  const roofing = new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 1, 1), roughness: 0.86 });
  const makeDecal = (kind: FacadeWear): THREE.MeshStandardMaterial => {
    const { opacity, fade } = BUILDINGS.decal[kind];
    const material = new THREE.MeshStandardMaterial({
      map: facadeWearTexture(kind), transparent: true, opacity, depthWrite: false, roughness: 0.85,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWearFade = { value: new THREE.Vector2(...fade) };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uWearFade;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= 1.0 - smoothstep(uWearFade.x, uWearFade.y, length(vViewPosition));');
    };
    return material;
  };
  const glassBursts = BUILDINGS.facadeShardSeeds.map((seed) => ({
    ...createGlassShards(seed, BUILDINGS.facadeShardCount, 'away-from-wall'),
    start: 0, width: 0, height: 0, impact: null as GlassImpact | null,
  }));
  const overlays: THREE.Object3D[] = glassBursts.map(({ mesh }) => mesh);
  group.add(...overlays);
  overlays.push(...shopStreet.overlays);
  const mats: Record<MaterialKey, THREE.Material> = {
    relief: screenFinish(), condenser: condenserFinish(), sign: signs,
    wall: townMasonry(),
    stucco: townMasonry(MASONRY_TILE.stucco, 'stucco'),
    brick: townMasonry(MASONRY_TILE.brick, 'brick'),
    metal: new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.42 }),
    deck: roofDeckMaterial(),
    glass,
    lit,
    roof: roofing, 'hip-roof': roofing, 'shed-roof': roofing,
    window: displayGlass,
    interior: interior.material,
    crack: makeDecal('crack'), mark: makeDecal('mark'), mural: makeDecal('mural'),
    garden: gardenMaterial(paneSeconds), paving: pavingMaterial(), timber: beachTimber(),
  };
  const box = new THREE.BoxGeometry(), decal = new THREE.PlaneGeometry();
  const roofs = { roof: roofGeometry('roof'), 'hip-roof': roofGeometry('hip-roof'), 'shed-roof': roofGeometry('shed-roof') };
  const { pack, write } = pieceWriter(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const fade = createLodFade(BUILDINGS.detailFadeMetres, 0);
  const fading = (source: THREE.Material): THREE.Material => {
    const material = source.clone();
    material.onBeforeCompile = source.onBeforeCompile;
    material.customProgramCacheKey = source.customProgramCacheKey;
    return fade.apply(material, 'near', true);
  };
  const detailMats = new Map<MaterialKey, THREE.Material>();
  const make = (kind: MaterialKey, count: number, distant: boolean, cells = 1): THREE.InstancedMesh => {
    const isDecal = kind === 'crack' || kind === 'mark' || kind === 'mural';
    const shared = kind === 'relief' ? castScreen() : kind === 'condenser' ? condenserBox() : kind === 'garden' ? gardenGeometry() : kind === 'roof' || kind === 'hip-roof' || kind === 'shed-roof' ? roofs[kind] : isDecal || kind === 'sign' || kind === 'interior' ? decal : box;
    const pane = isPane(kind);
    const geometry = distant && !pane && kind !== 'window' ? celled(shared, cells) : shared.clone();
    let material = mats[kind];
    if (!distant) {
      material = detailMats.get(kind) ?? fading(material);
      detailMats.set(kind, material);
      geometry.setAttribute(LOD_CLASS_ATTRIBUTE, new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage));
    }
    if (pane || kind === 'window') attachPaneAttributes(geometry, count, pane);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = `Town ${distant ? 'shell' : 'detail'} ${kind}`;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = !isDecal && distant && (kind === 'wall' || kind === 'timber' || kind === 'stucco' || kind === 'brick' || kind === 'metal' || kind === 'deck' || shared !== box);
    if (isDecal) {
      overlays.push(mesh);
      mesh.layers.set(UNREFLECTED_LAYER);
    } else if (!distant && kind !== 'lit' && kind !== 'sign' && kind !== 'window') {
      mesh.layers.set(UNREFLECTED_LAYER);
    }
    if (!distant) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    }
    group.add(mesh);
    return mesh;
  };
  if (stripes.length) group.add(onGround(paintLoadingZones(stripes), 'paint'));
  const keys = Object.keys(shell) as MaterialKey[];
  const batches = new Map<MaterialKey, THREE.InstancedMesh>();
  for (const key of keys) {
    for (const { cells, items } of byContour(shell[key], pieceStanding)) {
      const mesh = buildingSunSource(make(key, items.length, true, cells));
      if (key === 'wall' && !exportBuildingSun) shadeWallContacts(mesh, items, contactWalls);
      if (!exportBuildingSun && mesh.castShadow) rigidFixture(mesh, 'aWallPage');
      if (key === 'paving') onGround(mesh, 'lot');
      write(mesh, 0, pack(items));
    }
    if (exportBuildingSun) {
      const architectural = key !== 'relief' && key !== 'garden' && key !== 'crack' && key !== 'mark' && key !== 'mural' && key !== 'sign' && key !== 'window' && !isPane(key);
      if (architectural) {
        const staticParts = detail.flatMap(({ pieces, near }) => [...pieces, ...near]).filter(({ kind }) => kind === key);
        if (staticParts.length > 0) {
          const mesh = buildingSunSource(make(key, staticParts.length, true));
          write(mesh, 0, pack(staticParts));
        }
      }
      continue;
    }
    const counts = detail.map((building) => building.pieces.filter((piece) => piece.kind === key).length).sort((a, b) => b - a);
    const roomCounts = detail.map((building) => building.near.filter((piece) => piece.kind === key).length).sort((a, b) => b - a);
    const capacity = counts.slice(0, BUILDINGS.maxDetailedBlocks).reduce((sum, count) => sum + count, 0)
      + roomCounts.slice(0, BUILDINGS.maxWindowBlocks).reduce((sum, count) => sum + count, 0);
    if (capacity > 0) batches.set(key, make(key, capacity, false));
  }
  const skylineFacade = skyline?.getObjectByName('Skyline facades');
  const towerMaterial = skylineFacade instanceof THREE.InstancedMesh && skylineFacade.material instanceof THREE.ShaderMaterial ? skylineFacade.material : null;
  const litDetail = detailMats.get('lit');
  const litMaterials = [lit, ...(litDetail instanceof THREE.MeshStandardMaterial ? [litDetail] : [])];
  let lastX = Infinity, lastZ = Infinity, lastFacade = -1, lastRooms = -1;
  const close: { building: BuildingDetail; distance: number }[] = [];
  const visible: { building: BuildingDetail; rooms: boolean }[] = [];
  const packDetails = (parts: readonly Piece[]) => {
    const grouped = new Map<MaterialKey, Piece[]>();
    for (const piece of parts) {
      const group = grouped.get(piece.kind);
      if (group) group.push(piece);
      else grouped.set(piece.kind, [piece]);
    }
    return Array.from(grouped, ([kind, pieces]) => ({ kind, pieces, data: pack(pieces) }));
  };
  const packed = new WeakMap<readonly Piece[], ReturnType<typeof packDetails>>();
  const uploadedWindows = new Map<Piece, number>();
  const brokenPanes = new WeakSet<Piece>();
  const markBroken = (piece: Piece): void => {
    brokenPanes.add(piece);
    const mesh = batches.get(piece.kind);
    const index = uploadedWindows.get(piece);
    if (!mesh || index === undefined) return;
    if (piece.kind === 'crack') {
      mesh.setMatrixAt(index, hidden);
      mesh.instanceMatrix.addUpdateRange(index * 16, 16);
      mesh.instanceMatrix.needsUpdate = true;
    } else {
      const broken = mesh.geometry.getAttribute(PANE_BROKEN_ATTRIBUTE) as THREE.InstancedBufferAttribute;
      broken.setX(index, 1);
      broken.addUpdateRange(index, 1);
      broken.needsUpdate = true;
    }
  };
  vitrineGlass.sync(markBroken);
  const testGlassHit = createFacadeGlassHitTest();
  let nextBurst = 0;
  const lodShows = (piece: Piece, end: number): boolean =>
    Math.hypot(piece.x - fade.centre.value.x, piece.z - fade.centre.value.y) < end;
  return {
    group, overlays, shopGroup: shopStreet.group,
    breakFacadeGlass(shot: FacadeShot, seconds: number) {
      const { tx, ty, tz } = shot;
      for (const { building, rooms } of visible) {
        const { minX, minZ, maxX, maxZ, height: blockHeight } = building.block;
        if (tx < minX - FACADE_SHOT_REACH || tx > maxX + FACADE_SHOT_REACH ||
            tz < minZ - FACADE_SHOT_REACH || tz > maxZ + FACADE_SHOT_REACH || ty < 0 || ty > blockHeight) continue;
        const panes: Piece[] = [];
        for (const piece of building.facadePanes) {
          if (brokenPanes.has(piece)) continue;
          if (lodShows(piece, fade.ends.value.x)) panes.push(piece);
          const display = windowParts.get(piece);
          if (rooms && display?.kind === 'window' && lodShows(display, fade.ends.value.y)) panes.push(display);
        }
        if (panes.length === 0) continue;
        const frame = rooms
          ? [...building.frame, ...building.nearFrame.filter((piece) => lodShows(piece, fade.ends.value.y))]
          : building.frame;
        const hit = testGlassHit(shot, panes, frame);
        if (!hit) continue;
        const { pane } = hit;
        if (!uploadedWindows.has(pane)) continue;
        markBroken(pane);
        const other = windowParts.get(pane);
        if (other) markBroken(other);
        const nx = Math.sin(pane.yaw), nz = Math.cos(pane.yaw);
        const [width, height] = pane.size;
        const bottom = pane.y - height / 2;
        const dx = tx - shot.ox, dz = tz - shot.oz;
        const length = Math.hypot(dx, ty - shot.oy, dz);
        const burst = glassBursts[nextBurst];
        nextBurst = (nextBurst + 1) % glassBursts.length;
        if (burst) {
          const u = (hit.x - pane.x) * nz - (hit.z - pane.z) * nx;
          const clearance = BUILDINGS.facadeShardClearance;
          burst.mesh.position.set(hit.x - nz * u + nx * clearance, bottom, hit.z + nx * u + nz * clearance);
          burst.mesh.rotation.y = pane.yaw;
          burst.mesh.updateMatrix(); burst.mesh.updateMatrixWorld(true);
          burst.start = seconds;
          burst.width = width; burst.height = height;
          burst.impact = {
            u,
            y: hit.y - bottom,
            inwardSpeed: Math.abs(dx * nx + dz * nz) / length * STOREFRONT.shotShardSpeed,
            lateralSpeed: (dx * nz - dz * nx) / length * STOREFRONT.shotShardSpeed,
          };
        }
        return hit;
      }
      return null;
    },
    update(x: number, z: number, reach: number, daylight: number, seconds: number, clouds: number) {
      towerDetails.update(seconds);
      shopStreet.update(x, z, seconds);
      interior.glow.value = daylight * SHOP_INTERIOR.dayGlow + (1 - daylight) * SHOP_INTERIOR.nightGlow;
      const signDetail = detailMats.get('sign');
      if (signDetail instanceof THREE.MeshStandardMaterial) signDetail.emissiveIntensity = signGlow(daylight);
      for (const burst of glassBursts) burst.update(seconds - burst.start, burst.impact, burst.width, burst.height);
      paneDay.value = daylight;
      paneSeconds.value = seconds;
      const glow = (1 - daylight) * BUILDINGS.litNightIntensity + daylight * BUILDINGS.litDayIntensity;
      for (const material of litMaterials) material.emissiveIntensity = glow;
      const ends = detailEnds(reach);
      fade.follow(x, z);
      fade.setEnds(ends.facade, ends.rooms);
      if (towerMaterial) {
        const day = towerMaterial.uniforms.uDaylight;
        if (day) day.value = daylight;
        const clock = towerMaterial.uniforms.uTowerSeconds;
        const cover = towerMaterial.uniforms.uTowerClouds;
        if (clock) clock.value = seconds;
        if (cover) cover.value = clouds;
      }
      const uploaded = fade.extent.high;
      if (uploaded.x === lastFacade && uploaded.y === lastRooms && (x - lastX) ** 2 + (z - lastZ) ** 2 < BUILDINGS.refreshMetres ** 2) return;
      lastX = x; lastZ = z; lastFacade = uploaded.x; lastRooms = uploaded.y;
      close.length = 0;
      for (const building of detail) {
        const distance = Math.hypot(building.centreX - x, building.centreZ - z) - building.radius;
        if (detailUploaded(distance, uploaded.x)) close.push({ building, distance });
      }
      close.sort((a, b) => a.distance - b.distance);
      let count = 0;
      let changed = false;
      let windows = 0;
      for (const { building, distance } of close.slice(0, BUILDINGS.maxDetailedBlocks)) {
        const rooms = windows < BUILDINGS.maxWindowBlocks && building.near.length > 0 && detailUploaded(distance, uploaded.y);
        const previous = visible[count];
        if (previous?.building !== building || previous.rooms !== rooms) {
          visible[count] = { building, rooms };
          changed = true;
        }
        count++;
        if (rooms) windows++;
      }
      if (!changed && visible.length === count) return;
      visible.length = count;
      uploadedWindows.clear();
      for (const mesh of batches.values()) mesh.count = 0;
      const upload = (parts: readonly Piece[], lodClass: number): void => {
        let groups = packed.get(parts);
        if (!groups) {
          groups = packDetails(parts);
          packed.set(parts, groups);
        }
        for (const { kind, pieces, data } of groups) {
          const mesh = batches.get(kind);
          if (!mesh) continue;
          const start = mesh.count;
          write(mesh, start, data);
          mesh.count += pieces.length;
          mesh.geometry.getAttribute(LOD_CLASS_ATTRIBUTE).array.fill(lodClass, start, mesh.count);
          if (!isPane(kind) && kind !== 'window' && kind !== 'crack') continue;
          const ink = mesh.geometry.getAttribute(SHOP_INK);
          const activity = mesh.geometry.getAttribute(ROOM_ACTIVITY_ATTRIBUTE);
          const broken = mesh.geometry.getAttribute(PANE_BROKEN_ATTRIBUTE);
          let index = start;
          for (const piece of pieces) {
            if (kind === 'crack') {
              if (brokenPanes.has(piece)) mesh.setMatrixAt(index, hidden);
            } else {
              if (kind === 'window') ink.setX(index, glassLettering.get(piece) ?? 0);
              else activity.setX(index, Number(occupiedPanes.has(piece)));
              broken.setX(index, Number(brokenPanes.has(piece)));
            }
            uploadedWindows.set(piece, index++);
          }
        }
      };
      for (const { building, rooms } of visible) {
        upload(building.pieces, 0);
        if (rooms) upload(building.near, 1);
      }
      for (const mesh of batches.values()) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        for (const attributeName of [LOD_CLASS_ATTRIBUTE, ROOM_ACTIVITY_ATTRIBUTE, PANE_BROKEN_ATTRIBUTE, SHOP_INK]) {
          const attribute = mesh.geometry.getAttribute(attributeName);
          if (!(attribute instanceof THREE.InstancedBufferAttribute)) continue;
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, mesh.count);
          attribute.needsUpdate = true;
        }
        if (mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
      }
    },
  };
}
