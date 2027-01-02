import * as THREE from 'three';
import '../styles/phone.css';
import type { CoastlineSim } from '../../sim/game.ts';
import {
  callPhoneParamedic,
  claimPhoneInsurance,
  clearPhoneWanted,
  countProvokedLocals,
  findPersonalVehicle,
  isVehicleDamaged,
  PHONE_SERVICES,
  PHONE_VEHICLE_CATALOG,
  phoneVehicleName,
  repairPhoneVehicle,
  summonPhoneVehicle,
} from '../../sim/phone-services.ts';
import { createPickup } from '../../sim/pickup.ts';
import { MOVE } from '../../sim/player.ts';
import { isHeroVehicleId, isSpecialVehicleId, type HeroVehicleId } from '../../sim/vehicle-catalog.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { seenFrom } from '../render/relief.ts';
import { compassBearing } from '../sim-events.ts';
import type { LobbyBoard } from './lobby-board.ts';
import {
  createPhoneMenuState,
  PHONE_HOME_ITEMS,
  stepPhoneKey,
  type PhoneServiceId,
} from './phone-state.ts';
import type { RainlineHud } from './rainline-hud.ts';
import { TOUCH } from './touch-text.ts';

const PHONE = { visibilityRadius: 3.6, refresh: 0.2, reach: 68, markerHeight: 2.05 } as const;

export interface PhoneHooks {
  readonly onClickSound?: () => void;
  readonly onRepairSound?: () => void;
  readonly onVehicleRepaired?: (vehicle: Vehicle) => void;
  readonly onCashSpent?: (amount: number) => void;
  readonly onToggleCadCutaway?: () => boolean;
  readonly isCadCutawayOn?: () => boolean;
  readonly onClose?: (reacquireLock: boolean) => void;
}

export interface PhoneController {
  readonly open: boolean;
  openMenu(): void;
  step(pedestrians: readonly { x: number; z: number }[]): void;
  showPickup(): void;
}

