import * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';
import { COMMERCIAL_INTERIOR, type LobbyRoom, type ShopRoom } from '../../../sim/world/commercial-interiors.ts';
import { doorAngle, DOOR_SPEC, type DoorDef } from '../../../sim/world/doors.ts';
import type { World } from '../../../sim/world/world.ts';
import type { InteriorLampAnchor } from './interior-lights.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';
import { buildLobbyRoomBoxes, buildShopRoomBoxes, type KitBox, type KitBucket } from './shop-interior-kits.ts';

const SHOP_INTERIOR_VIEW = {
  roomReach: 52,
  refreshMetres: 14,
  doorReach: 115,
  frameColor: 0x2d3236,
  lobbyFrameColor: 0x3b4046,
  kioskColor: 0x5c6268,
  kioskCap: 0x3b4045,
  elevDoorColor: 0x9aa4ac,
  elevLedColor: 0x64f0b4,
  brass: 0xc8a464,
  maxMatte: 6400,
  maxMetal: 2200,
  maxGlass: 640,
  maxLamps: 720,
} as const;

interface PlacedRoom {
  readonly cx: number;
  readonly cz: number;
  readonly boxes: readonly KitBox[];
}

interface ManagedDoorEntry {
  readonly def: DoorDef;
  readonly isLobby: boolean;
}

export interface ShopInteriorViews {
  readonly group: THREE.Group;
  readonly lamps: readonly InteriorLampAnchor[];
  update(x: number, z: number): void;
  dispose(): void;
}

const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scl = new THREE.Vector3();
const mat4 = new THREE.Matrix4();
const up = new THREE.Vector3(0, 1, 0);
const tmpColor = new THREE.Color();

function makeDynamicBatch(name: string, geo: THREE.BufferGeometry, mat: THREE.Material, capacity: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, capacity));
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

function uploadBatch(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.visible = count > 0;
  if (count <= 0) return;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, count * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.clearUpdateRanges();
    mesh.instanceColor.addUpdateRange(0, count * 3);
    mesh.instanceColor.needsUpdate = true;
  }
}

function composePart(x: number, y: number, z: number, yaw: number, w: number, h: number, d: number): THREE.Matrix4 {
  pos.set(x, y, z);
  quat.setFromAxisAngle(up, yaw);
  scl.set(w, h, d);
  return mat4.compose(pos, quat, scl);
}

