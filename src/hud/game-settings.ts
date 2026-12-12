export interface GameSettings {
  readonly renderScale: number;
  readonly fovOffset: number;
  readonly sensitivity: number;
  readonly cameraShake: boolean;
  readonly motionEffects: boolean;
  readonly showFps: boolean;
}

export const SETTINGS_STORAGE_KEY = 'coastline.settings';

export const SETTING_LIMITS = {
  renderScale: { min: 0.5, max: 1, step: 0.25 },
  fovOffset: { min: -10, max: 20, step: 5 },
  sensitivity: { min: 0.4, max: 2.4, step: 0.2 },
} as const;

export const DEFAULT_SETTINGS: GameSettings = { renderScale: 1, fovOffset: 0, sensitivity: 1, cameraShake: true, motionEffects: true, showFps: true };

const snap = (value: number, limits: { readonly min: number; readonly max: number; readonly step: number }): number => {
  const clamped = Math.min(limits.max, Math.max(limits.min, value));
  const steps = Math.round((clamped - limits.min) / limits.step);
  return Math.round((limits.min + steps * limits.step) * 100) / 100;
};

export const stepFovOffset = (value: number, direction: -1 | 1): number => snap(value + direction * SETTING_LIMITS.fovOffset.step, SETTING_LIMITS.fovOffset);

export const stepSensitivity = (value: number, direction: -1 | 1): number => snap(value + direction * SETTING_LIMITS.sensitivity.step, SETTING_LIMITS.sensitivity);

export const stepRenderScale = (value: number, direction: -1 | 1): number => snap(value + direction * SETTING_LIMITS.renderScale.step, SETTING_LIMITS.renderScale);

export const formatFovOffset = (value: number): string => (value === 0 ? 'Default' : `${value > 0 ? '+' : ''}${value}°`);

export const formatSensitivity = (value: number): string => `${value.toFixed(1)}×`;

export const formatRenderScale = (value: number): string => `${Math.round(value * 100)}%`;

const readNumber = (source: object, key: string, fallback: number, limits: { readonly min: number; readonly max: number; readonly step: number }): number => {
  const value: unknown = key in source ? Reflect.get(source, key) : undefined;
  return typeof value === 'number' && Number.isFinite(value) ? snap(value, limits) : fallback;
};

const readFlag = (source: object, key: string, fallback: boolean): boolean => {
  const value: unknown = key in source ? Reflect.get(source, key) : undefined;
  return typeof value === 'boolean' ? value : fallback;
};

export function parseSettings(stored: string | null): GameSettings {
  if (!stored) return DEFAULT_SETTINGS;
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS;
    return {
      renderScale: readNumber(value, 'renderScale', DEFAULT_SETTINGS.renderScale, SETTING_LIMITS.renderScale),
      fovOffset: readNumber(value, 'fovOffset', DEFAULT_SETTINGS.fovOffset, SETTING_LIMITS.fovOffset),
      sensitivity: readNumber(value, 'sensitivity', DEFAULT_SETTINGS.sensitivity, SETTING_LIMITS.sensitivity),
      cameraShake: readFlag(value, 'cameraShake', DEFAULT_SETTINGS.cameraShake),
      motionEffects: readFlag(value, 'motionEffects', DEFAULT_SETTINGS.motionEffects),
      showFps: readFlag(value, 'showFps', DEFAULT_SETTINGS.showFps),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
