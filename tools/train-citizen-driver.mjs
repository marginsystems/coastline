import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { DT } from '../sim/clock.ts';
import { M } from '../sim/dmath.ts';
import { clamp, lerp, wrapAngle } from '../sim/math.ts';
import { createRng } from '../sim/rng.ts';
import {
  CITIZEN_DRIVE,
  computeRouteCornerSpeed,
  computeRouteDriveCommand,
  resolveCitizenToCitizenContacts,
  stepCitizenVehicleDrive,
} from '../sim/world/citizen-drive.ts';
import {
  DRIVER_MLP,
  evaluateCitizenDriverPolicy,
  fastSigmoid,
  fastTanh,
  forwardDriverMlp,
} from '../sim/world/citizen-driver-policy.ts';
import { moodBehaviorOf } from '../sim/world/citizen-mood.ts';
import {
  buildPedestrianSpatialGrid,
  CITIZEN_SENSOR,
  evaluateCurvedTraffic,
  observeCitizenVehicle,
} from '../sim/world/citizen-sensors.ts';
import { CITIZEN_SIM } from '../sim/world/citizen-sim.ts';
import {
  buildVehicleSpatialGrid,
  stepBypassOffset,
} from '../sim/world/citizen-traffic.ts';
import {
  buildCitizenWorld,
  CITIZENS,
  sampleRoutePose,
} from '../sim/world/citizens.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { townCrossings } from '../sim/world/town.ts';
import { obbOverlap, VEHICLES } from '../sim/world/vehicle-contact.ts';
import { buildWorld } from '../sim/world/world.ts';

const IN = DRIVER_MLP.inSize;
const H1 = DRIVER_MLP.h1;
const H2 = DRIVER_MLP.h2;
const OUT = DRIVER_MLP.outSize;
const W1_END = IN * H1;
const B1_END = W1_END + H1;
const W2_END = B1_END + H1 * H2;
const B2_END = W2_END + H2;
const W3_END = B2_END + H2 * OUT;
const TOTAL = DRIVER_MLP.totalWeights;

const MOOD_PROFILES = [
  { name: 'calm', energy: 92, stress: 10, aggression: 12 },
  { name: 'tired', energy: 38, stress: 22, aggression: 18 },
  { name: 'stressed', energy: 66, stress: 72, aggression: 34 },
  { name: 'aggressive', energy: 74, stress: 64, aggression: 84 },
];

