import { clamp } from '../../sim/math.ts';
import type { DogBreed, VoicePersona } from '../../sim/world/npc-roster.ts';
import type { GameAudio } from './audio.ts';
import { computeStereoPan, type ListenerAxes } from './spatial-audio.ts';

export const NPC_VOICES = {
  greetFootDist: 6.8,
  greetSlowDriveDist: 8.2,
  greetSlowDriveMaxSpeed: 6.2,
  nearMissDist: 6.4,
  nearMissMinSpeed: 10.5,
  hornDist: 17,
  panicDist: 25,
  bumpDist: 10,
  subtitleMaxDist: 16,
  fullVolumeDist: 3.2,
  maxAudibleDist: 24,
  baseVolume: 0.72,
  urgentVolume: 0.88,
  dogVolume: 0.62,
  globalGreetGap: 3.2,
  globalUrgentGap: 0.95,
  speakerGreetGap: 20,
  speakerUrgentGap: 4.8,
  dogBarkGap: 11,
  nearCutoffHz: 16000,
  farCutoffHz: 3200,
  pitchMin: 0.96,
  pitchMax: 1.04,
} as const;

export type VoiceTrigger = 'greet' | 'horn' | 'panic';

export interface VoiceClip {
  readonly id: string;
  readonly url: string;
  readonly persona: VoicePersona | 'dog';
  readonly trigger: VoiceTrigger;
  readonly text: string;
  readonly duration: number;
}

const clip = (id: string, persona: VoicePersona | 'dog', trigger: VoiceTrigger, text: string, duration: number): VoiceClip => ({
  id,
  url: `audio/npc/${id}.ogg`,
  persona,
  trigger,
  text,
  duration,
});

