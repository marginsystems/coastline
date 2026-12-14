import { RELIEF_GLSL, RELIEF_UNIFORM } from '../render/relief.ts';
import * as THREE from 'three';

export interface ParticleSpawn {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly life: number;
  readonly startSize: number;
  readonly endSize: number;
  readonly colour: readonly [number, number, number];
  readonly alpha: number;
  readonly tile?: number;
  readonly floorY?: number;
}

export interface ParticleOptions {
  readonly capacity: number;
  readonly map: THREE.Texture;
  readonly atlasColumns?: number;
  readonly additive: boolean;
  readonly gravity: number;
  readonly drag: number;
}

const STRIDE = 17;

export const PARTICLE = {
  floorY: 0.05,
  bounceRestitution: 0.35,
  bounceMinSpeed: 0.6,
  bounceFriction: 0.72,
  fadeInRate: 12,
  spinRate: 0.8,
  burstLift: 0.7,
  burstLifeMin: 0.25,
  burstLifeRange: 0.45,
  burstStartSize: 0.22,
  burstEndSize: 0.04,
} as const;

export class Particles {
  readonly object: THREE.Mesh;
  private readonly state: Float32Array;
  private readonly centres: THREE.InstancedBufferAttribute;
  private readonly colours: THREE.InstancedBufferAttribute;
  private readonly shapes: THREE.InstancedBufferAttribute;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly options: ParticleOptions;
  private alive = 0;

