import * as THREE from 'three';

const FACE = {
  vertices: 1555, lashes: 646, eyes: 556,
  rims: [
    [[360, 361, 384, 386, 388, 391, 402], [365, 380, 415, 412, 411, 408, 407]],
    [[1213, 1215, 1199, 1218, 1220, 1223, 1266], [1202, 1205, 1209, 1276, 1277, 1272, 1271]],
  ],
  fold: [358, 357, 394, 393, 392, 400, 401, 1200, 1197, 1198, 1225, 1224, 1263, 1265],
  eyeX: 0.03378, eyeY: 1.69857, eyeZ: 0.06596, globe: 0.0152, halfSpan: 0.0162,
  closeShare: 0.79, lashLine: 1.694, lashTop: 1.7048, lashRise: 0.0011, lashStand: 0.00085,
  overlap: 0.00024, gazeTurn: 0.105, lidDepth: 0.0013, clearance: 0.005, browBase: 1.714,
} as const;

const RESIDENT = {
  ...FACE, vertices: 1838, lashes: 912,
  rims: [
    [[1091, 1092, 1115, 1117, 1119, 1122, 1133], [1096, 1111, 1146, 1143, 1142, 1139, 1138]],
    [[1747, 1749, 1733, 1752, 1754, 1757, 1800], [1736, 1739, 1743, 1810, 1811, 1806, 1805]],
  ],
  fold: [1089, 1088, 1125, 1124, 1123, 1131, 1132, 1734, 1731, 1732, 1759, 1758, 1797, 1799],
  eyeX: 0.03455, eyeY: 1.65605, eyeZ: 0.05912, globe: 0.0166, halfSpan: 0.0173,
  lashLine: 1.6505, lashTop: 1.666, browBase: 1.677,
} as const;

const shapes = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

function shape(source: THREE.BufferGeometry, name: string, faceMap: typeof FACE | typeof RESIDENT): THREE.BufferGeometry | null {
  const cached = shapes.get(source);
  if (cached) return cached;
  const p = source.getAttribute('position');
  const face = (name === 'Head_Skin' || name === 'skin') && p.count === faceMap.vertices;
  const lash = name === 'brows' && p.count === faceMap.lashes;
  const eyes = (name === 'M_Char_Eyes' || name === 'MI_Eyes') && p.count === faceMap.eyes;
  if ((!face && !lash && !eyes) || source.morphAttributes.position?.length) return null;
  const geometry = source.clone();
  const delta = new THREE.Float32BufferAttribute(new Float32Array(3 * p.count), 3);
  const blink = new THREE.Float32BufferAttribute(new Float32Array(eyes ? 3 * p.count : 0), 3);
  if (face) {
    for (const [upper, lower] of faceMap.rims) upper.forEach((index, i) => {
      const other = lower[i];
      if (other === undefined) return;
      const x = (p.getX(index) + p.getX(other)) * 0.5;
      const y = THREE.MathUtils.lerp(p.getY(index), p.getY(other), faceMap.closeShare);
      const r = (Math.abs(x) - faceMap.eyeX) ** 2 + (y - faceMap.eyeY) ** 2;
      const z = Math.max((p.getZ(index) + p.getZ(other)) * 0.5, faceMap.eyeZ + faceMap.lidDepth + Math.sqrt(Math.max(0, faceMap.globe ** 2 - r)));
      delta.setXYZ(index, x - p.getX(index), y - p.getY(index) - faceMap.overlap, z - p.getZ(index));
      delta.setXYZ(other, x - p.getX(other), y - p.getY(other) + faceMap.overlap, z - p.getZ(other));
    });
    for (const i of faceMap.fold) {
      const weight = Math.max(0, 1 - ((Math.abs(p.getX(i)) - faceMap.eyeX) / faceMap.halfSpan) ** 2);
      delta.setXYZ(i, 0, -0.0037 * weight, -0.0009 * weight);
    }
  } else for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (eyes) {
      const cx = x - Math.sign(x) * faceMap.eyeX, cz = z - faceMap.eyeZ;
      blink.setZ(i, -faceMap.clearance);
      delta.setXYZ(i, cz * faceMap.gazeTurn, 0, -cx * faceMap.gazeTurn);
    } else if (y < faceMap.lashTop) {
      const dx = Math.abs(x) - faceMap.eyeX;
      const weight = Math.max(0, 1 - (dx / faceMap.halfSpan) ** 2);
      const seam = faceMap.lashLine + faceMap.lashRise * (1 - weight) + 0.002 * (dx / faceMap.halfSpan);
      const lid = faceMap.eyeZ + Math.sqrt(Math.max(0, faceMap.globe ** 2 - dx ** 2 - (seam - faceMap.eyeY) ** 2));
      delta.setXYZ(i, 0, (seam - y) * 0.9, Math.max(0, lid + faceMap.lashStand - z) - 0.001 * weight);
    } else {
      const inner = 1 - THREE.MathUtils.smoothstep(Math.abs(x), 0.01, 0.06);
      geometry.getAttribute('position').setY(i, THREE.MathUtils.lerp(faceMap.browBase, y, 0.76) + 0.002 * inner);
    }
  }
  blink.name = 'Blink';
  delta.name = eyes ? 'Glance' : 'Blink';
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = eyes ? [delta, blink] : [delta];
  shapes.set(source, geometry);
  return geometry;
}

export function createEyelids(model: THREE.Object3D, alternate = false) {
  const lids: number[][] = [];
  let gaze: number[] | undefined;
  model.traverseVisible((mesh) => {
    if (!(mesh instanceof THREE.SkinnedMesh) || Array.isArray(mesh.material)) return;
    const geometry = shape(mesh.geometry, mesh.material.name, alternate ? RESIDENT : FACE);
    if (!geometry) return;
    mesh.geometry = geometry;
    mesh.updateMorphTargets();
    if (!mesh.morphTargetInfluences) return;
    if (mesh.material.name === 'M_Char_Eyes' || mesh.material.name === 'MI_Eyes') gaze = mesh.morphTargetInfluences;
    else lids.push(mesh.morphTargetInfluences);
  });
  return (blink: number, look: number) => {
    for (const target of lids) target[0] = blink;
    if (gaze) {
      gaze[0] = look;
      gaze[1] = blink;
    }
  };
}
