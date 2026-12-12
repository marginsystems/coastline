import * as THREE from 'three';
import { PARK_PATH, type ParkPaths } from '../../../sim/world/park-paths.ts';
import { onGround } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';

const WALK = {
  aggregate: 2.3, sand: [0.235, 0.184, 0.127],
  seed: 2184, rows: 426, pitch: 1.85, surface: -0.022, skirt: -0.056, crown: 0.01, scuff: 0.13,
  wear: [0x827352, 0x988469, 0xad926f, 0xe5c99e, 0xf4dbae, 0xd4bb94, 0xf4d6ab, 0xe8c9a5, 0xb79976, 0x908062, 0x746545],
  profile: [-1.17, -1.04, -0.97, -0.75, -0.42, 0, 0.41, 0.73, 0.94, 1.06, 1.16],
} as const;

export function trailGeometry(path: ParkPaths[number]) {
  const positions: number[] = [], uv: number[] = [], tint: number[] = [], index: number[] = [];
  const random = seededRandom(WALK.seed + path.x);
  const palette = WALK.wear.map(colour => new THREE.Color(colour)), stride = WALK.profile.length;
  for (let j = 0; j <= WALK.rows; j++) {
    const v = PARK_PATH.reach * (2 * j / WALK.rows - 1);
    const x = path.at(v), z = path.z + v;
    const width = PARK_PATH.halfWidth * (1 + 0.026 * Math.sin(0.41 * v) + 0.038 * Math.cos(0.17 * v));
    const drift = Math.sin(0.49 * v) * 0.064 + Math.sin(0.18 * v) * 0.048;
    for (const [i, t] of WALK.profile.entries()) {
      const shade = palette[i] ?? new THREE.Color();
      const outer = Math.abs(t) > 1.1;
      const along = x + width * t + (outer ? random() * 0.18 * t : Math.abs(t) > 0.9 ? (random() - 0.5) * 0.06 : drift);
      const y = outer ? WALK.skirt : WALK.surface + WALK.crown * Math.max(0, 1 - t * t);
      const gain = 0.95 + random() * WALK.scuff + 0.07 * Math.sin(z * 0.8 + t) + 0.047 * Math.sin(x * 1.78);
      positions.push(along, y, z);
      uv.push(along / WALK.pitch, z / WALK.pitch);
      tint.push(shade.r * gain, shade.g * gain, shade.b * gain);
      if (i && j) {
        const k = j * stride + i;
        index.push(k - stride - 1, k - 1, k, k, k - stride, k - stride - 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function parkWalks(paths: ParkPaths) {
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps('gravel'), vertexColors: true, roughness: 0.99, normalScale: new THREE.Vector2(0.43, 0.43),
  });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
vec3 gravel = texture2D(map, vMapUv).rgb;
diffuseColor.rgb *= vec3(${WALK.sand.join(', ')}) + gravel * ${WALK.aggregate};`);
  };
  return paths.map(path => {
    const mesh = onGround(new THREE.Mesh(trailGeometry(path), material), 'lot');
    mesh.name = 'Compacted park trail';
    mesh.receiveShadow = true;
    return mesh;
  });
}
