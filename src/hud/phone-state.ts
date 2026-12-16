import { PHONE_VEHICLE_CATALOG } from '../../sim/phone-services.ts';
import type { HeroVehicleId } from '../../sim/vehicle-catalog.ts';

export type PhoneScreen = 'home' | 'vehicles';
export type PhoneServiceId = 'valet' | 'mechanic' | 'insurance' | 'fixer' | 'paramedic' | 'cutaway';

export interface PhoneHomeItem {
  readonly id: PhoneServiceId | 'vehicles';
  readonly title: string;
  readonly tag: string;
  readonly sub: string;
}

export const PHONE_HOME_ITEMS: readonly PhoneHomeItem[] = [
  { id: 'vehicles', title: 'Supercars & Fleet', tag: 'SUMMON', sub: 'GT4 RS, Solara V12, 991 GTS, 458, Jet & Meme' },
  { id: 'valet', title: 'Call My Car', tag: 'VALET', sub: 'Deliver personal ride to curb' },
  { id: 'cutaway', title: 'CAD Internals', tag: 'X-RAY', sub: 'Inspect live CAD engine, gearbox & diff' },
  { id: 'mechanic', title: 'Roadside Repair', tag: 'MECHANIC', sub: 'Restore 100% HP and tyres' },
  { id: 'insurance', title: 'Mors Malibu Mutual', tag: 'INSURANCE', sub: 'Claim wreck or hospital pickup' },
  { id: 'fixer', title: 'Malibu Fixer', tag: 'CLEAR HEAT', sub: 'Drop wanted stars & calm locals' },
  { id: 'paramedic', title: 'Emergency Medkit', tag: 'MEDIC', sub: 'Restore 100 HP and 100 Shield' },
] as const;

export interface PhoneMenuState {
  open: boolean;
  screen: PhoneScreen;
  homeIndex: number;
  vehicleIndex: number;
}

export type PhoneKeyEffect =
  | { readonly consumed: false }
  | { readonly consumed: true; readonly kind: 'opened' | 'closed' | 'moved' | 'screen' }
  | { readonly consumed: true; readonly kind: 'service'; readonly service: PhoneServiceId }
  | { readonly consumed: true; readonly kind: 'summon'; readonly vehicle: HeroVehicleId };

export function createPhoneMenuState(): PhoneMenuState {
  return { open: false, screen: 'home', homeIndex: 0, vehicleIndex: 0 };
}

export function vehicleMenuCount(): number {
  return PHONE_VEHICLE_CATALOG.length + 1;
}

export function stepPhoneKey(state: PhoneMenuState, code: string, available: boolean): PhoneKeyEffect {
  if (!state.open) {
    if ((code === 'ArrowUp' || code === 'KeyN') && available) {
      state.open = true;
      state.screen = 'home';
      return { consumed: true, kind: 'opened' };
    }
    return { consumed: false };
  }
  if (code === 'Escape' || code === 'KeyN') {
    state.open = false;
    state.screen = 'home';
    return { consumed: true, kind: 'closed' };
  }
  if (code === 'Backspace' || code === 'ArrowLeft') {
    if (state.screen === 'vehicles') {
      state.screen = 'home';
      return { consumed: true, kind: 'screen' };
    }
    state.open = false;
    return { consumed: true, kind: 'closed' };
  }
  if (code === 'ArrowUp' || code === 'ArrowDown') {
    const delta = code === 'ArrowUp' ? -1 : 1;
    if (state.screen === 'home') {
      const len = PHONE_HOME_ITEMS.length;
      state.homeIndex = (state.homeIndex + delta + len) % len;
    } else {
      const len = vehicleMenuCount();
      state.vehicleIndex = (state.vehicleIndex + delta + len) % len;
    }
    return { consumed: true, kind: 'moved' };
  }
  if (code === 'Enter' || code === 'ArrowRight') {
    if (state.screen === 'home') {
      const item = PHONE_HOME_ITEMS[state.homeIndex];
      if (!item) return { consumed: true, kind: 'moved' };
      if (item.id === 'vehicles') {
        state.screen = 'vehicles';
        state.vehicleIndex = 0;
        return { consumed: true, kind: 'screen' };
      }
      return { consumed: true, kind: 'service', service: item.id };
    }
    const chosen = PHONE_VEHICLE_CATALOG[state.vehicleIndex];
    if (!chosen) {
      state.screen = 'home';
      return { consumed: true, kind: 'screen' };
    }
    return { consumed: true, kind: 'summon', vehicle: chosen.kind };
  }
  return { consumed: false };
}