function gaussian(rng) {
  let u = 0;
  let v = 0;
  while (u <= 1e-7) u = rng.next();
  while (v <= 1e-7) v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function initXavierWeights(rng) {
  const w = new Float32Array(TOTAL);
  const s1 = Math.sqrt(2 / (IN + H1));
  for (let i = 0; i < W1_END; i++) w[i] = gaussian(rng) * s1;
  const s2 = Math.sqrt(2 / (H1 + H2));
  for (let i = B1_END; i < W2_END; i++) w[i] = gaussian(rng) * s2;
  const s3 = Math.sqrt(2 / (H2 + OUT));
  for (let i = B2_END; i < W3_END; i++) w[i] = gaussian(rng) * s3;
  return w;
}

function makeCarOnRoute(id, route, s, direction, speed, mood, bypassOffset = 0, latJitter = 0, yawJitter = 0) {
  const pose = sampleRoutePose(route, s, direction);
  const rx = -M.cos(pose.yaw);
  const rz = M.sin(pose.yaw);
  const totalLat = bypassOffset + latJitter;
  const yaw = wrapAngle(pose.yaw + yawJitter);
  return {
    id,
    x: pose.x + rx * totalLat,
    z: pose.z + rz * totalLat,
    yaw,
    vx: M.sin(yaw) * speed,
    vz: M.cos(yaw) * speed,
    speed,
    yawRate: 0,
    steer: 0,
    longAccel: 0,
    latAccel: 0,
    shoveTimer: 0,
    braking: false,
    routeS: s,
    routeDirection: direction,
    bypassOffset,
    inVehicle: true,
    wrecked: false,
    blockedSeconds: 0,
    energy: mood.energy,
    stress: mood.stress,
    aggression: mood.aggression,
    route,
  };
}

function updateRelativeLaneCar(car, route, s, refDir, egoLatOffset, oncoming) {
  const pose = sampleRoutePose(route, s, refDir);
  const rx = -M.cos(pose.yaw);
  const rz = M.sin(pose.yaw);
  const yaw = oncoming ? wrapAngle(pose.yaw + M.PI) : pose.yaw;
  car.routeS = s;
  car.x = pose.x + rx * egoLatOffset;
  car.z = pose.z + rz * egoLatOffset;
  car.yaw = yaw;
  car.vx = M.sin(yaw) * car.speed;
  car.vz = M.cos(yaw) * car.speed;
}

function makeRelativeLaneCar(id, route, s, refDir, egoLatOffset, oncoming, speed, mood) {
  const car = makeCarOnRoute(id, route, s, oncoming ? -refDir : refDir, speed, mood, 0);
  car.egoLatOffset = egoLatOffset;
  car.oncoming = oncoming;
  updateRelativeLaneCar(car, route, s, refDir, egoLatOffset, oncoming);
  return car;
}

function computeExpertTarget(agent, route, obs, desiredSpeed, cornerLimit, followGap) {
  const maxSpeed = Math.max(CITIZENS.cruiseSpeedMs * 1.4, desiredSpeed, 1);
  const aggro = clamp((agent.aggression - 15) / 70, 0, 1);
  const fatigue = clamp((80 - agent.energy) / 60, 0, 1);
  const tension = clamp((agent.stress - 15) / 70, 0, 1);
  const comfyDecel = lerp(3.4, 5.0, aggro) * (1 - fatigue * 0.12);
  const standstillGap = lerp(5.4, 4.4, aggro) + fatigue * 0.4;
  const speedCap = Math.min(desiredSpeed, cornerLimit);

  const kNear = obs.features[3] / CITIZEN_SENSOR.curvatureScale;
  const kMid = obs.features[4] / CITIZEN_SENSOR.curvatureScale;
  const kFar = obs.features[5] / CITIZEN_SENSOR.curvatureScale;
  const latErr = obs.features[1] * CITIZEN_SENSOR.lateralNorm;
  const headingErr = obs.features[2] * (M.PI * 0.5);

  const previewK = Math.max(Math.abs(kNear), Math.abs(kMid) * 1.12, Math.abs(kFar) * 0.95);
  let targetSpeed = speedCap;
  if (previewK > 0.012) {
    const moodLatAccel = lerp(4.2, 5.4, aggro) * (1 - fatigue * 0.12);
    const smoothCornerV = Math.max(CITIZEN_DRIVE.minCornerSpeed, Math.sqrt(moodLatAccel / previewK));
    targetSpeed = Math.min(targetSpeed, smoothCornerV);
  }

  let targetShiftNorm = 0;
  let initiatingBypass = false;
  if (obs.centerGap < followGap + DRIVER_MLP.leadLookaheadExtra) {
    const earlyGap = Math.max(16.0, followGap + lerp(7.0, 12.5, Math.max(aggro, tension * 0.65)));
    const canEarlyBypass =
      !obs.redLightStop
      && obs.leadStopped
      && obs.centerGap < earlyGap
      && (obs.leftLaneClear || obs.rightLaneClear);

    if (canEarlyBypass) {
      if (obs.leftLaneClear) targetShiftNorm = -1;
      else if (obs.rightLaneClear) targetShiftNorm = 1;
      initiatingBypass = targetShiftNorm !== 0;
      targetSpeed = Math.min(targetSpeed, desiredSpeed * DRIVER_MLP.bypassWreckSpeedScale);
    }

    if (!initiatingBypass) {
      const effGap = Math.max(0, obs.centerGap - standstillGap);
      const stopV = effGap <= 0.15 ? 0 : Math.sqrt(2 * comfyDecel * effGap);
      if (obs.leadAligned > 0.45 && obs.leadSpeed > 0.4) {
        const desiredGap = Math.max(3.2, followGap * lerp(0.82, 0.56, aggro));
        const paceV = clamp(obs.leadSpeed + (obs.centerGap - desiredGap) * lerp(0.45, 0.7, aggro), 0, speedCap);
        targetSpeed = Math.min(targetSpeed, Math.min(paceV, Math.max(stopV, obs.leadSpeed * 0.88)));
      } else {
        targetSpeed = Math.min(targetSpeed, stopV);
      }
    }
  }

  if (obs.pedHazardGap < CITIZEN_SENSOR.pedLookaheadMetres) {
    const pedGap = Math.max(0, obs.pedHazardGap - 1.2);
    const pedV = pedGap <= 0.2 ? 0 : Math.sqrt(2 * comfyDecel * pedGap);
    targetSpeed = Math.min(targetSpeed, pedV);
  }

  if (obs.redLightStop || obs.emergencyStop) {
    targetSpeed = 0;
    if (obs.redLightStop) targetShiftNorm = 0;
  }

  const baseCmd = computeRouteDriveCommand(agent, route, targetSpeed, maxSpeed);
  const targetThrottle = clamp(targetSpeed / maxSpeed, 0, 1);

  let targetBrake = 0;
  if (obs.redLightStop || obs.emergencyStop || targetSpeed <= 0.15) {
    targetBrake = 1;
  } else {
    const overspeed = agent.speed - targetSpeed;
    if (overspeed > 1.6) {
      targetBrake = clamp((overspeed - 1.4) / 3.8, 0.48, 1);
    }
  }

  const ffCurv = M.atan(clamp((kNear * 0.6 + kMid * 0.4) * CITIZEN_DRIVE.wheelbase, -0.42, 0.42));
  const stanleyCorr = clamp(M.atan((latErr * 0.55) / Math.max(3.5, agent.speed + 2.0)) - headingErr * 0.3, -0.25, 0.25);
  const blendedDesiredSteer = clamp(baseCmd.steer * 0.78 + (ffCurv + stanleyCorr) * 0.22, -CITIZEN_DRIVE.maxSteer, CITIZEN_DRIVE.maxSteer);
  const rawResidual = clamp(blendedDesiredSteer - baseCmd.steer, -DRIVER_MLP.steerResidualScale, DRIVER_MLP.steerResidualScale);
  const speedScale = clamp(agent.speed / 2.5, 0.08, 1);
  const quiet = Math.abs(latErr) < 0.08 && Math.abs(headingErr) < 0.025 && Math.abs(kNear) < 0.01 && Math.abs(kMid) < 0.01;
  const targetSteerNorm = quiet ? 0 : clamp((rawResidual * speedScale) / DRIVER_MLP.steerResidualScale, -1, 1);

  return [targetThrottle, targetBrake, targetSteerNorm, targetShiftNorm];
}

function selectMalibuRoutes(registry) {
  const candidates = registry.routes
    .filter((r) => r.totalMetres >= 165)
    .map((r) => {
      let maxCurv = 0;
      for (let s = 10; s < r.totalMetres - 25; s += 12) {
        const p0 = sampleRoutePose(r, s, 1);
        const p1 = sampleRoutePose(r, s + 10, 1);
        const k = Math.abs(wrapAngle(p1.yaw - p0.yaw)) / 10;
        if (k > maxCurv) maxCurv = k;
      }
      return { route: r, maxCurv };
    })
    .sort((a, b) => b.maxCurv - a.maxCurv);

  const curvy = candidates.slice(0, 16).map((c) => c.route);
  const medium = candidates.slice(Math.floor(candidates.length * 0.35), Math.floor(candidates.length * 0.35) + 12).map((c) => c.route);
  const straight = candidates.slice(Math.max(0, candidates.length - 12)).map((c) => c.route);
  const seen = new Set();
  const picked = [];
  for (const r of [...curvy, ...medium, ...straight]) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      picked.push(r);
    }
  }
  return picked;
}

