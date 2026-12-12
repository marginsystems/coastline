import {
  awardCareerRep,
  CAREER_REP,
  parseCareerState,
  serializeCareerState,
  type CareerAwardResult,
  type CareerState,
  type CareerStats,
} from '../../sim/career-rep.ts';
import type { GameAudio } from '../audio/audio.ts';
import type { CombatSfx } from '../audio/combat-sfx.ts';
import { readStorage, writeStorage } from '../page.ts';
import { createCareerOverlay } from './career-hud.ts';
import type { StreakCallout } from './streak-callout.ts';
import '../styles/career-hud.css';

const CAREER_SESSION_AUDIO = {
  accoladeVolume: 0.72,
  accoladeRate: 1.18,
} as const;

export interface CareerSessionDeps {
  readonly hudRoot: HTMLElement;
  readonly audio: GameAudio;
  readonly combatSfx: CombatSfx;
  readonly streakCallout: StreakCallout;
  onFeat?(text: string): void;
}

export interface CareerSession {
  readonly state: CareerState;
  award(repDelta: number, reason: string, statsDelta?: Partial<CareerStats>): CareerAwardResult;
  update(dt: number): void;
}

export function createCareerSession(deps: CareerSessionDeps): CareerSession {
  const state = parseCareerState(readStorage(CAREER_REP.storageKey));
  const overlay = createCareerOverlay(deps.hudRoot);

  return {
    state,
    award(repDelta, reason, statsDelta) {
      const result = awardCareerRep(state, repDelta, reason, statsDelta);
      if (result.repGained > 0 || result.unlockedAccolades.length > 0 || statsDelta !== undefined) {
        writeStorage(CAREER_REP.storageKey, serializeCareerState(state));
      }
      overlay.showAward(result);
      if (result.rankedUp) {
        deps.combatSfx.playBountyClaimed();
        deps.streakCallout.show({
          title: `RANK ${result.rankInfo.rank}`,
          sub: result.rankInfo.title.toUpperCase(),
          tier: 'unstoppable',
        });
        deps.onFeat?.(`Reached Rank ${result.rankInfo.rank} · ${result.rankInfo.title}`);
      } else if (result.unlockedAccolades.length > 0) {
        deps.audio.play('score-bank', CAREER_SESSION_AUDIO.accoladeVolume, CAREER_SESSION_AUDIO.accoladeRate);
      }
      return result;
    },
    update(dt) {
      overlay.update(dt);
    },
  };
}
