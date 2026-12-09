import { soundUrls, type MusicSound } from './sounds.ts';

export type RadioSource =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'sound'; readonly name: MusicSound };

export interface RadioTrack {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly source: RadioSource;
}

export interface RadioStation {
  readonly id: string;
  readonly dial: string;
  readonly name: string;
  readonly tracks: readonly RadioTrack[];
}

export const RADIO_STORAGE_KEY = 'rainline.radio';

export const RADIO_STATIONS: readonly RadioStation[] = [
  {
    id: 'rainline-fm',
    dial: '98.7',
    name: 'Rainline FM',
    tracks: [
      { id: 'labubu', title: 'Labubu', artist: 'Rainline FM', source: { kind: 'url', url: 'audio/radio/labubu.ogg' } },
    ],
  },
  {
    id: 'night-drive',
    dial: '104.3',
    name: 'Night Drive',
    tracks: [
      { id: 'midnight-run', title: 'Midnight Run', artist: 'Rainline OST', source: { kind: 'sound', name: 'race-music-1' } },
      { id: 'wet-asphalt', title: 'Wet Asphalt', artist: 'Rainline OST', source: { kind: 'sound', name: 'race-music-2' } },
      { id: 'rainline-theme', title: 'Rainline Theme', artist: 'Rainline OST', source: { kind: 'sound', name: 'music-loop' } },
    ],
  },
  {
    id: 'off',
    dial: 'OFF',
    name: 'Radio Off',
    tracks: [],
  },
];

export interface RadioState {
  stationIndex: number;
  trackIndex: number;
}

export function createRadio(savedStationId: string | null = null): RadioState {
  const index = RADIO_STATIONS.findIndex((station) => station.id === savedStationId);
  return { stationIndex: index >= 0 ? index : 0, trackIndex: 0 };
}

export function currentStation(radio: RadioState): RadioStation {
  const station = RADIO_STATIONS[radio.stationIndex] ?? RADIO_STATIONS[0];
  if (!station) throw new Error('no radio stations are defined');
  return station;
}

export function currentTrack(radio: RadioState): RadioTrack | null {
  const station = currentStation(radio);
  if (station.tracks.length === 0) return null;
  return station.tracks[radio.trackIndex % station.tracks.length] ?? null;
}

export function nextStation(radio: RadioState): RadioStation {
  radio.stationIndex = (radio.stationIndex + 1) % RADIO_STATIONS.length;
  radio.trackIndex = 0;
  return currentStation(radio);
}

export function nextTrack(radio: RadioState): RadioTrack | null {
  const station = currentStation(radio);
  if (station.tracks.length === 0) return null;
  radio.trackIndex = (radio.trackIndex + 1) % station.tracks.length;
  return currentTrack(radio);
}

export function radioTrackUrls(track: RadioTrack, localSounds: readonly string[]): string[] {
  if (track.source.kind === 'url') return [track.source.url];
  return soundUrls(track.source.name, localSounds);
}

export function stationDisplay(station: RadioStation): string {
  return station.tracks.length === 0 ? station.name : `${station.dial} FM · ${station.name}`;
}