export function createPhone(
  parent: HTMLElement,
  sim: CoastlineSim,
  camera: THREE.Camera,
  hud: RainlineHud,
  board: LobbyBoard,
  hooks: PhoneHooks = {},
): PhoneController {
  const pickup = createPickup(sim.world, sim.vehicles);
  const state = createPhoneMenuState();
  const panel = document.createElement('aside');
  panel.className = 'coast-phone';
  panel.setAttribute('aria-label', 'Malibu Smartphone');
  panel.innerHTML = `<div class="phone-screen">
    <header><span>COAST</span><i></i><span>5G ▰</span></header>
    <div class="phone-banner">
      <div class="phone-service" data-role="kicker">MALIBU  /  PHONE</div>
      <h2 data-role="title">Contacts</h2>
      <p role="status" data-role="status"></p>
    </div>
    <div class="phone-list" role="listbox" data-role="list"></div>
    <small data-role="footer">↑↓ Move · ↵ Call · Esc Close</small>
  </div>`;
  const kicker = panel.querySelector<HTMLElement>('[data-role="kicker"]');
  const title = panel.querySelector<HTMLElement>('[data-role="title"]');
  const statusEl = panel.querySelector<HTMLElement>('[data-role="status"]');
  const listEl = panel.querySelector<HTMLElement>('[data-role="list"]');
  const footer = panel.querySelector<HTMLElement>('[data-role="footer"]');
  if (!kicker || !title || !statusEl || !listEl || !footer) throw new Error('Missing phone controls');
  panel.hidden = true;

  const marker = document.createElement('div');
  marker.className = 'pickup-marker';
  marker.hidden = true;
  parent.append(panel, marker);

  let delivered: Vehicle | null = null;
  let deliveredTag = 'Valet';
  let waiting = false;
  let cooldown = 0;
  let statusText = '';
  const at = new THREE.Vector3();
  const view = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const bounds = new THREE.Sphere(undefined, PHONE.visibilityRadius);

  const visible = (x: number, y: number, z: number): boolean => {
    bounds.center.set(x, y, z);
    return view.intersectsSphere(bounds);
  };

  const available = (): boolean => {
    const p = sim.primaryHuman().player;
    const okMode = p.mode.kind === 'on-foot' || p.mode.kind === 'driving';
    return sim.mode === 'freeroam' && okMode && p.alive && !p.ragdoll && !p.recovery && !p.swimming && !p.mantle && !hud.menu.isOpen && !board.open;
  };

  const syncPanelVisibility = (): void => {
    panel.hidden = !state.open;
    if (state.open && typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  };

  const markerTarget = (): Vehicle | null => pickup.active?.car ?? delivered;

  const showPickup = (): void => {
    const car = markerTarget();
    const p = sim.primaryHuman().player;
    if (!car || sim.mode !== 'freeroam' || !p.alive || p.mode.kind === 'driving' || hud.menu.isOpen || board.open) {
      if (!marker.hidden) marker.hidden = true;
      return;
    }
    const metres = Math.round(Math.hypot(car.car.x - p.x, car.car.z - p.z));
    seenFrom(at.set(car.car.x, car.air.y + PHONE.markerHeight, car.car.z)).project(camera);
    const behind = at.z > 1 || at.z < -1;
    const offscreen = behind || Math.abs(at.x) > 0.85 || Math.abs(at.y) > 0.78;
    const right = (behind ? -at.x : at.x) >= 0;
    const prefix = offscreen && !right ? '◀  ' : '';
    const suffix = offscreen && right ? '  ▶' : '';
    const label = prefix + deliveredTag + '  ·  ' + metres + ' m' + suffix;
    if (marker.textContent !== label) marker.textContent = label;
    marker.style.left = offscreen ? (right ? '92%' : '8%') : (50 + at.x * 50) + '%';
    marker.style.top = offscreen ? '48%' : (50 - at.y * 50) + '%';
    marker.hidden = false;
  };

  const handleSummon = (kind: HeroVehicleId): void => {
    if (pickup.active) pickup.cancel();
    const res = summonPhoneVehicle(sim, kind);
    statusText = res.message;
    if (res.ok && res.vehicle) {
      delivered = res.vehicle;
      deliveredTag = phoneVehicleName(kind);
      hud.toast(res.message, 'best');
      hooks.onClickSound?.();
      state.open = false;
      state.screen = 'home';
      syncPanelVisibility();
      hooks.onClose?.(true);
    } else {
      hud.toast(res.message, 'bad');
    }
  };

  const handleService = (service: PhoneServiceId): void => {
    const h = sim.primaryHuman();
    if (service === 'cutaway') {
      const active = hooks.onToggleCadCutaway?.() ?? false;
      statusText = active
        ? 'CAD Internals X-Ray ON · Engine, gearbox, driveshaft & diff live.'
        : 'CAD Internals X-Ray OFF · Solid bodywork restored.';
      hooks.onClickSound?.();
      hud.toast(active ? 'CAD Internals X-Ray ON' : 'CAD Internals X-Ray OFF', 'best');
      state.open = false;
      syncPanelVisibility();
      hooks.onClose?.(true);
      return;
    }

    if (service === 'mechanic') {
      const res = repairPhoneVehicle(sim);
      statusText = res.message;
      if (res.ok && res.vehicle) {
        hooks.onVehicleRepaired?.(res.vehicle);
        hooks.onRepairSound?.();
        if (res.cost > 0) hooks.onCashSpent?.(res.cost);
        hud.toast(res.message, 'good');
        state.open = false;
        syncPanelVisibility();
        hooks.onClose?.(true);
      } else {
        hud.toast(res.message, 'bad');
      }
      return;
    }

    if (service === 'insurance') {
      const res = claimPhoneInsurance(sim);
      statusText = res.message;
      if (res.ok && res.vehicle) {
        delivered = res.vehicle;
        deliveredTag = 'Mors Mutual';
        hooks.onVehicleRepaired?.(res.vehicle);
        hooks.onRepairSound?.();
        if (res.cost > 0) hooks.onCashSpent?.(res.cost);
        hud.toast(res.message, 'best');
        state.open = false;
        syncPanelVisibility();
        hooks.onClose?.(true);
      } else {
        hud.toast(res.message, 'bad');
      }
      return;
    }

    if (service === 'fixer') {
      const res = clearPhoneWanted(sim);
      statusText = res.message;
      if (res.ok) {
        hooks.onClickSound?.();
        if (res.cost > 0) hooks.onCashSpent?.(res.cost);
        hud.toast(res.message, 'good');
        state.open = false;
        syncPanelVisibility();
        hooks.onClose?.(true);
      } else {
        hud.toast(res.message, 'bad');
      }
      return;
    }

    if (service === 'paramedic') {
      const res = callPhoneParamedic(sim);
      statusText = res.message;
      if (res.ok) {
        hooks.onRepairSound?.();
        if (res.cost > 0) hooks.onCashSpent?.(res.cost);
        hud.toast(res.message, 'good');
        state.open = false;
        syncPanelVisibility();
        hooks.onClose?.(true);
      } else {
        hud.toast(res.message, 'bad');
      }
      return;
    }

    const personal = findPersonalVehicle(sim);
    if (personal && personal.hp <= 0) {
      const claim = claimPhoneInsurance(sim);
      statusText = claim.message;
      if (claim.ok && claim.vehicle) {
        delivered = claim.vehicle;
        deliveredTag = 'Mors Mutual';
        hooks.onVehicleRepaired?.(claim.vehicle);
        hooks.onRepairSound?.();
        if (claim.cost > 0) hooks.onCashSpent?.(claim.cost);
        hud.toast(claim.message, 'best');
        state.open = false;
        syncPanelVisibility();
        hooks.onClose?.(true);
      } else {
        hud.toast(claim.message, 'bad');
      }
      return;
    }

    if (h.player.mode.kind === 'driving') {
      statusText = 'Already behind the wheel. Pick Mechanic or step out to call another ride.';
      hud.toast(statusText, 'good');
      return;
    }

    if (personal) {
      const dist = Math.hypot(personal.car.x - h.player.x, personal.car.z - h.player.z);
      if (dist > PHONE_SERVICES.recoveryNearDist) {
        const recovered = claimPhoneInsurance(sim);
        statusText = recovered.message;
        if (recovered.ok && recovered.vehicle) {
          delivered = recovered.vehicle;
          deliveredTag = isHeroVehicleId(recovered.vehicle.kind) ? phoneVehicleName(recovered.vehicle.kind) : 'Valet';
          hooks.onVehicleRepaired?.(recovered.vehicle);
          hooks.onClickSound?.();
          hud.toast(recovered.message, 'good');
          state.open = false;
          syncPanelVisibility();
          hooks.onClose?.(true);
          return;
        }
      }
    }

    if (pickup.active) {
      pickup.cancel();
      statusText = 'Delivery cancelled.';
      return;
    }

    view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (h.vehicleClass === 'coupe' && pickup.request(h.player, visible, sim.street.fleet)) {
      deliveredTag = 'Valet';
      statusText = '';
      hooks.onClickSound?.();
      return;
    }
    handleSummon(h.vehicleClass);
  };

  const paint = (): void => {
    const h = sim.primaryHuman();
    const p = h.player;
    const personal = findPersonalVehicle(sim);
    const order = pickup.active;
    const tracked = order?.car ?? delivered;

    if (state.screen === 'home') {
      kicker.textContent = 'MALIBU  /  SERVICES';
      title.textContent = 'Coast Phone';
      footer.textContent = TOUCH ? 'Tap to call' : '↑↓ Select · ↵ Call · Esc Stow';
      if (order) {
        const dist = Math.round(Math.hypot(order.car.car.x - p.x, order.car.car.z - p.z));
        statusEl.textContent = `${waiting ? 'Waiting for traffic' : order.braking ? 'Stopping' : 'Valet en route'} · ${dist} m · ${order.road}`;
      } else if (statusText) {
        statusEl.textContent = statusText;
      } else if (tracked) {
        const dist = Math.round(Math.hypot(tracked.car.x - p.x, tracked.car.z - p.z));
        statusEl.textContent = `${deliveredTag} · ${dist} m ${compassBearing(tracked.car.x - p.x, tracked.car.z - p.z)}. ${TOUCH ? 'Tap Use' : 'Press F'} beside it.`;
      } else if (personal && personal.hp <= 0) {
        statusEl.textContent = 'Your personal car is totaled. Call Mors Malibu Mutual.';
      } else {
        statusEl.textContent = 'Call your car, summon a Jet or meme ride, or call Mechanic.';
      }

      listEl.innerHTML = '';
      PHONE_HOME_ITEMS.forEach((item, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'phone-item' + (idx === state.homeIndex ? ' is-selected' : '');
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', String(idx === state.homeIndex));
        let badge = item.tag;
        if (item.id === 'insurance' && personal && personal.hp <= 0) badge = 'CLAIM NOW';
        else if (item.id === 'mechanic' && personal && personal.hp > 0 && isVehicleDamaged(personal)) {
          badge = h.cash >= PHONE_SERVICES.repairCost ? `$${PHONE_SERVICES.repairCost}` : 'FREE';
        } else if (item.id === 'valet' && order) {
          badge = 'CANCEL';
        } else if (item.id === 'fixer') {
          const stars = sim.police.heat.level;
          if (stars > 0) {
            const fee = stars * PHONE_SERVICES.fixerCostPerStar;
            badge = `${'★'.repeat(Math.min(5, stars))} ${h.cash >= fee ? `$${fee}` : 'FREE'}`;
          } else if (countProvokedLocals(sim) > 0) {
            badge = 'CALM';
          } else {
            badge = 'CLEAR';
          }
        } else if (item.id === 'cutaway') {
          badge = hooks.isCadCutawayOn?.() ? 'ON' : 'OFF';
        } else if (item.id === 'paramedic') {
          const needsHeal = p.hp < MOVE.maxHp || p.shield < MOVE.maxShield;
          badge = needsHeal ? (h.cash >= PHONE_SERVICES.paramedicCost ? `$${PHONE_SERVICES.paramedicCost}` : 'FREE') : 'FULL';
        }
        btn.innerHTML = `<span class="phone-item-top"><strong>${item.title}</strong><em>${badge}</em></span><span class="phone-item-sub">${item.sub}</span>`;
        btn.addEventListener('mouseenter', () => {
          if (state.homeIndex !== idx) {
            state.homeIndex = idx;
            paint();
          }
        });
        btn.addEventListener('click', () => {
          state.homeIndex = idx;
          if (item.id === 'vehicles') {
            state.screen = 'vehicles';
            state.vehicleIndex = 0;
            hooks.onClickSound?.();
          } else {
            handleService(item.id);
          }
          paint();
        });
        listEl.append(btn);
      });
      const activeHome = listEl.children[state.homeIndex];
      if (activeHome instanceof HTMLElement && typeof activeHome.scrollIntoView === 'function') {
        activeHome.scrollIntoView({ block: 'nearest' });
      }
      return;
    }

    kicker.textContent = 'MALIBU  /  FLEET';
    title.textContent = 'Call Vehicle';
    footer.textContent = TOUCH ? 'Tap to summon' : '↑↓ Pick · ↵ Summon · ⌫ Back';
    const selectedVeh = PHONE_VEHICLE_CATALOG[state.vehicleIndex];
    statusEl.textContent = selectedVeh ? selectedVeh.hint : 'Return to Malibu contacts.';

    listEl.innerHTML = '';
    PHONE_VEHICLE_CATALOG.forEach((entry, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSpecial = isSpecialVehicleId(entry.kind);
      btn.className = 'phone-item' + (isSpecial ? ' is-special' : '') + (idx === state.vehicleIndex ? ' is-selected' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(idx === state.vehicleIndex));
      btn.innerHTML = `<span class="phone-item-top"><strong>${entry.name}</strong><em>${entry.badge}</em></span>`;
      btn.addEventListener('mouseenter', () => {
        if (state.vehicleIndex !== idx) {
          state.vehicleIndex = idx;
          paint();
        }
      });
      btn.addEventListener('click', () => {
        state.vehicleIndex = idx;
        handleSummon(entry.kind);
        paint();
      });
      listEl.append(btn);
    });

    const backIdx = PHONE_VEHICLE_CATALOG.length;
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'phone-item phone-item-back' + (state.vehicleIndex === backIdx ? ' is-selected' : '');
    backBtn.innerHTML = '<span class="phone-item-top"><strong>← Back to Contacts</strong><em>HOME</em></span>';
    backBtn.addEventListener('click', () => {
      state.screen = 'home';
      hooks.onClickSound?.();
      paint();
    });
    listEl.append(backBtn);

    const activeRow = listEl.children[state.vehicleIndex];
    if (activeRow instanceof HTMLElement && typeof activeRow.scrollIntoView === 'function') {
      activeRow.scrollIntoView({ block: 'nearest' });
    }
  };

  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const effect = stepPhoneKey(state, e.code, available());
    if (!effect.consumed) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (effect.kind === 'opened') {
      statusText = '';
      hooks.onClickSound?.();
      syncPanelVisibility();
      paint();
    } else if (effect.kind === 'closed') {
      hooks.onClickSound?.();
      syncPanelVisibility();
      hooks.onClose?.(false);
    } else if (effect.kind === 'moved' || effect.kind === 'screen') {
      hooks.onClickSound?.();
      paint();
    } else if (effect.kind === 'service') {
      handleService(effect.service);
      paint();
    } else if (effect.kind === 'summon') {
      handleSummon(effect.vehicle);
      paint();
    }
  }, true);

  const people: { x: number; z: number }[] = [];
  const step = (pedestrians: readonly { x: number; z: number }[]): void => {
    if (state.open && !available()) {
      state.open = false;
      state.screen = 'home';
      syncPanelVisibility();
    }
    const player = sim.primaryHuman().player;
    if (delivered && (delivered.driverId !== null || delivered.hp <= 0 || !sim.vehicles.includes(delivered)
      || Math.hypot(delivered.car.x - player.x, delivered.car.z - player.z) >= PHONE.reach)) {
      delivered = null;
      if (state.open) paint();
    }
    if (!pickup.active && !delivered) return;
    cooldown -= sim.dt;
    if (!pickup.active) {
      if (state.open && cooldown <= 0) {
        paint();
        cooldown = PHONE.refresh;
      }
      return;
    }
    const car = pickup.active.car;
    if (!player.alive || player.mode.kind !== 'on-foot' || sim.mode !== 'freeroam') pickup.cancel();
    people.length = 0;
    for (const h of sim.humans.values()) people.push(h.player);
    for (const bot of sim.bots) people.push(bot.player);
    for (const person of pedestrians) people.push(person);
    const result = pickup.step(sim.dt, people, sim.street.fleet);
    waiting = result === 'waiting';
    if (result === 'arrived') delivered = car;
    if (result === 'arrived' || result === 'cancelled') {
      statusText = result === 'arrived' ? TOUCH ? 'Your coupe is here. Tap Use by the car.' : 'Your coupe is here. Press F by the car.' : 'Delivery stopped.';
      hud.toast(statusText, 'good');
      cooldown = 0;
    }
    if (state.open && cooldown <= 0) {
      paint();
      cooldown = PHONE.refresh;
    }
  };

  const openMenu = (): void => {
    if (state.open || !available()) return;
    state.open = true;
    state.screen = 'home';
    statusText = '';
    hooks.onClickSound?.();
    syncPanelVisibility();
    paint();
  };

  return {
    openMenu,
    step,
    showPickup,
    get open() {
      return state.open;
    },
  };
}
