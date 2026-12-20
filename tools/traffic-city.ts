import { stepAckermannBody, stepCitizenVehicleDrive } from '../sim/world/citizen-drive.ts';
import { evaluateCitizenDriverPolicy } from '../sim/world/citizen-driver-policy.ts';
import { computeParkingManeuverCommand } from '../sim/world/citizen-maneuver.ts';
import { observeCitizenVehicle } from '../sim/world/citizen-sensors.ts';
import { stepBypassOffset } from '../sim/world/citizen-traffic.ts';
import { buildCitizenWorld, CITIZENS, sampleRoutePose } from '../sim/world/citizens.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { obbOverlap, VEHICLES } from '../sim/world/vehicle-contact.ts';
import { buildWorld } from '../sim/world/world.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);
const dt = 0.05;
function body(x: number, z: number, yaw: number) {
  return { x, z, yaw, vx: 0, vz: 0, speed: 0, yawRate: 0, steer: 0, longAccel: 0, latAccel: 0,
    shoveTimer: 0, braking: false, transitionProgress: 0 };
}
let parked = 0, jumps = 0, tested = 0, worst = 0;
for (const profile of registry.citizens) {
  const stall = profile.workPark;
  if (stall.id < 0 || stall.kind !== 'curb') continue;
  const car = body(stall.roadX, stall.roadZ, stall.roadYaw);
  tested++;
  for (let i = 0; i < 600; i++) {
    const plan = computeParkingManeuverCommand(profile, 'parking-at-work', car, CITIZENS.drivewaySpeedMs, dt);
    stepAckermannBody(car, plan.cmd, 4.2, 8.5, CITIZENS.drivewaySpeedMs, dt, world);
    car.transitionProgress = plan.progress;
    if (plan.done) {
      parked++;
      const distance = Math.hypot(car.x - stall.x, car.z - stall.z);
      worst = Math.max(worst, distance);
      if (distance > 0.3) jumps++;
      break;
    }
  }
  if (tested >= 50) break;
}
console.log({ tested, parked, jumps, worstHandoffMetres: worst });
let runs = 0, passed = 0, hit = 0;
for (const route of registry.routes) {
  if (route.totalMetres < 120) continue;
  const start = route.totalMetres * 0.45;
  const p = sampleRoutePose(route, start, 1);
  const lead = sampleRoutePose(route, start + 18, 1);
  if (Math.abs(lead.yaw - p.yaw) > 0.08) continue;
  const a = { ...body(p.x, p.z, p.yaw), id: 1, inVehicle: true, wrecked: false, routeS: start, routeDirection: 1 as const, bypassOffset: 0, blockedSeconds: 0, energy: 80, stress: 30, aggression: 40 };
  const users = [{ ...lead, radius: 1.15, speed: 0, halfWidth: VEHICLES.coupe.halfWidth, halfLength: VEHICLES.coupe.halfLength }];
  const active = new Map([[1, a]]);
  for (let i = 0; i < 360; i++) {
    const obs = observeCitizenVehicle(a, route, users, active, undefined, undefined, [], i * dt);
    const decision = evaluateCitizenDriverPolicy(a, route, obs, 10, 10, 9, 8.5, undefined, { users, world });
    a.bypassOffset = stepBypassOffset(a.bypassOffset, decision.wantBypass, dt);
    stepCitizenVehicleDrive(a, route, 10, 4.2, 8.5, dt, world, decision.emergencyStop, decision.cmd);
    a.blockedSeconds = decision.blocked && a.speed < 2.5 ? a.blockedSeconds + dt : Math.max(0, a.blockedSeconds - dt * 1.5);
    if (obbOverlap(a.x, a.z, a.yaw, VEHICLES.sedan.halfWidth, VEHICLES.sedan.halfLength,
        lead.x, lead.z, lead.yaw, VEHICLES.coupe.halfWidth, VEHICLES.coupe.halfLength)) {
      hit++;
      break;
    }
    if (a.routeS > start + 24) {
      const lane = sampleRoutePose(route, a.routeS, 1);
      if (Math.hypot(a.x - lane.x, a.z - lane.z) < 0.65) {
        passed++;
        break;
      }
    }
  }
  if (runs + 1 > passed + hit && a.routeS < start + 24) console.log('Held on route', route.id, a.x, a.z);
  if (++runs >= 50) break;
}
console.log({ runs, passed, hit });
if (parked !== tested || tested !== 50 || worst > 0.1 || runs !== 50 || hit || passed < 48) process.exitCode = 1;
