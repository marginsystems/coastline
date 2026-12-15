import type { CarInput } from '../sim/car.ts';
import { DRAFT } from '../sim/drafting.ts';
import { clamp, damp } from '../sim/math.ts';
import type { TrafficActorLike } from '../sim/near-miss.ts';
import { isPlayerVehicleId, isSpecialVehicleId, PLAYER_VEHICLES, SPECIAL_VEHICLES } from '../sim/vehicle-catalog.ts';
import type { Vehicle } from '../sim/vehicles.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';
import { evadeShare, POLICE, type Police } from '../sim/world/police.ts';
import type { GameAudio } from './audio/audio.ts';
import { PASSBYS } from './audio/sounds.ts';
import type { ListenerAxes } from './audio/spatial-audio.ts';
import { createTurboSynth, type TurboState } from './audio/turbo-synth.ts';
import {
  createStormThunderTracker,
  createWorldPassByTracker,
  measureWorldDraft,
  WEATHER_AUDIO,
} from './audio/weather-audio.ts';
import { PURSUIT_AUDIO, pursuitIntensity } from './open-world/pursuit-audio.ts';

export interface DriveAudioStepInput {
  readonly isDriving: boolean;
  readonly inGarage: boolean;
  readonly heroVeh: Vehicle | null;
  readonly lastCarInput: CarInput;
  readonly focusX: number;
  readonly focusZ: number;
  readonly focusYaw: number;
  readonly rain: number;
  readonly wetness: number;
  readonly shelter: number;
  readonly police: Police;
  readonly traffic: readonly TrafficActorLike[];
  readonly axes: ListenerAxes;
  readonly elapsed: number;
  readonly dt: number;
}

export interface DriveAudioStepResult {
  readonly draft: number;
  readonly turbo: TurboState;
}

export interface DriveAudioCoordinator {
  unlock(): void;
  setVolume(volume: number, muted: boolean): void;
  step(input: DriveAudioStepInput): DriveAudioStepResult;
}

const DRIVE_AUDIO_FRAME = {
  draftRiseRate: 3.2,
  draftDecayRate: 4.5,
  draftActiveThreshold: 0.08,
  draftMinThrottle: 0.25,
  upgradedScaleThreshold: 1.05,
  brakeLockupThreshold: 0.5,
  brakeLockupForwardSpeed: 10,
  wallScrapeMinSpeed: 3,
} as const;

export function enginePitchForVehicle(kind: VehicleKind | null | undefined): number {
  if (!kind) return 1;
  if (isPlayerVehicleId(kind)) return PLAYER_VEHICLES[kind].enginePitchScale;
  if (isSpecialVehicleId(kind)) return SPECIAL_VEHICLES[kind].enginePitchScale;
  return 1;
}

