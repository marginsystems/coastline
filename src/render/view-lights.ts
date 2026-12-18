import type * as THREE from 'three';

const LIGHT_ARRAYS = new Set(['pointLights', 'spotLights', 'directionalLights', 'hemisphereLights', 'directionalLightShadows']);

interface ViewUniform {
  id: string;
  setValue(gl: unknown, value: unknown, textures: unknown): void;
}

function isViewUniform(entry: unknown): entry is ViewUniform {
  if (!entry || typeof entry !== 'object' || !('id' in entry) || typeof entry.id !== 'string') return false;
  if (!('setValue' in entry) || typeof entry.setValue !== 'function') return false;
  if (entry.id === 'directionalShadowMatrix') return 'size' in entry && typeof entry.size === 'number';
  if (entry.id === 'projectionMatrix' || entry.id === 'viewMatrix') return true;
  return LIGHT_ARRAYS.has(entry.id) && 'seq' in entry && Array.isArray(entry.seq);
}

export function cacheViewLights(renderer: Pick<THREE.WebGLRenderer, 'render'> & { xr: { readonly isPresenting: boolean } }, scene: THREE.Scene) {
  const draw = renderer.render.bind(renderer);
  const installed = new WeakSet<ViewUniform>();
  let view = 0;
  let active: THREE.Camera | null = null;
  renderer.render = (root, camera) => {
    const previous = active;
    view++;
    active = root === scene && !('isArrayCamera' in camera) && !renderer.xr.isPresenting ? camera : null;
    try {
      draw(root, camera);
    } finally {
      active = previous;
      view++;
    }
  };
  return (uniforms: unknown): void => {
    if (!uniforms || typeof uniforms !== 'object' || !('seq' in uniforms) || !Array.isArray(uniforms.seq)) return;
    for (const entry of uniforms.seq) {
      if (!isViewUniform(entry) || installed.has(entry)) continue;
      installed.add(entry);
      const upload = entry.setValue;
      const cameraField = entry.id === 'projectionMatrix' ? 'projectionMatrix' : entry.id === 'viewMatrix' ? 'matrixWorldInverse' : null;
      let lastView = -1;
      let lastValue: unknown;
      entry.setValue = function (gl, value, textures) {
        if (active && lastView === view && lastValue === value && (!cameraField || value === active[cameraField])) return;
        upload.call(this, gl, value, textures);
        lastView = view;
        lastValue = value;
      };
    }
  };
}
