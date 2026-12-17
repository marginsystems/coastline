import type * as THREE from 'three';

const LIGHT_ARRAYS = new Set(['pointLights', 'spotLights', 'directionalLights', 'hemisphereLights']);

interface LightArray {
  id: string;
  setValue(gl: unknown, value: unknown, textures: unknown): void;
}

function isLightArray(entry: unknown): entry is LightArray {
  if (!entry || typeof entry !== 'object' || !('id' in entry) || typeof entry.id !== 'string') return false;
  return LIGHT_ARRAYS.has(entry.id) && 'seq' in entry && Array.isArray(entry.seq)
    && 'setValue' in entry && typeof entry.setValue === 'function';
}

export function cacheViewLights(renderer: Pick<THREE.WebGLRenderer, 'render'> & { xr: { readonly isPresenting: boolean } }, scene: THREE.Scene) {
  const draw = renderer.render.bind(renderer);
  const installed = new WeakSet<LightArray>();
  let view = 0;
  let active = false;
  renderer.render = (root, camera) => {
    const previous = active;
    view++;
    active = root === scene && !('isArrayCamera' in camera) && !renderer.xr.isPresenting;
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
      if (!isLightArray(entry) || installed.has(entry)) continue;
      installed.add(entry);
      const upload = entry.setValue;
      let lastView = -1;
      let lastArray: unknown;
      entry.setValue = function (gl, value, textures) {
        if (active && lastView === view && lastArray === value) return;
        upload.call(this, gl, value, textures);
        lastView = view;
        lastArray = value;
      };
    }
  };
}
