import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { sizeComposer } from './stage.ts';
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

test('sizeComposer keeps composer render targets at 1x1 when fuseOutput is active and restores drawn size otherwise', () => {
  const renderTarget1 = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const renderTarget2 = renderTarget1.clone();
  const passSizes: [number, number][] = [];
  class RecordingPass extends Pass {
    override setSize(w: number, h: number): void { passSizes.push([w, h]); }
  }
  const pass = new RecordingPass();
  let fullSetSize: [number, number] | null = null;
  const composer = {
    renderTarget1,
    renderTarget2,
    passes: [pass],
    setSize(w: number, h: number) {
      fullSetSize = [w, h];
      renderTarget1.setSize(w, h);
      renderTarget2.setSize(w, h);
      for (const p of this.passes) p.setSize(w, h);
    },
  };

  sizeComposer(composer, 1920, 1080, true);
  assert.deepEqual([renderTarget1.width, renderTarget1.height], [1, 1]);
  assert.deepEqual([renderTarget2.width, renderTarget2.height], [1, 1]);
  assert.deepEqual(passSizes.at(-1), [1920, 1080]);
  assert.equal(fullSetSize, null);

  sizeComposer(composer, 1920, 1080, false);
  assert.deepEqual([renderTarget1.width, renderTarget1.height], [1920, 1080]);
  assert.deepEqual([renderTarget2.width, renderTarget2.height], [1920, 1080]);
  assert.deepEqual(fullSetSize, [1920, 1080]);

  sizeComposer(composer, 1280, 720, true);
  assert.deepEqual([renderTarget1.width, renderTarget1.height], [1, 1]);
  assert.deepEqual([renderTarget2.width, renderTarget2.height], [1, 1]);
  assert.deepEqual(passSizes.at(-1), [1280, 720]);

  renderTarget1.dispose();
  renderTarget2.dispose();
});

test('stage configures depth-free EffectComposer buffers, dedicated 2x2 shadow warmup target, and WebGL context recovery', () => {
  const source = readFileSync('src/render/stage.ts', 'utf8');
  assert.ok(source.includes('{ type: THREE.HalfFloatType, depthBuffer: false }'));
  assert.ok(source.includes('const shadowWarmup = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: true, stencilBuffer: false })'));
  assert.ok(source.includes('recoverGraphics(canvas, () => { showGraphicsRecoveryNotice(); })'));
  assert.ok(source.includes('pacific.update(renderer, scene, camera, reflection.desiredSize, deltaSeconds)'));
});
