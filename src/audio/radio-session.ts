import type { RainlineHud } from '../hud/rainline-hud.ts';
import { readStorage, writeStorage } from '../page.ts';
import type { GameAudio } from './audio.ts';
import {
  createRadio,
  currentStation,
  currentTrack,
  nextStation,
  nextTrack,
  RADIO_STORAGE_KEY,
  radioBroadcastOffset,
  stationDisplay,
} from './radio.ts';
import { SFX_PACE } from './sfx-variation.ts';
import { RADIO_STATICS, type ShotSound } from './sounds.ts';

export interface RadioSession {
  tuneRadio(): void;
  skipRadio(): void;
}

export function createRadioSession(
  hud: RainlineHud,
  audio: GameAudio,
  playVaried: (group: string, pool: readonly ShotSound[], cooldown: number, baseVolume: number) => boolean,
): RadioSession {
  const radio = createRadio(readStorage(RADIO_STORAGE_KEY));
  const startedAtMs = typeof performance !== 'undefined' ? performance.now() : 0;
  let consecutiveFailures = 0;

  const syncRadio = (announce = false, liveOffset = false): void => {
    const station = currentStation(radio);
    const trackNow = currentTrack(radio);
    const elapsedSeconds = typeof performance !== 'undefined' ? (performance.now() - startedAtMs) / 1000 : 0;
    const offset = liveOffset && trackNow
      ? radioBroadcastOffset(radio.stationIndex, radio.trackIndex, elapsedSeconds)
      : 0;
    hud.setRadio(stationDisplay(station), trackNow?.title ?? '', station.tracks.length > 1);
    audio.setRadioTrack(
      trackNow,
      station.tracks.length === 1,
      (failed = false) => {
        if (failed) {
          consecutiveFailures++;
          if (consecutiveFailures >= station.tracks.length) return;
        } else {
          consecutiveFailures = 0;
          playVaried('radio-static', RADIO_STATICS, SFX_PACE.radioStaticCooldown, 0.16);
          audio.playRadioJingle?.();
        }
        nextTrack(radio);
        syncRadio(!failed, false);
      },
      offset,
      station.id,
    );
    if (announce) hud.toast(trackNow ? `${station.dial} FM  ${trackNow.title}` : station.name, 'good');
  };
  syncRadio(false, false);

  const tuneRadio = (): void => {
    consecutiveFailures = 0;
    nextStation(radio);
    writeStorage(RADIO_STORAGE_KEY, currentStation(radio).id);
    playVaried('radio-static', RADIO_STATICS, SFX_PACE.radioStaticCooldown, 0.45);
    if (currentTrack(radio)) audio.playRadioJingle?.();
    syncRadio(true, true);
  };
  const skipRadio = (): void => {
    consecutiveFailures = 0;
    if (!nextTrack(radio)) return;
    playVaried('radio-static', RADIO_STATICS, SFX_PACE.radioStaticCooldown, 0.35);
    syncRadio(true, false);
  };
  hud.onRadioStation(tuneRadio);
  hud.onRadioNext(skipRadio);
  return { tuneRadio, skipRadio };
}
