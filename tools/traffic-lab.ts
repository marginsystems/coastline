import { evaluateCitizenDriverPolicy } from '../sim/world/citizen-driver-policy.ts';
import { stepCitizenVehicleDrive } from '../sim/world/citizen-drive.ts';
import { observeCitizenVehicle } from '../sim/world/citizen-sensors.ts';
import { stepBypassOffset } from '../sim/world/citizen-traffic.ts';
import { obbOverlap, VEHICLES } from '../sim/world/vehicle-contact.ts';
import { CITIZEN_SIM } from '../sim/world/citizen-sim.ts';

const pair = (a: number, b = a) => new Float32Array([a, b]);
const route = { id: 0, xs: pair(0), zs: pair(0, 200), nx: pair(0), nz: pair(0), cumDist: pair(0, 200), totalMetres: 200 };
const sedan = VEHICLES.sedan;
const coupe = VEHICLES.coupe;
const start = performance.now();
for (const mode of ['open', 'blocked', 'oncoming', 'moving', 'stalled', 'queue', 'ambulance', 'jam']) {
  let passes = 0, contacts = 0, stopped = 0, runs = 0, ticks = 0, early = 0;
  for (const dt of [0.025, 0.05]) for (const speed of [0, 4, 8]) for (const offset of [-0.4, 0, 0.4]) for (const distance of [12, 18, 24]) {
    const a = { id: 1, inVehicle: true, wrecked: false, x: 0, z: 20, yaw: 0, speed, vx: 0, vz: speed, steer: 0, yawRate: 0, longAccel: 0, latAccel: 0, shoveTimer: 0, braking: false, routeS: 20, routeDirection: 1 as const, bypassOffset: 0, blockedSeconds: 0, energy: 80, stress: 30, aggression: 40 };
    const lead = { priority: mode === 'ambulance', id: mode === 'stalled' || mode === 'queue' || mode === 'jam' ? 2 : undefined, x: offset, z: 20 + distance, yaw: 0, radius: 1.15, halfLength: mode === 'ambulance' ? VEHICLES.ambulance.halfLength : coupe.halfLength, halfWidth: mode === 'ambulance' ? VEHICLES.ambulance.halfWidth : coupe.halfWidth, speed: mode === 'moving' ? 4 : 0 };
    const cars = [lead];
    if (mode === 'queue' || mode === 'jam') cars.push({ ...lead, id: 3, z: lead.z + 6 });
    if (mode === 'blocked' || mode === 'oncoming') for (const x of [-3.4, 3.4]) cars.push({ ...lead, x, z: mode === 'blocked' ? lead.z : 84, yaw: Math.PI, speed: mode === 'blocked' ? 0 : 12 });
    let hit = false, unsafe = false;
    const active = new Map([[1, a]]);
    for (let frame = 0; frame < (mode === 'jam' ? 45 : mode === 'stalled' || mode === 'ambulance' ? 30 : 18) / dt; frame++) {
      ticks++;
      const obs = observeCitizenVehicle(a, route, cars, active, undefined, undefined, [], frame * dt);
      const d = evaluateCitizenDriverPolicy(a, route, obs, 10, 10, 9, CITIZEN_SIM.vehicleBrake, undefined, { users: cars });
      a.bypassOffset = stepBypassOffset(a.bypassOffset, d.wantBypass, dt);
      stepCitizenVehicleDrive(a, route, 10, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, dt, undefined, d.emergencyStop, d.cmd);
      a.blockedSeconds = d.blocked && a.speed < 2.5 ? a.blockedSeconds + dt : Math.max(0, a.blockedSeconds - dt * 1.5);
      if (Math.abs(a.speed) < 0.2) stopped += dt;
      for (const car of cars) {
        car.z += Math.cos(car.yaw) * car.speed * dt;
        if (obbOverlap(a.x, a.z, a.yaw, sedan.halfWidth, sedan.halfLength, car.x, car.z, car.yaw, car.halfWidth, car.halfLength)) hit = true;
      }
      if ((mode === 'queue' || (mode === 'jam' && frame * dt < 18)) && Math.abs(a.x) > 1) unsafe = true;
      if (mode === 'oncoming' && (cars[1]?.z ?? 0) > a.z && Math.abs(a.x) > 1) unsafe = true;
      if (a.z > lead.z + (mode === 'jam' ? 12 : 6) && Math.abs(a.x) < 0.65) {
        if (!hit) passes++;
        break;
      }
    }
    if (hit) contacts++;
    if (unsafe) early++;
    runs++;
  }
  if (contacts || early || passes !== (mode === 'open' || mode === 'oncoming' || mode === 'stalled' || mode === 'ambulance' || mode === 'jam' ? runs : 0)) process.exitCode = 1;
  console.log(JSON.stringify({ mode, runs, passes, contacts, early, meanStoppedSeconds: +(stopped / runs).toFixed(2), ticks }));
}
console.log('Elapsed ms', Math.round(performance.now() - start));
