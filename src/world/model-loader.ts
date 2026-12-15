import type * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export const MODEL_TEXTURES = {
  workerLimit: 4,
} as const;

let transcoder: KTX2Loader | null = null;

export function bindTextureTranscoder(renderer: THREE.WebGLRenderer): KTX2Loader {
  transcoder ??= new KTX2Loader().detectSupport(renderer).setWorkerLimit(MODEL_TEXTURES.workerLimit);
  return transcoder;
}

export function modelLoader(): GLTFLoader {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return transcoder ? loader.setKTX2Loader(transcoder) : loader;
}