  constructor(options: ParticleOptions) {
    this.options = options;
    this.state = new Float32Array(options.capacity * STRIDE);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry = new THREE.InstancedBufferGeometry();
    this.geometry.setIndex(quad.getIndex());
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setAttribute('uv', quad.getAttribute('uv'));
    this.centres = new THREE.InstancedBufferAttribute(new Float32Array(options.capacity * 3), 3);
    this.colours = new THREE.InstancedBufferAttribute(new Float32Array(options.capacity * 4), 4);
    this.shapes = new THREE.InstancedBufferAttribute(new Float32Array(options.capacity * 3), 3);
    for (const attribute of [this.centres, this.colours, this.shapes]) attribute.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aCentre', this.centres);
    this.geometry.setAttribute('aColour', this.colours);
    this.geometry.setAttribute('aShape', this.shapes);
    this.geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      uniforms: { uRelief: RELIEF_UNIFORM, uMap: { value: options.map }, uAtlas: { value: options.atlasColumns ?? 1 } },
      transparent: true,
      depthWrite: false,
      blending: options.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `${RELIEF_GLSL}attribute vec3 aCentre; attribute vec4 aColour; attribute vec3 aShape; uniform float uAtlas;
varying vec2 vUv; varying vec4 vColour;
void main(){
  vec4 view = modelViewMatrix * vec4(aCentre, 1.0);
  view.xyz += viewMatrix[1].xyz * reliefLift((modelMatrix * vec4(aCentre, 1.0)).xz);
  float c = cos(aShape.y), s = sin(aShape.y);
  view.xy += vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aShape.x;
  gl_Position = projectionMatrix * view;
  float columns = max(1.0, uAtlas);
  vUv = (uv + vec2(mod(aShape.z, columns), floor(aShape.z / columns))) / columns;
  vColour = aColour;
}`,
      fragmentShader: `uniform sampler2D uMap; varying vec2 vUv; varying vec4 vColour;
void main(){
  vec4 texel = texture2D(uMap, vUv);
  gl_FragColor = vec4(vColour.rgb * texel.rgb, vColour.a * texel.a);
}`,
    });
    this.object = new THREE.Mesh(this.geometry, material);
    this.object.frustumCulled = false;
  }

  clear(): void {
    this.alive = 0;
    this.geometry.instanceCount = 0;
  }

  spawn(p: ParticleSpawn): void {
    if (this.alive >= this.options.capacity) return;
    const s = this.state;
    const base = this.alive * STRIDE;
    s[base] = p.x;
    s[base + 1] = p.y;
    s[base + 2] = p.z;
    s[base + 3] = p.vx;
    s[base + 4] = p.vy;
    s[base + 5] = p.vz;
    s[base + 6] = 0;
    s[base + 7] = p.life;
    s[base + 8] = p.startSize;
    s[base + 9] = p.endSize;
    s[base + 10] = p.colour[0];
    s[base + 11] = p.colour[1];
    s[base + 12] = p.colour[2];
    s[base + 13] = p.alpha;
    s[base + 14] = Math.random() * Math.PI * 2;
    s[base + 15] = p.tile ?? 0;
    s[base + 16] = p.floorY ?? PARTICLE.floorY;
    this.alive++;
  }

  update(dt: number): void {
    const hadAlive = this.alive > 0;
    const s = this.state, centres = this.centres.array, colours = this.colours.array, shapes = this.shapes.array;
    const drag = Math.exp(-this.options.drag * dt);
    const at = (index: number): number => s[index] ?? 0;
    let write = 0;
    for (let read = 0; read < this.alive; read++) {
      const r = read * STRIDE;
      const age = at(r + 6) + dt, life = at(r + 7);
      if (age >= life) continue;
      let vx = at(r + 3) * drag, vy = (at(r + 4) - this.options.gravity * dt) * drag, vz = at(r + 5) * drag;
      const x = at(r) + vx * dt, rawY = at(r + 1) + vy * dt, z = at(r + 2) + vz * dt;
      const floorY = at(r + 16);
      let y = rawY;
      if (rawY <= floorY) {
        y = floorY;
        if (this.options.gravity > 0 && vy < -PARTICLE.bounceMinSpeed) {
          vy = -vy * PARTICLE.bounceRestitution;
          vx *= PARTICLE.bounceFriction;
          vz *= PARTICLE.bounceFriction;
        } else if (vy < 0) {
          vy = 0;
        }
      }
      const startSize = at(r + 8), endSize = at(r + 9), red = at(r + 10), green = at(r + 11), blue = at(r + 12), alpha = at(r + 13), spin = at(r + 14);
      const tile = at(r + 15);
      const w = write * STRIDE;
      s[w] = x;
      s[w + 1] = y;
      s[w + 2] = z;
      s[w + 3] = vx;
      s[w + 4] = vy;
      s[w + 5] = vz;
      s[w + 6] = age;
      s[w + 7] = life;
      s[w + 8] = startSize;
      s[w + 9] = endSize;
      s[w + 10] = red;
      s[w + 11] = green;
      s[w + 12] = blue;
      s[w + 13] = alpha;
      s[w + 14] = spin;
      s[w + 15] = tile;
      s[w + 16] = floorY;
      const t = age / life;
      const c = write * 3;
      centres[c] = x;
      centres[c + 1] = y;
      centres[c + 2] = z;
      const k = write * 4;
      colours[k] = red;
      colours[k + 1] = green;
      colours[k + 2] = blue;
      colours[k + 3] = alpha * (1 - t) * Math.min(1, t * PARTICLE.fadeInRate);
      const sh = write * 3;
      shapes[sh] = startSize + (endSize - startSize) * t;
      shapes[sh + 1] = spin + t * PARTICLE.spinRate;
      shapes[sh + 2] = tile;
      write++;
    }
    this.alive = write;
    this.geometry.instanceCount = write;
    if (!hadAlive && write === 0) return;
    if (write > 0) {
      this.centres.clearUpdateRanges();
      this.centres.addUpdateRange(0, write * 3);
      this.centres.needsUpdate = true;
      this.colours.clearUpdateRanges();
      this.colours.addUpdateRange(0, write * 4);
      this.colours.needsUpdate = true;
      this.shapes.clearUpdateRanges();
      this.shapes.addUpdateRange(0, write * 3);
      this.shapes.needsUpdate = true;
    }
  }
}

export function burst(pool: Particles, x: number, y: number, z: number, count: number, speed: number, colour: readonly [number, number, number], scale = 1): void {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2, lift = Math.random();
    pool.spawn({ x, y, z, vx: Math.cos(angle) * speed * Math.random(), vy: lift * speed * PARTICLE.burstLift, vz: Math.sin(angle) * speed * Math.random(), life: PARTICLE.burstLifeMin + Math.random() * PARTICLE.burstLifeRange, startSize: PARTICLE.burstStartSize * scale, endSize: PARTICLE.burstEndSize * scale, colour, alpha: 1 });
  }
}
