import * as THREE from 'three';

export function shapeKey(mesh: THREE.Mesh): string {
  const { geometry } = mesh;
  const kind = mesh instanceof THREE.InstancedMesh ? `i${mesh.instanceColor ? 'c' : 'p'}${mesh.morphTexture ? 'm' : 's'}` : mesh instanceof THREE.SkinnedMesh ? 'k' : 's';
  const layout = ['normal', 'tangent', 'uv1', 'uv2', 'uv3'].map((name) => Number(geometry.hasAttribute(name))).join('');
  const morphs = (['position', 'normal', 'color'] as const).map((name) => geometry.morphAttributes[name]?.length ?? 0).join('.');
  return `${kind}:c${geometry.getAttribute('color')?.itemSize ?? 0}:${layout}:m${morphs}:${mesh.receiveShadow ? 'r' : 'x'}`;
}

export function collectCompileTargets(root: THREE.Object3D): THREE.Mesh[] {
  const seen = new Set<string>();
  const targets: THREE.Mesh[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    const key = `${mats.map((m) => m.uuid).join('|')}:${shapeKey(object)}`;
    if (seen.has(key)) return;
    seen.add(key);
    targets.push(object);
  });
  return targets;
}

export interface ShadowCompileTarget {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.Material;
}

function shadowMaterialSide(side: THREE.Side): THREE.Side {
  if (side === THREE.FrontSide) return THREE.BackSide;
  if (side === THREE.BackSide) return THREE.FrontSide;
  return THREE.DoubleSide;
}

