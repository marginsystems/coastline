import { localAssets } from '../local-assets.ts';
import type { VoiceSound } from './citizen-voices.ts';
import { radioTrackUrls, type RadioTrack } from './radio.ts';
import { engineMix, LOBBY_MUSIC, LOOP_SOUNDS, MEME_MUSIC, RACE_MUSIC, SHOT_SOUNDS, soundUrls, type LoopSound, type MusicSound, type ShotSound, type SoundName } from './sounds.ts';
import { SPEECH } from './speech-channel.ts';

export const AUDIO_BUDGET = {
  bootDecodeConcurrency: 5,
  maxSpeechBuffers: 12,
} as const;

export const MIX = {
  master: 0.85,
  music: 0.46,
  engine: 0.5,
  skid: 0.55,
  rain: 0.3,
  wind: 0.5,
  road: 0.42,
  gravel: 0.6,
  scrape: 0.32,
  nitro: 0.6,
  siren: 0.42,
  impact: 0.3,
  uiClick: 0.35,
  uiHover: 0.25,
  uiStart: 0.28,
  engineStart: 0.26,
  countdownBeep: 0.07,
  countdownGo: 0.09,
  lobbyEngine: 0.22,
  musicFadeSeconds: 0.45,
  tunnelRadioHz: 2600,
  openRadioHz: 18000,
  tunnelResonanceHz: 260,
  tunnelResonanceDb: 5.5,
  engineHighpassHz: 75,
  engineHighpassQ: 0.707,
  engineBaseShare: 0.42,
  engineThrottleShare: 0.34,
  engineRpmShare: 0.24,
  nitroPresenceDb: 3.2,
  throttleGrowlDb: 0.9,
  nitroMusicDuck: 0.18,
  pursuitMusicDuck: 0.14,
  minMusicShare: 0.65,
  nitroBaseRate: 0.9,
  nitroSpeedRate: 0.35,
  heavyRainStart: 0.55,
  heavyRainShare: 0.55,
  rainShelterKeep: 0.38,
  wetSkidDrop: 0.35,
  wetSkidPitchDrop: 0.14,
  brakeLockupMinSpeed: 10,
  brakeLockupSpeedRef: 18,
  brakeLockupShare: 0.44,
  tunnelWindKeep: 0.45,
  windBoostGain: 0.28,
  windAirGain: 0.22,
  windBaseRate: 0.78,
  windSpeedRate: 0.56,
  windBoostRate: 0.16,
  windSpeedExponent: 1.7,
  speedRef: 70,
  skidSpeedRef: 14,
  gravelSpeedRef: 20,
  scrapeSpeedRef: 15,
  shotMinGap: 0.08,
  filterSmoothing: 0.18,
  smoothing: 0.06,
} as const;

export type MusicMood = 'lobby' | 'race' | 'meme' | 'radio' | 'off';

export interface AudioFrame {
  readonly racing: boolean;
  readonly rpm: number;
  readonly throttle: number;
  readonly speed: number;
  readonly slip: number;
  readonly drifting: boolean;
  readonly handbrake: boolean;
  readonly braking?: boolean;
  readonly onRoad: boolean;
  readonly wallContact: boolean;
  readonly boosting: boolean;
  readonly rain: number;
  readonly wetness?: number;
  readonly shelter?: number;
  readonly pursuit?: number;
  readonly engineScale?: number;
  readonly enginePitch?: number;
  readonly airborne?: boolean;
}

export interface GameAudio {
  unlock(): void;
  frame(frame: AudioFrame): void;
  play(name: ShotSound, volume?: number, rate?: number, pan?: number): void;
  say(url: string, sound: VoiceSound, onStart: () => void): void;
  music(mood: MusicMood): void;
  setRadioTrack(track: RadioTrack | null, loop: boolean, onEnded: (failed?: boolean) => void, liveOffsetSeconds?: number, stationId?: string): void;
  playRadioJingle?(): void;
  setVolume(volume: number, muted: boolean): void;
  hold(held: boolean): void;
}

