import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import { createChassis, stepChassis } from '../sim/chassis.ts';
import { createCar } from '../sim/car.ts';
import { DT } from '../sim/clock.ts';
import {
  buildDeathRecap,
  computeKillCamPose,
  createDamageLedger,
  createKillCamState,
  stepKillCam,
  triggerKillCam,
} from '../sim/death-recap.ts';
import { crashScale, EJECT } from '../sim/ejection.ts';
import { createRapierPhysics } from '../sim/physics.ts';
import { createPlayerState, launchPlayerRagdoll, stepPlayerRagdoll } from '../sim/player.ts';
import { createWorld } from '../sim/world.ts';
import { createHybridCamera } from '../src/camera/hybrid-camera.ts';
import { createActorFrameTracker } from '../src/character/actor-frame.ts';
import { CharacterRig } from '../src/character/character-view.ts';
import { createEjectionFrame } from '../src/character/ejection-frame.ts';
import { panelMotion } from '../src/world/crash-body.ts';
import { loadCharacterAssetsFromDisk } from './character-rig.ts';

test('ejection crash slow-mo advances Rapier 11-body ragdoll and camera smoothly on every 60Hz and 120Hz display frame', async () => {
  await RAPIER.init();
  const assets = await loadCharacterAssetsFromDisk();

  for (const hz of [60, 120]) {
    const world = createWorld();
    const phys = createRapierPhysics(RAPIER, world.malibu);
    world.phys = phys;
    const scene = new THREE.Scene();
    const rig = new CharacterRig(assets, scene);
    const camera = new THREE.PerspectiveCamera(64, 16 / 9);
    const camRig = createHybridCamera();
    const ejection = createEjectionFrame();
    const groundY = world.groundAt(2, 172);
    const p = createPlayerState(2, groundY + EJECT.roof, 172, 0);
    launchPlayerRagdoll(p, 2.5, EJECT.lift, 18, EJECT.seconds);
    assert.ok(p.ragdoll);
    p.ragdoll.ejected = true;

    const boneWorld = (name: string): THREE.Vector3 => {
      const bone = rig.root.getObjectByName(name);
      assert.ok(bone, `missing bone ${name}`);
      return bone.getWorldPosition(new THREE.Vector3());
    };

    const groundProbe = (x: number, _y: number, z: number) => world.groundAt(x, z);
    let accumulator = 0;
    let prevHipsZ: number | null = null;
    let prevHead: THREE.Vector3 | null = null;
    let prevCam: THREE.Vector3 | null = null;
    const hipsSteps: number[] = [];
    const headSteps: number[] = [];
    const camSteps: number[] = [];
    let zeroSimStepFrames = 0;

    try {
      const totalFrames = Math.round(hz * 0.65);
      for (let f = 0; f < totalFrames; f++) {
        const dt = crashScale(p) / hz;
        accumulator += dt;
        let steps = 0;
        while (accumulator >= DT) {
          ejection.capture(p);
          stepPlayerRagdoll(p, world, DT);
          phys.stepDynamic(DT);
          accumulator -= DT;
          steps++;
        }
        if (steps === 0) zeroSimStepFrames++;
        const alpha = accumulator / DT;
        const presented = ejection.sample(p, alpha);
        camRig.update(camera, presented, null, world, false, false, 1, false, 0, 0, 0, dt);
        rig.update({
          dt,
          simDt: steps * DT,
          alpha,
          simPlayer: p,
          player: presented,
          weapon: null,
          activeHeal: null,
          hammerActive: false,
          hammerSwing: 0,
          ads: false,
          reloading: false,
          openingChest: false,
          consuming: false,
          steerAngle: 0,
          ground: groundProbe,
          physics: phys,
        });

        const hips = boneWorld('DEF-hips');
        const head = boneWorld('DEF-head');
        if (prevHipsZ !== null && prevHead !== null && prevCam !== null && f >= 2 && (presented.ragdoll?.elapsed ?? 0) < EJECT.hold) {
          hipsSteps.push(hips.z - prevHipsZ);
          headSteps.push(head.distanceTo(prevHead));
          camSteps.push(camera.position.distanceTo(prevCam));
        }
        prevHipsZ = hips.z;
        prevHead = head;
        prevCam = camera.position.clone();
      }
    } finally {
      rig.dispose(scene);
      phys.dispose();
    }

    assert.ok(zeroSimStepFrames >= Math.round(hz * 0.3), `expected intermediate slow-mo frames at ${hz}Hz`);
    assert.ok(hipsSteps.length >= Math.round(hz * 0.25), `expected smooth slow-mo sample window at ${hz}Hz`);
    const minHips = Math.min(...hipsSteps);
    const maxHips = Math.max(...hipsSteps);
    const minHead = Math.min(...headSteps);
    const minCam = Math.min(...camSteps);
    assert.ok(minHips > 0.005, `Rapier ragdoll hips froze during ${hz}Hz slow-mo (minStepZ=${minHips.toFixed(5)})`);
    assert.ok(maxHips / minHips < 2.2, `Rapier ragdoll hips teleported during ${hz}Hz slow-mo (ratio=${(maxHips / minHips).toFixed(2)}, min=${minHips.toFixed(4)}, max=${maxHips.toFixed(4)})`);
    assert.ok(minHead > 0.004, `Rapier ragdoll head froze during ${hz}Hz slow-mo (minStep=${minHead.toFixed(5)})`);
    assert.ok(minCam > 0.002, `Crash slow-mo camera froze during ${hz}Hz slow-mo (minStep=${minCam.toFixed(5)})`);
  }
});