function collectBehaviorCloningDataset(routes, crossings, rng) {
  const samples = [];
  const addSample = (obs, target) => {
    const x = new Float32Array(IN);
    x.set(obs.features);
    samples.push({ x, y: new Float32Array(target) });
  };

  for (let i = 0; i < 5200; i++) {
    const route = routes[Math.floor(rng.next() * routes.length)];
    const dir = rng.next() < 0.5 ? 1 : -1;
    const s = lerp(12, route.totalMetres - 12, rng.next());
    const mood = MOOD_PROFILES[Math.floor(rng.next() * MOOD_PROFILES.length)];
    const behavior = moodBehaviorOf(mood);
    const desiredSpeed = CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const cornerLimit = computeRouteCornerSpeed(route, s, dir, desiredSpeed);
    const speed = lerp(0, desiredSpeed * 1.12, rng.next());
    const latJitter = rng.next() < 0.4 ? gaussian(rng) * 0.85 : 0;
    const yawJitter = rng.next() < 0.4 ? gaussian(rng) * 0.2 : 0;
    const agent = makeCarOnRoute(1, route, s, dir, speed, mood, 0, latJitter, yawJitter);
    const active = new Map([[1, agent]]);
    const obs = observeCitizenVehicle(agent, route, [], active, undefined, undefined, crossings, rng.next() * 90);
    const target = computeExpertTarget(agent, route, obs, desiredSpeed, cornerLimit, behavior.followGapMetres);
    addSample(obs, target);
  }

  for (let i = 0; i < 3800; i++) {
    const route = routes[Math.floor(rng.next() * routes.length)];
    const dir = rng.next() < 0.5 ? 1 : -1;
    const s = lerp(25, route.totalMetres - 45, rng.next());
    const mood = MOOD_PROFILES[Math.floor(rng.next() * MOOD_PROFILES.length)];
    const behavior = moodBehaviorOf(mood);
    const desiredSpeed = CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const cornerLimit = computeRouteCornerSpeed(route, s, dir, desiredSpeed);
    const speed = lerp(1.5, desiredSpeed * 1.08, rng.next());
    const agent = makeCarOnRoute(1, route, s, dir, speed, mood);

    const leadGap = lerp(5.5, 26, rng.next());
    const leadS = clamp(s + leadGap * dir, 4, route.totalMetres - 4);
    const leadSpeed = lerp(1.5, 13.5, rng.next());
    const lead = makeCarOnRoute(2, route, leadS, dir, leadSpeed, MOOD_PROFILES[0]);
    const active = new Map([[1, agent], [2, lead]]);
    const obs = observeCitizenVehicle(agent, route, [], active, buildVehicleSpatialGrid(active), undefined, crossings, rng.next() * 90);
    const target = computeExpertTarget(agent, route, obs, desiredSpeed, cornerLimit, behavior.followGapMetres);
    addSample(obs, target);
  }

  for (let i = 0; i < 4600; i++) {
    const route = routes[Math.floor(rng.next() * routes.length)];
    const dir = rng.next() < 0.5 ? 1 : -1;
    const s = lerp(25, route.totalMetres - 45, rng.next());
    const mood = MOOD_PROFILES[Math.floor(rng.next() * MOOD_PROFILES.length)];
    const behavior = moodBehaviorOf(mood);
    const desiredSpeed = CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const cornerLimit = computeRouteCornerSpeed(route, s, dir, desiredSpeed);
    const mode = i % 4;
    const speed = lerp(0, desiredSpeed, rng.next());
    const agent = makeCarOnRoute(1, route, s, dir, speed, mood, 0);
    agent.blockedSeconds = lerp(0, 9.5, rng.next());

    const active = new Map([[1, agent]]);
    const wreckGap = lerp(5.5, 24, rng.next());
    const wreck = makeCarOnRoute(2, route, clamp(s + wreckGap * dir, 4, route.totalMetres - 4), dir, 0, MOOD_PROFILES[0], 0);
    wreck.wrecked = true;
    active.set(2, wreck);
    if (mode === 1 || mode === 3) {
      const adjLeft = makeRelativeLaneCar(3, route, clamp(s + lerp(-5, 14, rng.next()) * dir, 4, route.totalMetres - 4), dir, -3.1, true, lerp(6, 12, rng.next()), MOOD_PROFILES[0]);
      active.set(3, adjLeft);
    }
    if (mode === 2 || mode === 3) {
      const adjRight = makeRelativeLaneCar(4, route, clamp(s + lerp(-5, 14, rng.next()) * dir, 4, route.totalMetres - 4), dir, 3.1, false, lerp(5, 11, rng.next()), MOOD_PROFILES[0]);
      active.set(4, adjRight);
    }

    const obs = observeCitizenVehicle(agent, route, [], active, buildVehicleSpatialGrid(active), undefined, [], 0);
    const target = computeExpertTarget(agent, route, obs, desiredSpeed, cornerLimit, behavior.followGapMetres);
    addSample(obs, target);
  }

  for (let i = 0; i < 2400; i++) {
    const route = routes[Math.floor(rng.next() * routes.length)];
    const dir = rng.next() < 0.5 ? 1 : -1;
    const s = lerp(25, route.totalMetres - 45, rng.next());
    const mood = MOOD_PROFILES[Math.floor(rng.next() * MOOD_PROFILES.length)];
    const behavior = moodBehaviorOf(mood);
    const desiredSpeed = CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const cornerLimit = computeRouteCornerSpeed(route, s, dir, desiredSpeed);
    const speed = lerp(0.5, desiredSpeed, rng.next());
    const agent = makeCarOnRoute(1, route, s, dir, speed, mood);
    const pose = sampleRoutePose(route, clamp(s + lerp(3.0, 14.5, rng.next()) * dir, 4, route.totalMetres - 4), dir);
    const rx = -M.cos(pose.yaw);
    const rz = M.sin(pose.yaw);
    const pedSide = lerp(-2.2, 2.2, rng.next());
    const ped = {
      id: 99,
      x: pose.x + rx * pedSide,
      z: pose.z + rz * pedSide,
      vx: -rx * Math.sign(pedSide || 1) * 1.4,
      vz: -rz * Math.sign(pedSide || 1) * 1.4,
      inVehicle: false,
      indoor: false,
      walking: true,
    };
    const active = new Map([[1, agent]]);
    const peds = new Map([[99, ped]]);
    const obs = observeCitizenVehicle(agent, route, [], active, undefined, buildPedestrianSpatialGrid(peds), [], 0);
    const target = computeExpertTarget(agent, route, obs, desiredSpeed, cornerLimit, behavior.followGapMetres);
    addSample(obs, target);
  }

  for (let i = 0; i < 1400; i++) {
    const route = routes[Math.floor(rng.next() * routes.length)];
    const dir = rng.next() < 0.5 ? 1 : -1;
    const s = lerp(25, route.totalMetres - 45, rng.next());
    const mood = MOOD_PROFILES[Math.floor(rng.next() * MOOD_PROFILES.length)];
    const behavior = moodBehaviorOf(mood);
    const desiredSpeed = CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const cornerLimit = computeRouteCornerSpeed(route, s, dir, desiredSpeed);
    const speed = lerp(0, desiredSpeed, rng.next());
    const agent = makeCarOnRoute(1, route, s, dir, speed, mood);
    const active = new Map([[1, agent]]);
    const baseObs = observeCitizenVehicle(agent, route, [], active, undefined, undefined, [], 0);
    const redFeat = new Float32Array(baseObs.features);
    redFeat[16] = 1;
    const obs = { ...baseObs, features: redFeat, redLightStop: true };
    const target = computeExpertTarget(agent, route, obs, desiredSpeed, cornerLimit, behavior.followGapMetres);
    addSample(obs, target);
  }

  for (let i = samples.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = samples[i];
    samples[i] = samples[j];
    samples[j] = tmp;
  }
  return samples;
}

