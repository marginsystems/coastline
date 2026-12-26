import * as THREE from 'three';
import { smoothstep } from '../../sim/math.ts';
import type { PlayerState } from '../../sim/player.ts';
import { WORLD_PHYS } from '../../sim/world.ts';
import type { FootPlanter } from '../character/foot-plant.ts';
import { ballBone, FOOT_SIDES, type FootSide } from '../character/gait.ts';

export const SURF_CONTACT = {
  capacity: 14, lifetime: 1.36, fadeFrom: 0.89, decay: 1.32,
  wavelength: 0.36, halfWidth: 0.47, height: 0.018,
  speed: 1.34, speedGain: 0.32, centreRadius: 0.056, pixelFade: [0.048, 0.16],
  reachInland: 1.15, soleHeight: 0.075, maxDepth: 0.58,
  stepPower: 0.96, handPower: 0.86, swimPower: 0.72, entryPower: 1.15,
  handSample: 1 / 18, armHeight: 0.046, enterHeight: -0.012, minDropSpeed: 0.18,
  spacing: 0.62, wakeSpeed: [0.1, 2.6], maxTravel: 1.45, maxGap: 0.3,
} as const;

const C = SURF_CONTACT;

export const SURF_CONTACT_GLSL = `
uniform int uSurfCount;
uniform vec4 uSurfBounds;
uniform vec4 uSurfPulses[${C.capacity}];
vec3 surfContact(vec2 at, float metresPerPixel) {
  if (uSurfCount == 0 || metresPerPixel >= ${C.pixelFade[1]}
      || any(lessThan(at, uSurfBounds.xy)) || any(greaterThan(at, uSurfBounds.zw))) return vec3(0.0);
  vec2 slope = vec2(0.0);
  float foam = 0.0;
  for (int i = 0; i < ${C.capacity}; i++) {
    if (i >= uSurfCount) break;
    vec4 pulse = uSurfPulses[i];
    vec2 delta = at - pulse.xy;
    float r = length(delta);
    float offset = r - pulse.z;
    if (abs(offset) >= ${C.halfWidth}) continue;
    float q = offset / ${C.halfWidth};
    float window = 1.0 - q * q;
    float k = ${2 * Math.PI / C.wavelength};
    float phase = k * offset;
    float crest = cos(phase);
    float envelope = pulse.w * window * window;
    float derivative = -${C.height} * envelope * (k * sin(phase) * window + 6.0 * q * crest / ${C.halfWidth});
    slope += derivative * delta / max(r, ${C.centreRadius});
    foam = max(foam, envelope * window * max(crest, 0.0));
  }
  return vec3(slope, min(1.0, foam)) * (1.0 - smoothstep(${C.pixelFade.join(', ')}, metresPerPixel));
}`;

type ContactRig = {
  readonly root: THREE.Object3D;
  readonly footPlanter: Pick<FootPlanter, 'landed'>;
};

type Swell = (x: number, z: number, offshore: number) => number;

interface Hand {
  readonly side: FootSide;
  joint?: THREE.Object3D;
  armed: boolean;
  y: number;
}

export class SurfContact {
  readonly uniforms = {
    uSurfPulses: { value: Array.from({ length: C.capacity }, () => new THREE.Vector4()) },
    uSurfBounds: { value: new THREE.Vector4() },
    uSurfCount: { value: 0 },
  };
  private readonly rings = Array.from({ length: C.capacity }, () => ({ x: 0, z: 0, age: 0, power: 0 }));
  private readonly hands = FOOT_SIDES.map<Hand>(side => ({ side, armed: false, y: 0 }));
  private readonly point = new THREE.Vector3();
  private readonly swell: Swell;
  private next = 0;
  private subject: THREE.Object3D | null = null;
  private swimming = false;
  private lastX = 0;
  private lastZ = 0;
  private travel = 0;
  private wakeTime = 0;
  private handTime = 0;

  constructor(swell: Swell = () => 0) {
    this.swell = swell;
  }

  private emit(x: number, z: number, power: number, age = 0): void {
    const ring = this.rings[this.next];
    if (!ring || power <= 0) return;
    ring.x = x;
    ring.z = z;
    ring.age = age;
    ring.power = power;
    this.next = (this.next + 1) % C.capacity;
  }

