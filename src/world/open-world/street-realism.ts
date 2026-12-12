import { agePanel, signHardware, signPlate } from './sign-hardware.ts';
import { buildBenches } from './street-bench.ts';
import { buildParkingMeters } from './parking-meter.ts';
import { nearbyProps, propInstances } from './prop-instances.ts';
import * as THREE from 'three';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { TOWN } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import { STREET_REALISM, type CrookedSignSpec } from '../../../sim/world/street-realism.ts';

export * from '../../../sim/world/street-realism.ts';

export function planStreetRealism(world: World) {
  return world.scenery.sidewalk.street;
}

function makeSignTexture(kind: CrookedSignSpec['kind']): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = kind === 'coastal' ? 308 : kind === 'speed' ? 640 : kind === 'nopark' ? 682 : 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const w = canvas.width, h = canvas.height;
  const ink = kind === 'speed' ? '#191c1e' : kind === 'nopark' ? '#a32b26' : '#f4f4eb';
  ctx.fillStyle = kind === 'stop' ? '#b22a22' : kind === 'coastal' ? '#255a47' : '#e3e4de';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 12;
  ctx.beginPath();
  if (kind === 'stop') {
    const r = 238 / Math.cos(Math.PI / 8);
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * Math.PI / 4;
      ctx.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
    }
    ctx.closePath();
  } else ctx.roundRect(18, 18, w - 36, h - 36, 28);
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const line = (text: string, y: number, size: number) => {
    ctx.font = 'bold ' + size + 'px Arial, sans-serif';
    ctx.fillText(text, w / 2, y, w - 80);
  };
  if (kind === 'stop') line('STOP', 263, 148);
  else if (kind === 'speed') {
    line('SPEED', 123, 90);
    line('LIMIT', 224, 90);
    line('35', 439, 296);
  } else if (kind === 'nopark') {
    line('NO', 137, 116);
    line('PARKING', 258, 91);
    line('ANY TIME', 388, 75);
    ctx.beginPath();
    ctx.moveTo(75, 527);
    ctx.lineTo(145, 484);
    ctx.lineTo(145, 514);
    ctx.lineTo(367, 514);
    ctx.lineTo(367, 484);
    ctx.lineTo(437, 527);
    ctx.lineTo(367, 570);
    ctx.lineTo(367, 540);
    ctx.lineTo(145, 540);
    ctx.lineTo(145, 570);
    ctx.closePath();
    ctx.fill();
  } else {
    line('MALIBU', 115, 78);
    line('COASTAL ACCESS', 207, 44);
  }
  agePanel(ctx, kind);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeFlagTexture(variant: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  if (variant === 0) {
    ctx.fillStyle = '#f2ead6';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#b42e28';
    ctx.fillRect(0, 124, 256, 36);
    ctx.fillStyle = '#c43e2a';
    ctx.beginPath();
    ctx.arc(128, 62, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#245842';
    ctx.fillRect(58, 102, 140, 12);
  } else if (variant === 1) {
    ctx.fillStyle = '#1c4d68';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#e8a246';
    ctx.fillRect(0, 96, 256, 18);
    ctx.fillStyle = '#f4ead2';
    ctx.fillRect(0, 120, 256, 12);
    ctx.beginPath();
    ctx.arc(128, 56, 28, 0, Math.PI * 2);
    ctx.fill();
  } else if (variant === 2) {
    ctx.fillStyle = '#9c3b2c';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#f2e5cb';
    ctx.fillRect(0, 0, 256, 24);
    ctx.fillRect(0, 136, 256, 24);
    ctx.fillStyle = '#e6b44c';
    ctx.beginPath();
    ctx.moveTo(128, 40);
    ctx.lineTo(166, 80);
    ctx.lineTo(128, 120);
    ctx.lineTo(90, 80);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#22594a';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#e9b95a';
    ctx.fillRect(14, 14, 228, 132);
    ctx.fillStyle = '#22594a';
    ctx.fillRect(24, 24, 208, 112);
    ctx.fillStyle = '#f6eedc';
    ctx.beginPath();
    ctx.arc(128, 76, 30, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#e9b95a';
    ctx.fillRect(56, 84, 144, 10);
    ctx.fillRect(72, 102, 112, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePedXingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.fillStyle = '#ebb61e';
  ctx.fillRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = '#181816';
  ctx.lineWidth = 8;
  ctx.strokeRect(-81, -81, 162, 162);
  ctx.restore();
  ctx.fillStyle = '#181816';
  ctx.strokeStyle = '#181816';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(132, 74, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(128, 88); ctx.lineTo(122, 134); ctx.lineTo(100, 178);
  ctx.moveTo(122, 134); ctx.lineTo(148, 150); ctx.lineTo(156, 180);
  ctx.moveTo(126, 102); ctx.lineTo(102, 124);
  ctx.moveTo(126, 102); ctx.lineTo(152, 118);
  ctx.stroke();
  agePanel(ctx, 'pedestrian');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeChalkboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.fillStyle = '#1f2326';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = '#d6c8a8';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, 228, 292);
  ctx.fillStyle = '#f2ebdc';
  ctx.textAlign = 'center';
  ctx.font = '800 32px Georgia, serif';
  ctx.fillText('DAILY', 128, 72);
  ctx.font = '700 24px Georgia, serif';
  ctx.fillStyle = '#e2b56e';
  ctx.fillText('ESPRESSO', 128, 126);
  ctx.fillStyle = '#e8e2d4';
  ctx.font = '600 21px Arial, sans-serif';
  ctx.fillText('COLD BREW', 128, 174);
  ctx.fillText('PASTRIES', 128, 214);
  ctx.fillStyle = '#8ec0a4';
  ctx.font = '700 22px Arial, sans-serif';
  ctx.fillText('OPEN NOW', 128, 268);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFlagMaterial(variant: number, timeUniform: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: makeFlagTexture(variant),
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  mat.customProgramCacheKey = () => `malibu-waving-flag-${variant}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFlagTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 flagAnchor = vec3(0.0);
#ifdef USE_INSTANCING
  flagAnchor = instanceMatrix[3].xyz;
#endif
float pin = clamp(uv.x, 0.0, 1.0);
float phase = dot(flagAnchor.xz, vec2(0.19, 0.13));
float w1 = sin(pin * 6.4 - uFlagTime * 5.2 + phase) * 0.14;
float w2 = sin(pin * 12.5 - uFlagTime * 8.6 + uv.y * 3.1 + phase * 1.4) * 0.045;
float flutter = (w1 + w2) * pin * pin;
transformed.z += flutter;
transformed.y += sin(pin * 4.5 - uFlagTime * 3.8 + phase) * 0.035 * pin;`);
  };
  return mat;
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, matrices: readonly THREE.Matrix4[], name: string, castShadow = true, colours?: readonly THREE.Color[], reflected = false): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, matrices.length));
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  if (!reflected) mesh.layers.set(UNREFLECTED_LAYER);
  mesh.count = matrices.length;
  matrices.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    const col = colours?.[i];
    if (col) mesh.setColorAt(i, col);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.visible = matrices.length > 0;
  if (mesh.visible) mesh.computeBoundingSphere();
  return mesh;
}

