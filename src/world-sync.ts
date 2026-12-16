import type { OwaGameEvent, OwaWorldBaseline } from '../net/owa-realtime.ts';
import { createPropTracker, decodePropState, encodePropState, motionRevision, PROP_SYNC, propAnchor, propLayout, type PropState } from '../sim/world/prop-sync.ts';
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
  applyServerProp(state: PropState, snap?: boolean): boolean;
}

export function createWorldSync(world: World, net: WorldSyncNet): WorldSync {
  const tracker = createPropTracker(world);
  const layout = propLayout(world);
  const pending: PropState[] = [];
  return {
    step() {
      const fresh = tracker.changes();
      if (net.state === 'offline') {
        pending.length = 0;
        return;
      }
      pending.push(...fresh);
      if (pending.length > WORLD_SYNC.maxPending) pending.splice(0, pending.length - WORLD_SYNC.maxPending);
      while (net.state === 'online' && pending.length > 0) {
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
      if (state.c === 'loose' || state.c === 'released' || state.c === 'door' || state.c === 'iprop') {
        const current = motionRevision(world, state);
        if (state.revision - current > PROP_SYNC.maxSkip) return false;
        if (state.c !== 'door' && Math.hypot(anchor.x - state.x, anchor.z - state.z) > PROP_SYNC.senderReach) return false;
      }
      return tracker.apply(state, false);
    },
    handleBaseline(baseline) {
      if (baseline.layout !== layout) return 0;
      let applied = 0;
      for (const row of baseline.props) {
        const state = decodePropState(world, row);
        if (state && tracker.apply(state, true)) applied++;
      }
      return applied;
    },
    applyServerProp(state, snap = false) {
      return tracker.apply(state, snap);
    },
  };
}
