import type { RainlineHud } from '../hud/rainline-hud.ts';
import { readStorage, writeStorage } from '../page.ts';
import type { GameAudio } from './audio.ts';
import { createRadio, currentStation, currentTrack, nextStation, nextTrack, RADIO_STORAGE_KEY, stationDisplay } from './radio.ts';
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
  const syncRadio = (announce = false): void => {
    const station = currentStation(radio);
    const trackNow = currentTrack(radio);
    hud.setRadio(stationDisplay(station), trackNow?.title ?? '', station.tracks.length > 1);
    audio.setRadioTrack(trackNow, station.tracks.length === 1, () => {
      nextTrack(radio);
      syncRadio(true);
    });
    if (announce) hud.toast(trackNow ? `${station.dial} FM  ${trackNow.title}` : station.name, 'good');
  };
  syncRadio();
  const tuneRadio = (): void => {
    nextStation(radio);
    writeStorage(RADIO_STORAGE_KEY, currentStation(radio).id);
    playVaried('radio-static', RADIO_STATICS, SFX_PACE.radioStaticCooldown, 0.45);
    syncRadio(true);
  };
  const skipRadio = (): void => {
    if (!nextTrack(radio)) return;
    playVaried('radio-static', RADIO_STATICS, SFX_PACE.radioStaticCooldown, 0.35);
    syncRadio(true);
  };
  hud.onRadioStation(tuneRadio);
  hud.onRadioNext(skipRadio);
  return { tuneRadio, skipRadio };
}
