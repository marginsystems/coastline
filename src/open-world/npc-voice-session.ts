import type { GameAudio } from '../audio/audio.ts';
import { createNpcVoiceDirector, type VoiceListener } from '../audio/npc-voices.ts';
import type { ListenerAxes } from '../audio/spatial-audio.ts';
import { createNpcSubtitleHud } from '../hud/npc-subtitle.ts';
import type { TownActivity } from '../world/open-world/town-activity.ts';

export interface NpcVoiceSession {
  step(x: number, z: number, speed: number, driving: boolean, axes: ListenerAxes, seconds: number, dt: number, gesturing?: boolean): void;
  onHorn(x: number, z: number, seconds: number): void;
  onPanic(x: number, z: number, seconds: number): void;
  onBump(x: number, z: number, seconds: number): void;
  dispose(): void;
}

export function createNpcVoiceSession(
  activity: Pick<TownActivity, 'voiceSpeakers' | 'alert'>,
  audio: Pick<GameAudio, 'playUrl'>,
  hudRoot: HTMLElement,
): NpcVoiceSession {
  const subtitle = createNpcSubtitleHud(hudRoot);
  const director = createNpcVoiceDirector(audio, (cue) => subtitle.show(cue));
  let lastListener: VoiceListener = { x: 0, z: 0, speed: 0, driving: false, axes: { rightX: 1, rightZ: 0 } };
  let wasGesturing = false;

  return {
    step(x, z, speed, driving, axes, seconds, dt, gesturing = false) {
      lastListener = { x, z, speed, driving, axes };
      subtitle.step(dt);
      const speakers = activity.voiceSpeakers();
      if (gesturing && !wasGesturing) {
        activity.alert(x, z, 'horn');
        director.stepProximity(speakers, { ...lastListener, speed: 0, driving: false }, seconds);
      } else {
        director.stepProximity(speakers, lastListener, seconds);
      }
      wasGesturing = gesturing;
    },
    onHorn(x, z, seconds) {
      activity.alert(x, z, 'horn');
      director.triggerEvent(activity.voiceSpeakers(), x, z, 'horn', lastListener, seconds);
    },
    onPanic(x, z, seconds) {
      activity.alert(x, z, 'panic');
      director.triggerEvent(activity.voiceSpeakers(), x, z, 'panic', lastListener, seconds);
    },
    onBump(x, z, seconds) {
      activity.alert(x, z, 'panic');
      director.triggerEvent(activity.voiceSpeakers(), x, z, 'bump', lastListener, seconds);
    },
    dispose() {
      subtitle.dispose();
    },
  };
}