export const NPC_VOICE_CLIPS: readonly VoiceClip[] = [
  clip('surfer-greet-1', 'surfer', 'greet', "Yo, swell's looking super clean today, dude.", 2.6),
  clip('surfer-greet-2', 'surfer', 'greet', 'Hey\u0021 Catch you down by the pier, bro.', 2.3),
  clip('surfer-horn-1', 'surfer', 'horn', 'Whoa, dude, chill out with the horn\u0021', 2.2),
  clip('surfer-panic-1', 'surfer', 'panic', 'Whoa\u0021 Hey, watch it, man\u0021', 1.9),

  clip('valley-greet-1', 'valley', 'greet', 'Ooh, such a gorgeous Malibu day, right?', 2.4),
  clip('valley-greet-2', 'valley', 'greet', 'Hey\u0021 Love the vibe out here, have a good one\u0021', 2.6),
  clip('valley-horn-1', 'valley', 'horn', 'Um, excuse me? Easy with the horn\u0021', 2.2),
  clip('valley-panic-1', 'valley', 'panic', "Oh my gosh\u0021 Watch where you're going\u0021", 2.1),

  clip('casual-greet-1', 'casual', 'greet', "Hey, how's it going? Great weather out here.", 2.4),
  clip('casual-greet-2', 'casual', 'greet', 'Afternoon\u0021 Nothing beats a walk along the coast.', 2.7),
  clip('casual-horn-1', 'casual', 'horn', 'Hey\u0021 Slow down, people are walking here\u0021', 2.2),
  clip('casual-panic-1', 'casual', 'panic', 'Whoa\u0021 Are you crazy? Watch out\u0021', 2.0),

  clip('warm-greet-1', 'warm', 'greet', 'Hey there\u0021 Careful, my pup loves saying hi.', 2.5),
  clip('warm-greet-2', 'warm', 'greet', "Beautiful afternoon for a walk, isn't it?", 2.4),
  clip('warm-horn-1', 'warm', 'horn', "Hey\u0021 Watch out, I've got my dog here\u0021", 2.2),
  clip('warm-panic-1', 'warm', 'panic', 'Whoa\u0021 Stop\u0021 Somebody call the cops\u0021', 2.2),

  clip('elder-m-greet-1', 'elder-m', 'greet', 'Good afternoon\u0021 Nice breeze off the water today.', 2.8),
  clip('elder-m-greet-2', 'elder-m', 'greet', 'Take it easy out there, young friend.', 2.4),
  clip('elder-m-horn-1', 'elder-m', 'horn', 'Easy now\u0021 No need for all that rushing.', 2.5),
  clip('elder-m-panic-1', 'elder-m', 'panic', "Good heavens\u0021 Watch what you're doing\u0021", 2.2),

  clip('elder-f-greet-1', 'elder-f', 'greet', 'Oh, hello dear\u0021 Lovely day for a stroll.', 2.7),
  clip('elder-f-greet-2', 'elder-f', 'greet', 'Mind the curb, sweetheart, enjoy the sunshine.', 2.8),
  clip('elder-f-horn-1', 'elder-f', 'horn', 'Oh my goodness\u0021 Slow down there\u0021', 2.2),
  clip('elder-f-panic-1', 'elder-f', 'panic', 'Oh dear\u0021 Somebody stop them\u0021', 2.1),

  clip('kid-m-greet-1', 'kid-m', 'greet', 'Whoa, cool\u0021 Are you gonna race down the highway?', 2.7),
  clip('kid-m-greet-2', 'kid-m', 'greet', 'Hey\u0021 Bet I can run faster than you\u0021', 2.3),
  clip('kid-m-horn-1', 'kid-m', 'horn', 'Whoa, loud horn\u0021 Do it again\u0021', 2.1),
  clip('kid-m-panic-1', 'kid-m', 'panic', "Whoa\u0021 Look out, let's get out of here\u0021", 2.2),

  clip('kid-f-greet-1', 'kid-f', 'greet', "Hi\u0021 Look at the ocean, it's so sparkly\u0021", 2.6),
  clip('kid-f-greet-2', 'kid-f', 'greet', "Ooh, hi\u0021 We're going to get ice cream\u0021", 2.5),
  clip('kid-f-horn-1', 'kid-f', 'horn', 'Hey\u0021 You scared my puppy\u0021', 1.9),
  clip('kid-f-panic-1', 'kid-f', 'panic', 'Eek\u0021 Run away, hurry\u0021', 1.9),

  clip('harbor-greet-1', 'harbor', 'greet', 'Hey chief, watch your step by the loading docks.', 2.6),
  clip('harbor-greet-2', 'harbor', 'greet', "Salt air's real thick down at the harbor today.", 2.7),
  clip('harbor-horn-1', 'harbor', 'horn', 'Hey\u0021 Keep that bumper off my boots, pal\u0021', 2.4),
  clip('harbor-panic-1', 'harbor', 'panic', "Whoa\u0021 Hey, take cover\u0021 What's going on?", 2.4),

  clip('dog-greet-1', 'dog', 'greet', 'Woof\u0021 Woof\u0021', 1.4),
  clip('dog-greet-2', 'dog', 'greet', 'Arf\u0021 Arf\u0021', 1.2),
  clip('dog-alert-1', 'dog', 'panic', 'Ruff\u0021 Ruff\u0021', 1.3),
];

export interface VoiceSpeaker {
  readonly id: number;
  readonly seed: number;
  readonly x: number;
  readonly z: number;
  readonly voice: VoicePersona;
  readonly label: string;
  readonly dogBreed?: DogBreed;
  readonly dogX?: number;
  readonly dogZ?: number;
  onSpeak?(duration: number, isDog: boolean): void;
}

export interface SpeechCue {
  readonly speaker: string;
  readonly text: string;
  readonly duration: number;
  readonly isDog: boolean;
}

export interface VoiceListener {
  readonly x: number;
  readonly z: number;
  readonly speed: number;
  readonly driving: boolean;
  readonly axes: ListenerAxes;
}

