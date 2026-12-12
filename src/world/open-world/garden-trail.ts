import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { onGround } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';
import { gardenPath, pathOffset } from './garden-path.ts';

const TRAIL = {
  name: 'Main Street garden walk', pitch: 3.62, normal: 1.26, seed: 9744,
  crown: -0.013, shoulder: -0.022, soil: -0.028, skirt: -0.065, jitter: 0.146,
  wear: [0x745638, 0x5c402b, 0x8b6544, 0x51351e, 0xb29870, 0xd3b282, 0xf4d7ac, 0xe9cca2,
    0xf2d4a7, 0xd4b785, 0xad8d63, 0x52361e, 0x886342, 0x543b27, 0x775e3d],
  sand: [0.049, 0.035, 0.023], aggregate: 3.02,
} as const;

export function gardenGeometry() {
  const pos: number[] = [], uv: number[] = [], tint: number[] = [], indices: number[] = [];
  const palette = TRAIL.wear.map(value => new THREE.Color(value));
  const stride = palette.length, random = seededRandom(TRAIL.seed);
  for (const [row, { x, z, m, nx, nz }] of gardenPath.steps.entries()) {
    const { half, left, right } = pathOffset(m);
    const side = (s: number, outer: number) => {
      const edge = half + TRAIL.jitter * (random() - 0.5);
      const space = outer - edge;
      return [edge * 0.42, edge * 0.82, edge, edge + 0.055, edge + space * 0.43,
        edge + space * 0.81, outer + TRAIL.jitter * random()].map(d => d * s);
    };
    const cross = [...side(-1, left).reverse(), 0, ...side(1, right)];
    for (const [col, d] of cross.entries()) {
      const shade = palette[col];
      if (!shade) throw new RangeError('Missing trail colour');
      const outer = col === 0 || col === stride - 1;
      const bed = col < 4 || col >= stride - 4;
      const y = outer ? TRAIL.skirt : bed ? TRAIL.soil :
        TRAIL.crown + (TRAIL.shoulder - TRAIL.crown) * (d / half) ** 2;
      const gain = 0.97 + (random() - 0.5) * (bed ? 0.39 : 0.11) + Math.cos(m * 0.97 + d) * 0.06;
      const px = x + d * nx, pz = z + d * nz;
      pos.push(px, y, pz);
      uv.push(px / TRAIL.pitch, pz / TRAIL.pitch);
      tint.push(shade.r * gain, shade.g * gain, shade.b * gain);
      if (col && row) {
        const k = row * stride + col;
        indices.push(k - stride - 1, k - stride, k, k - stride - 1, k, k - 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function gardenTrail() {
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps('gravel'), vertexColors: true, normalScale: new THREE.Vector2(TRAIL.normal, TRAIL.normal),
  });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.85,1.0,roughnessFactor);')
      .replace('#include <map_fragment>', `
vec3 stone = texture2D(map, vMapUv).rgb;
vec3 chips = texture2D(map, mat2(0.37,0.49,-0.49,0.37) * vMapUv).rgb;
float mulch = 1.0 - smoothstep(0.20,0.46,diffuseColor.r);
diffuseColor.rgb *= vec3(${TRAIL.sand.join(', ')}) + mix(stone, chips, 0.22 + mulch * 0.47) * ${TRAIL.aggregate};
diffuseColor.rgb *= clamp(0.67 + chips.g * 2.77,0.60,1.41);`);
  };
  const mesh = onGround(new THREE.Mesh(gardenGeometry(), material), 'lot');
  mesh.name = TRAIL.name;
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}