test('death-cam slow-mo interpolates non-ejected ragdoll, kill-cam orbit, and FOV zoom smoothly on every frame', async () => {
  await RAPIER.init();
  const assets = await loadCharacterAssetsFromDisk();

  for (const hz of [60, 120]) {
    const world = createWorld();
    const phys = createRapierPhysics(RAPIER, world.malibu);
    world.phys = phys;
    const scene = new THREE.Scene();
    const rig = new CharacterRig(assets, scene);
    const camera = new THREE.PerspectiveCamera(64, 16 / 9);
    const camRig = createHybridCamera();
    const tracker = createActorFrameTracker();
    const groundY = world.groundAt(2, 172);
    const p = createPlayerState(2, groundY, 172, 0);
    p.alive = false;
    launchPlayerRagdoll(p, 0.5, 4.2, 10, 2.5);

    const ledger = createDamageLedger();
    const summary = buildDeathRecap(
      ledger,
      {
        killerId: 9,
        killerKey: 'bot:9',
        killerName: 'MalibuBot',
        killerRole: 'bot',
        killerRank: 1,
        source: 'bot',
        weapon: 'Assault Rifle',
        headshot: false,
        distanceMetres: 18,
        killerPos: { x: 2, y: groundY, z: 190 },
      },
      { x: p.x, y: p.y, z: p.z },
      10,
    );
    const killCam = createKillCamState();
    triggerKillCam(killCam, summary, 5);

    const groundProbe = (x: number, _y: number, z: number) => world.groundAt(x, z);
    let accumulator = 0;
    let prevHipsZ: number | null = null;
    let prevFov: number | null = null;
    const hipsSteps: number[] = [];
    const fovSteps: number[] = [];
    let zeroSimStepFrames = 0;

    try {
      const totalFrames = Math.round(hz * 0.5);
      for (let f = 0; f < totalFrames; f++) {
        const rawDt = 1 / hz;
        stepKillCam(killCam, rawDt, { x: 2, y: groundY, z: 190 });
        const dt = rawDt * killCam.timeScale;
        accumulator += dt;
        let steps = 0;
        while (accumulator >= DT) {
          tracker.capturePlayer(p);
          stepPlayerRagdoll(p, world, DT);
          phys.stepDynamic(DT);
          accumulator -= DT;
          steps++;
        }
        if (steps === 0) zeroSimStepFrames++;
        const alpha = accumulator / DT;
        const presented = tracker.samplePlayer(p, alpha);
        const pose = computeKillCamPose(killCam, { x: presented.x, y: presented.y, z: presented.z }, presented.yaw);
        camRig.update(camera, presented, null, world, false, false, 1, false, 0, 0, 0, dt, undefined, pose);
        rig.update({
          dt,
          simDt: steps * DT,
          alpha,
          simPlayer: p,
          player: presented,
          weapon: null,
          activeHeal: null,
          hammerActive: false,
          hammerSwing: 0,
          ads: false,
          reloading: false,
          openingChest: false,
          consuming: false,
          steerAngle: 0,
          ground: groundProbe,
          physics: phys,
        });

        const hipsBone = rig.root.getObjectByName('DEF-hips');
        assert.ok(hipsBone);
        const hips = hipsBone.getWorldPosition(new THREE.Vector3());
        if (prevHipsZ !== null && prevFov !== null && f >= 3) {
          hipsSteps.push(hips.z - prevHipsZ);
          fovSteps.push(Math.abs(camera.fov - prevFov));
        }
        prevHipsZ = hips.z;
        prevFov = camera.fov;
      }
    } finally {
      rig.dispose(scene);
      phys.dispose();
    }

    assert.ok(zeroSimStepFrames >= Math.round(hz * 0.35), `expected intermediate 0.14x frames at ${hz}Hz`);
    const minHips = Math.min(...hipsSteps);
    const maxHips = Math.max(...hipsSteps);
    const minFovStep = Math.min(...fovSteps);
    assert.ok(minHips > 0.001, `death-cam Rapier ragdoll froze during ${hz}Hz slow-mo (minStepZ=${minHips.toFixed(5)})`);
    assert.ok(maxHips / minHips < 2.6, `death-cam Rapier ragdoll teleported during ${hz}Hz slow-mo (ratio=${(maxHips / minHips).toFixed(2)})`);
    assert.ok(minFovStep > 0, `death-cam FOV zoom stepped instead of updating smoothly every frame at ${hz}Hz`);
  }
});

test('detached crash debris panels interpolate cleanly across sub-tick alpha values', () => {
  const chassis = createChassis('coupe');
  chassis.crush.nose = 0.95;
  const car = createCar(createWorld().malibu.loopTrack);
  car.x = 0;
  car.z = 0;
  car.yaw = 0;
  car.vx = 0;
  car.vz = 18;
  stepChassis(chassis, 18, DT, car, 0, true);
  stepChassis(chassis, 18, DT, car, 0, true);
  assert.ok(chassis.debris.nose);

  const motion = panelMotion();
  const identity = new THREE.Matrix4();
  const anchor = new THREE.Vector3(0, 0.39, 2.05);
  const posAt = (alpha: number): number => {
    const m = motion(identity, 'nose', chassis, alpha);
    return anchor.clone().applyMatrix4(m).z;
  };
  const z0 = posAt(0);
  const zMid = posAt(0.5);
  const z1 = posAt(1);
  assert.ok(z1 > zMid && zMid > z0, `expected smooth debris z progression (${z0.toFixed(4)} < ${zMid.toFixed(4)} < ${z1.toFixed(4)})`);
  assert.ok(Math.abs((zMid - z0) - (z1 - zMid)) < 1e-6);
});
