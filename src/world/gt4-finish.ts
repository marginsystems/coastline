import { finishOptics, gt4Projectors } from './gt4-optics.ts';
import * as THREE from 'three';

const FINISH = {
  halfPath: [
    [0, .795, -2.173], [.16, .794, -2.167], [.30, .79, -2.151],
    [.42, .78, -2.129], [.49, .769, -2.101], [.53, .758, -2.072],
    [.565, .747, -2.04], [.61, .736, -2.005], [.68, .726, -1.977],
    [.76, .721, -1.933], [.84, .723, -1.871], [.9, .732, -1.801],
    [.936, .74, -1.72],
  ],
  segments: 96,
  radius: .011,
  bezelRadius: .022,
  bezelInset: .017,
  bezelColour: 0x170e16,
  plateGlow: 0x767d86,
  plateRoughness: .46,
  ledRoughness: .28,
  sides: 8,
  taper: .83,
  plate: { width: .345, height: .149, depth: .016, y: .489, z: -2.164, tilt: .20, pixels: 512 },
  glassStrength: .72,
  trimRoughness: .52,
  trimSpecular: .32,
} as const;

export function gt4LightGuide(bezel = false): THREE.BufferGeometry {
  const right = FINISH.halfPath.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const left = right.slice(1).reverse().map(p => new THREE.Vector3(-p.x, p.y, p.z));
  const curve = new THREE.CatmullRomCurve3([...left, ...right]);
  const geometry = new THREE.TubeGeometry(curve, FINISH.segments, bezel ? FINISH.bezelRadius : FINISH.radius, FINISH.sides);
  const positions = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  for (let i = 0; i <= FINISH.segments; i++) {
    const u = i / FINISH.segments;
    const centre = curve.getPointAt(u);
    const taper = THREE.MathUtils.smoothstep(Math.abs(2 * u - 1), FINISH.taper, 1);
    for (let j = 0; j <= FINISH.sides; j++) {
      const index = i * (FINISH.sides + 1) + j;
      point.fromBufferAttribute(positions, index).lerp(centre, taper);
      positions.setXYZ(index, point.x, point.y, point.z + (bezel ? FINISH.bezelInset : 0));
    }
  }
  return geometry;
}

function coastPlate(): THREE.Mesh {
  const plate = FINISH.plate;
  const canvas = document.createElement('canvas');
  canvas.width = plate.pixels;
  canvas.height = Math.round(plate.pixels * plate.height / plate.width);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Missing plate canvas context');
  ctx.fillStyle = '#10131b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#b1b9bc';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(10, 10, canvas.width - 20, canvas.height - 20, 18);
  ctx.stroke();
  ctx.fillStyle = '#f5dd9c';
  ctx.textAlign = 'center';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('M A L I B U', canvas.width / 2, 56);
  ctx.fillStyle = '#f7fbff';
  ctx.font = 'bold 144px sans-serif';
  ctx.fillText('COAST', canvas.width / 2, 198, canvas.width - 68);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: FINISH.plateGlow, roughness: FINISH.plateRoughness });
  material.name = 'CoastPlate';
  const geometry = new THREE.BoxGeometry(plate.width, plate.height, plate.depth);
  const uv = geometry.getAttribute('uv');
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < uv.count; i++) {
    if (normals.getZ(i) >= 0) uv.setXY(i, 0, 0);
  }
  geometry.rotateX(plate.tilt).translate(0, plate.y, plate.z);
  return new THREE.Mesh(geometry, material);
}

export function finishGt4(body: THREE.Object3D): void {
  const bezel = new THREE.MeshStandardMaterial({ color: FINISH.bezelColour, roughness: FINISH.trimRoughness });
  bezel.name = 'RearLampBezel';
  body.add(new THREE.Mesh(gt4LightGuide(true), bezel));
  const guide = new THREE.MeshStandardMaterial({ roughness: FINISH.ledRoughness });
  guide.name = 'Taillight';
  body.add(new THREE.Mesh(gt4LightGuide(), guide), coastPlate(), gt4Projectors());
}

export function tuneGt4Material(material: THREE.MeshStandardMaterial): void {
  if (!(material instanceof THREE.MeshPhysicalMaterial)) return;
  finishOptics(material);
  if (material.name === 'Glass') material.specularIntensity = FINISH.glassStrength;
  if (material.name === 'Trim' || material.name === 'Carbon') {
    material.roughness = FINISH.trimRoughness;
    material.clearcoat = 0;
    material.specularIntensity = FINISH.trimSpecular;
  }
}
