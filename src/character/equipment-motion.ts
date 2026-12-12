import type { WeaponId } from '../../sim/weapons.ts';
import { motionSpring } from '../motion-spring.ts';

const MOTION = {
  lowerHz: 4.8, lowerPast: 1.27, raiseHz: 4.8, raiseDamping: 0.73,
  aimHz: 4.8, aimDamping: 0.8, kickHz: 3.8, kickDamping: 0.68, kickVelocity: 42,
  maxKick: 0.15, maxStep: 1 / 120,
} as const;

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export function createEquipmentMotion() {
  const swap = motionSpring(), aim = motionSpring(), kick = motionSpring();
  let shown: WeaponId | null = null, fired = false, initialized = false;
  return {
    get recoil() { return Math.min(MOTION.maxKick, Math.max(0, kick.value)); },
    kick(amount: number) {
      fired = true;
      kick.kick(MOTION.kickVelocity * amount);
    },
    update(dt: number, wanted: WeaponId | null, visible: boolean, ads: boolean, reloading: boolean) {
      if (!visible || !initialized || !shown || fired) {
        const draw = initialized && visible && wanted && !shown && !fired;
        shown = visible ? wanted : null;
        initialized = true;
        swap.reset(draw ? 1 : 0);
        if (!visible) aim.reset();
        if (!visible) kick.reset();
      }
      fired = false;
      let t = dt;
      while (t > 0) {
        const step = Math.min(MOTION.maxStep, t);
        if (visible && shown !== wanted) {
          if (swap.step(MOTION.lowerPast, MOTION.lowerHz, 1, step) >= 1) {
            shown = wanted;
            swap.reset(1);
            kick.reset();
          }
        } else swap.step(0, MOTION.raiseHz, MOTION.raiseDamping, step);
        t -= step;
      }
      kick.step(0, MOTION.kickHz, MOTION.kickDamping, dt);
      const lowered = Math.max(-0.025, Math.min(1, swap.value));
      const sight = aim.step(Number(visible && !!shown && ads && !reloading && shown === wanted), MOTION.aimHz, MOTION.aimDamping, dt);
      return { shown, lowered, sight: sight * (1 - lowered), release: smooth((lowered - 0.08) / 0.62) };
    },
  };
}

const RELOAD = {
  in: 0.16, out: 0.2, reach: 0.17, retrieve: 0.39, lift: 0.52, seat: 0.7, return: 0.81, bumpDuration: 0.09,
  tilt: 0.49, roll: 0.62, bump: 0.034, lower: 0.31, across: 0.39, back: 0.12,
} as const;

export function reloadPose(progress: number, shells: boolean) {
  const t = Math.max(0, Math.min(1, progress)), r = RELOAD;
  const pulse = (a: number, b: number, c: number, d: number) => smooth((t - a) / (b - a)) * smooth((d - t) / (d - c));
  const weight = pulse(0, r.in, 1 - r.out, 1);
  const cycle = shells ? Math.sin(Math.PI * 2 * smooth((t - r.reach) / (r.return - r.reach))) ** 2 : pulse(r.reach, r.retrieve, r.lift, r.seat);
  const bump = Math.sin(Math.PI * smooth((t - r.seat) / r.bumpDuration));
  return {
    weight, carry: cycle, reach: pulse(0, r.reach, r.return, 1), pitch: -r.tilt * weight, roll: r.roll * weight,
    seat: bump * r.bump, down: cycle * r.lower, across: cycle * r.across, back: cycle * r.back,
  };
}
