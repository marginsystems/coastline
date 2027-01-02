import { LoaderUtils, type CompressedTexture, type WebGLRenderer } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { releaseSceneCompressedTextures } from '../render/texture-release.ts';

export const PEOPLE_MODEL = 'models/civilians.glb';

export const MODEL_TEXTURES = {
  workerLimit: 4,
  constrainedWorkerLimit: 2,
  constrainedMemoryGb: 4,
  constrainedCores: 4,
  idleDisposeMs: 8000,
} as const;

export interface TranscoderEnvironment {
  readonly deviceMemory?: number;
  readonly hardwareConcurrency?: number;
  readonly userAgent?: string;
  readonly coarsePointer?: boolean;
}

export function ktx2WorkerLimit(env?: TranscoderEnvironment): number {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const memory = env?.deviceMemory ?? (nav && 'deviceMemory' in nav ? Number(Reflect.get(nav, 'deviceMemory')) : undefined);
  const cores = env?.hardwareConcurrency ?? nav?.hardwareConcurrency;
  const ua = env?.userAgent ?? nav?.userAgent ?? '';
  const coarse = env?.coarsePointer ?? (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false);
  const mobile = coarse || /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const constrained = mobile
    || (memory !== undefined && Number.isFinite(memory) && memory <= MODEL_TEXTURES.constrainedMemoryGb)
    || (cores !== undefined && cores > 0 && cores <= MODEL_TEXTURES.constrainedCores);
  return constrained ? MODEL_TEXTURES.constrainedWorkerLimit : MODEL_TEXTURES.workerLimit;
}

let boundRenderer: WebGLRenderer | null = null;
let transcoder: KTX2Loader | null = null;
let activeTranscoderUsers = 0;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function cancelIdleDispose(): void {
  if (idleTimer === null) return;
  clearTimeout(idleTimer);
  idleTimer = null;
}

export function disposeIdleTranscoder(): boolean {
  cancelIdleDispose();
  if (activeTranscoderUsers > 0 || !transcoder) return false;
  const current = transcoder;
  transcoder = null;
  if (current.transcoderPending !== null) current.dispose();
  return true;
}

function scheduleIdleDispose(): void {
  cancelIdleDispose();
  if (activeTranscoderUsers > 0 || !transcoder) return;
  const timer = setTimeout(() => {
    idleTimer = null;
    disposeIdleTranscoder();
  }, MODEL_TEXTURES.idleDisposeMs);
  if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref();
  }
  idleTimer = timer;
}

export function holdTextureTranscoder(): () => void {
  activeTranscoderUsers += 1;
  cancelIdleDispose();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeTranscoderUsers = Math.max(0, activeTranscoderUsers - 1);
    if (activeTranscoderUsers === 0) scheduleIdleDispose();
  };
}

export function warmTextureTranscoder(loader: KTX2Loader): void {
  if (loader.transcoderPending) return;
  const pending = loader.init();
  void pending.catch(() => {
    if (loader.transcoderPending !== pending) return;
    loader.dispose();
    loader.transcoderPending = null;
  });
}

function ensureTranscoder(renderer: WebGLRenderer): KTX2Loader {
  cancelIdleDispose();
  if (transcoder) return transcoder;
  transcoder = new KTX2Loader().detectSupport(renderer).setWorkerLimit(ktx2WorkerLimit());
  if (typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined') warmTextureTranscoder(transcoder);
  if (activeTranscoderUsers === 0) scheduleIdleDispose();
  return transcoder;
}

export function bindTextureTranscoder(renderer: WebGLRenderer): KTX2Loader {
  boundRenderer = renderer;
  return ensureTranscoder(renderer);
}

export function hasActiveTranscoder(): boolean {
  return transcoder !== null;
}

export function resetTranscoderForTest(): void {
  cancelIdleDispose();
  activeTranscoderUsers = 0;
  if (transcoder && transcoder.transcoderPending !== null) transcoder.dispose();
  transcoder = null;
  boundRenderer = null;
}

export async function transcodeKtx2(renderer: WebGLRenderer, bytes: Uint8Array): Promise<CompressedTexture> {
  const release = holdTextureTranscoder();
  try {
    const ktx = bindTextureTranscoder(renderer);
    return await new Promise<CompressedTexture>((resolve, reject) => {
      ktx.parse(bytes.slice().buffer, resolve, reject);
    });
  } finally {
    release();
  }
}

export function modelLoader(): GLTFLoader {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  if (boundRenderer) loader.setKTX2Loader(ensureTranscoder(boundRenderer));
  const baseLoad = loader.load.bind(loader);
  const baseParse = loader.parse.bind(loader);
  loader.load = (url, onLoad, onProgress, onError) => {
    const release = holdTextureTranscoder();
    if (boundRenderer) loader.setKTX2Loader(ensureTranscoder(boundRenderer));
    try {
      baseLoad(
        url,
        (gltf) => {
          release();
          onLoad(gltf);
        },
        onProgress,
        (error) => {
          release();
          onError?.(error);
        },
      );
    } catch (error: unknown) {
      release();
      throw error;
    }
  };
  loader.parse = (data, path, onLoad, onError) => {
    const release = holdTextureTranscoder();
    if (boundRenderer) loader.setKTX2Loader(ensureTranscoder(boundRenderer));
    try {
      baseParse(
        data,
        path,
        (gltf) => {
          releaseSceneCompressedTextures(gltf.scene);
          release();
          onLoad(gltf);
        },
        (error) => {
          release();
          onError?.(error);
        },
      );
    } catch (error: unknown) {
      release();
      throw error;
    }
  };
  return loader;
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