export function voiceSpatialMix(distance: number, urgent: boolean, isDog: boolean): { readonly volume: number; readonly cutoffHz: number } {
  if (!Number.isFinite(distance) || distance >= NPC_VOICES.maxAudibleDist) {
    return { volume: 0, cutoffHz: NPC_VOICES.farCutoffHz };
  }
  const t = clamp(
    (distance - NPC_VOICES.fullVolumeDist) / Math.max(1, NPC_VOICES.maxAudibleDist - NPC_VOICES.fullVolumeDist),
    0,
    1,
  );
  const atten = (1 - t) * (1 - t);
  const base = isDog ? NPC_VOICES.dogVolume : urgent ? NPC_VOICES.urgentVolume : NPC_VOICES.baseVolume;
  const cutoffHz = NPC_VOICES.nearCutoffHz + (NPC_VOICES.farCutoffHz - NPC_VOICES.nearCutoffHz) * t;
  return { volume: base * atten, cutoffHz };
}

export function pickVoiceClip(persona: VoicePersona | 'dog', trigger: VoiceTrigger, cursor: number, dogBreed?: DogBreed): VoiceClip | null {
  if (persona === 'dog') {
    if (trigger === 'greet') {
      const smallDog = dogBreed === 'corgi' || dogBreed === 'terrier';
      const id = smallDog ? 'dog-greet-2' : 'dog-greet-1';
      return NPC_VOICE_CLIPS.find((c) => c.id === id) ?? null;
    }
    return NPC_VOICE_CLIPS.find((c) => c.id === 'dog-alert-1') ?? null;
  }
  const pool = NPC_VOICE_CLIPS.filter((c) => c.persona === persona && c.trigger === trigger);
  if (pool.length === 0) return null;
  return pool[Math.abs(cursor) % pool.length] ?? pool[0] ?? null;
}