  private publish(): void {
    let count = 0;
    const bounds = this.uniforms.uSurfBounds.value;
    for (const ring of this.rings) {
      if (ring.power <= 0) continue;
      const { x, z, age, power } = ring;
      const radius = C.wavelength / 2 + (C.speed + C.speedGain * power) * age;
      const amp = power * Math.exp(-C.decay * age) * (1 - smoothstep(C.fadeFrom, C.lifetime, age));
      this.uniforms.uSurfPulses.value[count]?.set(x, z, radius, amp);
      const reach = radius + C.halfWidth;
      if (count === 0) bounds.set(x - reach, z - reach, x + reach, z + reach);
      else {
        bounds.x = Math.min(bounds.x, x - reach);
        bounds.y = Math.min(bounds.y, z - reach);
        bounds.z = Math.max(bounds.z, x + reach);
        bounds.w = Math.max(bounds.w, z + reach);
      }
      count++;
    }
    this.uniforms.uSurfCount.value = count;
  }

  private sampleHands(dt: number, shore: number): void {
    this.handTime += dt;
    if (this.handTime < C.handSample) return;
    for (const hand of this.hands) {
      if (!hand.joint) continue;
      const { x, y, z } = hand.joint.getWorldPosition(this.point);
      const height = y - WORLD_PHYS.seaLevel - this.swell(x, z, z - shore);
      if (height >= C.armHeight) hand.armed = true;
      if (hand.armed && height <= C.enterHeight) {
        if (hand.y - y >= C.minDropSpeed * this.handTime) this.emit(x, z, C.handPower);
        hand.armed = false;
      }
      hand.y = y;
    }
    this.handTime = 0;
  }

  private swim(dt: number, player: PlayerState, root: THREE.Object3D, shore: number, distance: number): void {
    if (!this.swimming) {
      this.handTime = C.handSample;
      for (const hand of this.hands) {
        hand.joint = root.getObjectByName(`DEF-hand.${hand.side}`) ?? root.getObjectByName(`DEF-hand${hand.side}`);
        hand.armed = false;
      }
      this.travel = this.wakeTime = 0;
      if (this.subject) this.emit(player.x, player.z, C.entryPower);
    } else {
      this.wakeTime += dt;
      this.travel += distance;
      while (this.travel >= C.spacing) {
        this.travel -= C.spacing;
        const t = 1 - this.travel / distance;
        const age = dt * (1 - t);
        const power = C.swimPower * smoothstep(...C.wakeSpeed, C.spacing / (this.wakeTime - age));
        this.emit(this.lastX + t * (player.x - this.lastX), this.lastZ + t * (player.z - this.lastZ), power, age);
        this.wakeTime = age;
      }
    }
    this.sampleHands(dt, shore);
  }

  update(dt: number, player: PlayerState, shore: number, rig: ContactRig | null): void {
    if (!(dt > 0)) return;
    const active = this.uniforms.uSurfCount.value > 0;
    const contact = player.alive && player.mode.kind === 'on-foot' && !player.ragdoll
      && !player.platform && !player.mantle && player.chute === 'none' && player.z >= shore - C.reachInland
      && (player.swimming || (player.grounded && !player.sliding && rig && rig.root.position.y <= WORLD_PHYS.seaLevel + C.soleHeight)) ? rig : null;
    if (!contact && !active && !this.subject) return;
    const distance = Math.hypot(player.x - this.lastX, player.z - this.lastZ);
    const reset = distance > C.maxTravel || dt > C.maxGap || contact?.root !== this.subject;
    if (active) {
      for (const ring of this.rings) {
        ring.age += dt;
        if (ring.age >= C.lifetime || distance > C.maxTravel) ring.power = 0;
      }
    }
    if (reset) this.subject = null;
    if (this.swimming && (reset || !player.swimming)) {
      for (const hand of this.hands) hand.joint = undefined;
      this.swimming = false;
    }
    if (contact) {
      if (player.swimming) this.swim(dt, player, contact.root, shore, distance);
      else {
        for (const side of contact.footPlanter.landed) {
          const { x, y, z } = ballBone(contact.root, side).getWorldPosition(this.point);
          const offshore = z - shore;
          if (offshore < -C.reachInland) continue;
          const height = y - WORLD_PHYS.seaLevel - this.swell(x, z, offshore);
          if (height <= C.soleHeight && height >= -C.maxDepth) this.emit(x, z, C.stepPower);
        }
      }
      this.swimming = player.swimming;
      this.subject = contact.root;
    }
    this.lastX = player.x;
    this.lastZ = player.z;
    this.publish();
  }
}