export function buildStreetRealism(world: World) {
  const plan = planStreetRealism(world);
  const moving = propInstances(world);
  const group = new THREE.Group();
  group.name = 'Malibu hyper-realism street details';
  const timeUniform: THREE.IUniform<number> = { value: 0 };

  const galvMat = new THREE.MeshStandardMaterial({ color: 0x9aa2a4, roughness: 0.44, metalness: 0.72 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x26292c, roughness: 0.62, metalness: 0.68 });
  const darkVoidMat = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.98, metalness: 0 });
  const concreteHoodMat = new THREE.MeshStandardMaterial({ color: 0xbcb8ae, roughness: 0.94 });
  const cedarMat = new THREE.MeshStandardMaterial({ color: 0x7c5434, roughness: 0.82 });
  const utilMat = new THREE.MeshStandardMaterial({ color: 0x626b66, roughness: 0.62, metalness: 0.35 });
  const newsMat = new THREE.MeshStandardMaterial({ color: 0x275786, roughness: 0.46, metalness: 0.42 });
  const fabricMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, side: THREE.DoubleSide });

  const m4 = (x: number, y: number, z: number, yaw: number, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, yaw, rz, 'YXZ'));
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  };

  const signUpdates: ((x: number, z: number) => void)[] = [];
  const hardware = signHardware();
  const zinc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.51 });
  for (const kind of ['stop', 'speed', 'nopark', 'coastal', 'pedestrian'] as const) {
    const spots = kind === 'pedestrian' ? plan.pedSigns : plan.signs.filter((spot) => spot.kind === kind);
    if (!spots.length) continue;
    const signs = nearbyProps(world, spots,
      ({ x, z }) => new THREE.Color().setScalar(0.88 + 0.115 * Math.cos(x + z * 6.1)),
      (spot) => m4(spot.x, spot.y, spot.z, spot.yaw, spot.tiltX, spot.tiltZ));
    const { plate, face } = signPlate(kind);
    const texture = kind === 'pedestrian' ? makePedXingTexture() : makeSignTexture(kind);
    const enamel = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.49, metalness: 0.09 });
    signs.batch(hardware, zinc, 'Perforated steel signposts').castShadow = true;
    signs.batch(plate.translate(0, STREET_REALISM.signHeight, 0), galvMat, 'Pressed aluminium sign backs').castShadow = true;
    signs.batch(face.translate(0, STREET_REALISM.signHeight, 0), enamel, 'Street signs (' + kind + ')');
    group.add(signs.group);
    signUpdates.push(signs.update);
  }

  const drainHoods: THREE.Matrix4[] = [];
  const drainThroats: THREE.Matrix4[] = [];
  const drainGrates: THREE.Matrix4[] = [];
  for (const d of plan.drains) {
    const base = m4(d.x, d.y, d.z, d.yaw);
    drainHoods.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.28, TOWN.curbHeight + 0.015, 0)));
    drainThroats.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.14, 0.068, 0)));
    drainGrates.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(-0.14, 0.014, 0)));
  }
  group.add(instanced(new THREE.BoxGeometry(0.36, 0.06, 1.48), concreteHoodMat, drainHoods, 'Storm drain curb hoods'));
  group.add(instanced(new THREE.BoxGeometry(0.08, 0.12, 1.24), darkVoidMat, drainThroats, 'Storm drain curb throats', false));
  group.add(instanced(new THREE.BoxGeometry(0.42, 0.022, 1.26), ironMat, drainGrates, 'Storm drain iron grates', false));

  const flagPoles: THREE.Matrix4[] = [];
  const flagArms: THREE.Matrix4[] = [];
  const flagsByVariant: THREE.Matrix4[][] = [[], [], [], []];
  for (const f of plan.flags) {
    const base = m4(f.x, f.y, f.z, f.yaw);
    flagPoles.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, STREET_REALISM.flagPoleHeight / 2, 0)));
    flagArms.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.42, STREET_REALISM.flagPoleHeight - 0.18, 0)));
    const cloth = base.clone().multiply(new THREE.Matrix4().makeTranslation(STREET_REALISM.flagWidth / 2 + 0.04, STREET_REALISM.flagPoleHeight - STREET_REALISM.flagHeight / 2 - 0.18, 0));
    flagsByVariant[f.variant % 4]?.push(cloth);
  }
  group.add(moving.batch(instanced(new THREE.CylinderGeometry(0.045, 0.068, STREET_REALISM.flagPoleHeight, 10), galvMat, flagPoles, 'Coastal flagpoles', true, undefined, true), plan.flags));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.84, 0.036, 0.036), galvMat, flagArms, 'Coastal flag crossarms', false, undefined, true), plan.flags));
  const flagGeo = new THREE.PlaneGeometry(STREET_REALISM.flagWidth, STREET_REALISM.flagHeight, 12, 5);
  flagsByVariant.forEach((list, variant) => {
    if (list.length === 0) return;
    group.add(moving.batch(instanced(flagGeo, makeFlagMaterial(variant, timeUniform), list, `Malibu waving flags ${variant}`, true, undefined, true), plan.flags.filter((spot) => spot.variant % 4 === variant)));
  });

  const benches = buildBenches(world);
  group.add(benches.group);

  const utilBoxes = plan.utilities.map((u) => m4(u.x, u.y + 0.68, u.z, u.yaw));
  const utilBases = plan.utilities.map((u) => m4(u.x, u.y + 0.08, u.z, u.yaw));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.76, 1.24, 0.56), utilMat, utilBoxes, 'Municipal utility cabinets'), plan.utilities));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.86, 0.16, 0.66), concreteHoodMat, utilBases, 'Utility plinths'), plan.utilities));

  const newsBodies = plan.newsboxes.map((n) => m4(n.x, n.y + 0.52, n.z, n.yaw));
  const newsWindows = plan.newsboxes.map((n) => m4(n.x, n.y + 0.72, n.z, n.yaw).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.23)));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.48, 1.04, 0.44), newsMat, newsBodies, 'Newspaper boxes'), plan.newsboxes));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.36, 0.34, 0.02), concreteHoodMat, newsWindows, 'Newspaper fronts', false), plan.newsboxes));

  const umbPoles: THREE.Matrix4[] = [];
  const umbCanopies: THREE.Matrix4[] = [];
  const umbColors: THREE.Color[] = [];
  for (const u of plan.umbrellas) {
    umbPoles.push(m4(u.x, u.y + 1.05, u.z, u.yaw));
    umbCanopies.push(m4(u.x, u.y + 2.08, u.z, u.yaw));
    umbColors.push(new THREE.Color(u.tint));
  }
  group.add(moving.batch(instanced(new THREE.CylinderGeometry(0.022, 0.022, 2.1, 8), ironMat, umbPoles, 'Cafe umbrella poles', false), plan.umbrellas));
  group.add(moving.batch(instanced(new THREE.ConeGeometry(0.96, 0.38, 8, 1, true), fabricMat, umbCanopies, 'Cafe patio umbrellas', true, umbColors), plan.umbrellas));

  const afFrames: THREE.Matrix4[] = [];
  const afBoards: THREE.Matrix4[] = [];
  for (const a of plan.aFrames) {
    const base = m4(a.x, a.y, a.z, a.yaw);
    afFrames.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.48, 0.14)).multiply(new THREE.Matrix4().makeRotationX(-0.22)));
    afFrames.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.48, -0.14)).multiply(new THREE.Matrix4().makeRotationX(0.22)));
    afBoards.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.50, 0.165)).multiply(new THREE.Matrix4().makeRotationX(-0.22)));
    afBoards.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.50, -0.165)).multiply(new THREE.Matrix4().makeRotationY(Math.PI)).multiply(new THREE.Matrix4().makeRotationX(-0.22)));
  }
  const chalkMat = new THREE.MeshStandardMaterial({ map: makeChalkboardTexture(), roughness: 0.88 });
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.62, 0.96, 0.036), cedarMat, afFrames, 'Cafe A-frame wooden stands'), plan.aFrames));
  group.add(moving.batch(instanced(new THREE.PlaneGeometry(0.576, 0.72), chalkMat, afBoards, 'Cafe A-frame chalkboards', false), plan.aFrames));

  const fPosts: THREE.Matrix4[] = [];
  const fRails: THREE.Matrix4[] = [];
  for (const f of plan.fencePosts) {
    const base = m4(f.x, f.y, f.z, f.yaw);
    fPosts.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.46, 0)));
    fRails.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.74, 0)).multiply(new THREE.Matrix4().makeScale(1, 1, f.span * 0.96)));
    fRails.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.40, 0)).multiply(new THREE.Matrix4().makeScale(1, 1, f.span * 0.96)));
  }
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.12, 0.96, 0.12), cedarMat, fPosts, 'Coastal lot fence posts', false), plan.fencePosts));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(0.055, 0.10, 1.0), cedarMat, fRails, 'Coastal lot fence rails', false), plan.fencePosts));

  const meters = buildParkingMeters(world);
  group.add(meters.group);

  const mailBodies: THREE.Matrix4[] = [];
  const mailTops: THREE.Matrix4[] = [];
  const mailChutes: THREE.Matrix4[] = [], mailInsets: THREE.Matrix4[] = [];
  for (const mb of plan.mailboxes) {
    const base = m4(mb.x, mb.y, mb.z, mb.yaw);
    mailTops.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.06, 0)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
    const part = (x: number, y: number, z: number, w: number, h: number, d: number) =>
      base.clone().multiply(new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    mailBodies.push(part(0, 0.58, 0, 0.52, 0.96, 0.48));
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) mailBodies.push(part(side * 0.194, 0.055, end * 0.176, 0.115, 0.118, 0.14));
      mailChutes.push(part(side * 0.144, 0.957, 0.295, 0.019, 0.018, 0.08));
    }
    mailChutes.push(part(0, 0.956, 0.331, 0.304, 0.024, 0.019), part(0, 0.897, 0.249, 0.414, 0.18, 0.028));
    mailInsets.push(part(0, 0.901, 0.268, 0.369, 0.075, 0.014), part(0, 0.72, 0.242, 0.461, 0.008, 0.01));
    mailChutes.push(part(0, 0.528, 0.243, 0.224, 0.147, 0.009));
    for (let row = 0; row < 4; row++) mailInsets.push(part(0, 0.567 - row * 0.025, 0.25, row === 0 ? 0.13 : 0.177, 0.01, 0.007));
  }
  const uspsMat = new THREE.MeshStandardMaterial({ color: 0x163a6e, roughness: 0.44, metalness: 0.48 });
  group.add(moving.batch(instanced(new THREE.BoxGeometry(), uspsMat, mailBodies, 'USPS mailbox bodies'), plan.mailboxes));
  group.add(moving.batch(instanced(new THREE.CylinderGeometry(0.24, 0.24, 0.52, 10, 1, false, 0, Math.PI), uspsMat, mailTops, 'USPS mailbox hoods', false), plan.mailboxes));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(), galvMat, mailChutes, 'USPS mailbox chutes', false), plan.mailboxes));
  group.add(moving.batch(instanced(new THREE.BoxGeometry(), darkVoidMat, mailInsets, 'Collection slots and pickup times', false), plan.mailboxes));

  const wellCurbs: THREE.Matrix4[] = [];
  const wellMulch: THREE.Matrix4[] = [];
  for (const tw of plan.treeWells) {
    const base = m4(tw.x, tw.y, tw.z, 0);
    wellMulch.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.025, 0)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.045, 0.66)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.045, -0.66)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0.66, 0.045, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
    wellCurbs.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(-0.66, 0.045, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)));
  }
  const mulchMat = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.96, metalness: 0 });
  group.add(instanced(new THREE.BoxGeometry(1.42, 0.09, 0.11), concreteHoodMat, wellCurbs, 'Sidewalk tree well curbs', false));
  group.add(instanced(new THREE.BoxGeometry(1.24, 0.05, 1.24), mulchMat, wellMulch, 'Sidewalk tree well mulch', false));

  receiveBuildingSun(group);

  return {
    group,
    plan,
    update(seconds: number, x: number, z: number): void {
      moving.update();
      for (const update of signUpdates) update(x, z);
      benches.update(x, z);
      meters.update(x, z);
      timeUniform.value = seconds;
    },
  };
}