function buildStaticKiosksAndElevators(lobbies: readonly LobbyRoom[], geo: THREE.BoxGeometry): {
  readonly group: THREE.Group;
  readonly materials: THREE.Material[];
} {
  const group = new THREE.Group();
  group.name = 'Commercial elevators and roof kiosks';
  const matteMat = interiorSurface(0xffffff, 0.78, 0.12);
  const metalMat = interiorSurface(0xffffff, 0.32, 0.72);
  const ledMat = interiorLamp(SHOP_INTERIOR_VIEW.elevLedColor, 1.3);

  const matteItems: { matrix: THREE.Matrix4; color: number }[] = [];
  const metalItems: { matrix: THREE.Matrix4; color: number }[] = [];
  const ledItems: THREE.Matrix4[] = [];

  const pushStatic = (list: { matrix: THREE.Matrix4; color: number }[], x: number, y: number, z: number, yaw: number, w: number, h: number, d: number, color: number): void => {
    list.push({ matrix: composePart(x, y, z, yaw, w, h, d).clone(), color });
  };

  for (const lobby of lobbies) {
    const k = lobby.kioskSolid;
    const kw = k.maxX - k.minX;
    const kh = k.maxY - k.minY;
    const kd = k.maxZ - k.minZ;
    const kx = (k.minX + k.maxX) * 0.5;
    const kz = (k.minZ + k.maxZ) * 0.5;
    pushStatic(matteItems, kx, k.minY + kh * 0.5, kz, 0, kw, kh, kd, SHOP_INTERIOR_VIEW.kioskColor);
    pushStatic(matteItems, kx, k.maxY + 0.07, kz, 0, kw + 0.16, 0.14, kd + 0.16, SHOP_INTERIOR_VIEW.kioskCap);

    for (const st of [lobby.lobbyElevator, lobby.roofElevator]) {
      const sin = Math.sin(st.yaw);
      const cos = Math.cos(st.yaw);
      const local = (u: number, y: number, v: number) => ({
        x: st.x + u * cos + v * sin,
        y: st.y + y,
        z: st.z - u * sin + v * cos,
      });
      const f = local(0, 1.18, -0.02);
      pushStatic(metalItems, f.x, f.y, f.z, st.yaw, 1.66, 2.36, 0.14, SHOP_INTERIOR_VIEW.lobbyFrameColor);
      for (const side of [-1, 1]) {
        const d = local(side * 0.36, 1.13, 0.04);
        pushStatic(metalItems, d.x, d.y, d.z, st.yaw, 0.7, 2.24, 0.06, SHOP_INTERIOR_VIEW.elevDoorColor);
      }
      const btn = local(0.95, 1.18, 0.05);
      pushStatic(metalItems, btn.x, btn.y, btn.z, st.yaw, 0.14, 0.24, 0.06, SHOP_INTERIOR_VIEW.frameColor);
      const led = local(0.95, 1.18, 0.08);
      ledItems.push(composePart(led.x, led.y, led.z, st.yaw, 0.055, 0.055, 0.03).clone());
    }
  }

  const bake = (name: string, mat: THREE.Material, items: { matrix: THREE.Matrix4; color: number }[]): void => {
    if (items.length === 0) return;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    mesh.name = name;
    items.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix);
      mesh.setColorAt(i, tmpColor.setHex(item.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  };

  bake('Rooftop elevator kiosks', matteMat, matteItems);
  bake('Elevator frames and doors', metalMat, metalItems);
  if (ledItems.length > 0) {
    const leds = new THREE.InstancedMesh(geo, ledMat, ledItems.length);
    leds.name = 'Elevator call LEDs';
    ledItems.forEach((m, i) => leds.setMatrixAt(i, m));
    leds.instanceMatrix.needsUpdate = true;
    group.add(leds);
  }
  return { group, materials: [matteMat, metalMat, ledMat] };
}

export function buildShopInteriorViews(world: World): ShopInteriorViews {
  const group = new THREE.Group();
  group.name = 'Commercial shop and lobby interiors';
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  const matteMat = interiorSurface(0xffffff, 0.84, 0.04, undefined, undefined, 'wall');
  const metalMat = interiorSurface(0xffffff, 0.36, 0.65, undefined, undefined, 'metal');
  const glassMat = interiorGlass(0xb8d4da, 0.15);
  glassMat.side = THREE.FrontSide;
  const lampMat = interiorLamp(0xffffff, 1.1);
  const doorFrameMat = interiorSurface(0xffffff, 0.42, 0.56, undefined, undefined, 'metal');
  const doorGlassMat = interiorGlass(0x9cb8be, 0.24);
  doorGlassMat.side = THREE.FrontSide;

  const batches: Record<KitBucket, THREE.InstancedMesh> = {
    matte: makeDynamicBatch('Commercial interior matte', boxGeo, matteMat, SHOP_INTERIOR_VIEW.maxMatte),
    metal: makeDynamicBatch('Commercial interior metal', boxGeo, metalMat, SHOP_INTERIOR_VIEW.maxMetal),
    glass: makeDynamicBatch('Commercial interior glass', boxGeo, glassMat, SHOP_INTERIOR_VIEW.maxGlass),
    lamps: makeDynamicBatch('Commercial interior lamps', boxGeo, lampMat, SHOP_INTERIOR_VIEW.maxLamps),
  };
  group.add(batches.matte, batches.metal, batches.glass, batches.lamps);

  const staticElevs = buildStaticKiosksAndElevators(world.commercialInteriors.lobbies, boxGeo);
  group.add(staticElevs.group);

  const rooms: PlacedRoom[] = [];
  const lamps: InteriorLampAnchor[] = [];
  for (const shop of world.commercialInteriors.shops) {
    const boxes: KitBox[] = [];
    buildShopRoomBoxes(shop, boxes, lamps);
    const uMid = (shop.uMin + shop.uMax) * 0.5;
    const vMid = -(COMMERCIAL_INTERIOR.wall + shop.depth) * 0.5;
    const sin = Math.sin(shop.yaw);
    const cos = Math.cos(shop.yaw);
    rooms.push({ cx: shop.x + uMid * cos + vMid * sin, cz: shop.z - uMid * sin + vMid * cos, boxes });
  }
  for (const lobby of world.commercialInteriors.lobbies) {
    if (!lobby.hasOwnLobby) continue;
    const boxes: KitBox[] = [];
    buildLobbyRoomBoxes(lobby, boxes, lamps);
    const uMid = (lobby.uMin + lobby.uMax) * 0.5;
    const vMid = -(COMMERCIAL_INTERIOR.wall + lobby.depth) * 0.5;
    const sin = Math.sin(lobby.yaw);
    const cos = Math.cos(lobby.yaw);
    rooms.push({ cx: lobby.faceX + uMid * cos + vMid * sin, cz: lobby.faceZ - uMid * sin + vMid * cos, boxes });
  }

  const doors: ManagedDoorEntry[] = [];
  for (const def of world.doors.defs) {
    if (def.visual !== 'external' || !def.tag) continue;
    if (def.tag.startsWith('shop:') && def.kind === 'hinged') {
      doors.push({ def, isLobby: false });
    } else if (def.tag.startsWith('lobby:')) {
      doors.push({ def, isLobby: true });
    }
  }

  const doorPanes = makeDynamicBatch('Commercial door panes', boxGeo, doorGlassMat, Math.max(1, doors.length * 2));
  const doorFrames = makeDynamicBatch('Commercial door frames', boxGeo, doorFrameMat, Math.max(1, doors.length * 10));
  group.add(doorPanes, doorFrames);

  let lastRoomX = Infinity;
  let lastRoomZ = Infinity;
  let lastDoorX = Infinity;
  let lastDoorZ = Infinity;
  let lastDoorVersion = -1;
  const nearDoors: ManagedDoorEntry[] = [];
  const nearOpens: number[] = [];

  const updateDoors = (x: number, z: number): void => {
    const moved = (x - lastDoorX) ** 2 + (z - lastDoorZ) ** 2 > SHOP_INTERIOR_VIEW.refreshMetres ** 2;
    const versionChanged = world.doors.version !== lastDoorVersion;
    if (!moved && !versionChanged) return;
    if (moved) {
      lastDoorX = x;
      lastDoorZ = z;
      nearDoors.length = 0;
      nearOpens.length = 0;
      const r2 = SHOP_INTERIOR_VIEW.doorReach ** 2;
      for (const entry of doors) {
        if ((entry.def.x - x) ** 2 + (entry.def.z - z) ** 2 < r2) {
          nearDoors.push(entry);
          nearOpens.push(-2);
        }
      }
    } else {
      let anyChanged = false;
      for (let i = 0; i < nearDoors.length; i++) {
        const entry = nearDoors[i];
        if (!entry) continue;
        const st = world.doors.states[entry.def.id];
        const key = st?.shattered ? -3 : (st?.open ?? 0) * (st?.swingSign ?? entry.def.swingDir);
        if (key !== nearOpens[i]) {
          anyChanged = true;
          break;
        }
      }
      if (!anyChanged) {
        lastDoorVersion = world.doors.version;
        return;
      }
    }
    lastDoorVersion = world.doors.version;

    let paneCount = 0;
    let frameCount = 0;
    const pushPane = (px: number, py: number, pz: number, yaw: number, w: number, h: number, d: number): void => {
      if (paneCount >= doorPanes.instanceMatrix.count) return;
      doorPanes.setMatrixAt(paneCount, composePart(px, py, pz, yaw, w, h, d));
      doorPanes.setColorAt(paneCount, tmpColor.setHex(0xffffff));
      paneCount++;
    };
    const pushFrame = (px: number, py: number, pz: number, yaw: number, w: number, h: number, d: number, color: number): void => {
      if (frameCount >= doorFrames.instanceMatrix.count) return;
      doorFrames.setMatrixAt(frameCount, composePart(px, py, pz, yaw, w, h, d));
      doorFrames.setColorAt(frameCount, tmpColor.setHex(color));
      frameCount++;
    };

    for (let i = 0; i < nearDoors.length; i++) {
      const entry = nearDoors[i];
      if (!entry) continue;
      const { def, isLobby } = entry;
      const st = world.doors.states[def.id];
      const frameColor = isLobby ? SHOP_INTERIOR_VIEW.lobbyFrameColor : SHOP_INTERIOR_VIEW.frameColor;
      if (st?.shattered) {
        nearOpens[i] = -3;
        const sin = Math.sin(def.yaw);
        const cos = Math.cos(def.yaw);
        pushFrame(def.x, def.y + def.height - 0.04, def.z, def.yaw, def.width, 0.08, 0.06, frameColor);
        for (const side of [-1, 1]) {
          const su = side * (def.width * 0.5 - 0.035);
          pushFrame(def.x + su * cos, def.y + def.height * 0.5, def.z - su * sin, def.yaw, 0.07, def.height, 0.06, frameColor);
        }
        continue;
      }
      const open = st?.open ?? 0;
      const swingSign = st?.swingSign ?? def.swingDir;
      nearOpens[i] = open * swingSign;
      const eased = smoothstep(0, 1, open);

      if (def.kind === 'sliding' && def.doubleLeaf) {
        const leafW = def.width * 0.5;
        const exposed = Math.max(0.06, leafW * (1 - eased * DOOR_SPEC.slideShare));
        const offset = leafW - exposed * 0.5;
        const sin = Math.sin(def.yaw);
        const cos = Math.cos(def.yaw);
        for (const side of [-1, 1]) {
          const u = side * offset;
          const cx = def.x + u * cos;
          const cz = def.z - u * sin;
          const stile = Math.min(0.06, exposed * 0.2);
          const paneW = Math.max(0.02, exposed - stile * 2);
          pushPane(cx, def.y + def.height * 0.52, cz, def.yaw, paneW, def.height - 0.22, 0.024);
          pushFrame(cx, def.y + 0.07, cz, def.yaw, exposed, 0.14, 0.05, frameColor);
          pushFrame(cx, def.y + def.height - 0.04, cz, def.yaw, exposed, 0.08, 0.05, frameColor);
          for (const end of [-1, 1]) {
            const su = u + end * (exposed - stile) * 0.5;
            pushFrame(def.x + su * cos, def.y + def.height * 0.5, def.z - su * sin, def.yaw, stile, def.height, 0.05, frameColor);
          }
        }
      } else {
        const angle = doorAngle(def, open, swingSign);
        const hx = def.hingeSide * def.width * 0.5;
        const dx = -hx;
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const lx = hx + dx * ca;
        const lz = -dx * sa;
        const sin = Math.sin(def.yaw);
        const cos = Math.cos(def.yaw);
        const cx = def.x + lx * cos + lz * sin;
        const cz = def.z - lx * sin + lz * cos;
        const leafYaw = def.yaw + angle;
        const lSin = Math.sin(leafYaw);
        const lCos = Math.cos(leafYaw);
        const stile = 0.07;
        const paneW = Math.max(0.1, def.width - stile * 2);
        pushPane(cx, def.y + (def.height + 0.14) * 0.5, cz, leafYaw, paneW, def.height - 0.26, 0.024);
        pushFrame(cx, def.y + 0.1, cz, leafYaw, def.width, 0.2, 0.05, SHOP_INTERIOR_VIEW.brass);
        pushFrame(cx, def.y + def.height - 0.04, cz, leafYaw, def.width, 0.08, 0.05, frameColor);
        for (const side of [-1, 1]) {
          const su = side * (def.width - stile) * 0.5;
          pushFrame(cx + su * lCos, def.y + def.height * 0.5, cz - su * lSin, leafYaw, stile, def.height, 0.05, frameColor);
        }
        const hu = -def.hingeSide * (def.width * 0.5 - 0.14);
        pushFrame(cx + hu * lCos, def.y + 1.02, cz - hu * lSin, leafYaw, 0.036, 0.28, 0.12, SHOP_INTERIOR_VIEW.brass);
      }
    }

    uploadBatch(doorPanes, paneCount);
    uploadBatch(doorFrames, frameCount);
  };

  return {
    group,
    lamps,
    update(x, z) {
      updateDoors(x, z);
      if ((x - lastRoomX) ** 2 + (z - lastRoomZ) ** 2 < SHOP_INTERIOR_VIEW.refreshMetres ** 2) return;
      lastRoomX = x;
      lastRoomZ = z;
      const counts: Record<KitBucket, number> = { matte: 0, metal: 0, glass: 0, lamps: 0 };
      const r2 = SHOP_INTERIOR_VIEW.roomReach ** 2;
      const near: { room: PlacedRoom; d2: number }[] = [];
      for (const room of rooms) {
        const d2 = (room.cx - x) ** 2 + (room.cz - z) ** 2;
        if (d2 < r2) near.push({ room, d2 });
      }
      near.sort((a, b) => a.d2 - b.d2);
      for (const { room } of near) {
        for (const box of room.boxes) {
          const mesh = batches[box.bucket];
          const idx = counts[box.bucket];
          if (idx >= mesh.instanceMatrix.count) continue;
          mesh.setMatrixAt(idx, box.matrix);
          mesh.setColorAt(idx, tmpColor.setHex(box.color));
          counts[box.bucket] = idx + 1;
        }
      }
      uploadBatch(batches.matte, counts.matte);
      uploadBatch(batches.metal, counts.metal);
      uploadBatch(batches.glass, counts.glass);
      uploadBatch(batches.lamps, counts.lamps);
    },
    dispose() {
      boxGeo.dispose();
      matteMat.dispose();
      metalMat.dispose();
      glassMat.dispose();
      lampMat.dispose();
      doorFrameMat.dispose();
      doorGlassMat.dispose();
      for (const m of staticElevs.materials) m.dispose();
    },
  };
}
