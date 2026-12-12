import * as THREE from 'three';

export const SIGNAL_OPTICS = {
  radius: 0.175,
  span: 1.08,
  pixels: 192,
  diodePitch: 0.156,
  rim: 1.09,
  gain: [5.1, 3.8, 3.35],
  colour: [0xff2211, 0xff990a, 0x0adb79],
  gasket: 0x141a1c,
} as const;

export function signalMap(index: number, lit: boolean): THREE.DataTexture {
  const { pixels, span, radius, diodePitch, rim } = SIGNAL_OPTICS;
  const data = new Uint8Array(pixels * pixels * 4);
  const tint = new THREE.Color(SIGNAL_OPTICS.colour[index]);
  const rgb = new THREE.Color();
  const gain = lit ? SIGNAL_OPTICS.gain[index] ?? 1 : 1;
  const gasket = new THREE.Color(SIGNAL_OPTICS.gasket);
  const step = span / radius / pixels;
  for (let row = 0; row < pixels; row++) {
    const y = (row + 0.5 - pixels / 2) * step;
    for (let col = 0; col < pixels; col++) {
      const x = (col + 0.5 - pixels / 2) * step;
      const r = Math.hypot(x, y);
      const offset = (row * pixels + col) * 4;
      let opacity = 1;
      if (r < 1) {
        const grid = Math.hypot(x / diodePitch - Math.round(x / diodePitch), y / diodePitch - Math.round(y / diodePitch));
        const led = 1 - THREE.MathUtils.smoothstep(grid, 0.18, 0.48);
        const centre = 1 - r * r;
        const glint = Math.exp(-22 * ((x + 0.28) ** 2 + (y - 0.56) ** 2));
        const power = lit ? (0.41 + 0.55 * centre) * (0.74 + 0.26 * led) : 0.024 + 0.017 * led;
        rgb.copy(tint).multiplyScalar(power).addScalar((0.012 + glint * 0.12) / gain);
      } else if (r < rim) {
        rgb.copy(gasket).multiplyScalar((1.4 + y * 0.55) / gain);
      } else {
        rgb.copy(tint);
        opacity = lit ? 0.21 * Math.exp(-1.8 * (r - 1)) * (1 - THREE.MathUtils.smoothstep(r, 2, 3)) : 0;
      }
      data[offset] = Math.round(Math.min(1, rgb.r) * 255);
      data[offset + 1] = Math.round(Math.min(1, rgb.g) * 255);
      data[offset + 2] = Math.round(Math.min(1, rgb.b) * 255);
      data[offset + 3] = Math.round(opacity * 255);
    }
  }
  const map = new THREE.DataTexture(data, pixels, pixels);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

export function signalMaterial(index: number, lit: boolean): THREE.MeshBasicMaterial {
  const gain = lit ? SIGNAL_OPTICS.gain[index] ?? 1 : 1;
  return new THREE.MeshBasicMaterial({
    map: signalMap(index, lit), color: new THREE.Color().setScalar(gain),
    transparent: true, depthWrite: false, forceSinglePass: true,
  });
}
