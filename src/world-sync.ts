import type { OwaGameEvent, OwaWorldBaseline } from '../net/owa-realtime.ts';
import { createPropTracker, decodePropState, encodePropState, PROP_SYNC, propAnchor, propLayout, type PropState } from '../sim/world/prop-sync.ts';
import type { World } from '../sim/world/world.ts';

export const WORLD_SYNC = {
  senderReach: PROP_SYNC.senderReach,
  maxPending: 64,
} as const;

export interface WorldSyncNet {
  readonly state: 'offline' | 'connecting' | 'online';
  sendEvent(event: OwaGameEvent): boolean;
}

export interface WorldSync {
  step(): void;
  handleEvent(event: OwaGameEvent, sender: { readonly x: number; readonly z: number } | null): boolean;
  handleBaseline(baseline: OwaWorldBaseline): number;
}

export function createWorldSync(world: World, net: WorldSyncNet): WorldSync {
  const tracker = createPropTracker(world);
  const layout = propLayout(world);
  const pending: PropState[] = [];
  return {
    step() {
      const fresh = tracker.changes();
      if (net.state !== 'online') {
        pending.length = 0;
        return;
      }
      pending.push(...fresh);
      if (pending.length > WORLD_SYNC.maxPending) pending.splice(0, pending.length - WORLD_SYNC.maxPending);
      while (pending.length > 0) {
        const next = pending[0];
        if (!next || !net.sendEvent({ k: 'prop', p: encodePropState(next) })) break;
        pending.shift();
      }
    },
    handleEvent(event, sender) {
      if (event.k !== 'prop' || !sender) return false;
      const state = decodePropState(world, event.p);
      const anchor = state && propAnchor(world, state);
      if (!state || !anchor || Math.hypot(anchor.x - sender.x, anchor.z - sender.z) > WORLD_SYNC.senderReach) return false;
      if (state.c === 'loose') {
        const prop = world.scenery.obstacles[state.i];
        if (prop?.kind !== 'loose' && prop?.kind !== 'bin') return false;
        const current = world.looseMotions.get(prop)?.revision ?? 0;
        if (state.revision - current > PROP_SYNC.maxSkip) return false;
        if (Math.hypot(anchor.x - state.x, anchor.z - state.z) > PROP_SYNC.senderReach) return false;
      }
      return tracker.apply(state);
    },
    handleBaseline(baseline) {
      if (baseline.layout !== layout) return 0;
      let applied = 0;
      for (const row of baseline.props) {
        const state = decodePropState(world, row);
        if (state && tracker.apply(state)) applied++;
      }
      return applied;
    },
  };
}