function trainAdamEpochs(samples, initWeights, epochs, lrMax, lrMin, rng, tag) {
  const valCount = Math.floor(samples.length * 0.15);
  const valSet = samples.slice(0, valCount);
  const trainSet = samples.slice(valCount);

  const w = new Float32Array(initWeights);
  const m = new Float32Array(TOTAL);
  const v = new Float32Array(TOTAL);
  const grad = new Float32Array(TOTAL);

  const a1 = new Float32Array(H1);
  const a2 = new Float32Array(H2);
  const out = new Float32Array(OUT);
  const dOut = new Float32Array(OUT);
  const dH2 = new Float32Array(H2);
  const dH1 = new Float32Array(H1);

  const outWeights = [1.5, 1.5, 1.2, 1.3];
  const batchSize = 64;
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  const wd = 1.5e-5;
  let step = 0;

  const evalLoss = (dataset) => {
    let sum = 0;
    for (let n = 0; n < dataset.length; n++) {
      const { x, y } = dataset[n];
      const pred = forwardDriverMlp(x, w);
      const e0 = pred.throttle - y[0];
      const e1 = pred.brake - y[1];
      const e2 = pred.steerResidual / DRIVER_MLP.steerResidualScale - y[2];
      const e3 = pred.laneShift / DRIVER_MLP.laneShiftScale - y[3];
      sum += (e0 * e0 + e1 * e1 + e2 * e2 + e3 * e3) * 0.25;
    }
    return sum / dataset.length;
  };

  let bestVal = evalLoss(valSet);
  let bestW = new Float32Array(w);
  const indices = new Int32Array(trainSet.length);
  for (let i = 0; i < trainSet.length; i++) indices[i] = i;

  for (let ep = 0; ep < epochs; ep++) {
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const t = indices[i];
      indices[i] = indices[j];
      indices[j] = t;
    }
    const cosT = 0.5 * (1 + Math.cos((Math.PI * ep) / epochs));
    const lr = lrMin + (lrMax - lrMin) * cosT;

    for (let bStart = 0; bStart < indices.length; bStart += batchSize) {
      const bEnd = Math.min(indices.length, bStart + batchSize);
      const bLen = bEnd - bStart;
      grad.fill(0);

      for (let bi = bStart; bi < bEnd; bi++) {
        const { x, y } = trainSet[indices[bi]];

        for (let i = 0; i < H1; i++) {
          let sum = w[W1_END + i];
          const row = i * IN;
          for (let j = 0; j < IN; j++) sum += w[row + j] * x[j];
          a1[i] = fastTanh(sum);
        }
        for (let i = 0; i < H2; i++) {
          let sum = w[W2_END + i];
          const row = B1_END + i * H1;
          for (let j = 0; j < H1; j++) sum += w[row + j] * a1[j];
          a2[i] = fastTanh(sum);
        }
        for (let i = 0; i < OUT; i++) {
          let sum = w[W3_END + i];
          const row = B2_END + i * H2;
          for (let j = 0; j < H2; j++) sum += w[row + j] * a2[j];
          out[i] = i < 2 ? fastSigmoid(sum) : fastTanh(sum);
        }

        for (let i = 0; i < OUT; i++) {
          const err = (out[i] - y[i]) * outWeights[i];
          const actDeriv = i < 2 ? out[i] * (1 - out[i]) : 1 - out[i] * out[i];
          dOut[i] = (2 * err * actDeriv) / OUT;
          grad[W3_END + i] += dOut[i];
          const row = B2_END + i * H2;
          for (let j = 0; j < H2; j++) grad[row + j] += dOut[i] * a2[j];
        }

        for (let j = 0; j < H2; j++) {
          let s = 0;
          for (let i = 0; i < OUT; i++) s += dOut[i] * w[B2_END + i * H2 + j];
          const dz = s * (1 - a2[j] * a2[j]);
          dH2[j] = dz;
          grad[W2_END + j] += dz;
          const row = B1_END + j * H1;
          for (let k = 0; k < H1; k++) grad[row + k] += dz * a1[k];
        }

        for (let k = 0; k < H1; k++) {
          let s = 0;
          for (let j = 0; j < H2; j++) s += dH2[j] * w[B1_END + j * H1 + k];
          const dz = s * (1 - a1[k] * a1[k]);
          dH1[k] = dz;
          grad[W1_END + k] += dz;
          const row = k * IN;
          for (let j = 0; j < IN; j++) grad[row + j] += dz * x[j];
        }
      }

      step++;
      const bc1 = 1 - Math.pow(beta1, step);
      const bc2 = 1 - Math.pow(beta2, step);
      const invB = 1 / bLen;
      for (let i = 0; i < TOTAL; i++) {
        const g = grad[i] * invB + wd * w[i];
        m[i] = beta1 * m[i] + (1 - beta1) * g;
        v[i] = beta2 * v[i] + (1 - beta2) * g * g;
        w[i] -= (lr * (m[i] / bc1)) / (Math.sqrt(v[i] / bc2) + eps);
      }
    }

    const valLoss = evalLoss(valSet);
    if (valLoss < bestVal) {
      bestVal = valLoss;
      bestW = new Float32Array(w);
    }
    if (ep === 0 || (ep + 1) % 10 === 0 || ep === epochs - 1) {
      const trLoss = evalLoss(trainSet);
      console.log(`  [${tag} epoch ${String(ep + 1).padStart(2)}/${epochs}] trainMSE=${trLoss.toFixed(5)} valMSE=${valLoss.toFixed(5)}`);
    }
  }
  return { weights: bestW, valMse: bestVal };
}

