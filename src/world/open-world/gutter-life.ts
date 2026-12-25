import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DrainInletSpec } from '../../../sim/world/street-realism.ts';
import { onGround } from '../ground-layers.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { createFieldMouse } from './field-mouse.ts';
import { drainSoffit, STORM_DRAIN } from './storm-drains.ts';
import { trappedLiner } from './wind-litter.ts';

const CURB = {
  draw: 46, detail: 24, emerge: 15, scare: 3, hide: 20,
  lip: drainSoffit, pool: 0.012, grate: 0.023, startX: STORM_DRAIN.lip, endX: -0.02, dripZ: 0.706,
  gravity: 9.81, wetRate: 2.55, dryRate: 0.52, rippleSpeed: 0.43, start: 0.025, maxStep: 0.1,
  slots: 21, stride: 0.054, bolt: 0.011, base: STORM_DRAIN.pit.x, leaves: 7,
  post: 0.012, postRecess: 0.0005, roughness: 0.74, metalness: 0.35,
  iron: { side: 0x3b3733, end: 0x3e3a36, bolt: 0x5c5b58, jamb: 0x39362f, post: 0x2e2d2b, spine: 0x2f3233, rusted: 0x38332f, slat: 0x343738 },
} as const;

function ironwork() {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, c: number) => {
    const tint = new THREE.Color(c);
    const v = g.getAttribute('position');
    const shades = new THREE.Float32BufferAttribute(new Float32Array(v.count * 3), 3);
    for (let i = 0; i < v.count; i++) {
      const exposure = 0.55 + 0.45 * THREE.MathUtils.smoothstep(v.getY(i), 0.009, CURB.grate);
      shades.setXYZ(i, tint.r * exposure, tint.g * exposure, tint.b * exposure);
    }
    parts.push(g.setAttribute('color', shades));
  };
  const bar = (x: number, z: number, width: number, length: number, tint: number) =>
    add(new THREE.BoxGeometry(width, 0.014, length).translate(CURB.base + x, CURB.grate - 0.007, z), tint);
  for (const side of [-1, 1]) {
    bar(0.194 * side, 0, 0.032, 1.26, CURB.iron.side);
    bar(0, 0.6 * side, 0.356, 0.06, CURB.iron.end);
    for (const x of [-0.15, 0.15]) {
      add(new THREE.CylinderGeometry(CURB.bolt, CURB.bolt, 0.006, 6).translate(CURB.base + x, CURB.grate, 0.6 * side), CURB.iron.bolt);
    }
  }
  for (const z of [-0.624, -0.391, -0.17, 0.17, 0.391, 0.624]) {
    const end = Math.abs(z) > 0.6;
    add(new THREE.BoxGeometry(CURB.post, drainSoffit, end ? 0.066 : 0.023)
      .translate(STORM_DRAIN.lip + CURB.postRecess + CURB.post / 2, drainSoffit / 2, z), end ? CURB.iron.jamb : CURB.iron.post);
  }
  bar(0, 0, 0.017, 1.14, CURB.iron.spine);
  for (let i = 0; i < CURB.slots; i++) {
    bar(0, (i - (CURB.slots - 1) / 2) * CURB.stride, 0.356, 0.021, i % 5 === 2 ? CURB.iron.rusted : CURB.iron.slat);
  }
  const metal = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return metal;
}

const flight = Math.sqrt(2 * (CURB.lip - CURB.pool) / CURB.gravity);

export function dripHeight(seconds: number) {
  return Math.max(CURB.pool, CURB.lip - CURB.gravity * seconds * seconds * 0.5);
}

