import { LoaderUtils, type WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export const PEOPLE_MODEL = 'models/civilians.glb';

export const MODEL_TEXTURES = {
  workerLimit: 4,
} as const;

let transcoder: KTX2Loader | null = null;

export function warmTextureTranscoder(loader: KTX2Loader): void {
  if (loader.transcoderPending) return;
  const pending = loader.init();
  void pending.catch(() => {
    if (loader.transcoderPending !== pending) return;
    loader.dispose();
    loader.transcoderPending = null;
  });
}

export function bindTextureTranscoder(renderer: WebGLRenderer): KTX2Loader {
  if (transcoder) return transcoder;
  transcoder = new KTX2Loader().detectSupport(renderer).setWorkerLimit(MODEL_TEXTURES.workerLimit);
  if (typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined') warmTextureTranscoder(transcoder);
  return transcoder;
}

export function modelLoader(): GLTFLoader {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return transcoder ? loader.setKTX2Loader(transcoder) : loader;
}

const early = new Map<string, Promise<ArrayBuffer | null>>();

export function fetchModelEarly(url: string): Promise<ArrayBuffer | null> {
  const bytes = early.get(url) ?? fetch(url).then((reply) => reply.ok ? reply.arrayBuffer() : null).catch(() => null);
  early.set(url, bytes);
  return bytes;
}

export async function loadModel(url: string): Promise<GLTF> {
  const bytes = await early.get(url);
  early.delete(url);
  return bytes ? modelLoader().parseAsync(bytes, LoaderUtils.extractUrlBase(url)) : modelLoader().loadAsync(url);
}
