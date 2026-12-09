import type { WeaponId } from '../../sim/weapons.ts';

export interface CombatSfx {
  unlock(): void;
  setMuted(muted: boolean, volume: number): void;
  playShot(weapon: WeaponId, distance: number): void;
  playHit(headshot: boolean, kill: boolean): void;
  playShieldBreak(): void;
  playVehicleHit(): void;
  playExplosion(): void;
  playPlayerHit(): void;
  playReload(duration: number): void;
  playChest(): void;
  playDoor(open: boolean): void;
  playHammer(hit: boolean): void;
  playBuild(): void;
}

export function createCombatSfx(): CombatSfx {
  let ctx: AudioContext | null = null;
  let muted = false;
  let volume = 1;

  const ensure = (): AudioContext | null => {
    if (muted || volume <= 0.001) return null;
    if (!ctx && typeof window !== 'undefined' && typeof window.AudioContext === 'function') {
      ctx = new window.AudioContext();
    }
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  };

  const tone = (freqA: number, freqB: number, dur: number, vol: number, type: OscillatorType = 'triangle', delay = 0): void => {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqB), now + dur);
    gain.gain.setValueAtTime(Math.max(0.0001, vol * volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain).connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur);
  };

  const noise = (dur: number, vol: number, cutoff: number, delay = 0): void => {
    const ac = ensure();
    if (!ac) return;
    const samples = Math.max(256, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, samples, ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / samples);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoff;
    const gain = ac.createGain();
    const now = ac.currentTime + delay;
    gain.gain.setValueAtTime(Math.max(0.0001, vol * volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter).connect(gain).connect(ac.destination);
    src.start(now);
  };

  return {
    unlock() {
      ensure();
    },
    setMuted(nextMuted, nextVolume) {
      muted = nextMuted;
      volume = nextVolume;
    },
    playShot(weapon, distance) {
      const att = Math.max(0.08, 1 - distance / 180);
      if (weapon === 'shotgun') {
        noise(0.18, 0.34 * att, 650);
        tone(140, 38, 0.14, 0.28 * att, 'sawtooth');
      } else if (weapon === 'smg') {
        noise(0.07, 0.18 * att, 1800);
        tone(290, 95, 0.06, 0.12 * att, 'square');
      } else if (weapon === 'sniper') {
        noise(0.16, 0.36 * att, 950);
        tone(170, 42, 0.16, 0.3 * att, 'sawtooth');
      } else {
        noise(0.11, 0.24 * att, 1150);
        tone(210, 62, 0.1, 0.2 * att, 'sawtooth');
      }
    },
    playHit(headshot, kill) {
      if (kill) {
        tone(880, 1320, 0.11, 0.2, 'sine');
        tone(1320, 1760, 0.14, 0.14, 'triangle', 0.06);
      } else if (headshot) {
        tone(1280, 820, 0.08, 0.18, 'triangle');
      } else {
        tone(640, 390, 0.06, 0.13, 'sine');
      }
    },
    playShieldBreak() {
      noise(0.18, 0.28, 3400);
      tone(1520, 420, 0.18, 0.2, 'sawtooth');
    },
    playVehicleHit() {
      noise(0.06, 0.2, 2200);
      tone(480, 180, 0.07, 0.16, 'square');
    },
    playExplosion() {
      noise(0.65, 0.52, 320);
      tone(110, 26, 0.55, 0.45, 'sawtooth');
    },
    playPlayerHit() {
      noise(0.12, 0.28, 520);
      tone(150, 52, 0.14, 0.24, 'triangle');
    },
    playReload(duration) {
      const magIn = Math.max(0.35, duration * 0.62);
      const bolt = Math.max(0.55, duration * 0.82);
      noise(0.05, 0.14, 1800, 0.08);
      tone(340, 210, 0.05, 0.1, 'square', 0.08);
      noise(0.06, 0.18, 1200, magIn);
      tone(220, 380, 0.06, 0.14, 'triangle', magIn);
      noise(0.07, 0.16, 2600, bolt);
      tone(480, 660, 0.06, 0.12, 'square', bolt);
    },
    playChest() {
      tone(523, 784, 0.18, 0.14, 'triangle');
      tone(659, 1046, 0.24, 0.11, 'sine');
    },
    playDoor(open) {
      tone(open ? 190 : 140, open ? 110 : 75, 0.08, 0.14, 'triangle');
    },
    playHammer(hit) {
      noise(0.08, hit ? 0.26 : 0.12, hit ? 920 : 1400);
      tone(hit ? 220 : 170, 58, 0.1, hit ? 0.22 : 0.1, 'triangle');
    },
    playBuild() {
      noise(0.07, 0.16, 700);
      tone(260, 120, 0.07, 0.14, 'triangle');
    },
  };
}
