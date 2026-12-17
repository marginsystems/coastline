import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { collectCompileTargets, collectCompileTextures, collectShadowTargets, compileMaterialKey, kickScopedCompile } from './stage.ts';

test('collectCompileTargets deduplicates identical material variants while keeping distinct instanced, shader, and transparent meshes', () => {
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
  assert.equal(targets.length, 7, 'duplicates collapse while transparent, double-sided, emissiveMap, distinct ShaderMaterials, and instanced meshes stay distinct');
  assert.equal(compileMaterialKey(opaqueA, m1), compileMaterialKey(opaqueB, m2));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(opaqueA, inst));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(transparent, m3));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(doubleSided, m4));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(emissive, m5));
  assert.notEqual(compileMaterialKey(shaderA, m6), compileMaterialKey(shaderB, m7));
  const shadowTargets = collectShadowTargets(root);
  assert.equal(shadowTargets.length, 2, 'shadow targets deduplicate identical casters while separating instanced casters');
  const textures = collectCompileTextures(root);
  assert.equal(textures.length, 2, 'shared textures deduplicate cleanly and ShaderMaterial uniform textures are collected');
  assert.ok(textures.includes(mapA));
  assert.ok(textures.includes(uniformTex));
});

test('kickScopedCompile restores scene.fog, materials, visibility, and instance counts synchronously before promises settle', async () => {
  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0x112233, 0.002);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera();
  const root = new THREE.Group();
  root.visible = false;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const inst = new THREE.InstancedMesh(geo, mat, 4);
  inst.count = 0;
  inst.castShadow = true;
  const hiddenLight = new THREE.PointLight(0xffffff, 1, 10);
  hiddenLight.visible = false;
  root.add(inst, hiddenLight);
  scene.add(root);

  const sceneTarget = new THREE.WebGLRenderTarget(2, 2);
  const shadowTarget = new THREE.WebGLRenderTarget(2, 2);
  const noLights = new THREE.Object3D();
  let currentTarget: THREE.WebGLRenderTarget | null = null;
  const resolvers: (() => void)[] = [];
  const observedFog: (THREE.Fog | THREE.FogExp2 | null)[] = [];
  const observedCounts: number[] = [];

  const { pending, ownedDepthMaterials } = kickScopedCompile(
    {
      getRenderTarget: () => currentTarget,
      setRenderTarget: (next) => { currentTarget = next; },
      compileAsync: (_obj, _cam, targetScene) => {
        observedFog.push(targetScene?.fog ?? null);
        observedCounts.push(inst.count);
        return new Promise<void>((resolve) => { resolvers.push(resolve); });
      },
    },
    scene,
    camera,
    root,
    sceneTarget,
    shadowTarget,
    noLights,
  );

  assert.equal(pending.length, 3);
  assert.equal(scene.fog, fog);
  assert.equal(inst.material, mat);
  assert.equal(inst.count, 0);
  assert.equal(root.visible, false);
  assert.equal(hiddenLight.visible, false);
  assert.equal(currentTarget, null);
  assert.equal(observedFog[0], fog);
  assert.equal(observedFog[1], null);
  assert.equal(observedFog[2], fog);
  assert.equal(observedCounts[0], 1);

  for (const resolve of resolvers) resolve();
  await Promise.all(pending);
  for (const depthMat of ownedDepthMaterials) depthMat.dispose();
  sceneTarget.dispose();
  shadowTarget.dispose();
  geo.dispose();
  mat.dispose();
});

test('kickScopedCompile restores scene state and disposes owned depth materials if compileAsync throws midway', async () => {
  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0x112233, 0.002);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera();
  const root = new THREE.Group();
  root.visible = false;
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const matA = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const matB = new THREE.MeshStandardMaterial({ color: 0x222222, side: THREE.DoubleSide });
  const meshA = new THREE.Mesh(geo, matA);
  meshA.castShadow = true;
  const meshB = new THREE.Mesh(geo, matB);
  meshB.castShadow = true;
  root.add(meshA, meshB);
  scene.add(root);

  const sceneTarget = new THREE.WebGLRenderTarget(2, 2);
  const shadowTarget = new THREE.WebGLRenderTarget(2, 2);
  const noLights = new THREE.Object3D();
  let currentTarget: THREE.WebGLRenderTarget | null = null;
  let calls = 0;
  let disposedCount = 0;
  const resolvers: (() => void)[] = [];
  const origDispose = THREE.MeshDepthMaterial.prototype.dispose;
  THREE.MeshDepthMaterial.prototype.dispose = function () {
    disposedCount++;
    origDispose.call(this);
  };
  try {
    assert.throws(() => {
      kickScopedCompile(
        {
          getRenderTarget: () => currentTarget,
          setRenderTarget: (next) => { currentTarget = next; },
          compileAsync: () => {
            calls++;
            if (calls === 3) throw new Error('boom');
            return new Promise<void>((resolve) => { resolvers.push(resolve); });
          },
        },
        scene,
        camera,
        root,
        sceneTarget,
        shadowTarget,
        noLights,
      );
    }, /boom/);
    assert.equal(scene.fog, fog);
    assert.equal(meshA.material, matA);
    assert.equal(meshB.material, matB);
    assert.equal(root.visible, false);
    assert.equal(currentTarget, null);
    assert.equal(disposedCount, 0);
    for (const resolve of resolvers) resolve();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(disposedCount, 2);
  } finally {
    THREE.MeshDepthMaterial.prototype.dispose = origDispose;
    sceneTarget.dispose();
    shadowTarget.dispose();
    geo.dispose();
    matA.dispose();
    matB.dispose();
  }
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
