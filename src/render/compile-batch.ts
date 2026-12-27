import * as THREE from 'three';
import { warmupScene } from './first-draws.ts';
import { collectCompileTargets } from './stage-compile.ts';

type Compiler = Pick<THREE.WebGLRenderer, 'getRenderTarget' | 'getActiveCubeFace' | 'getActiveMipmapLevel' | 'setRenderTarget' | 'compile'>;

export class CompileBatch extends THREE.Group {
  override visible = false;

  override traverse(visit: (object: THREE.Object3D) => void): void {
    for (const item of this.children) visit(item);
  }

  submit(renderer: Compiler, camera: THREE.Camera, lighting: THREE.Scene, target: THREE.WebGLRenderTarget, meshes: readonly THREE.Mesh[]): void {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(target);
      this.children.push(...meshes);
      renderer.compile(this, camera, lighting);
    } finally {
      this.children.length = 0;
      renderer.setRenderTarget(previous, face, level);
    }
  }
}

function canPrepare(material: THREE.Material): boolean {
  return material instanceof THREE.MeshStandardMaterial && (!material.envMap || material.envMap.mapping === THREE.CubeUVReflectionMapping);
}

export function submitSurfaces(
  renderer: Compiler, camera: THREE.Camera, scene: THREE.Scene, target: THREE.WebGLRenderTarget,
  roots: readonly THREE.Object3D[], sources: readonly THREE.Object3D[],
): void {
  if (scene.environment?.mapping !== THREE.CubeUVReflectionMapping) return;
  const lighting = warmupScene(scene, camera);
  for (const source of sources) {
    source.traverseVisible((node) => {
      if (node instanceof THREE.Light && node.layers.test(camera.layers)) lighting.children.push(node);
    });
  }
  const group = new THREE.Group();
  group.children.push(...roots);
  const surfaces = collectCompileTargets(group).filter(({ material }) =>
    Array.isArray(material) ? material.every(canPrepare) : canPrepare(material));
  if (surfaces.length) new CompileBatch().submit(renderer, camera, lighting, target, surfaces);
}