function buildScenarioSuite(routes) {
  const at = (idx) => routes[Math.min(Math.max(0, idx), routes.length - 1)];
  const n = routes.length;

  return {
    train: [
      { kind: 'curvy-free', route: at(0), steps: 600, moodIdx: 0 },
      { kind: 'curvy-free', route: at(1), steps: 600, moodIdx: 3 },
      { kind: 'convoy', route: at(10), steps: 660, cars: 5 },
      { kind: 'wreck-clear', route: at(n - 1), steps: 960, moodIdx: 3 },
      { kind: 'wreck-clear', route: at(14), steps: 960, moodIdx: 0 },
      { kind: 'wreck-occupied-then-clear', route: at(n - 2), steps: 1080, moodIdx: 2 },
      { kind: 'ped-crossing', route: at(10), steps: 600, moodIdx: 0 },
      { kind: 'mood-pair', route: at(n - 1), steps: 600 },
    ],
    select: [
      { kind: 'curvy-free', route: at(2), steps: 600, moodIdx: 0 },
      { kind: 'convoy', route: at(11), steps: 660, cars: 5 },
      { kind: 'wreck-clear', route: at(n - 3), steps: 960, moodIdx: 3 },
      { kind: 'wreck-occupied-then-clear', route: at(15), steps: 1080, moodIdx: 1 },
      { kind: 'ped-crossing', route: at(7), steps: 600, moodIdx: 2 },
      { kind: 'shove-recovery', route: at(4), steps: 540, moodIdx: 0 },
    ],
    test: [
      { kind: 'curvy-free', route: at(3), steps: 600, moodIdx: 0 },
      { kind: 'convoy', route: at(12), steps: 660, cars: 5 },
      { kind: 'wreck-clear', route: at(n - 4), steps: 960, moodIdx: 0 },
      { kind: 'wreck-clear', route: at(n - 5), steps: 960, moodIdx: 3 },
      { kind: 'wreck-occupied-then-clear', route: at(17), steps: 1080, moodIdx: 1 },
      { kind: 'ped-crossing', route: at(8), steps: 600, moodIdx: 2 },
      { kind: 'shove-recovery', route: at(5), steps: 540, moodIdx: 0 },
      { kind: 'mood-pair', route: at(n - 6), steps: 600 },
    ],
  };
}

