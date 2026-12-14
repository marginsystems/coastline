import { seenFrom } from '../render/relief.ts';
import * as THREE from 'three';
import { compassBearing } from '../sim-events.ts';
import { createPickup } from '../../sim/pickup.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import type { CoastlineSim } from '../../sim/game.ts';
import type { RainlineHud } from './rainline-hud.ts';
import type { LobbyBoard } from './lobby-board.ts';

const PHONE = { visibilityRadius: 3.6, refresh: 0.15, reach: 30, markerHeight: 1.83 } as const;

export function createPhone(parent: HTMLElement, sim: CoastlineSim, camera: THREE.Camera, hud: RainlineHud, board: LobbyBoard) {
  const pickup = createPickup(sim.world, sim.vehicles);
  const panel = document.createElement('aside');
  panel.className = 'coast-phone';
  panel.setAttribute('aria-label', 'Coastline car service');
  panel.innerHTML = `<div class="phone-screen">
    <header><span>COAST</span><i></i><span>5G ▰</span></header>
    <svg viewBox="0 0 212 112" aria-hidden="true" fill="none">
      <circle cx="154" cy="50" r="44" fill="#ffb773"/>
      <path d="M0 82L38 52L66 74L103 49L134 61L160 43L212 67V112H0Z" fill="#407e89"/>
      <path d="M0 88Q40 61 105 82T212 75V112H0Z" fill="#0a434f"/>
      <path d="M0 100Q32 78 121 93T212 91V112H0Z" fill="#082531"/>
      <path d="M38 90C45 65 44 38 31 25M31 25Q12 22 5 40Q16 30 31 25Q25 29 23 48Q32 36 31 25Q46 34 62 32Q50 19 31 25Q44 10 63 16Q46 5 31 25Q19 9 9 16" stroke="#082531" stroke-width="4" stroke-linecap="round"/>
      <g transform="translate(98 69)"><path d="M0 22L3 11L19 8L29 -1H54L70 10L91 15L94 24H1Z" fill="#dcf9f6"/><path d="M24 9L32 2H42V9ZM46 2H53L65 9H46Z" fill="#143044"/><circle cx="19" cy="23" r="8" fill="#07151f"/><circle cx="76" cy="23" r="8" fill="#07151f"/><path d="M16 23H22M73 23H79" stroke="#b3cfd4" stroke-width="6" stroke-linecap="round"/></g>
    </svg>
    <div class="phone-service">MALIBU  /  VALET</div>
    <h2>Car delivery</h2><p role="status"></p>
    <button type="button"></button><small>N &nbsp; Close phone</small>
  </div>`;
  const line = panel.querySelector('p'), action = panel.querySelector('button');
  if (!line || !action) throw new Error('Missing phone controls');
  panel.hidden = true;
  const marker = document.createElement('div');
  marker.className = 'pickup-marker';
  marker.hidden = true;
  parent.append(panel, marker);
  let delivered: Vehicle | null = null;
  const at = new THREE.Vector3();
  const view = new THREE.Frustum(), matrix = new THREE.Matrix4(), bounds = new THREE.Sphere(undefined, PHONE.visibilityRadius);
  const visible = (x: number, y: number, z: number) => {
    bounds.center.set(x, y, z);
    return view.intersectsSphere(bounds);
  };
  const showPickup = () => {
    const car = pickup.active?.car ?? delivered;
    if (!car || !available()) { marker.hidden = true; return; }
    const p = sim.primaryHuman().player;
    const metres = Math.round(Math.hypot(car.car.x - p.x, car.car.z - p.z));
    seenFrom(at.set(car.car.x, car.air.y + PHONE.markerHeight, car.car.z)).project(camera);
    const behind = at.z > 1 || at.z < -1;
    const offscreen = behind || Math.abs(at.x) > 0.85 || Math.abs(at.y) > 0.78;
    const right = (behind ? -at.x : at.x) >= 0;
    const prefix = offscreen && !right ? '◀  ' : '';
    const suffix = offscreen && right ? '  ▶' : '';
    const label = prefix + 'Valet  ·  ' + metres + ' m' + suffix;
    if (marker.textContent !== label) marker.textContent = label;
    marker.style.left = offscreen ? right ? '92%' : '8%' : (50 + at.x * 50) + '%';
    marker.style.top = offscreen ? '48%' : (50 - at.y * 50) + '%';
    marker.hidden = false;
  };
  const available = () => {
    const p = sim.primaryHuman().player;
    return sim.mode === 'freeroam' && p.mode.kind === 'on-foot' && p.alive && !p.ragdoll && !p.recovery && !p.swimming && !p.mantle && !hud.menu.isOpen && !board.open;
  };
  let waiting = false, cooldown = 0, message = '';
  function paint() {
    if (!line || !action) return;
    const order = pickup.active;
    const p = sim.primaryHuman().player;
    const v = order?.car ?? delivered;
    const dist = v ? Math.round(Math.hypot(v.car.x - p.x, v.car.z - p.z)) : 0;
    line.textContent = order ? (waiting ? 'Waiting for traffic' : order.braking ? 'Stopping' : 'On the way') + ' · ' + dist + ' m · ' + order.road
      : delivered ? 'Silver coupe · ' + dist + ' m ' + compassBearing(delivered.car.x - p.x, delivered.car.z - p.z) + '. Press F beside the marked car.' : message || 'Call a coupe to the nearest clear stretch of road.';
    action.textContent = order ? 'Cancel delivery   ↵' : delivered ? 'Close phone   ↵' : 'Call a car   ↵';
    action.disabled = !!order?.braking;
  }
  const select = () => {
    if (!available() || panel.hidden) return;
    if (delivered) { panel.hidden = true; return; }
    if (pickup.active) pickup.cancel();
    else {
      view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      message = pickup.request(sim.primaryHuman().player, visible, sim.street.fleet)
        ? '' : 'No clear pickup. Check for your coupe nearby or move closer to a clear street.';
    }
    paint();
  };
  action.addEventListener('click', select);
  window.addEventListener('keydown', e => {
    if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.code === 'KeyN' && available()) {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) paint();
    } else if (!panel.hidden && e.code === 'Enter') select();
    else if (!panel.hidden && e.code === 'Escape') panel.hidden = true;
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  const people: { x: number; z: number }[] = [];
  const step = (pedestrians: readonly { x: number; z: number }[]) => {
    if (!panel.hidden && !available()) panel.hidden = true;
    const player = sim.primaryHuman().player;
    if (delivered && (delivered.driverId !== null || delivered.hp <= 0 || !sim.vehicles.includes(delivered)
      || Math.hypot(delivered.car.x - player.x, delivered.car.z - player.z) >= PHONE.reach)) {
      delivered = null;
      message = '';
      if (!panel.hidden) paint();
    }
    if (!pickup.active && !delivered) return;
    cooldown -= sim.dt;
    if (!pickup.active) {
      if (!panel.hidden && cooldown <= 0) { paint(); cooldown = PHONE.refresh; }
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
      message = result === 'arrived' ? 'Your coupe is here. Press F by the car.' : 'Delivery stopped.';
      hud.toast(message, 'good');
      cooldown = 0;
    }
    if (!panel.hidden && cooldown <= 0) { paint(); cooldown = PHONE.refresh; }
  };
  return { step, showPickup, get open() { return !panel.hidden; } };
}