export function createDriveAudioCoordinator(audio: GameAudio): DriveAudioCoordinator {
  const turboSynth = createTurboSynth();
  const thunder = createStormThunderTracker();
  const passBy = createWorldPassByTracker();
  let smoothDraft = 0;
  let passByCursor = 0;

  return {
    unlock() {
      turboSynth.unlock();
    },
    setVolume(volume, muted) {
      turboSynth.setVolume(volume, muted);
    },
    step(s) {
      let nearestChaser = Number.POSITIVE_INFINITY;
      for (const cop of s.police.cops) {
        if (cop.mode === 'chase') {
          nearestChaser = Math.min(nearestChaser, Math.hypot(cop.x - s.focusX, cop.z - s.focusZ));
        }
      }
      const pursuit = pursuitIntensity(
        s.police.heat.level,
        POLICE.thresholds.length,
        nearestChaser,
        evadeShare(s.police) > PURSUIT_AUDIO.evadingThreshold,
      );

      const activeDrive = s.isDriving && !s.inGarage && s.heroVeh !== null;
      const rawDraft = activeDrive && s.heroVeh && !s.heroVeh.air.airborne
        ? measureWorldDraft(s.focusX, s.focusZ, s.focusYaw, s.heroVeh.car.speed, s.traffic)
        : 0;
      smoothDraft = damp(
        smoothDraft,
        rawDraft,
        rawDraft > smoothDraft ? DRIVE_AUDIO_FRAME.draftRiseRate : DRIVE_AUDIO_FRAME.draftDecayRate,
        s.dt,
      );

      if (activeDrive && s.heroVeh && smoothDraft > DRIVE_AUDIO_FRAME.draftActiveThreshold && !s.heroVeh.car.boosting) {
        s.heroVeh.car.boost = Math.min(1, s.heroVeh.car.boost + smoothDraft * WEATHER_AUDIO.draftBoostGainPerSec * s.dt);
        const maxDraftSpeed = VEHICLES[s.heroVeh.kind].topSpeed + smoothDraft * DRAFT.topSpeedBonus;
        const headroom = maxDraftSpeed - s.heroVeh.car.speed;
        if (s.lastCarInput.throttle > DRIVE_AUDIO_FRAME.draftMinThrottle && headroom > 0) {
          const pull = Math.min(headroom, smoothDraft * WEATHER_AUDIO.draftAccelBonusMps2 * s.dt);
          s.heroVeh.car.vx += Math.sin(s.heroVeh.car.yaw) * pull;
          s.heroVeh.car.vz += Math.cos(s.heroVeh.car.yaw) * pull;
        }
      }

      const cue = passBy.step(
        activeDrive,
        s.focusX,
        s.focusZ,
        s.focusYaw,
        s.heroVeh?.car.speed ?? 0,
        s.axes.rightX,
        s.axes.rightZ,
        s.traffic,
      );
      if (cue) {
        const sound = PASSBYS[passByCursor % PASSBYS.length] ?? 'passby-1';
        passByCursor++;
        audio.play(sound, cue.volume, cue.rate, cue.pan);
      }

      const bolt = thunder.step(s.rain, s.shelter, s.dt);
      if (bolt) audio.play(bolt.sound, bolt.volume, bolt.rate, bolt.pan);

      const upgraded = Boolean(
        s.heroVeh
        && (
          (s.heroVeh.tune.accelScale ?? 1) > DRIVE_AUDIO_FRAME.upgradedScaleThreshold
          || (s.heroVeh.tune.boostScale ?? 1) > DRIVE_AUDIO_FRAME.upgradedScaleThreshold
        ),
      );
      const turbo = turboSynth.update({
        active: activeDrive,
        rpm: s.heroVeh?.car.rpm ?? 0,
        throttle: activeDrive ? s.lastCarInput.throttle : 0,
        boosting: activeDrive && Boolean(s.heroVeh?.car.boosting),
        reversing: (s.heroVeh?.car.forwardSpeed ?? 0) < -0.5,
        upgraded,
        dt: s.dt,
      }, s.elapsed);

      const braking = activeDrive
        && s.lastCarInput.brake > DRIVE_AUDIO_FRAME.brakeLockupThreshold
        && (s.heroVeh?.car.forwardSpeed ?? 0) > DRIVE_AUDIO_FRAME.brakeLockupForwardSpeed;
      const enginePitch = enginePitchForVehicle(s.heroVeh?.kind);
      audio.frame({
        racing: activeDrive,
        engineScale: s.isDriving || s.inGarage ? 1 : 0,
        enginePitch,
        rpm: s.isDriving && s.heroVeh ? s.heroVeh.car.rpm : 0,
        throttle: activeDrive ? s.lastCarInput.throttle : 0,
        speed: activeDrive && s.heroVeh ? s.heroVeh.car.speed : 0,
        slip: activeDrive && s.heroVeh ? s.heroVeh.car.slip : 0,
        drifting: activeDrive && Boolean(s.heroVeh?.car.drifting),
        handbrake: activeDrive && s.lastCarInput.handbrake,
        braking,
        onRoad: activeDrive && Boolean(s.heroVeh?.car.onRoad),
        wallContact: activeDrive && Boolean(s.heroVeh?.car.wallContact) && (s.heroVeh?.car.speed ?? 0) > DRIVE_AUDIO_FRAME.wallScrapeMinSpeed,
        boosting: activeDrive && Boolean(s.heroVeh?.car.boosting),
        airborne: activeDrive && Boolean(s.heroVeh?.air.airborne),
        rain: clamp(s.rain, 0, 1),
        wetness: clamp(s.wetness, 0, 1),
        shelter: clamp(s.shelter, 0, 1),
        pursuit,
      });

      return { draft: smoothDraft, turbo };
    },
  };
}