export function createNpcVoiceDirector(audio: Pick<GameAudio, 'playUrl'>, onCue?: (cue: SpeechCue) => void) {
  const speakerGreetCooldown = new Map<number, number>();
  const speakerUrgentCooldown = new Map<number, number>();
  const dogCooldown = new Map<number, number>();
  const cursors = new Map<string, number>();
  let nextGlobalGreet = -Infinity;
  let nextGlobalUrgent = -Infinity;

  function emit(
    speaker: VoiceSpeaker,
    trigger: VoiceTrigger,
    seconds: number,
    listener: VoiceListener,
    asDog: boolean,
  ): SpeechCue | null {
    const sx = asDog && speaker.dogX !== undefined ? speaker.dogX : speaker.x;
    const sz = asDog && speaker.dogZ !== undefined ? speaker.dogZ : speaker.z;
    const dist = Math.hypot(sx - listener.x, sz - listener.z);
    const urgent = trigger !== 'greet';
    const mix = voiceSpatialMix(dist, urgent, asDog);
    if (mix.volume <= 0.01) return null;
    const key = `${asDog ? 'dog' : speaker.voice}:${trigger}`;
    const cursor = cursors.get(key) ?? 0;
    const chosen = pickVoiceClip(asDog ? 'dog' : speaker.voice, trigger, cursor, speaker.dogBreed);
    if (!chosen) return null;
    cursors.set(key, cursor + 1);
    const pan = computeStereoPan(sx, sz, listener.x, listener.z, listener.axes.rightX, listener.axes.rightZ);
    const pitchFrac = ((speaker.seed >>> 5) & 63) / 63;
    const rate = NPC_VOICES.pitchMin + (NPC_VOICES.pitchMax - NPC_VOICES.pitchMin) * pitchFrac;
    audio.playUrl?.(chosen.url, mix.volume, rate, pan, mix.cutoffHz);
    if (asDog) {
      dogCooldown.set(speaker.id, seconds + NPC_VOICES.dogBarkGap);
    } else if (urgent) {
      speakerUrgentCooldown.set(speaker.id, seconds + NPC_VOICES.speakerUrgentGap);
    } else {
      speakerGreetCooldown.set(speaker.id, seconds + NPC_VOICES.speakerGreetGap);
    }
    if (urgent) {
      nextGlobalUrgent = seconds + NPC_VOICES.globalUrgentGap;
      nextGlobalGreet = Math.max(nextGlobalGreet, seconds + NPC_VOICES.globalGreetGap);
    } else {
      nextGlobalGreet = seconds + NPC_VOICES.globalGreetGap;
    }
    speaker.onSpeak?.(chosen.duration, asDog);
    const cue: SpeechCue = {
      speaker: asDog ? `${speaker.label}'s Dog` : speaker.label,
      text: chosen.text,
      duration: chosen.duration,
      isDog: asDog,
    };
    if (dist <= NPC_VOICES.subtitleMaxDist) onCue?.(cue);
    return cue;
  }

  return {
    stepProximity(speakers: readonly VoiceSpeaker[], listener: VoiceListener, seconds: number): SpeechCue | null {
      const nearMiss = listener.driving && listener.speed >= NPC_VOICES.nearMissMinSpeed;
      const canGreet = (!listener.driving || listener.speed <= NPC_VOICES.greetSlowDriveMaxSpeed) && seconds >= nextGlobalGreet;
      if (nearMiss && seconds >= nextGlobalUrgent) {
        let best: VoiceSpeaker | null = null;
        let bestDist: number = NPC_VOICES.nearMissDist;
        for (const s of speakers) {
          if ((speakerUrgentCooldown.get(s.id) ?? -Infinity) > seconds) continue;
          const d = Math.hypot(s.x - listener.x, s.z - listener.z);
          if (d < bestDist) {
            bestDist = d;
            best = s;
          }
        }
        if (best) return emit(best, 'horn', seconds, listener, false);
      }
      if (!canGreet) return null;
      const maxDist = listener.driving ? NPC_VOICES.greetSlowDriveDist : NPC_VOICES.greetFootDist;
      let best: VoiceSpeaker | null = null;
      let bestDist: number = maxDist;
      let bestDog = false;
      for (const s of speakers) {
        const d = Math.hypot(s.x - listener.x, s.z - listener.z);
        if (d < bestDist && (speakerGreetCooldown.get(s.id) ?? -Infinity) <= seconds) {
          bestDist = d;
          best = s;
          bestDog = false;
        }
        if (s.dogBreed && s.dogX !== undefined && s.dogZ !== undefined && (dogCooldown.get(s.id) ?? -Infinity) <= seconds) {
          const dd = Math.hypot(s.dogX - listener.x, s.dogZ - listener.z);
          if (dd < bestDist * 0.96) {
            bestDist = dd;
            best = s;
            bestDog = true;
          }
        }
      }
      if (!best) return null;
      return emit(best, 'greet', seconds, listener, bestDog);
    },
    triggerEvent(
      speakers: readonly VoiceSpeaker[],
      originX: number,
      originZ: number,
      kind: 'horn' | 'panic' | 'bump',
      listener: VoiceListener,
      seconds: number,
    ): SpeechCue | null {
      if (kind !== 'bump' && seconds < nextGlobalUrgent) return null;
      const radius = kind === 'panic' ? NPC_VOICES.panicDist : kind === 'bump' ? NPC_VOICES.bumpDist : NPC_VOICES.hornDist;
      let best: VoiceSpeaker | null = null;
      let bestDist: number = radius;
      for (const s of speakers) {
        if (kind !== 'bump' && (speakerUrgentCooldown.get(s.id) ?? -Infinity) > seconds) continue;
        if (voiceSpatialMix(Math.hypot(s.x - listener.x, s.z - listener.z), true, false).volume <= 0.01) continue;
        const d = Math.hypot(s.x - originX, s.z - originZ);
        if (d < bestDist) {
          bestDist = d;
          best = s;
        }
      }
      if (!best) return null;
      const voiceTrigger: VoiceTrigger = kind === 'horn' ? 'horn' : 'panic';
      const cue = emit(best, voiceTrigger, seconds, listener, false);
      if (best.dogBreed && (dogCooldown.get(best.id) ?? -Infinity) <= seconds) {
        emit(best, 'panic', seconds, listener, true);
      }
      return cue;
    },
  };
}
