import { SPEED_UNITS, type SpeedUnit } from './speed-units.ts';

export type WeatherMode = 'dynamic' | 'clear' | 'rain';
export type LightingMode = 'cycle' | 'afternoon' | 'sunset' | 'night';

export interface GameSettings {
  readonly speedUnit: SpeedUnit;
  readonly renderScale: number;
  readonly autoScale: boolean;
  readonly fovOffset: number;
  readonly sensitivity: number;
  readonly cameraShake: boolean;
  readonly motionEffects: boolean;
  readonly showFps: boolean;
  readonly weather: WeatherMode;
  readonly lighting: LightingMode;
}

export const SETTINGS_STORAGE_KEY = 'coastline.settings';

export const SETTINGS_SCHEMA = { version: 3, lookVersion: 3 } as const;

export const SETTING_LIMITS = {
  renderScale: { min: 0.5, max: 1, step: 0.25 },
  fovOffset: { min: -10, max: 20, step: 5 },
  sensitivity: { min: 0.4, max: 2.4, step: 0.2 },
} as const;

const WEATHER_MODES: readonly WeatherMode[] = ['dynamic', 'clear', 'rain'];
const LIGHTING_MODES: readonly LightingMode[] = ['cycle', 'afternoon', 'sunset', 'night'];

export const DEFAULT_SETTINGS: GameSettings = {
  speedUnit: 'km/h',
  renderScale: 1,
  autoScale: true,
  fovOffset: 0,
  sensitivity: 1,
  cameraShake: true,
  motionEffects: true,
  showFps: true,
  weather: 'dynamic',
  lighting: 'cycle',
};

const snap = (value: number, limits: { readonly min: number; readonly max: number; readonly step: number }): number => {
  const clamped = Math.min(limits.max, Math.max(limits.min, value));
  const steps = Math.round((clamped - limits.min) / limits.step);
  return Math.round((limits.min + steps * limits.step) * 100) / 100;
};

export const stepFovOffset = (value: number, direction: -1 | 1): number => snap(value + direction * SETTING_LIMITS.fovOffset.step, SETTING_LIMITS.fovOffset);

export const stepSensitivity = (value: number, direction: -1 | 1): number => snap(value + direction * SETTING_LIMITS.sensitivity.step, SETTING_LIMITS.sensitivity);

export const stepRenderScale = (value: number, direction: -1 | 1): number => snap(value + direction * SETTING_LIMITS.renderScale.step, SETTING_LIMITS.renderScale);

export const stepWeather = (value: WeatherMode, direction: -1 | 1): WeatherMode => {
  const idx = WEATHER_MODES.indexOf(value);
  return WEATHER_MODES[(idx + direction + WEATHER_MODES.length) % WEATHER_MODES.length] ?? DEFAULT_SETTINGS.weather;
};

export const stepLighting = (value: LightingMode, direction: -1 | 1): LightingMode => {
  const idx = LIGHTING_MODES.indexOf(value);
  return LIGHTING_MODES[(idx + direction + LIGHTING_MODES.length) % LIGHTING_MODES.length] ?? DEFAULT_SETTINGS.lighting;
};

export const formatFovOffset = (value: number): string => (value === 0 ? 'Default' : `${value > 0 ? '+' : ''}${value}°`);

export const formatSensitivity = (value: number): string => `${value.toFixed(1)}×`;

export const formatRenderScale = (value: number): string => `${Math.round(value * 100)}%`;

export const formatWeather = (value: WeatherMode): string => (value === 'rain' ? 'Coastal Rain' : value === 'clear' ? 'Clear' : 'Dynamic');

export const formatLighting = (value: LightingMode): string => (
  value === 'cycle'
    ? 'Day / Night Cycle'
    : value === 'night'
      ? 'Neon Night'
      : value === 'sunset'
        ? 'Malibu Sunset'
        : 'Golden Hour'
);

const readNumber = (source: object, key: string, fallback: number, limits: { readonly min: number; readonly max: number; readonly step: number }): number => {
  const value: unknown = key in source ? Reflect.get(source, key) : undefined;
  return typeof value === 'number' && Number.isFinite(value) ? snap(value, limits) : fallback;
};

const readFlag = (source: object, key: string, fallback: boolean): boolean => {
  const value: unknown = key in source ? Reflect.get(source, key) : undefined;
  return typeof value === 'boolean' ? value : fallback;
};

const readChoice = <T extends string>(source: object, key: string, valid: readonly T[], fallback: T): T => {
  const value: unknown = key in source ? Reflect.get(source, key) : undefined;
  return valid.find((option) => option === value) ?? fallback;
};

export function parseSettings(stored: string | null): GameSettings {
  if (!stored) return DEFAULT_SETTINGS;
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS;
    const version: unknown = 'version' in value ? Reflect.get(value, 'version') : undefined;
    const currentLook = typeof version === 'number' && version >= SETTINGS_SCHEMA.lookVersion;
    return {
      speedUnit: readChoice(value, 'speedUnit', SPEED_UNITS, DEFAULT_SETTINGS.speedUnit),
      renderScale: readNumber(value, 'renderScale', DEFAULT_SETTINGS.renderScale, SETTING_LIMITS.renderScale),
      autoScale: readFlag(value, 'autoScale', DEFAULT_SETTINGS.autoScale),
      fovOffset: readNumber(value, 'fovOffset', DEFAULT_SETTINGS.fovOffset, SETTING_LIMITS.fovOffset),
      sensitivity: readNumber(value, 'sensitivity', DEFAULT_SETTINGS.sensitivity, SETTING_LIMITS.sensitivity),
      cameraShake: readFlag(value, 'cameraShake', DEFAULT_SETTINGS.cameraShake),
      motionEffects: readFlag(value, 'motionEffects', DEFAULT_SETTINGS.motionEffects),
      showFps: readFlag(value, 'showFps', DEFAULT_SETTINGS.showFps),
      weather: currentLook ? readChoice(value, 'weather', WEATHER_MODES, DEFAULT_SETTINGS.weather) : DEFAULT_SETTINGS.weather,
      lighting: currentLook ? readChoice(value, 'lighting', LIGHTING_MODES, DEFAULT_SETTINGS.lighting) : DEFAULT_SETTINGS.lighting,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function serializeSettings(settings: GameSettings): string {
  return JSON.stringify({ ...settings, version: SETTINGS_SCHEMA.version });
}