function basin(count: number) {
  const geometry = new THREE.PlaneGeometry(0.67, 1.4).rotateX(-Math.PI / 2);
  const material = new THREE.MeshStandardMaterial({
    color: 0x3e4549, roughness: 0.075, metalness: 0.34, envMapIntensity: 1.65,
    transparent: true, depthWrite: false,
  });
  const level = { value: 0 };
  const front = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('wash', front);
  material.customProgramCacheKey = () => 'gutter-runoff';
  material.onBeforeCompile = shader => {
    shader.uniforms.uRunoff = level;
    const vary = 'varying vec3 vRunoff; varying vec3 vStreamRight;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wash; ' + vary)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRunoff = vec3(position.xz, wash);
        vStreamRight = instanceMatrix[0].xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRunoff; ' + vary)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 shore = vRunoff.xy;
        float edge = length((shore - vec2(-0.041, 0.162)) * vec2(4.6, 2.22));
        float irregular = 0.065 * sin(shore.x * 32.0 + sin(shore.y * 23.0)) + 0.047 * sin(shore.y * 48.0)
          + 0.03 * cos(shore.x * 136.0 + shore.y * 77.0);
        float bank = edge + irregular;
        float fullness = 0.36 + 0.62 * sqrt(max(0.0, uRunoff));
        float depth = 1.0 - smoothstep(fullness - 0.24, fullness, bank);
        diffuseColor.a *= depth * smoothstep(0.02, 0.16, uRunoff) * 0.86;
        if (diffuseColor.a < 0.006) discard;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float r = length(shore);
        float wave = r - vRunoff.z;
        float raise = sin(wave * 310.0) * (1.0 - smoothstep(0.003, 0.027, abs(wave))) * (1.0 - smoothstep(0.02, 0.19, r));
        vec3 tilt = vStreamRight * shore.x + cross(vStreamRight, vec3(0.0, 1.0, 0.0)) * shore.y;
        normal = normalize(normal + mat3(viewMatrix) * tilt * (0.13 * raise / max(r, 0.002)));`);
  };
  return { geometry, material, level, front };
}

function leafGeometry() {
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, -0.057, -0.025, 0.006, -0.014, -0.021, 0.004, 0.019, 0, 0.013, 0.054,
    0.018, 0.002, 0.026, 0.024, 0.009, -0.007, 0, 0, 0,
  ], 3));
  const indices: number[] = [];
  for (let i = 0; i < 6; i++) indices.push(6, i, (i + 1) % 6);
  leaf.setIndex(indices);
  leaf.computeVertexNormals();
  return leaf;
}

function uploadRange(attr: THREE.BufferAttribute | THREE.InstancedBufferAttribute, count: number): void {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

export function createGutterLife(drains: readonly DrainInletSpec[]) {
  const group = new THREE.Group();
  group.name = 'Curb runoff and litter';
  const count = Math.max(1, drains.length);
  const batches: THREE.InstancedMesh[] = [];
  const batch = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, n = count) => {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    batches.push(mesh);
    group.add(mesh);
    return mesh;
  };
  const slats = batch('Oxidised cast iron slots', ironwork(), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: CURB.roughness, metalness: CURB.metalness,
  }));
  const water = basin(count);
  const pools = onGround(batch('Gutter runoff', water.geometry, water.material), 'contact');
  const drops = batch('Drops', new THREE.SphereGeometry(1, 7, 5), new THREE.MeshStandardMaterial({
    color: 0xc5deeb, envMapIntensity: 1.9, metalness: 0.72, roughness: 0.08, transparent: true, opacity: 0.84, depthWrite: false,
  }));
  const leaves = batch('Fallen leaves', leafGeometry(), new THREE.MeshStandardMaterial({
    roughness: 0.86, side: THREE.DoubleSide,
  }), CURB.leaves * count);
  const sites = drains.map(d => ({
    d, matrix: new THREE.Matrix4().makeRotationY(d.yaw).setPosition(d.x, d.y, d.z),
    phase: Math.abs(Math.sin(d.x * 1.7 + d.z * 7.43)), drip: 0, distance: Infinity,
  }));
  const mouse = createFieldMouse(), liner = trappedLiner();
  group.add(mouse.root, liner.root);
  let home: typeof sites[number] | undefined;
  let pinned: typeof sites[number] | undefined;
  const local = new THREE.Object3D(), transform = new THREE.Matrix4(), color = new THREE.Color();
  let previous = 0;
  let lastSlatsX = Infinity, lastSlatsZ = Infinity;
  let lastLeafX = Infinity, lastLeafZ = Infinity, lastLeafLevel = -1;
  return {
    group, pools,
    update(time: number, x: number, z: number, rain: number, retained: number) {
      const dt = THREE.MathUtils.clamp(time - previous, 0, CURB.maxStep);
      previous = time;
      const level = Math.max(rain * 0.32, retained);
      water.level.value = level;
      const slatsChanged = x !== lastSlatsX || z !== lastSlatsZ;
      const leafColorChanged = x !== lastLeafX || z !== lastLeafZ || level !== lastLeafLevel;
      if (slatsChanged) slats.count = 0;
      pools.count = 0;
      drops.count = 0;
      leaves.count = 0;
      let nearest: typeof home, second: typeof home;
      for (const site of sites) {
        const { d, matrix, phase } = site;
        const square = (x - d.x) ** 2 + (z - d.z) ** 2;
        if (square > CURB.draw ** 2) {
          site.distance = Infinity;
          continue;
        }
        site.distance = Math.sqrt(square);
        if (slatsChanged) slats.setMatrixAt(slats.count++, matrix);
        if (site.distance > CURB.detail) continue;
        if (!nearest || site.distance < nearest.distance) {
          second = nearest;
          nearest = site;
        } else if (!second || site.distance < second.distance) second = site;
        if (level > CURB.start) {
          const rate = THREE.MathUtils.lerp(CURB.dryRate, CURB.wetRate, rain) * (0.7 + 0.44 * phase);
          site.drip = (site.drip + dt * rate) % 1;
          const age = ((site.drip + phase) % 1) / rate;
          if (age <= flight || 1 / rate - age < 0.2) {
            const t = age <= flight ? age : 0;
            const size = age <= flight ? 1 : 1 - (1 / rate - age) / 0.2;
            local.position.set(THREE.MathUtils.lerp(CURB.startX, CURB.endX, t / flight), dripHeight(t), CURB.dripZ);
            local.rotation.set(0, 0, 0);
            local.scale.setScalar(0.008 * size);
            local.scale.y *= 1.13 + t * 6;
            local.updateMatrix();
            drops.setMatrixAt(drops.count++, transform.multiplyMatrices(matrix, local.matrix));
          }
          water.front.setX(pools.count, age < flight ? 1 : (age - flight) * CURB.rippleSpeed);
          pools.setMatrixAt(pools.count++, transform.multiplyMatrices(matrix, local.matrix.makeTranslation(CURB.endX, CURB.pool, CURB.dripZ)));
        }
        for (let j = 0; j < CURB.leaves; j++) {
          const a = phase * 21 + j * 47.3;
          const flutter = Math.max(0, Math.sin(time * 1.8 + a)) ** 5 * Math.sin(time * 15 + a) * (1 - level);
          local.position.set(-0.145 + Math.cos(a) * 0.17, 0.012 + 0.013 * Math.abs(flutter), -0.86 - 0.29 * j + Math.sin(a) * 0.11);
          local.rotation.set(0, a + 0.3 * flutter, flutter * 0.45, 'YXZ');
          local.scale.setScalar(0.92 + Math.sin(a) * 0.35);
          local.updateMatrix();
          if (leafColorChanged) {
            leaves.setColorAt(leaves.count, color.setHSL(0.093 + Math.sin(a) * 0.043, 0.48, (0.37 + Math.cos(a) * 0.081) * (1 - level * 0.49), THREE.SRGBColorSpace));
          }
          leaves.setMatrixAt(leaves.count++, transform.multiplyMatrices(matrix, local.matrix));
        }
      }
      slats.visible = slats.count > 0;
      if (slatsChanged && slats.visible) uploadRange(slats.instanceMatrix, slats.count);
      lastSlatsX = x;
      lastSlatsZ = z;
      pools.visible = pools.count > 0;
      if (pools.visible) {
        uploadRange(pools.instanceMatrix, pools.count);
        uploadRange(water.front, pools.count);
      }
      drops.visible = drops.count > 0;
      if (drops.visible) uploadRange(drops.instanceMatrix, drops.count);
      leaves.visible = leaves.count > 0;
      if (leaves.visible) {
        uploadRange(leaves.instanceMatrix, leaves.count);
        if (leafColorChanged && leaves.instanceColor) uploadRange(leaves.instanceColor, leaves.count);
      }
      lastLeafX = x;
      lastLeafZ = z;
      lastLeafLevel = level;
      if (!home || home.distance > CURB.hide) {
        mouse.reset();
        home = nearest && nearest.distance < CURB.emerge && nearest !== pinned ? nearest : undefined;
      }
      if (home) mouse.update(home.d, time, dt, home.distance < CURB.scare || rain > 0.44);
      if (!pinned || pinned.distance > CURB.detail) pinned = nearest === home ? second : nearest;
      liner.root.visible = !!pinned;
      if (pinned) liner.update(pinned.d, time, dt, level, pinned.distance);
    },
    dispose() {
      group.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return;
        if (o instanceof THREE.InstancedMesh) o.dispose();
        o.geometry.dispose();
        for (const mat of Array.isArray(o.material) ? o.material : [o.material]) mat.dispose();
      });
    },
  };
}
