import type { GameAudio } from '../audio/audio.ts';
import type { createCoastlineSim } from '../../sim/game.ts';
import { pedestrianBody } from '../../sim/vehicle-impacts.ts';
import type { FootHitCandidate, TownActivity } from '../world/open-world/town-activity.ts';

type CoastlineSim = ReturnType<typeof createCoastlineSim>;

export function createFootTraffic(
  sim: CoastlineSim,
  activity: Pick<TownActivity, 'checkFootHits'>,
  audio: Pick<GameAudio, 'play'>,
  dispatch: (events: ReturnType<CoastlineSim['step']>) => void,
): () => void {
  const candidates: FootHitCandidate[] = [];
  return () => {
    candidates.length = 0;
    for (const actors of [sim.humans.values(), sim.bots]) {
      for (const { id, player } of actors) {
        const body = pedestrianBody(player);
        if (body) candidates.push({ id, x: body.x, y: body.y, z: body.z, height: player.height });
      }
    }
    if (candidates.length === 0) return;
    for (const hit of activity.checkFootHits(candidates)) {
      dispatch(sim.hitActorFromTraffic(hit.actorId, hit.carX, hit.carZ, hit.carVx, hit.carVz, hit.speed));
      audio.play('impact', 0.45);
    }
  };
}
