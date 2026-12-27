import { clamp, lerp } from '../../sim/math.ts';
import { isDogVoice, lineGain, linesFor, lineUrl, type CitizenLine, type Moment, type Surroundings, type Voice } from './citizen-lines.ts';
import { computeStereoPan, type ListenerAxes } from './spatial-audio.ts';
import { SPEECH, type SpeechChannel } from './speech-channel.ts';

export const CITIZEN_VOICES = {
  greetReach: 5.5, dogGreetReach: 3.4, barkReach: 15,
  greetDriveReach: 6.5, greetDriveSpeed: 3,
  greetBehind: -0.2,
  answerReach: 8,
  missReach: 3.4, missSpeed: 10.5,
  eventReach: { honk: 16, miss: 3.4, threat: 25, struck: 14, robbed: 6 },
  fullVolume: 3.2, silence: 24,
  personVolume: 0.7, urgentVolume: 0.9, dogVolume: 0.6,
  nearCutoff: 16000, farCutoff: 3200,
  pitch: [0.96, 1.04],
  greetGap: 12, urgentGap: 4,
  greetAgain: 75, urgentAgain: 9, answerAgain: 6,
  lineAgain: { greet: 45, urgent: 14 },
  uneasy: 20,
} as const;

export interface VoiceSpeaker {
  id: number;
  seed: number;
  name: string;
  voice: Voice;
  x: number;
  z: number;
  yaw: number;
  calm: boolean;
  withDog: boolean;
  barking?: boolean;
  atHarbor: boolean;
}

export interface VoiceListener extends ListenerAxes {
  readonly x: number;
  readonly z: number;
  readonly speed: number;
  readonly driving: boolean;
}

export interface VoiceSound {
  readonly volume: number;
  readonly rate: number;
  readonly pan: number;
  readonly cutoffHz: number;
}

export interface VoicePlayer {
  say?(url: string, sound: VoiceSound, onStart: () => void): void;
}

export function voiceMix(distance: number, moment: Moment, dog: boolean): { readonly volume: number; readonly cutoffHz: number } {
  const { fullVolume, silence, nearCutoff, farCutoff, dogVolume, personVolume, urgentVolume } = CITIZEN_VOICES;
  const far = clamp((distance - fullVolume) / (silence - fullVolume), 0, 1);
  const loud = dog ? dogVolume : moment === 'greet' ? personVolume : urgentVolume;
  return { volume: loud * (1 - far) ** 2, cutoffHz: lerp(nearCutoff, farCutoff, far) };
}

