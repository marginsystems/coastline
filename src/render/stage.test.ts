import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { kickScopedCompile } from './stage-compile.ts';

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
