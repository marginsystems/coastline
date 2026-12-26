import * as THREE from 'three';
import type { DefectKind, Pavement, PavementDefect } from '../../../sim/world/town-pavement.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { seededRandom } from '../random.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { ROAD } from '../road-material.ts';
import { surfaceMaps } from '../surfaces.ts';

const WEAR = {
  texels: 128,
  viewRadius: 135,
  updateSpacing: 16,
  patchOpacity: 0.69,
  wetGloss: 0.33,
  potholeWetGloss: 0.58,
  paint: ['#55565a', '#444448', '#504a45'],
  sameAsRoad: 0.088,
  relief: 0.9,
} as const;

function defectTexture(kind: DefectKind): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = WEAR.texels;
  canvas.height = WEAR.texels;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('road repairs need a 2d canvas');
  const random = seededRandom(kind === 'repair' ? 37 : kind === 'pothole' ? 47 : 82);
  const edge = (width: number, length: number, broken: boolean): void => {
    c.beginPath();
    if (broken) {
      for (let i = 0; i < 42; i++) {
        const angle = i / 42 * Math.PI * 2, drift = 0.82 + random() * 0.21;
        const x = 64 + Math.cos(angle) * width * drift, y = 64 + Math.sin(angle) * length * drift;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
    } else {
      c.moveTo(64 - width, 64 - length * 0.87);
      c.lineTo(64 + width * 0.91, 64 - length);
      c.lineTo(64 + width, 64 + length * 0.89);
      c.lineTo(64 - width * 0.91, 64 + length);
    }
    c.closePath();
  };
  if (kind === 'pothole' || kind === 'repair') {
    const hole = kind === 'pothole';
    edge(hole ? 53 : 59, hole ? 53 : 57, hole);
    c.lineWidth = hole ? 5 : 4;
    c.strokeStyle = hole ? '#64605a' : '#38383a';
    const shade = c.createRadialGradient(65, 61, 6, 63, 66, 67);
    shade.addColorStop(0, hole ? '#211f21' : '#49494b');
    shade.addColorStop(0.64, hole ? '#2b2929' : '#4c4a4a');
    shade.addColorStop(1, hole ? '#504c48' : '#5c5a58');
    c.fillStyle = shade;
    c.globalAlpha = hole ? 0.89 : WEAR.patchOpacity;
    c.fill();
    c.stroke();
    c.save();
    c.clip();
    for (let fleck = 0; fleck < 460; fleck++) {
      const size = 0.7 + random() * (hole ? 3.1 : 2.4);
      c.globalAlpha = 0.18 + random() * 0.22;
      c.fillStyle = WEAR.paint[fleck % WEAR.paint.length] ?? WEAR.paint[0];
      c.fillRect(random() * WEAR.texels, random() * WEAR.texels, size * 1.65, size);
    }
    c.restore();
  } else {
    const nodes: [number, number][] = [];
    const sideStep = kind === 'tar' ? 29 : 12;
    for (let i = 0; i < 17; i++) nodes.push([64 + (random() - 0.5) * sideStep, 6 + i * 7.2]);
    const trace = (): void => {
      c.beginPath();
      nodes.forEach(([x, y], index) => { if (index === 0) c.moveTo(x, y); else c.lineTo(x, y); });
    };
    c.lineCap = 'round';
    c.lineJoin = 'round';
    trace();
    c.strokeStyle = kind === 'tar' ? '#706969' : '#6d6866';
    c.globalAlpha = 0.37;
    c.lineWidth = kind === 'tar' ? 13 : 9;
    c.stroke();
    trace();
    c.strokeStyle = kind === 'tar' ? '#302c2c' : '#403d3d';
    c.globalAlpha = 0.77;
    c.lineWidth = kind === 'tar' ? 9 : 5;
    c.stroke();
    for (let i = 4; i < 13; i += 4) {
      const node = nodes[i];
      if (!node) continue;
      const [x, y] = node;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + 12, y + 11);
      c.lineTo(x + 24, y + 25);
      c.lineWidth = 3;
      c.globalAlpha = 0.49;
      c.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;

export function wearMaterial(map: THREE.Texture, wetness: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.87 });
  const asphalt = surfaceMaps('asphalt');
  material.customProgramCacheKey = () => 'malibu-pavement-wear';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uWearGrain: { value: asphalt.map }, uWearRelief: { value: asphalt.normalMap }, uWearTint: { value: new THREE.Color(ROAD.tint).multiplyScalar(1 / WEAR.sameAsRoad) }, uWearWet: wetness });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWearAt;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWearAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz / ${glsl(ROAD.scannedTileMetres)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vWearAt;
uniform sampler2D uWearGrain;
uniform sampler2D uWearRelief;
uniform vec3 uWearTint;
uniform float uWearWet;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb *= texture2D(uWearGrain, vWearAt).rgb * uWearTint;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 wearTilt = (texture2D(uWearRelief, vWearAt).xy * 2.0 - 1.0) * ${glsl(WEAR.relief)};
normal = normalize(normal + (viewMatrix * vec4(wearTilt.x, 0.0, -wearTilt.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float wearGlint = mix(${glsl(ROAD.dryGlint)}, 1.0, clamp(uWearWet, 0.0, 1.0));
reflectedLight.directSpecular *= wearGlint;
reflectedLight.indirectSpecular *= wearGlint;`);
  };
  return material;
}

export function buildPavementWear(pavement: Pavement, wetness: THREE.IUniform<number>): {
  group: THREE.Group; overlays: THREE.Object3D[]; update(x: number, z: number): void;
} {
  const group = new THREE.Group(), overlays: THREE.Object3D[] = [];
  group.name = 'Malibu pavement repairs';
  const kindOrder: readonly DefectKind[] = ['repair', 'tar', 'seam', 'pothole'];
  const tile = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const batches: { spots: PavementDefect[]; mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>; wetGloss: number }[] = [];
  for (const kind of kindOrder) {
    const spots = pavement.defects.filter((defect) => defect.kind === kind);
    if (spots.length === 0) continue;
    const mesh = new THREE.InstancedMesh(tile, wearMaterial(defectTexture(kind), wetness), spots.length);
    mesh.name = 'Pavement ' + kind;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.layers.set(UNREFLECTED_LAYER);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    onGround(mesh, 'wear');
    group.add(mesh);
    overlays.push(mesh);
    batches.push({ spots, mesh, wetGloss: kind === 'pothole' ? WEAR.potholeWetGloss : WEAR.wetGloss });
  }
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let lastX = Infinity, lastZ = Infinity;
  return {
    group, overlays,
    update(x, z) {
      for (const { mesh, wetGloss } of batches) {
        mesh.material.roughness = 0.89 - wetness.value * wetGloss;
        mesh.material.color.setScalar(1 - wetness.value * 0.3);
      }
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 < WEAR.updateSpacing ** 2) return;
      lastX = x; lastZ = z;
      for (const { mesh, spots } of batches) {
        mesh.count = 0;
        for (const spot of spots) {
          if ((spot.x - x) ** 2 + (spot.z - z) ** 2 > WEAR.viewRadius ** 2) continue;
          mesh.setMatrixAt(mesh.count++, matrix.compose(position.set(spot.x, groundLift('pavement') + groundLift('wear'), spot.z), turn.setFromAxisAngle(up, spot.yaw), scale.set(spot.width, 1, spot.length)));
        }
        mesh.visible = mesh.count > 0;
        if (mesh.visible) {
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
  };
}