interface LoopVoice {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

interface PlayingTrack {
  readonly key: string;
  readonly voice: LoopVoice;
  readonly evict: (() => void) | null;
}

interface Rig {
  readonly context: AudioContext;
  readonly sfx: GainNode;
  readonly engine: GainNode;
  readonly engineTone: BiquadFilterNode;
  readonly ambience: GainNode;
  readonly music: GainNode;
  readonly radio: GainNode;
  readonly radioFilter: BiquadFilterNode;
  readonly master: GainNode;
}

interface RadioRequest {
  readonly track: RadioTrack;
  readonly loop: boolean;
  readonly onEnded: (failed?: boolean) => void;
  readonly liveOffsetSeconds: number;
  readonly stationId: string;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const ENGINE_LAYERS: readonly LoopSound[] = LOOP_SOUNDS.filter((name) => name.startsWith('engine'));
const BOOT_SOUNDS: readonly SoundName[] = [...LOOP_SOUNDS, ...SHOT_SOUNDS];

export function cacheSpeechBuffer(
  cache: Map<string, AudioBuffer>,
  url: string,
  buffer: AudioBuffer,
  maxEntries: number = AUDIO_BUDGET.maxSpeechBuffers,
): void {
  if (cache.has(url)) cache.delete(url);
  cache.set(url, buffer);
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const count = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: count }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++];
      if (item !== undefined) await worker(item);
    }
  }));
}

export function musicDuckGain(boosting: boolean, pursuit: number): number {
  const duck = (boosting ? MIX.nitroMusicDuck : 0) + clamp01(pursuit) * MIX.pursuitMusicDuck;
  return MIX.music * Math.max(MIX.minMusicShare, 1 - duck);
}

export function engineToneGain(shelter: number, boosting: boolean, racing: boolean, throttle: number): number {
  return MIX.tunnelResonanceDb * clamp01(shelter)
    + (boosting ? MIX.nitroPresenceDb : 0)
    + (racing ? clamp01(throttle) * MIX.throttleGrowlDb : 0);
}

export function computeEngineVolume(frame: Pick<AudioFrame, 'racing' | 'throttle' | 'rpm' | 'engineScale'>): number {
  const scale = frame.engineScale === undefined ? 1 : clamp01(frame.engineScale);
  if (scale <= 0) return 0;
  const base = frame.racing
    ? MIX.engine * (MIX.engineBaseShare + MIX.engineThrottleShare * clamp01(frame.throttle) + MIX.engineRpmShare * clamp01(frame.rpm))
    : MIX.engine * MIX.lobbyEngine;
  return base * scale;
}

export function computeRainLoops(
  rain: number,
  shelter = 0,
): { readonly light: number; readonly heavy: number } {
  const r = clamp01(rain);
  const shelterScale = 1 - clamp01(shelter) * (1 - MIX.rainShelterKeep);
  const heavy = clamp01((r - MIX.heavyRainStart) / (1 - MIX.heavyRainStart));
  return {
    light: MIX.rain * r * shelterScale,
    heavy: MIX.rain * MIX.heavyRainShare * heavy * shelterScale,
  };
}

export function computeSurfaceLoops(
  frame: Pick<AudioFrame, 'racing' | 'airborne' | 'drifting' | 'onRoad' | 'slip' | 'speed' | 'rain'>
    & Partial<Pick<AudioFrame, 'wetness' | 'braking' | 'handbrake'>>,
  hasDeepSkid: boolean,
): { readonly skid: number; readonly skidDeep: number; readonly roadWet: number; readonly gravel: number } {
  const grounded = frame.racing && !frame.airborne;
  const speed01 = clamp01(frame.speed / MIX.speedRef);
  const wet = Math.max(clamp01(frame.rain), clamp01(frame.wetness ?? 0));
  const wetSkidScale = 1 - wet * MIX.wetSkidDrop;
  const sliding = grounded && frame.drifting && frame.onRoad
    ? clamp01((Math.abs(frame.slip) - 0.1) * 2.2) * clamp01(frame.speed / MIX.skidSpeedRef)
    : 0;
  const lockup = grounded && !frame.drifting && frame.onRoad && (frame.braking || frame.handbrake) && frame.speed > MIX.brakeLockupMinSpeed
    ? clamp01((frame.speed - MIX.brakeLockupMinSpeed) / MIX.brakeLockupSpeedRef) * MIX.brakeLockupShare
    : 0;
  const skidIntensity = Math.max(sliding, lockup);
  const deep = clamp01((Math.abs(frame.slip) - 0.45) * 3) * (hasDeepSkid && frame.drifting ? 1 : 0);
  return {
    skid: MIX.skid * skidIntensity * (1 - deep * 0.7) * wetSkidScale,
    skidDeep: MIX.skid * sliding * deep * wetSkidScale,
    roadWet: grounded && frame.onRoad ? MIX.road * speed01 * wet : 0,
    gravel: grounded && !frame.onRoad ? MIX.gravel * clamp01(frame.speed / MIX.gravelSpeedRef) : 0,
  };
}