export function createCitizenVoices(audio: VoicePlayer, channel: SpeechChannel, onSpeak?: (speaker: VoiceSpeaker) => void) {
  const greeted = new Map<number, number>(), upset = new Map<number, number>(), heard = new Map<string, number>();
  let now = 0, greetAt = 0, urgentAt = 0, uneasyUntil = -Infinity, talking = false;
  let listener: VoiceListener = { x: 0, z: 0, speed: 0, driving: false, rightX: 1, rightZ: 0 };
  let around: Surroundings = { hour: 12, daylight: 1, rain: 0 };

  const since = (times: Map<number, number> | Map<string, number>, key: number | string): number =>
    now - ((times as Map<number | string, number>).get(key) ?? -Infinity);

  const freshLine = (speaker: VoiceSpeaker, moment: Moment): CitizenLine | null => {
    const wait = moment === 'greet' ? CITIZEN_VOICES.lineAgain.greet : CITIZEN_VOICES.lineAgain.urgent;
    let pick: CitizenLine | null = null, longest: number = wait;
    for (const line of linesFor(speaker.voice, moment, around, speaker.withDog, speaker.atHarbor)) {
      const rested = since(heard, line.id);
      if (rested < longest || (pick && rested === longest)) continue;
      pick = line;
      longest = rested;
    }
    return pick;
  };

  const speak = (speaker: VoiceSpeaker, line: CitizenLine, moment: Moment): void => {
    const dog = isDogVoice(speaker.voice), distance = Math.hypot(speaker.x - listener.x, speaker.z - listener.z);
    const { volume, cutoffHz } = voiceMix(distance, moment, dog);
    const [low, high] = CITIZEN_VOICES.pitch, rate = lerp(low, high, ((speaker.seed >>> 5) & 63) / 63), seconds = line.seconds / rate;
    const pan = computeStereoPan(speaker.x, speaker.z, listener.x, listener.z, listener.rightX, listener.rightZ);
    channel.take(SPEECH.loadWait);
    heard.set(line.id, now);
    (moment === 'greet' ? greeted : upset).set(speaker.id, now);
    greetAt = now + CITIZEN_VOICES.greetGap;
    if (moment !== 'greet' && !speaker.barking) urgentAt = now + CITIZEN_VOICES.urgentGap;
    onSpeak?.(speaker);
    const { name } = speaker;
    audio.say?.(lineUrl(line.id), { volume: volume * lineGain(line.level), rate, pan, cutoffHz }, () => {
      channel.take(seconds);
      channel.caption(name, line.text, seconds, dog);
    });
  };

  const nearest = (
    speakers: Iterable<VoiceSpeaker>, moment: Moment, x: number, z: number, reach: (speaker: VoiceSpeaker) => number,
  ): { readonly speaker: VoiceSpeaker; readonly line: CitizenLine } | null => {
    let best: { speaker: VoiceSpeaker; line: CitizenLine } | null = null, closest = Infinity;
    for (const speaker of speakers) {
      const away = Math.hypot(speaker.x - x, speaker.z - z);
      if (away >= closest || away > reach(speaker)) continue;
      if (Math.hypot(speaker.x - listener.x, speaker.z - listener.z) > CITIZEN_VOICES.silence * 0.8) continue;
      const line = freshLine(speaker, moment);
      if (!line) continue;
      closest = away;
      best = { speaker, line };
    }
    return best;
  };

  const react = (moment: Exclude<Moment, 'greet'>, x: number, z: number, speakers: Iterable<VoiceSpeaker>, only?: number): boolean => {
    if (moment !== 'honk') uneasyUntil = now + CITIZEN_VOICES.uneasy;
    if (now < urgentAt || !channel.quietFor(0)) return false;
    const reach = CITIZEN_VOICES.eventReach[moment];
    const found = nearest(speakers, moment, x, z, (speaker) =>
      (only !== undefined && speaker.id !== only) || since(upset, speaker.id) < CITIZEN_VOICES.urgentAgain ? -1 : reach);
    if (found) speak(found.speaker, found.line, moment);
    return found !== null;
  };

  return {
    react,
    step(speakers: Iterable<VoiceSpeaker>, elapsed: number, hears: VoiceListener, surroundings: Surroundings, talks = false) {
      now = elapsed;
      listener = hears;
      around = surroundings;
      const asked = talks && !talking;
      talking = talks;
      const { x, z, driving, speed } = hears;
      if (driving && speed >= CITIZEN_VOICES.missSpeed) {
        if (now >= urgentAt && channel.quietFor(0)) {
          const missed = nearest(speakers, 'miss', x, z, (speaker) => since(upset, speaker.id) < CITIZEN_VOICES.urgentAgain ? -1 : CITIZEN_VOICES.missReach);
          if (missed) speak(missed.speaker, missed.line, 'miss');
        }
        return;
      }
      if (now < uneasyUntil || !channel.quietFor(0)) return;
      const nearby: readonly VoiceSpeaker[] = Array.isArray(speakers) ? speakers : Array.from(speakers);
      if (!asked && now >= urgentAt && nearby.some((speaker) => speaker.barking)) {
        const alert = nearest(nearby, 'threat', x, z, (speaker) =>
          speaker.barking && isDogVoice(speaker.voice) && since(upset, speaker.id) >= CITIZEN_VOICES.urgentAgain ? CITIZEN_VOICES.barkReach : -1);
        if (alert) {
          speak(alert.speaker, alert.line, 'threat');
          return;
        }
      }
      if (!asked && now < greetAt) return;
      if (driving && speed > CITIZEN_VOICES.greetDriveSpeed) return;
      const wait = asked ? CITIZEN_VOICES.answerAgain : CITIZEN_VOICES.greetAgain;
      const found = nearest(nearby, 'greet', x, z, (speaker) => {
        if (!speaker.calm || since(greeted, speaker.id) < wait) return -1;
        const toX = x - speaker.x, toZ = z - speaker.z, away = Math.hypot(toX, toZ) || 1;
        const facing = (Math.sin(speaker.yaw) * toX + Math.cos(speaker.yaw) * toZ) / away;
        if (!asked && facing < CITIZEN_VOICES.greetBehind) return -1;
        if (asked) return CITIZEN_VOICES.answerReach;
        if (isDogVoice(speaker.voice)) return driving ? -1 : CITIZEN_VOICES.dogGreetReach;
        return driving ? CITIZEN_VOICES.greetDriveReach : CITIZEN_VOICES.greetReach;
      });
      if (found) speak(found.speaker, found.line, 'greet');
    },
  };
}

export type CitizenVoices = ReturnType<typeof createCitizenVoices>;
