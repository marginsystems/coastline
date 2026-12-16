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
      { id: 'midnight-run', title: 'Midnight Run', artist: 'Rainline OST', source: { kind: 'sound', name: 'race-music-1' } },
      { id: 'coastal-breeze', title: 'Coastal Breeze', artist: 'Malibu Drive', source: { kind: 'sound', name: 'lobby-music' } },
      { id: 'wet-asphalt', title: 'Wet Asphalt', artist: 'Rainline OST', source: { kind: 'sound', name: 'race-music-2' } },
      { id: 'sunset-bounce', title: 'Sunset Bounce', artist: 'Coastline Club', source: { kind: 'sound', name: 'meme-music-loop' } },
      { id: 'rainline-theme', title: 'Rainline Theme', artist: 'Rainline OST', source: { kind: 'sound', name: 'music-loop' } },
      { id: 'malibu-groove', title: 'Malibu Groove', artist: 'Coastline Club', source: { kind: 'sound', name: 'meme-music-loop-2' } },
      { id: 'pier-pressure', title: 'Pier Pressure', artist: 'Coastline Club', source: { kind: 'sound', name: 'meme-music-loop-3' } },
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
      { id: 'coastal-breeze', title: 'Coastal Breeze', artist: 'Malibu Drive', source: { kind: 'sound', name: 'lobby-music' } },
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
  queue: number[];
  readonly rng: () => number;
}

function buildShuffledQueue(length: number, excludeIndex: number, rng: () => number): number[] {
  const pool: number[] = [];
  for (let i = 0; i < length; i++) {
    if (i !== excludeIndex) pool.push(i);
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    const swap = pool[j];
    if (tmp !== undefined && swap !== undefined) {
      pool[i] = swap;
      pool[j] = tmp;
    }
  }
  return pool;
}

export function createRadio(savedStationId: string | null = null, rng: () => number = Math.random): RadioState {
  const index = RADIO_STATIONS.findIndex((station) => station.id === savedStationId);
  const stationIndex = index >= 0 ? index : 0;
  const station = RADIO_STATIONS[stationIndex] ?? RADIO_STATIONS[0];
  const count = station ? station.tracks.length : 0;
  return {
    stationIndex,
    trackIndex: 0,
    queue: count > 1 ? buildShuffledQueue(count, 0, rng) : [],
    rng,
  };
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
  const station = currentStation(radio);
  radio.trackIndex = 0;
  radio.queue = station.tracks.length > 1 ? buildShuffledQueue(station.tracks.length, 0, radio.rng) : [];
  return station;
}

export function nextTrack(radio: RadioState): RadioTrack | null {
  const station = currentStation(radio);
  const count = station.tracks.length;
  if (count <= 1) return null;
  if (radio.queue.length === 0) {
    radio.queue = buildShuffledQueue(count, radio.trackIndex, radio.rng);
    if (radio.queue.length < count) radio.queue.push(radio.trackIndex);
  }
  const picked = radio.queue.shift();
  if (picked === undefined) return currentTrack(radio);
  radio.trackIndex = picked;
  return currentTrack(radio);
}

export function radioBroadcastOffset(stationIndex: number, trackIndex: number, elapsedSeconds: number): number {
  return Math.max(0, elapsedSeconds + stationIndex * 37 + trackIndex * 19);
}

export function radioTrackUrls(track: RadioTrack, localSounds: readonly string[]): string[] {
  if (track.source.kind === 'url') return [track.source.url];
  return soundUrls(track.source.name, localSounds);
}

export function stationDisplay(station: RadioStation): string {
  return station.tracks.length === 0 ? station.name : `${station.dial} FM · ${station.name}`;
}
