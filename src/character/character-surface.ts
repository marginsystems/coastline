import * as THREE from 'three';
import { clamp } from '../../sim/math.ts';

interface MaterialSlot {
  readonly mat: THREE.MeshStandardMaterial;
  readonly baseColor: THREE.Color;
  readonly baseRoughness: number;
  readonly baseEnv: number;
  readonly wetRoughness: number;
  readonly wetDarken: number;
  readonly wetEnv: number;
}

const SURFACE = {
  size: 64,
  soakRate: 0.65,
  dryRate: 0.22,
  epsilon: 0.005,
} as const;

let fabricNormal: THREE.DataTexture | null = null;
let grainNormal: THREE.DataTexture | null = null;
let strandNormal: THREE.DataTexture | null = null;

function buildNormalTexture(size: number, sample: (x: number, y: number) => number, strength: number, repeat: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = sample(x, y);
    }
  }
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = ((heights[y * size + xp] ?? 0) - (heights[y * size + xm] ?? 0)) * strength;
      const dy = ((heights[yp * size + x] ?? 0) - (heights[ym * size + x] ?? 0)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.needsUpdate = true;
  return tex;
}

function getMicroMaps(): { fabric: THREE.DataTexture; grain: THREE.DataTexture; strand: THREE.DataTexture } {
  const n = SURFACE.size;
  fabricNormal ??= buildNormalTexture(n, (x, y) => {
    const diag = Math.sin(((x + y) / n) * Math.PI * 16);
    const warp = Math.sin((x / n) * Math.PI * 32) * 0.45;
    const weft = Math.sin((y / n) * Math.PI * 32) * 0.45;
    return diag * 0.55 + warp * weft;
  }, 1.35, 24);
  grainNormal ??= buildNormalTexture(n, (x, y) => {
    const a = Math.sin((x * 3 + y * 5) * 0.45) * Math.cos((x * 5 - y * 2) * 0.37);
    const b = Math.sin((x * 7 - y * 3) * 0.29);
    return a * 0.65 + b * 0.35;
  }, 1.15, 14);
  strandNormal ??= buildNormalTexture(n, (x, y) => {
    return Math.sin((x / n) * Math.PI * 28) * 0.8 + Math.sin(((x * 2 + y) / n) * Math.PI * 12) * 0.2;
  }, 1.25, 18);
  return { fabric: fabricNormal, grain: grainNormal, strand: strandNormal };
}

export interface CharacterSurface {
  update(targetWetness: number, dt: number, snap?: boolean): void;
  resync(): void;
  readonly wetness: number;
}

export function createCharacterSurface(model: THREE.Object3D): CharacterSurface {
  const maps = getMicroMaps();
  const slots: MaterialSlot[] = [];
  const seen = new Set<THREE.MeshStandardMaterial>();
  model.traverse((part) => {
    if (!(part instanceof THREE.SkinnedMesh) || !(part.material instanceof THREE.MeshStandardMaterial)) return;
    const mat = part.material;
    if (seen.has(mat)) return;
    seen.add(mat);
    const name = mat.name;
    let wetRoughness = mat.roughness;
    let wetDarken = 1;
    let wetEnv = 1.15;
    if (name === 'Shirting' || name === 'Denim') {
      if (!mat.normalMap) {
        mat.normalMap = maps.fabric;
        mat.normalScale.set(name === 'Denim' ? 0.42 : 0.32, name === 'Denim' ? 0.42 : 0.32);
      }
      wetRoughness = name === 'Denim' ? 0.38 : 0.34;
      wetDarken = name === 'Denim' ? 0.72 : 0.76;
      wetEnv = 1.55;
    } else if (name === 'Leather') {
      if (!mat.normalMap) {
        mat.normalMap = maps.grain;
        mat.normalScale.set(0.28, 0.28);
      }
      mat.roughness = Math.min(mat.roughness, 0.56);
      wetRoughness = 0.2;
      wetDarken = 0.82;
      wetEnv = 1.75;
    } else if (name === 'Hair') {
      if (!mat.normalMap) {
        mat.normalMap = maps.strand;
        mat.normalScale.set(0.26, 0.26);
      }
      wetRoughness = 0.28;
      wetDarken = 0.82;
      wetEnv = 1.5;
    } else if (name === 'Complexion' || name === 'Skin') {
      wetRoughness = 0.34;
      wetDarken = 0.94;
      wetEnv = 1.38;
    } else if (name === 'Ch45_Body') {
      wetRoughness = 0.22;
      wetDarken = 0.78;
      wetEnv = 1.65;
    } else {
      return;
    }
    slots.push({
      mat,
      baseColor: mat.color.clone(),
      baseRoughness: mat.roughness,
      baseEnv: mat.envMapIntensity,
      wetRoughness,
      wetDarken,
      wetEnv,
    });
  });

  let current = 0;
  let applied = -1;
  const workColor = new THREE.Color();

  return {
    get wetness() {
      return current;
    },
    resync() {
      for (const s of slots) {
        s.baseColor.copy(s.mat.color);
      }
      applied = -1;
    },
    update(targetWetness, dt, snap = false) {
      const goal = clamp(targetWetness, 0, 1);
      if (snap || dt <= 0) {
        current = goal;
      } else {
        const rate = goal > current ? SURFACE.soakRate : SURFACE.dryRate;
        current += (goal - current) * (1 - Math.exp(-rate * dt));
      }
      if (Math.abs(current - applied) < SURFACE.epsilon) return;
      applied = current;
      for (const s of slots) {
        const shade = 1 + (s.wetDarken - 1) * current;
        workColor.copy(s.baseColor).multiplyScalar(shade);
        s.mat.color.copy(workColor);
        s.mat.roughness = s.baseRoughness + (s.wetRoughness - s.baseRoughness) * current;
        s.mat.envMapIntensity = s.baseEnv + (s.wetEnv - s.baseEnv) * current;
      }
    },
  };
}
