import { rigidFixture } from './instance-views.ts';
import { byContour, celled } from '../../render/contour.ts';
import * as THREE from 'three';
import { PIXEL_STRIPE } from '../../render/pixel-stripe.ts';
import { buildingSunSource } from '../../render/building-sun.ts';
import { mod, smoothstep } from '../../../sim/math.ts';
import { ROOF_DECK, ROOF_DECK_GLSL } from '../roof-deck.ts';
import { WALL_WETNESS } from './wall-wetness.ts';
import { surfaceMaps } from '../surfaces.ts';
import { TOWN_TOWERS, type TowerPart, type TownTowerLayout } from './town-tower-plan.ts';

const PARAPET = {
  sheetWidth: 1.26, mullion: 0.021, rail: 0.052, base: 0.09, band: 0.016,
  panels: [0.088, 0.16, 0.18], aluminium: [0.42, 0.40, 0.36], roughness: 0.34,
  marks: { roof: -1, poured: -2 },
  poured: { tone: [0.4, 0.74], blotch: 2.3, grain: 0.35, wet: 0.72, roughness: 0.93 },
} as const;

export function cladParapets(mesh: THREE.InstancedMesh, parts: readonly TowerPart[], material: THREE.MeshStandardMaterial): void {
  const courses = Float32Array.from(parts, part => part.panelRun
    ? Math.max(1, Math.round(part.panelRun / PARAPET.sheetWidth)) : part.finish ? PARAPET.marks[part.finish] : 0);
  mesh.geometry.setAttribute('aSheets', new THREE.InstancedBufferAttribute(courses, 1));
  material.customProgramCacheKey = () => 'tower-parapets';
  material.onBeforeCompile = shader => {
    shader.uniforms.uWallWet = WALL_WETNESS;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aSheets;
        varying vec2 vSheet;
        flat varying float vGuard;
        varying vec4 vDeck;
        varying float vDeckTop;
        flat varying float vDeckSeed;
        flat varying float vPoured;
        varying vec3 vPourAt;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 extent = vec3(length(instanceMatrix[0].xyz), 0.0, length(instanceMatrix[2].xyz));
        float run = abs(normal.x) > 0.5 ? extent.z : extent.x;
        vGuard = step(0.5, aSheets) * step(max(extent.x, extent.z), run) * (1.0 - abs(normal.y));
        vSheet = vec2(uv.x * aSheets, uv.y);
        vDeck = vec4((position.xz + 0.5) * extent.xz, extent.xz);
        vDeckTop = step(0.5, normal.y) * step(abs(aSheets - ${PARAPET.marks.roof.toFixed(1)}), 0.5);
        vPoured = step(aSheets, ${(PARAPET.marks.poured + 0.5).toFixed(1)});
        vPourAt = (position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)));
        vDeckSeed = fract(dot((modelMatrix * instanceMatrix[3]).xz, vec2(0.01731, 0.02917)));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vSheet;
        flat varying float vGuard;
        varying vec4 vDeck;
        varying float vDeckTop;
        flat varying float vDeckSeed;
        flat varying float vPoured;
        varying vec3 vPourAt;
        uniform float uWallWet;
        ${PIXEL_STRIPE}
        ${ROOF_DECK_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 footprint = fwidth(vSheet);
        float seam = 1.0 - stripeCoverage(abs(fract(vSheet.x) - 0.5), 0.5 - ${PARAPET.mullion}, footprint.x);
        float cap = stripeCoverage(1.0 - vSheet.y, ${PARAPET.rail}, footprint.y);
        float plinth = stripeCoverage(vSheet.y, ${PARAPET.base}, footprint.y);
        float bead = stripeCoverage(abs(vSheet.y - 0.83), ${PARAPET.band}, footprint.y);
        vec3 panel = vec3(${PARAPET.panels.join(', ')}) * (0.6 + 0.7 * vSheet.y);
        panel += diffuseColor.rgb * 0.56;
        vec3 sill = vec3(${PARAPET.aluminium.join(', ')});
        vec3 mounted = mix(panel, sill, max(max(seam, bead), max(cap, plinth)));
        diffuseColor.rgb = mix(diffuseColor.rgb, mounted, vGuard);
        #ifdef USE_COLOR
        if (vPoured > 0.5) {
          vec2 pour = vPourAt.xz + vPourAt.yy * vec2(0.7, 1.3) + vDeckSeed * 91.0;
          float blotch = mix(deckNoise(pour / ${PARAPET.poured.blotch}), deckNoise(pour / ${PARAPET.poured.grain}), 0.3);
          diffuseColor.rgb = vColor.rgb * mix(${PARAPET.poured.tone.join(', ')}, blotch) * mix(1.0, ${PARAPET.poured.wet}, uWallWet);
        }
        #endif
        vec2 deckPixel = fwidth(vDeck.xy);
        if (vDeckTop > 0.5) diffuseColor.rgb = roofDeck(vDeck.xy, vDeck.zw, vDeckSeed, deckPixel) * mix(1.0, ${ROOF_DECK.wetShade}, uWallWet);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, ${PARAPET.roughness}, vGuard);
        roughnessFactor = mix(roughnessFactor, ${PARAPET.poured.roughness}, vPoured);
        if (vDeckTop > 0.5) roughnessFactor = mix(${ROOF_DECK.roughness}, ${ROOF_DECK.wetRoughness}, uWallWet);`);
  };
}

export function towerMotion(seconds: number, period: number, phase: number, dwell: number): number {
  const cycle = mod(seconds / period + phase, 1);
  const leg = 1 - Math.abs(cycle * 2 - 1);
  return smoothstep(dwell, 1 - dwell, leg);
}

export function buildTownTowerDetails(layout: TownTowerLayout): { group: THREE.Group; update(seconds: number): void } {
  const group = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial({ map: surfaceMaps('facade').map, roughness: 0.87 });
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.54, metalness: 0.28 });
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), tint = new THREE.Color();
  const axis = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const set = (mesh: THREE.InstancedMesh, index: number, part: TowerPart, y = part.at[1]): void => {
    const [x, , z] = part.at;
    if (part.axis) rotation.setFromUnitVectors(up, axis.set(...part.axis).normalize());
    else rotation.identity();
    mesh.setMatrixAt(index, matrix.compose(position.set(x, y, z), rotation, scale.set(...part.size)));
  };
  const batch = (name: string, parts: readonly TowerPart[], surface: THREE.Material, cells = 1): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(surface === material ? celled(geometry, cells).clone() : geometry, surface, parts.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parts.forEach((part, index) => {
      set(mesh, index, part);
      mesh.setColorAt(index, tint.setHex(part.tint));
    });
    return mesh;
  };

  const lifts = batch('Malibu exterior elevator cars', layout.lifts.map(({ cabin }) => cabin), metal);
  lifts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  lifts.frustumCulled = false;
  for (const { cells, items } of byContour(layout.parts, ({ at, size }) => ({ x: at[0], z: at[2], yaw: 0, width: size[0], depth: size[2] }))) {
    const architecture = batch('Malibu tower architecture and construction', items, material, cells);
    cladParapets(architecture, items, material);
    group.add(buildingSunSource(rigidFixture(architecture, 'aSheets')));
  }
  group.add(lifts);
  const booms = layout.cranes.map((crane) => {
    const boom = batch('Malibu construction crane jib', crane.jib, metal);
    boom.position.set(...crane.pivot);
    boom.rotation.y = crane.turn;
    group.add(rigidFixture(boom));
    return boom;
  });

  const initialTick = -1;
  let tick = initialTick;
  const animationHz = 12;
  return {
    group,
    update(seconds) {
      if (Math.floor(seconds * animationHz) === tick) return;
      tick = Math.floor(seconds * animationHz);
      const lift = TOWN_TOWERS.lift, crane = TOWN_TOWERS.crane;
      layout.lifts.forEach(({ cabin, bottom, travel, phase }, index) => {
        set(lifts, index, cabin, bottom + travel * towerMotion(seconds, lift.period, phase, lift.dwell));
      });
      lifts.instanceMatrix.needsUpdate = layout.lifts.length > 0;
      layout.cranes.forEach(({ turn, phase }, index) => {
        const boom = booms[index];
        if (!boom) return;
        boom.rotation.y = turn + (towerMotion(seconds, crane.period, phase, crane.dwell) - 0.5) * crane.rotate;
        boom.updateMatrix();
        boom.updateMatrixWorld(true);
      });
    },
  };
}
