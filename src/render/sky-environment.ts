import * as THREE from 'three';

const generators = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();

export function skyEnvironment(renderer: THREE.WebGLRenderer, sky: THREE.Scene, sigma: number, near: number, far: number): THREE.Texture {
  let generator = generators.get(renderer);
  if (!generator) {
    generator = new THREE.PMREMGenerator(renderer);
    generators.set(renderer, generator);
  }
  return generator.fromScene(sky, sigma, near, far).texture;
}