function runScenario(scenario, world, mode, weights, daggerOut = null) {
  if (scenario.kind === 'mood-pair') {
    const agg = runScenario({ kind: 'curvy-free', route: scenario.route, steps: scenario.steps, moodIdx: 3 }, world, mode, weights, daggerOut);
    const tired = runScenario({ kind: 'curvy-free', route: scenario.route, steps: scenario.steps, moodIdx: 1 }, world, mode, weights, daggerOut);
    const spread = Math.max(0, (agg.meanProgress - tired.meanProgress) / 10);
    return {
      reward: (agg.reward + tired.reward) * 0.5 + spread * 10,
      meanProgress: (agg.meanProgress + tired.meanProgress) * 0.5,
      collisions: agg.collisions + tired.collisions,
      pedCollisions: agg.pedCollisions + tired.pedCollisions,
      meanSteerJerk: (agg.meanSteerJerk + tired.meanSteerJerk) * 0.5,
      meanAccelJerk: (agg.meanAccelJerk + tired.meanAccelJerk) * 0.5,
      meanLatErr: (agg.meanLatErr + tired.meanLatErr) * 0.5,
      bypassCompleted: 0,
      moodSpread: spread,
    };
  }

  const route = scenario.route;
  const active = new Map();
  const scripted = new Set();
  const startSMap = new Map();
  let wreckS = -1;
  const peds = new Map();

  if (scenario.kind === 'curvy-free') {
    const mood = MOOD_PROFILES[scenario.moodIdx];
    const car = makeCarOnRoute(1, route, 14, 1, 8, mood);
    active.set(1, car);
    startSMap.set(1, car.routeS);
  } else if (scenario.kind === 'shove-recovery') {
    const mood = MOOD_PROFILES[scenario.moodIdx];
    const car = makeCarOnRoute(1, route, 18, 1, 10, mood, 0, 1.45, 0.28);
    active.set(1, car);
    startSMap.set(1, car.routeS);
  } else if (scenario.kind === 'convoy') {
    const count = scenario.cars ?? 5;
    for (let i = 0; i < count; i++) {
      const mood = MOOD_PROFILES[(i + 1) % MOOD_PROFILES.length];
      const s = 14 + (count - 1 - i) * 14;
      const speed = i === 0 ? 7.5 : 11.2;
      const car = makeCarOnRoute(i + 1, route, s, 1, speed, mood);
      active.set(car.id, car);
      startSMap.set(car.id, car.routeS);
    }
  } else if (scenario.kind === 'wreck-clear' || scenario.kind === 'wreck-occupied-then-clear') {
    const mood = MOOD_PROFILES[scenario.moodIdx];
    const car = makeCarOnRoute(1, route, 16, 1, 11, mood);
    active.set(1, car);
    startSMap.set(1, car.routeS);
    wreckS = 52;
    const wreck = makeCarOnRoute(2, route, wreckS, 1, 0, MOOD_PROFILES[0]);
    wreck.wrecked = true;
    active.set(2, wreck);
    scripted.add(2);
    if (scenario.kind === 'wreck-occupied-then-clear') {
      const blockerL = makeRelativeLaneCar(3, route, 62, 1, -3.1, true, 8.5, MOOD_PROFILES[0]);
      const blockerR = makeRelativeLaneCar(4, route, 40, 1, 3.1, false, 7.5, MOOD_PROFILES[0]);
      active.set(3, blockerL);
      active.set(4, blockerR);
      scripted.add(3);
      scripted.add(4);
    }
  } else if (scenario.kind === 'ped-crossing') {
    const mood = MOOD_PROFILES[scenario.moodIdx];
    const car = makeCarOnRoute(1, route, 14, 1, 10, mood);
    active.set(1, car);
    startSMap.set(1, car.routeS);
    const crossPose = sampleRoutePose(route, 42, 1);
    const rx = -M.cos(crossPose.yaw);
    const rz = M.sin(crossPose.yaw);
    peds.set(99, {
      id: 99,
      x: crossPose.x + rx * 2.8,
      z: crossPose.z + rz * 2.8,
      vx: -rx * 1.35,
      vz: -rz * 1.35,
      inVehicle: false,
      indoor: false,
      walking: true,
    });
  }

  let collisions = 0;
  let pedCollisions = 0;
  let steerJerkSum = 0;
  let accelJerkSum = 0;
  let latErrSum = 0;
  let jerkSamples = 0;
  let deadlockSteps = 0;
  let bypassCompleted = 0;
  const prevSteer = new Map();
  const prevLongAccel = new Map();
  const spec = VEHICLES.sedan;

  for (let t = 0; t < scenario.steps; t++) {
    for (const ped of peds.values()) {
      ped.x += ped.vx * DT;
      ped.z += ped.vz * DT;
    }
    if (scenario.kind === 'wreck-occupied-then-clear') {
      const bL = active.get(3);
      const bR = active.get(4);
      if (bL) {
        const nextS = Math.max(0, bL.routeS - bL.speed * DT);
        updateRelativeLaneCar(bL, route, nextS, 1, bL.egoLatOffset, bL.oncoming);
        if (bL.routeS <= 2) active.delete(3);
      }
      if (bR) {
        const nextS = Math.min(route.totalMetres, bR.routeS + bR.speed * DT);
        updateRelativeLaneCar(bR, route, nextS, 1, bR.egoLatOffset, bR.oncoming);
        if (bR.routeS >= route.totalMetres - 2) active.delete(4);
      }
    }

    const vGrid = buildVehicleSpatialGrid(active);
    const pGrid = peds.size > 0 ? buildPedestrianSpatialGrid(peds) : undefined;

    for (const car of active.values()) {
      if (scripted.has(car.id)) continue;
      if (car.routeS >= route.totalMetres - 4) continue;
      const mood = { energy: car.energy, stress: car.stress, aggression: car.aggression };
      const behavior = moodBehaviorOf(mood);
      const desiredSpeed =
        scenario.kind === 'convoy' && car.id === 1
          ? 7.2 + Math.sin(t * 0.03) * 2.0
          : CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
      const cornerLimit = computeRouteCornerSpeed(route, car.routeS, car.routeDirection, desiredSpeed);
      const obs = observeCitizenVehicle(car, route, [], active, vGrid, pGrid, [], t * DT);

      if (daggerOut && t % 4 === 0) {
        const target = computeExpertTarget(car, route, obs, desiredSpeed, cornerLimit, behavior.followGapMetres);
        const fx = new Float32Array(IN);
        fx.set(obs.features);
        daggerOut.push({ x: fx, y: new Float32Array(target) });
      }

      if (mode === 'heuristic') {
        const dec = evaluateCurvedTraffic(car, obs, desiredSpeed, behavior.followGapMetres, CITIZEN_SIM.vehicleBrake);
        const targetSpeed = Math.min(desiredSpeed, cornerLimit, dec.speedLimit);
        car.bypassOffset = stepBypassOffset(car.bypassOffset, dec.wantBypass, DT);
        stepCitizenVehicleDrive(car, route, targetSpeed, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, DT, world, dec.emergencyStop);
        if (dec.blocked && car.speed < desiredSpeed * CITIZEN_SIM.blockedSpeedRatio) car.blockedSeconds += DT;
        else car.blockedSeconds = Math.max(0, car.blockedSeconds - DT * 1.5);
      } else {
        const dec = evaluateCitizenDriverPolicy(
          car,
          route,
          obs,
          desiredSpeed,
          cornerLimit,
          behavior.followGapMetres,
          CITIZEN_SIM.vehicleBrake,
          weights,
        );
        car.bypassOffset = stepBypassOffset(car.bypassOffset, dec.wantBypass, DT);
        stepCitizenVehicleDrive(
          car,
          route,
          desiredSpeed,
          CITIZEN_SIM.vehicleAccel,
          CITIZEN_SIM.vehicleBrake,
          DT,
          world,
          dec.emergencyStop,
          dec.cmd,
        );
        if (dec.blocked && car.speed < desiredSpeed * CITIZEN_SIM.blockedSpeedRatio) car.blockedSeconds += DT;
        else car.blockedSeconds = Math.max(0, car.blockedSeconds - DT * 1.5);
      }

      if (prevSteer.has(car.id)) {
        steerJerkSum += Math.abs(car.steer - prevSteer.get(car.id)) / DT;
        accelJerkSum += Math.abs(car.longAccel - prevLongAccel.get(car.id)) / DT;
        latErrSum += Math.abs(obs.features[1] * CITIZEN_SENSOR.lateralNorm);
        jerkSamples++;
      }
      prevSteer.set(car.id, car.steer);
      prevLongAccel.set(car.id, car.longAccel);
      if (car.speed < 0.4 && scenario.kind !== 'ped-crossing' && scenario.kind !== 'wreck-occupied-then-clear') {
        deadlockSteps++;
      }
    }

    const carsList = [...active.values()];
    for (let i = 0; i < carsList.length; i++) {
      for (let j = i + 1; j < carsList.length; j++) {
        const a = carsList[i];
        const b = carsList[j];
        if (scripted.has(a.id) && scripted.has(b.id)) continue;
        const ov = obbOverlap(a.x, a.z, a.yaw, spec.halfWidth, spec.halfLength, b.x, b.z, b.yaw, spec.halfWidth, spec.halfLength);
        if (ov && ov.overlap > 0.01) collisions++;
      }
    }
    if (peds.size > 0) {
      const car = active.get(1);
      const ped = peds.get(99);
      if (car && ped) {
        const dx = ped.x - car.x;
        const dz = ped.z - car.z;
        const fx = M.sin(car.yaw);
        const fz = M.cos(car.yaw);
        const lx = M.cos(car.yaw);
        const lz = -M.sin(car.yaw);
        if (Math.abs(dx * fx + dz * fz) < spec.halfLength + 0.3 && Math.abs(dx * lx + dz * lz) < spec.halfWidth + 0.3) {
          pedCollisions++;
        }
      }
    }
    resolveCitizenToCitizenContacts(active, vGrid);
  }

  let progress = 0;
  let carCount = 0;
  for (const [id, startS] of startSMap.entries()) {
    const car = active.get(id);
    if (!car) continue;
    progress += Math.max(0, car.routeS - startS);
    carCount++;
  }
  const meanProgress = carCount > 0 ? progress / carCount : 0;

  if (wreckS > 0) {
    const ego = active.get(1);
    if (ego && ego.routeS > wreckS + 14) bypassCompleted = 1;
  }

  const meanSteerJerk = jerkSamples > 0 ? steerJerkSum / jerkSamples : 0;
  const meanAccelJerk = jerkSamples > 0 ? accelJerkSum / jerkSamples : 0;
  const meanLatErr = jerkSamples > 0 ? latErrSum / jerkSamples : 0;
  const deadlockSec = deadlockSteps * DT;

  const reward =
    meanProgress * 0.75
    - collisions * 160
    - pedCollisions * 180
    - meanSteerJerk * 35
    - meanAccelJerk * 1.6
    - meanLatErr * 16.0
    - deadlockSec * 10
    + bypassCompleted * 35;

  return {
    reward,
    meanProgress,
    collisions,
    pedCollisions,
    meanSteerJerk,
    meanAccelJerk,
    meanLatErr,
    bypassCompleted,
    moodSpread: 0,
  };
}

