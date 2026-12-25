import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createSteadyShadows } from '../three-kit/steady-shadows.ts';
import { collectCompileTargets, collectCompileTextures, collectShadowTargets, makeShadowDepthMaterial } from './stage-compile.ts';

test('collectCompileTargets lists every material once and keeps instanced meshes apart', () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mapA = new THREE.Texture();
  const uniformTex = new THREE.Texture();
  const opaqueA = new THREE.MeshStandardMaterial({ color: 0x888888, map: mapA });
  const opaqueB = new THREE.MeshStandardMaterial({ color: 0x444444, map: mapA });
  const transparent = new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true });
  const doubleSided = new THREE.MeshStandardMaterial({ color: 0x888888, map: mapA, side: THREE.DoubleSide });
  const emissive = new THREE.MeshStandardMaterial({ color: 0x888888, map: mapA, emissiveMap: mapA });
  const shaderA = new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=vec4(0.0);}', fragmentShader: 'void main(){gl_FragColor=vec4(1.0);}', uniforms: { uTex: { value: uniformTex } } });
  const shaderB = new THREE.ShaderMaterial({ vertexShader: 'void main(){gl_Position=vec4(0.0);}', fragmentShader: 'void main(){gl_FragColor=vec4(0.5);}' });
  const m1 = new THREE.Mesh(geo, opaqueA);
  m1.castShadow = true;
  const m2 = new THREE.Mesh(geo, opaqueB);
  m2.castShadow = true;
  const m3 = new THREE.Mesh(geo, transparent);
  const m4 = new THREE.Mesh(geo, doubleSided);
  const m5 = new THREE.Mesh(geo, emissive);
  const m6 = new THREE.Mesh(geo, shaderA);
  const m7 = new THREE.Mesh(geo, shaderB);
  const inst = new THREE.InstancedMesh(geo, opaqueA, 2);
  inst.castShadow = true;
  root.add(m1, m2, m3, m4, m5, m6, m7, inst);

  const targets = collectCompileTargets(root);
  root.add(new THREE.Mesh(geo, opaqueA));
  assert.equal(targets.length, 8);
  assert.equal(collectCompileTargets(root).length, 8);
  const shadowTargets = collectShadowTargets(root);
  assert.equal(shadowTargets.length, 2, 'shadow targets deduplicate identical casters while separating instanced casters');
  const textures = collectCompileTextures(root);
  assert.equal(textures.length, 2, 'shared textures deduplicate cleanly and ShaderMaterial uniform textures are collected');
  assert.ok(textures.includes(mapA));
  assert.ok(textures.includes(uniformTex));
});

test('warm-up keeps vertex alpha and double-sided pass variants distinct', () => {
  const root = new THREE.Group();
  const rgb = new THREE.PlaneGeometry();
  const rgba = new THREE.PlaneGeometry();
  rgb.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  rgba.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(16), 4));
  const normal = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide });
  const single = normal.clone();
  single.forceSinglePass = true;
  const additive = normal.clone();
  additive.blending = THREE.AdditiveBlending;
  root.add(new THREE.Mesh(rgb, normal), new THREE.Mesh(rgba, normal), new THREE.Mesh(rgb, single), new THREE.Mesh(rgb, additive));
  assert.equal(collectCompileTargets(root).length, 4);
});

test('materials that differ only in a define or a clear coat are both prepared', () => {
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry();
  const plain = new THREE.MeshPhysicalMaterial(), coated = new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), sided = new THREE.MeshPhysicalMaterial();
  sided.defines = { ...sided.defines, STREET_SIDE: '' };
  root.add(...[plain, coated, sided].map((material) => new THREE.Mesh(geometry, material)));
  assert.deepEqual(collectCompileTargets(root).map((mesh) => mesh.material), [plain, coated, sided]);
});

test('a shared shadow material is prepared with the texture and side its mesh will draw it with', () => {
  const map = new THREE.Texture();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  createSteadyShadows().steady(mesh);
  assert.ok(mesh.customDepthMaterial);
  const prepared = makeShadowDepthMaterial(mesh, mesh.material);
  assert.equal(prepared.material, mesh.customDepthMaterial);
  assert.equal(prepared.owned, false);
  assert.ok(prepared.material instanceof THREE.MeshDepthMaterial);
  assert.equal(prepared.material.map, map);
  assert.equal(prepared.material.side, THREE.DoubleSide);
});