export function computeWindLoop(
  frame: Pick<AudioFrame, 'racing' | 'speed' | 'boosting' | 'airborne' | 'shelter'>,
): { readonly volume: number; readonly rate: number } {
  if (!frame.racing) return { volume: 0, rate: MIX.windBaseRate };
  const speed01 = clamp01(frame.speed / MIX.speedRef);
  const shelter = clamp01(frame.shelter ?? 0);
  const windShelter = 1 - shelter * (1 - MIX.tunnelWindKeep);
  const boostScale = frame.boosting ? 1 + MIX.windBoostGain : 1;
  const airScale = frame.airborne ? 1 + MIX.windAirGain * speed01 : 1;
  const volume = MIX.wind * (speed01 ** MIX.windSpeedExponent) * windShelter * boostScale * airScale;
  const rate = MIX.windBaseRate + speed01 * MIX.windSpeedRate + (frame.boosting ? MIX.windBoostRate : 0);
  return { volume, rate };
}

export function createAudio(): GameAudio {
  const buffers = new Map<SoundName, AudioBuffer>();
  const radioBuffers = new Map<string, AudioBuffer>();
  const speechBuffers = new Map<string, AudioBuffer>();
  const loops = new Map<LoopSound, LoopVoice>();
  const availableLoops: LoopSound[] = [];
  const lastPlayed = new Map<ShotSound, number>();
  let localSounds: readonly string[] = [];
  let rig: Rig | null = null;
  let loaded = false;
  let mood: MusicMood = 'off';
  let volume = 1;
  let muted = false;
  let held = false;
  let playing: PlayingTrack | null = null;
  let raceTurn = 0;
  let radioWanted: RadioRequest | null = null;
  let radioLoadToken = 0;
  let musicLoadToken = 0;
  const failedMusic = new Set<MusicSound>();

  async function decodeUrls(context: AudioContext, urls: readonly string[]): Promise<AudioBuffer | null> {
    for (const url of urls) {
      try {
        const response = await fetch(url);
        if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html')) continue;
        return await context.decodeAudioData(await response.arrayBuffer());
      } catch {
        continue;
      }
    }
    return null;
  }

  async function load(context: AudioContext, name: SoundName, local: readonly string[]): Promise<void> {
    const decoded = await decodeUrls(context, soundUrls(name, local));
    if (decoded) buffers.set(name, decoded);
  }

  function startBuffer(active: Rig, buffer: AudioBuffer, bus: GainNode, loop: boolean, offsetSeconds = 0): LoopVoice {
    const source = active.context.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const gain = active.context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(bus);
    const safeOffset = offsetSeconds > 0 && buffer.duration > 6 ? offsetSeconds % Math.max(1, buffer.duration - 2) : 0;
    source.start(0, safeOffset);
    return { source, gain };
  }

  function startLoop(active: Rig, name: LoopSound | MusicSound, bus: GainNode): LoopVoice | null {
    const buffer = buffers.get(name);
    if (!buffer) return null;
    return startBuffer(active, buffer, bus, true);
  }

  function fadeOutPlaying(active: Rig): void {
    if (!playing) return;
    const now = active.context.currentTime;
    const old = playing;
    playing = null;
    old.voice.gain.gain.setTargetAtTime(0, now, MIX.musicFadeSeconds);
    old.voice.source.onended = () => {
      old.voice.source.disconnect();
      old.voice.gain.disconnect();
      old.evict?.();
    };
    old.voice.source.stop(now + MIX.musicFadeSeconds * 6);
  }

  function setLoop(name: LoopSound, nextVolume: number, rate = 1): void {
    const voice = loops.get(name);
    if (!voice || !rig) return;
    const now = rig.context.currentTime;
    voice.gain.gain.setTargetAtTime(nextVolume, now, MIX.smoothing);
    voice.source.playbackRate.setTargetAtTime(rate, now, MIX.smoothing);
  }

  function playLoadedRadio(active: Rig, request: RadioRequest, buffer: AudioBuffer): void {
    const key = `radio:${request.stationId}:${request.track.id}`;
    if (playing && playing.key === key) return;
    fadeOutPlaying(active);
    const voice = startBuffer(active, buffer, active.radio, request.loop, request.liveOffsetSeconds);
    const now = active.context.currentTime;
    voice.gain.gain.setTargetAtTime(1, now, MIX.musicFadeSeconds);
    const evict = (): void => {
      if (playing?.key !== key && radioWanted?.track.id !== request.track.id) {
        radioBuffers.delete(request.track.id);
      }
    };
    if (!request.loop) {
      voice.source.onended = () => {
        voice.source.disconnect();
        voice.gain.disconnect();
        if (playing?.voice === voice) {
          playing = null;
          request.onEnded(false);
        }
        evict();
      };
    }
    playing = { key, voice, evict };
  }

  function applyRadio(active: Rig): void {
    const request = radioWanted;
    if (!request) {
      fadeOutPlaying(active);
      return;
    }
    const key = `radio:${request.stationId}:${request.track.id}`;
    if (playing && playing.key === key) return;
    const cached = request.track.source.kind === 'sound'
      ? buffers.get(request.track.source.name) ?? radioBuffers.get(request.track.id)
      : radioBuffers.get(request.track.id);
    if (cached) {
      playLoadedRadio(active, request, cached);
      return;
    }
    const token = ++radioLoadToken;
    void decodeUrls(active.context, radioTrackUrls(request.track, localSounds)).then((decoded) => {
      if (token !== radioLoadToken || mood !== 'radio' || !rig) return;
      if (radioWanted?.track.id !== request.track.id || radioWanted.stationId !== request.stationId) return;
      if (!decoded) {
        request.onEnded(true);
        return;
      }
      radioBuffers.set(request.track.id, decoded);
      playLoadedRadio(rig, request, decoded);
    });
  }

  function playLoadedMusic(active: Rig, name: MusicSound, buffer: AudioBuffer): void {
    const key = `music:${name}`;
    if (playing && playing.key === key) return;
    fadeOutPlaying(active);
    const voice = startBuffer(active, buffer, active.music, true);
    voice.gain.gain.setTargetAtTime(1, active.context.currentTime, MIX.musicFadeSeconds);
    playing = {
      key,
      voice,
      evict: () => {
        if (playing?.key !== key) buffers.delete(name);
      },
    };
  }

  function applyMusic(): void {
    if (!rig || !loaded) return;
    const active = rig;
    if (mood === 'radio') {
      musicLoadToken += 1;
      applyRadio(active);
      return;
    }
    radioLoadToken += 1;
    const candidates = mood === 'lobby' ? LOBBY_MUSIC : mood === 'race' ? RACE_MUSIC : mood === 'meme' ? MEME_MUSIC : [];
    const available = candidates.filter((name) => !failedMusic.has(name));
    const wanted = available.length > 0 ? available[mood === 'race' || mood === 'meme' ? raceTurn % available.length : 0] ?? null : null;
    const wantedKey = wanted ? `music:${wanted}` : null;
    if (playing && playing.key === wantedKey) return;
    if (!wanted) {
      musicLoadToken += 1;
      fadeOutPlaying(active);
      return;
    }
    const cached = buffers.get(wanted);
    if (cached) {
      playLoadedMusic(active, wanted, cached);
      return;
    }
    const token = ++musicLoadToken;
    void decodeUrls(active.context, soundUrls(wanted, localSounds)).then((decoded) => {
      if (token !== musicLoadToken || mood === 'radio' || mood === 'off' || !rig) return;
      if (!decoded) {
        failedMusic.add(wanted);
        applyMusic();
        return;
      }
      buffers.set(wanted, decoded);
      playLoadedMusic(rig, wanted, decoded);
    });
  }

  function settle(context: AudioContext): void {
    void (document.hidden || held ? context.suspend() : context.resume());
  }

  async function boot(active: Rig): Promise<void> {
    localSounds = (await localAssets()).sounds;
    await runWithConcurrency(BOOT_SOUNDS, AUDIO_BUDGET.bootDecodeConcurrency, (name) => load(active.context, name, localSounds));
    availableLoops.length = 0;
    for (const name of LOOP_SOUNDS) {
      const bus = name === 'rain-loop' || name === 'rain-heavy-loop' || name === 'wind-loop'
        ? active.ambience
        : name.startsWith('engine') ? active.engine : active.sfx;
      const voice = startLoop(active, name, bus);
      if (voice) {
        loops.set(name, voice);
        availableLoops.push(name);
      }
    }
    loaded = true;
    applyMusic();
  }

  return {
    unlock() {
      if (rig) {
        settle(rig.context);
        return;
      }
      const context = new AudioContext();
      const master = context.createGain();
      master.gain.value = muted ? 0 : MIX.master * volume;
      const compressor = context.createDynamicsCompressor();
      master.connect(compressor).connect(context.destination);
      const sfx = context.createGain();
      sfx.connect(master);

      const engine = context.createGain();
      const engineHighpass = context.createBiquadFilter();
      engineHighpass.type = 'highpass';
      engineHighpass.frequency.value = MIX.engineHighpassHz;
      engineHighpass.Q.value = MIX.engineHighpassQ;
      const engineTone = context.createBiquadFilter();
      engineTone.type = 'peaking';
      engineTone.frequency.value = MIX.tunnelResonanceHz;
      engineTone.Q.value = 1.1;
      engineTone.gain.value = 0;
      engine.connect(engineHighpass).connect(engineTone).connect(sfx);

      const ambience = context.createGain();
      ambience.connect(master);

      const music = context.createGain();
      music.gain.value = MIX.music;
      music.connect(master);

      const radio = context.createGain();
      const radioHighpass = context.createBiquadFilter();
      radioHighpass.type = 'highpass';
      radioHighpass.frequency.value = 95;
      radioHighpass.Q.value = 0.7;
      const radioPresence = context.createBiquadFilter();
      radioPresence.type = 'peaking';
      radioPresence.frequency.value = 2600;
      radioPresence.Q.value = 0.9;
      radioPresence.gain.value = 1.8;
      const radioFilter = context.createBiquadFilter();
      radioFilter.type = 'lowpass';
      radioFilter.frequency.value = MIX.openRadioHz;
      radio.connect(radioHighpass).connect(radioPresence).connect(radioFilter).connect(music);

      rig = { context, sfx, engine, engineTone, ambience, music, radio, radioFilter, master };
      document.addEventListener('visibilitychange', () => settle(context));
      settle(context);
      void boot(rig);
    },
    frame(frame) {
      if (!rig || !loaded) return;
      const speed01 = clamp01(frame.speed / MIX.speedRef);
      const shelter = clamp01(frame.shelter ?? 0);
      const engineVolume = computeEngineVolume(frame);
      const mix = engineMix(frame.racing ? frame.rpm : 0.2, availableLoops);
      const enginePitch = frame.enginePitch ?? 1;
      for (const layer of ENGINE_LAYERS) {
        const part = mix.find((entry) => entry.name === layer);
        setLoop(layer, part ? part.volume * engineVolume : 0, (part ? part.rate : 1) * enginePitch);
      }
      const surface = computeSurfaceLoops(frame, loops.has('skid-loop-2'));
      const wet = Math.max(clamp01(frame.rain), clamp01(frame.wetness ?? 0));
      const skidPitchDrop = wet * MIX.wetSkidPitchDrop;
      setLoop('skid-loop', surface.skid, 0.9 + speed01 * 0.3 - skidPitchDrop);
      setLoop('skid-loop-2', surface.skidDeep, 0.9 + speed01 * 0.25 - skidPitchDrop);
      const rainLoops = computeRainLoops(frame.rain, shelter);
      setLoop('rain-loop', rainLoops.light);
      setLoop('rain-heavy-loop', rainLoops.heavy);
      const wind = computeWindLoop(frame);
      setLoop('wind-loop', wind.volume, wind.rate);
      setLoop('road-wet-loop', surface.roadWet, 0.8 + speed01 * 0.5);
      setLoop('gravel-loop', surface.gravel, 0.8 + speed01 * 0.6);
      setLoop('scrape-loop', frame.racing && frame.wallContact ? MIX.scrape * clamp01(frame.speed / MIX.scrapeSpeedRef) : 0, 0.8 + speed01 * 0.5);
      setLoop('nitro-loop', frame.racing && frame.boosting ? MIX.nitro : 0, MIX.nitroBaseRate + speed01 * MIX.nitroSpeedRate);
      const pursuit = clamp01(frame.pursuit ?? 0);
      setLoop('police-siren-loop', pursuit > 0.01 ? MIX.siren * pursuit : 0, 0.94 + pursuit * 0.14);
      const now = rig.context.currentTime;
      const targetRadioHz = MIX.openRadioHz + (MIX.tunnelRadioHz - MIX.openRadioHz) * shelter;
      const targetEngineDb = engineToneGain(shelter, frame.boosting, frame.racing, frame.throttle);
      const targetMusicGain = musicDuckGain(frame.boosting, pursuit);
      rig.radioFilter.frequency.setTargetAtTime(targetRadioHz, now, MIX.filterSmoothing);
      rig.engineTone.gain.setTargetAtTime(targetEngineDb, now, MIX.filterSmoothing);
      rig.music.gain.setTargetAtTime(targetMusicGain, now, MIX.filterSmoothing);
    },
    play(name, shotVolume = 1, rate = 1, pan = 0) {
      const buffer = buffers.get(name);
      if (!rig || !buffer) return;
      const now = rig.context.currentTime;
      if (now - (lastPlayed.get(name) ?? -1) < MIX.shotMinGap) return;
      lastPlayed.set(name, now);
      const source = rig.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const gain = rig.context.createGain();
      gain.gain.value = shotVolume;
      const bus = name.startsWith('thunder') || name === 'coastal-gulls' ? rig.ambience : rig.sfx;
      source.connect(gain);
      if (pan === 0) gain.connect(bus);
      else {
        const panner = rig.context.createStereoPanner();
        panner.pan.value = pan;
        gain.connect(panner).connect(bus);
        source.onended = () => { gain.disconnect(); panner.disconnect(); };
      }
      source.start();
    },
    say(url, { volume: loudness, rate, pan, cutoffHz }, onStart) {
      const speak = (buffer: AudioBuffer | null): void => {
        onStart();
        if (!rig || !buffer) return;
        const source = rig.context.createBufferSource(), tone = rig.context.createBiquadFilter();
        const gain = rig.context.createGain(), panner = rig.context.createStereoPanner();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        tone.type = 'lowpass';
        tone.frequency.value = cutoffHz;
        gain.gain.value = loudness;
        panner.pan.value = pan;
        source.connect(tone).connect(gain).connect(panner).connect(rig.sfx);
        source.onended = () => { for (const node of [source, tone, gain, panner]) node.disconnect(); };
        source.start();
      };
      const ready = speechBuffers.get(url);
      if (ready) {
        cacheSpeechBuffer(speechBuffers, url, ready, AUDIO_BUDGET.maxSpeechBuffers);
        speak(ready);
        return;
      }
      if (!rig) {
        speak(null);
        return;
      }
      const { context } = rig, asked = context.currentTime;
      void decodeUrls(context, [url]).then((buffer) => {
        if (!buffer) return;
        cacheSpeechBuffer(speechBuffers, url, buffer, AUDIO_BUDGET.maxSpeechBuffers);
        if (context.currentTime - asked < SPEECH.loadWait) speak(buffer);
      });
    },
    music(next) {
      if ((next === 'race' || next === 'meme') && mood !== next) raceTurn++;
      mood = next;
      applyMusic();
    },
    setRadioTrack(track, loop, onEnded, liveOffsetSeconds = 0, stationId = '') {
      radioWanted = track ? { track, loop, onEnded, liveOffsetSeconds, stationId } : null;
      if (mood === 'radio') applyMusic();
    },
    playRadioJingle() {
      if (!rig || !loaded) return;
      const now = rig.context.currentTime;
      const notes = [349.23, 440, 523.25];
      notes.forEach((freq, idx) => {
        if (!rig) return;
        const start = now + idx * 0.085;
        const osc = rig.context.createOscillator();
        const env = rig.context.createGain();
        osc.type = idx === 2 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        env.gain.setValueAtTime(0.0001, start);
        env.gain.exponentialRampToValueAtTime(0.065, start + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
        osc.connect(env).connect(rig.radio);
        osc.start(start);
        osc.stop(start + 0.26);
        osc.onended = () => { osc.disconnect(); env.disconnect(); };
      });
    },
    setVolume(nextVolume, nextMuted) {
      volume = clamp01(nextVolume);
      muted = nextMuted;
      if (rig) rig.master.gain.setTargetAtTime(muted ? 0 : MIX.master * volume, rig.context.currentTime, MIX.smoothing);
    },
    hold(next) {
      if (next === held) return;
      held = next;
      if (rig) settle(rig.context);
    },
  };
}
