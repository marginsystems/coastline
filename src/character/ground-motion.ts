const GROUND_MOTION = {
  RESPONSE: 28,
  ACCELERATION: 14,
  NOISE_FLOOR: 0.45,
  COAST: 16,
  MAX_FRAME_TRAVEL: 1.5,
} as const;

type Motion = { x: number; z: number };
type MotionSource = Motion & { readonly vx: number; readonly vz: number };

export function createGroundMotion() {
  const motion: Motion = { x: 0, z: 0 };
  let vx = 0, vz = 0, lastX = 0, lastZ = 0, sampling = false, seeded = false;
  return {
    update(dt: number, player: MotionSource, track: boolean): Motion {
      if (!seeded) {
        lastX = player.x;
        lastZ = player.z;
        seeded = true;
      }
      const dx = player.x - lastX, dz = player.z - lastZ;
      lastX = player.x;
      lastZ = player.z;
      if (!track) {
        motion.x = player.vx;
        motion.z = player.vz;
      } else if (Math.hypot(dx, dz) > GROUND_MOTION.MAX_FRAME_TRAVEL) {
        motion.x = motion.z = 0;
      } else if (!sampling) {
        motion.x = player.vx;
        motion.z = player.vz;
      } else if (dt > 0) {
        const speed = Math.hypot(dx, dz) / dt;
        const quiet = Math.min(1, speed / GROUND_MOTION.NOISE_FLOOR);
        const rate = GROUND_MOTION.COAST + (GROUND_MOTION.RESPONSE - GROUND_MOTION.COAST) * quiet;
        const acceleration = Math.hypot(player.vx - vx, player.vz - vz) / dt;
        const response = Math.min(1, acceleration / GROUND_MOTION.ACCELERATION);
        const share = 1 - Math.exp(-rate * dt) * (1 - response * response * (3 - 2 * response));
        motion.x += (dx / dt - motion.x) * share;
        motion.z += (dz / dt - motion.z) * share;
        const travelSpeed = Math.hypot(motion.x, motion.z);
        const requestedSpeed = Math.hypot(player.vx, player.vz);
        if (travelSpeed > requestedSpeed) {
          const scale = requestedSpeed / travelSpeed;
          motion.x *= scale;
          motion.z *= scale;
        }
      }
      vx = player.vx;
      vz = player.vz;
      sampling = track;
      return motion;
    },
  };
}