function evaluateSuite(scenarios, world, mode, weights, daggerOut = null) {
  let reward = 0;
  let progress = 0;
  let collisions = 0;
  let pedCollisions = 0;
  let steerJerk = 0;
  let accelJerk = 0;
  let latErr = 0;
  let bypasses = 0;
  let bypassTargets = 0;
  let moodSpread = 0;

  for (const sc of scenarios) {
    const r = runScenario(sc, world, mode, weights, daggerOut);
    reward += r.reward;
    progress += r.meanProgress;
    collisions += r.collisions;
    pedCollisions += r.pedCollisions;
    steerJerk += r.meanSteerJerk;
    accelJerk += r.meanAccelJerk;
    latErr += r.meanLatErr;
    bypasses += r.bypassCompleted;
    if (sc.kind === 'wreck-clear' || sc.kind === 'wreck-occupied-then-clear') bypassTargets++;
    moodSpread += r.moodSpread;
  }
  const n = scenarios.length;
  return {
    reward: reward / n,
    progress: progress / n,
    collisions,
    pedCollisions,
    steerJerk: steerJerk / n,
    accelJerk: accelJerk / n,
    latErr: latErr / n,
    bypasses,
    bypassTargets,
    moodSpread,
  };
}

function refineWithStructuredEs(initWeights, suite, world, rng) {
  const generations = 16;
  const pairs = 10;
  const sigmaHidden = 0.002;
  const sigmaHead = 0.011;
  const lrHidden = 0.0008;
  const lrHead = 0.0045;

  let current = new Float32Array(initWeights);
  let best = new Float32Array(initWeights);
  let bestSel = evaluateSuite(suite.select, world, 'mlp', best);
  const cand = new Float32Array(TOTAL);
  const grad = new Float32Array(TOTAL);
  const epsList = [];
  for (let p = 0; p < pairs; p++) epsList.push(new Float32Array(TOTAL));

  for (let gen = 0; gen < generations; gen++) {
    const rewards = new Float64Array(pairs * 2);
    for (let p = 0; p < pairs; p++) {
      const e = epsList[p];
      for (let i = 0; i < TOTAL; i++) e[i] = gaussian(rng);

      for (let i = 0; i < B2_END; i++) cand[i] = current[i] + sigmaHidden * e[i];
      for (let i = B2_END; i < TOTAL; i++) cand[i] = current[i] + sigmaHead * e[i];
      rewards[p * 2] = evaluateSuite(suite.train, world, 'mlp', cand).reward;

      for (let i = 0; i < B2_END; i++) cand[i] = current[i] - sigmaHidden * e[i];
      for (let i = B2_END; i < TOTAL; i++) cand[i] = current[i] - sigmaHead * e[i];
      rewards[p * 2 + 1] = evaluateSuite(suite.train, world, 'mlp', cand).reward;
    }

    let mean = 0;
    for (let k = 0; k < rewards.length; k++) mean += rewards[k];
    mean /= rewards.length;
    let varSum = 0;
    for (let k = 0; k < rewards.length; k++) {
      const d = rewards[k] - mean;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / rewards.length) + 1e-6;

    grad.fill(0);
    for (let p = 0; p < pairs; p++) {
      const diff = (rewards[p * 2] - rewards[p * 2 + 1]) / (2 * std);
      const e = epsList[p];
      for (let i = 0; i < TOTAL; i++) grad[i] += diff * e[i];
    }

    const decay = 1 - 0.5 * (gen / generations);
    const scaleHidden = (lrHidden * decay) / pairs;
    const scaleHead = (lrHead * decay) / pairs;
    for (let i = 0; i < B2_END; i++) current[i] += grad[i] * scaleHidden;
    for (let i = B2_END; i < TOTAL; i++) current[i] += grad[i] * scaleHead;

    const sel = evaluateSuite(suite.select, world, 'mlp', current);
    const improvesSafety = sel.collisions + sel.pedCollisions < bestSel.collisions + bestSel.pedCollisions;
    const keepsSafetyAndImproves =
      sel.collisions + sel.pedCollisions <= bestSel.collisions + bestSel.pedCollisions && sel.reward > bestSel.reward;
    if (improvesSafety || keepsSafetyAndImproves) {
      best = new Float32Array(current);
      bestSel = sel;
    } else if (sel.reward < bestSel.reward - 2) {
      for (let i = 0; i < TOTAL; i++) current[i] = current[i] * 0.7 + best[i] * 0.3;
    }

    if (gen === 0 || (gen + 1) % 4 === 0 || gen === generations - 1) {
      console.log(
        `  [ES gen ${String(gen + 1).padStart(2)}/${generations}] selectReward=${sel.reward.toFixed(2)} bestSelect=${bestSel.reward.toFixed(2)} cols=${sel.collisions}/${sel.pedCollisions} bypass=${sel.bypasses}/${sel.bypassTargets} steerJerk=${sel.steerJerk.toFixed(3)} accelJerk=${sel.accelJerk.toFixed(2)}`,
      );
    }
  }
  return { weights: best, selectMetrics: bestSel };
}