export function collectShadowTargets(root: THREE.Object3D): ShadowCompileTarget[] {
  const seen = new Set<string>();
  const targets: ShadowCompileTarget[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.castShadow) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    const inst = object instanceof THREE.InstancedMesh ? (object.instanceColor ? 'ic' : 'ip') : object instanceof THREE.SkinnedMesh ? 'k' : 's';
    const morphs = object.geometry.morphAttributes['position']?.length ?? 0;
    const geoColor = `${object.geometry.getAttribute('color')?.itemSize ?? 0}${object.geometry.hasAttribute('normal') ? '1' : '0'}${object.geometry.hasAttribute('uv1') ? '1' : '0'}`;
    for (const mat of mats) {
      const side = mat.shadowSide !== null ? mat.shadowSide : shadowMaterialSide(mat.side);
      const alphaTest = mat.alphaToCoverage ? 0.5 : mat.alphaTest;
      const map: unknown = Reflect.get(mat, 'map');
      const alphaMap: unknown = Reflect.get(mat, 'alphaMap');
      const hasMap = map instanceof THREE.Texture ? `1c${map.channel}` : '0';
      const hasAlpha = alphaMap instanceof THREE.Texture ? `1c${alphaMap.channel}` : '0';
      const hasDisp = Boolean(Reflect.get(mat, 'displacementMap')) && Number(Reflect.get(mat, 'displacementScale') ?? 0) !== 0 ? '1' : '0';
      const custom = object.customDepthMaterial;
      const key = `${inst}:m${morphs}:gc${geoColor}:sd${side}:wf${Reflect.get(mat, 'wireframe') ? '1' : '0'}:at${alphaTest > 0 ? '1' : '0'}:mp${hasMap}:am${hasAlpha}:dm${hasDisp}:rs${object.receiveShadow ? '1' : '0'}:cd${custom ? custom.customProgramCacheKey() : ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ mesh: object, material: mat });
    }
  });
  return targets;
}

export function makeShadowDepthMaterial(mesh: THREE.Mesh, material: THREE.Material): { material: THREE.Material; owned: boolean } {
  const custom = mesh.customDepthMaterial;
  const depth = custom ?? new THREE.MeshDepthMaterial();
  depth.side = material.shadowSide !== null ? material.shadowSide : shadowMaterialSide(material.side);
  depth.alphaTest = material.alphaToCoverage ? 0.5 : material.alphaTest;
  const texture = (key: string): THREE.Texture | null => {
    const value: unknown = Reflect.get(material, key);
    return value instanceof THREE.Texture ? value : null;
  };
  Object.assign(depth, {
    wireframe: Boolean(Reflect.get(material, 'wireframe')),
    map: texture('map'),
    alphaMap: texture('alphaMap'),
    displacementMap: texture('displacementMap'),
    displacementScale: Number(Reflect.get(material, 'displacementScale') ?? 1),
    displacementBias: Number(Reflect.get(material, 'displacementBias') ?? 0),
  });
  return { material: depth, owned: custom === undefined };
}

export interface ScopedCompileRenderer {
  getRenderTarget(): THREE.WebGLRenderTarget | null;
  setRenderTarget(target: THREE.WebGLRenderTarget | null): void;
  compileAsync(object: THREE.Object3D, camera: THREE.Camera, targetScene?: THREE.Scene): Promise<unknown>;
}

export function kickScopedCompile(
  renderer: ScopedCompileRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  object: THREE.Object3D,
  sceneTarget: THREE.WebGLRenderTarget,
  shadowTarget: THREE.WebGLRenderTarget,
  noLights: THREE.Object3D,
  pendingOut?: Promise<unknown>[],
  ownedDepthMaterialsOut?: THREE.Material[],
): { readonly pending: Promise<unknown>[]; readonly ownedDepthMaterials: THREE.Material[] } {
  const hidden: THREE.Object3D[] = [];
  const zeroCount: THREE.InstancedMesh[] = [];
  const pending = pendingOut ?? [];
  const ownedDepthMaterials = ownedDepthMaterialsOut ?? [];
  const callerOwnsCleanup = pendingOut !== undefined && ownedDepthMaterialsOut !== undefined;
  const shadowTargets = collectShadowTargets(object);
  const previous = renderer.getRenderTarget();
  const savedFog = scene.fog;
  try {
    object.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      let cur: THREE.Object3D | null = node;
      while (cur) {
        if (!cur.visible) {
          cur.visible = true;
          hidden.push(cur);
        }
        cur = cur.parent;
      }
      if (node instanceof THREE.InstancedMesh && node.count === 0) {
        node.count = 1;
        zeroCount.push(node);
      }
    });
    renderer.setRenderTarget(sceneTarget);
    pending.push(renderer.compileAsync(object, camera, scene));
    renderer.setRenderTarget(previous);
    const view = new THREE.Group();
    for (const entry of shadowTargets) {
      const { mesh, material } = entry;
      const { material: depthMat, owned } = makeShadowDepthMaterial(mesh, material);
      if (owned) ownedDepthMaterials.push(depthMat);
      const originalMaterial = mesh.material;
      try {
        scene.fog = null;
        mesh.material = depthMat;
        renderer.setRenderTarget(shadowTarget);
        view.children.push(mesh);
        pending.push(renderer.compileAsync(view, camera, scene));
      } finally {
        view.children.length = 0;
        mesh.material = originalMaterial;
        scene.fog = savedFog;
        renderer.setRenderTarget(previous);
      }
    }
    pending.push(renderer.compileAsync(noLights, camera, scene));
  } catch (error) {
    if (!callerOwnsCleanup) {
      const toDispose = ownedDepthMaterials.slice();
      const inflight = pending.slice();
      void Promise.allSettled(inflight).finally(() => {
        for (const mat of toDispose) mat.dispose();
      });
    }
    throw error;
  } finally {
    scene.fog = savedFog;
    renderer.setRenderTarget(previous);
    for (const inst of zeroCount) inst.count = 0;
    for (const obj of hidden) obj.visible = false;
  }
  return { pending, ownedDepthMaterials };
}

export function collectCompileTextures(root: THREE.Object3D): THREE.Texture[] {
  const seen = new Set<THREE.Texture>();
  const keys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'lightMap', 'clearcoatMap'] as const;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    for (const mat of mats) {
      for (const k of keys) {
        const value: unknown = Reflect.get(mat, k);
        if (value instanceof THREE.Texture) seen.add(value);
      }
      if (mat instanceof THREE.ShaderMaterial) {
        for (const uniform of Object.values(mat.uniforms)) {
          if (uniform && uniform.value instanceof THREE.Texture) seen.add(uniform.value);
        }
      }
    }
  });
  return [...seen];
}