function quantizeWeights(weights) {
  const q = new Float32Array(weights.length);
  for (let i = 0; i < weights.length; i++) {
    q[i] = Math.round(weights[i] * 10000) / 10000;
  }
  return q;
}

function writeWeightsFile(weights, outPath) {
  const lines = ['export const CITIZEN_DRIVER_WEIGHTS = new Float32Array(['];
  const perLine = 16;
  for (let i = 0; i < weights.length; i += perLine) {
    const end = Math.min(weights.length, i + perLine);
    const nums = [];
    for (let j = i; j < end; j++) {
      const s = Number(weights[j].toFixed(4)).toString();
      nums.push(s === '-0' ? '0' : s);
    }
    lines.push(`  ${nums.join(',')},`);
  }
  lines.push(']);');
  lines.push('');
  writeFileSync(outPath, lines.join('\n'), 'utf8');
}

function formatMetrics(label, m) {
  return `${label.padEnd(24)} | reward=${m.reward.toFixed(2).padStart(7)} | prog=${m.progress.toFixed(1).padStart(5)}m | cols=${m.collisions}/${m.pedCollisions} | bypass=${m.bypasses}/${m.bypassTargets} | steerJerk=${m.steerJerk.toFixed(3)} | accelJerk=${m.accelJerk.toFixed(2)} | latErr=${m.latErr.toFixed(3)}m | moodSpread=${m.moodSpread.toFixed(2)}`;
}

function main() {
  const t0 = performance.now();
  const rng = createRng(20261218);
  console.log('Building real Malibu world and citizen route registry...');
  const world = buildWorld(MALIBU);
  const registry = buildCitizenWorld(world);
  const crossings = townCrossings(world);
  const routes = selectMalibuRoutes(registry);
  console.log(`Selected ${routes.length} diverse Malibu routes (out of ${registry.routes.length} total), ${crossings.length} crossings.`);

  const suite = buildScenarioSuite(routes);
  const testRouteIds = new Set(suite.test.map((s) => s.route.id));
  const trainRoutes = routes.filter((r) => !testRouteIds.has(r.id));

  console.log('\nPhase A1: Collecting Malibu behavior-cloning dataset (strictly excluding held-out test routes)...');
  const dataset = collectBehaviorCloningDataset(trainRoutes, crossings, rng);
  console.log(`Collected ${dataset.length} samples across ${trainRoutes.length} training routes, curves, convoys, wrecks, peds, red lights, and all 4 moods.`);

  const bc1 = trainAdamEpochs(dataset, initXavierWeights(rng), 44, 0.0085, 0.0006, rng, 'BC');

  console.log('\nPhase A2: DAgger closed-loop state aggregation and fine-tuning...');
  const daggerSamples = [];
  evaluateSuite(suite.train, world, 'mlp', bc1.weights, daggerSamples);
  console.log(`Aggregated ${daggerSamples.length} closed-loop Malibu rollout states.`);
  const combined = [...dataset, ...daggerSamples];
  for (let i = combined.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = combined[i];
    combined[i] = combined[j];
    combined[j] = tmp;
  }
  const bc2 = trainAdamEpochs(combined, bc1.weights, 22, 0.0035, 0.0003, rng, 'DAgger');

  console.log('\nPhase B: Structured closed-loop OpenAI-ES optimization (selected on disjoint select suite)...');
  const es = refineWithStructuredEs(bc2.weights, suite, world, rng);
  const quantized = quantizeWeights(es.weights);

  const outPath = resolve(process.cwd(), 'sim/world/citizen-driver-weights.ts');
  writeWeightsFile(quantized, outPath);

  const heuristicTest = evaluateSuite(suite.test, world, 'heuristic', null);
  const bc1Test = evaluateSuite(suite.test, world, 'mlp', bc1.weights);
  const bc2Test = evaluateSuite(suite.test, world, 'mlp', bc2.weights);
  const esTest = evaluateSuite(suite.test, world, 'mlp', es.weights);
  const qTest = evaluateSuite(suite.test, world, 'mlp', quantized);

  const sampleFeat = dataset[0].x;
  const benchIters = 10000;
  const bt0 = performance.now();
  let sink = 0;
  for (let i = 0; i < benchIters; i++) {
    const r = forwardDriverMlp(sampleFeat, quantized);
    sink += r.throttle + r.steerResidual;
  }
  const msPerCall = (performance.now() - bt0) / benchIters;

  console.log('\n=== Untouched Held-Out Malibu Test Benchmark (disjoint routes, never used in BC/DAgger/ES selection) ===');
  console.log(formatMetrics('Stage 1 Heuristic', heuristicTest));
  console.log(formatMetrics('Phase A1 BC Warm-Start', bc1Test));
  console.log(formatMetrics('Phase A2 BC+DAgger', bc2Test));
  console.log(formatMetrics('Phase B BC+DAgger+ES', esTest));
  console.log(formatMetrics('Exported Quantized MLP', qTest));
  console.log('\nPer-scenario quantized MLP breakdown (held-out test suite):');
  for (const sc of suite.test) {
    const r = runScenario(sc, world, 'mlp', quantized);
    const h = runScenario(sc, world, 'heuristic', null);
    console.log(
      `  ${sc.kind.padEnd(26)} | MLP prog=${r.meanProgress.toFixed(1).padStart(5)}m cols=${r.collisions}/${r.pedCollisions} byp=${r.bypassCompleted} jerk=${r.meanSteerJerk.toFixed(3)}/${r.meanAccelJerk.toFixed(2)} | Heur prog=${h.meanProgress.toFixed(1).padStart(5)}m cols=${h.collisions}/${h.pedCollisions} byp=${h.bypassCompleted}`,
    );
  }
  console.log(`\nInference speed: ${(msPerCall * 1000).toFixed(2)} us/car (${msPerCall.toFixed(5)} ms/car, sink=${sink.toFixed(1)})`);
  console.log(`Wrote ${quantized.length} weights to ${outPath} in ${((performance.now() - t0) / 1000).toFixed(1)}s.`);
}

main();
