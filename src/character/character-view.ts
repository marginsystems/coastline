import { createPoseInertia } from './pose-inertia.ts';
import { createActionLayers } from './action-layers.ts';
import { actionBank } from './action-bank.ts';
import { createMotionMatch } from './motion-match.ts';
import { createPhonePose } from './phone-pose.ts';
import { createSurfaceContact } from './surface-contact.ts';
import { dressPlayer } from './appearance.ts';
import { createLivingPose } from './living-pose.ts';
import { createFallPose, recoveryWeight } from './fall-pose.ts';
import { createBenchPose } from './bench-pose.ts';
import { createBedTransfer, RECOVERY } from './bed-transfer.ts';
import { WARD } from '../../sim/world/hospital.ts';
import * as THREE from 'three';
import { receiveBuildingSun } from '../render/building-sun.ts';
import type { HealId } from '../../sim/inventory.ts';
import { clamp, wrapAngle } from '../../sim/math.ts';
import { MOVE, type PlayerState } from '../../sim/player.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import { createRestingGroup } from '../three-kit/freeze-static.ts';
import { poseOncePerTick } from '../three-kit/pose-once.ts';
import { createBodyLean, createChestAim } from './body-lean.ts';
import { loadCharacterAssets, loadParachuteAsset, type CharacterAssets } from './character-assets.ts';
import { contactShadowTexture } from '../world/textures.ts';
import { createFootShadow } from './foot-shadow.ts';
import { createFootPlanter, type FootPlanter, type GroundProbe } from './foot-plant.ts';
import { ballBone, FOOT_SIDES, type FootSide } from './gait.ts';
import { createGroundMotion } from './ground-motion.ts';
import { createGunHold, type GunHold } from './gun-hold.ts';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { CABIN, createCabinPose } from './cabin-pose.ts';
import type { ArmsBySide } from './ik.ts';
import { createLegsFollow, snapLegs, stepLegsFollow } from './legs-follow.ts';
import { directionPair, samplePhase, cycleKey, type CycleKey } from './eight-way.ts';
import { createStridePose } from './stride-pose.ts';
import { createStride, GAITS, type Stride } from './locomotion.ts';

export interface CharacterUpdateContext {
  readonly dt: number;
  readonly simDt?: number;
  readonly player: PlayerState;
  readonly phone?: boolean;
  readonly weapon: WeaponId | null;
  readonly activeHeal: HealId | null;
  readonly hammerActive: boolean;
  readonly hammerSwing: number;
  readonly ads: boolean;
  readonly recoilPitch?: number;
  readonly recoilYaw?: number;
  readonly reloading: boolean;
  readonly reloadProgress?: number;
  readonly openingChest: boolean;
  readonly consuming: boolean;
  readonly vehicle?: Vehicle;
  readonly passenger?: boolean;
  readonly steerAngle: number;
  readonly waterline?: number | undefined;
  readonly ground: GroundProbe | null;
  readonly skipFootIk?: boolean;
  readonly useReportedMotion?: boolean;
  readonly culled?: boolean;
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const SEATED_SCALE = CABIN.bodyScale;
const SWIM = { chin: 0.032, maxRise: 0.99, follow: 19, up: 0.005, down: 0.08 } as const;
const AIR = {
  begin: 0.095, apexRight: 0.313, apexLeft: 0.178, apexAt: 0.37, unfold: 0.51,
  extend: 0.83, prep: 0.026, loading: 0.225, soft: 4.2, hard: 10.2,
  brace: 0.44, running: 2.2, absorb: 0.062, dropStart: 0.53, dropFull: 0.76, prepare: 0.18, takeoff: 0.24, freeFall: 0.12, blend: 31,
} as const;
const BOARD_POSE = { sitFrom: 0.31, close: 0.99 } as const;
const LOCOMOTION = { landingSeconds: 0.22, idleSpeed: 0.14, sprintSpeed: 6.6, gaitDrivenAboveMove: 0.35, directionalFade: 36, maxFrameTravel: 1.5 } as const;
const TRANSITION = { descend: 0.54, rise: 0.235, push: 0.133, slideRate: 24, entryRate: 15, gestureRate: 7.5 } as const;
const GESTURE = { dance: 'Dance_Loop', talk: 'Idle_Talking_Loop', fold: 'Idle_FoldArms_Loop' } as const;
const DEATH = { clip: 'Death01', floorLift: 0.079, liftStart: 0.685, liftDuration: 0.59 } as const;


interface RigBones {
  readonly hips: THREE.Bone | null;
  readonly spines: THREE.Bone[];
  readonly chest: THREE.Bone | null;
  readonly head: THREE.Bone | null;
  readonly arms: ArmsBySide | null;
}

function collectBones(model: THREE.Object3D): RigBones {
  let hips: THREE.Bone | null = null;
  let chest: THREE.Bone | null = null;
  let head: THREE.Bone | null = null;
  const spines: THREE.Bone[] = [];
  const partial: Partial<Record<'L' | 'R', { upper?: THREE.Bone; lower?: THREE.Bone; end?: THREE.Bone }>> = {};

  model.traverse((o) => {
    if (!(o instanceof THREE.Bone)) return;
    if (o.name === 'DEF-hips') hips = o;
    else if (/^DEF-spine\.?00[123]$/.test(o.name)) {
      spines.push(o);
      if (/003$/.test(o.name)) chest = o;
    } else if (o.name === 'DEF-head') head = o;
    const m = /^DEF-(upper_arm|forearm|hand)\.?([LR])$/.exec(o.name);
    if (m) {
      const part = m[1];
      const side = m[2];
      if (side === 'L' || side === 'R') {
        const entry = (partial[side] ??= {});
        if (part === 'upper_arm') entry.upper = o;
        else if (part === 'forearm') entry.lower = o;
        else if (part === 'hand') entry.end = o;
      }
    }
  });

  const makeLimb = (s: 'L' | 'R') => {
    const e = partial[s];
    return e?.upper && e.lower && e.end ? { upper: e.upper, lower: e.lower, end: e.end } : null;
  };
  const armL = makeLimb('L');
  const armR = makeLimb('R');
  return { hips, spines, chest, head, arms: armL && armR ? { L: armL, R: armR } : null };
}

export class CharacterRig {
  readonly root = createRestingGroup('CharacterRig');
  private readonly model: THREE.Object3D;
  private readonly owned = new Set<THREE.Material | THREE.Skeleton>();
  private readonly assets: CharacterAssets;
  private readonly mixer: THREE.AnimationMixer;
  private readonly bones: RigBones;
  private readonly feet: FootPlanter;
  private readonly shadows?: ReturnType<typeof createFootShadow>;
  private readonly lean = createBodyLean();
  private readonly groundMotion = createGroundMotion();
  private readonly chestAim = createChestAim();
  private readonly gunHold: GunHold;
  private readonly bench: ReturnType<typeof createBenchPose>;
  private readonly transfer: ReturnType<typeof createBedTransfer>;
  private readonly inertia: ReturnType<typeof createPoseInertia>;
  private readonly layers: ReturnType<typeof createActionLayers>;
  private readonly actions: ReturnType<typeof actionBank>;
  private readonly life: ReturnType<typeof createLivingPose>;
  private handset?: ReturnType<typeof createPhonePose>;
  private readonly surfaceContact: ReturnType<typeof createSurfaceContact>;
  private readonly fall: ReturnType<typeof createFallPose>;
  private readonly cabin: ReturnType<typeof createCabinPose>;
  private readonly legActions: ReturnType<typeof actionBank>;
  private readonly weights = new Map<THREE.AnimationAction, number>();
  private readonly targets = new Map<THREE.AnimationAction, number>();
  private readonly playing = new Set<THREE.AnimationAction>();
  private wasCulled = false;
  private parachute: THREE.Object3D | null;
  private parachuteRequested = false;
  private disposed = false;
  private readonly stridePose = createStridePose();
  private readonly stride = createStride();
  private readonly match: ReturnType<typeof createMotionMatch>;
  private readonly toeL: THREE.Object3D;
  private readonly toeR: THREE.Object3D;
  private readonly legs = createLegsFollow(0);
  private readonly phaseDriven = new Map<THREE.AnimationAction, CycleKey>();
  private lastRootX = 0;
  private lastRootZ = 0;
  private bodyYaw = 0;
  private primedYaw = false;
  private jumpTimer = 0;
  private buoyancy = 0;
  private readonly swimmer = new THREE.Vector3();
  private leftLead = true;
  private impact = 0;
  private landTimer = 0;
  private slideTime = 0;
  private riseTime = 0;
  private lastModeKind: PlayerState['mode']['kind'] = 'on-foot';
  private lastDiscreteKey = '';
  private currentScale = 1;
  private readonly forwardVec = new THREE.Vector3();
  private readonly contactNow: Record<FootSide, boolean> = { L: true, R: true };

  get footPlanter(): FootPlanter {
    return this.feet;
  }

  get gaitContact(): Readonly<Record<FootSide, boolean>> {
    return this.contactNow;
  }

  get strideState(): Stride {
    return this.stride;
  }

  get facingYaw(): number {
    return this.bodyYaw;
  }

  constructor(assets: CharacterAssets, scene: THREE.Scene, tintHex?: number, contact?: THREE.Texture, seed = 1) {
    this.assets = assets;
    this.model = assets.instance(this.owned);
    dressPlayer(this.model, seed, tintHex);
    receiveBuildingSun(this.model);
    poseOncePerTick(this.model);
    this.root.add(this.model);
    scene.add(this.root);

    this.bones = collectBones(this.model);
    this.match = createMotionMatch(assets.motions);
    this.toeL = ballBone(this.model, 'L');
    this.toeR = ballBone(this.model, 'R');
    this.mixer = new THREE.AnimationMixer(this.model);

    this.actions = actionBank(this.mixer, assets.clips, this.phaseDriven);
    this.inertia = createPoseInertia(this.model);
    this.layers = createActionLayers(this.actions);
    this.legActions = actionBank(this.mixer, assets.legsClips, this.phaseDriven);

    this.feet = createFootPlanter(this.model);
    this.cabin = createCabinPose(this.model);
    this.life = createLivingPose(this.model, seed);
    this.surfaceContact = createSurfaceContact(this.model);
    this.fall = createFallPose(this.model, this.bones.arms);
    if (contact) this.shadows = createFootShadow(scene, this.root, contact);
    this.bench = createBenchPose(this.model);
    this.transfer = createBedTransfer(this.model);
    this.gunHold = createGunHold(scene, this.bones.arms);

    if (assets.parachute && this.bones.chest) {
      this.parachute = assets.parachute.clone(true);
      this.parachute.visible = false;
      this.parachute.position.set(0, 0.2, -0.18);
      this.bones.chest.add(this.parachute);
    } else {
      this.parachute = null;
    }
  }

  kickGun(amount: number): void {
    this.gunHold.kick(amount);
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.gunHold.muzzleWorld(out);
  }

  update(ctx: CharacterUpdateContext): void {
    const { dt, simDt = dt, player, weapon, activeHeal, hammerActive, hammerSwing, ads, reloading, reloadProgress = 0, openingChest, consuming, steerAngle, ground, skipFootIk = false, useReportedMotion = false, culled = false } = ctx;
    if (culled) {
      if (player.jumpEvent) player.jumpEvent = false;
      if (player.landSpeed > 0) player.landSpeed = 0;
      this.lastRootX = player.x;
      this.lastRootZ = player.z;
      this.root.position.set(player.x, player.y, player.z);
      if (!this.wasCulled) {
        this.wasCulled = true;
        this.root.visible = false;
        this.gunHold.hide();
        this.shadows?.hide();
      }
      return;
    }
    const unculled = this.wasCulled;
    if (unculled) {
      this.wasCulled = false;
      this.root.visible = true;
    }
    const aimYaw = player.yaw + (ctx.recoilYaw ?? 0);
    const aimPitch = clamp((player.mode.kind === 'bench' ? 0 : player.pitch) + (ctx.recoilPitch ?? 0), -1.35, 1.35);
    const respawned = player.alive && this.lastDiscreteKey === 'death';
    const recovering = player.alive && player.recovery > 0;
    const progress = 1 - player.recovery / WARD.seconds;
    const rise = eased((progress - RECOVERY.sitUp) / (RECOVERY.raised - RECOVERY.sitUp));
    const turn = eased((progress - RECOVERY.turn) / (RECOVERY.seated - RECOVERY.turn));
    const snap = unculled || recovering || !this.primedYaw || respawned || Math.hypot(player.x - this.lastRootX, player.z - this.lastRootZ) > LOCOMOTION.maxFrameTravel;
    if (snap) {
      this.feet.replant();
      this.bodyYaw = player.yaw;
      snapLegs(this.legs, player.yaw);
      this.lastRootX = player.x;
      this.lastRootZ = player.z;
      this.primedYaw = true;
    }

    if (player.mode.kind !== this.lastModeKind) {
      if (player.mode.kind === 'on-foot') this.feet.replant();
      this.lastModeKind = player.mode.kind;
    }

    const touchdown = player.landSpeed;
    if (player.jumpEvent) {
      this.jumpTimer = AIR.takeoff;
      this.leftLead = !this.leftLead;
      player.jumpEvent = false;
    }
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    if (player.landSpeed > AIR.soft && player.grounded) {
      this.impact = THREE.MathUtils.smoothstep(touchdown, AIR.soft, AIR.hard);
      this.landTimer = LOCOMOTION.landingSeconds;
      player.landSpeed = 0;
    } else if (player.landSpeed > 0) {
      player.landSpeed = 0;
    }
    this.landTimer = Math.max(0, this.landTimer - dt);

    const mode = player.mode;
    const gesture = mode.kind === 'on-foot' && player.alive && !hammerActive && !player.ragdoll ? player.gesture : null;
    const trackMotion = !player.platform && !useReportedMotion && mode.kind === 'on-foot' && player.alive && player.grounded
      && !player.sliding && !player.mantle && !player.ragdoll && !player.swimming && player.chute === 'none';
    const move = this.groundMotion.update(simDt, player, trackMotion);
    const speed = Math.hypot(move.x, move.z);

    let targetScale = 1;
    if (mode.kind === 'driving') targetScale = SEATED_SCALE;
    else if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
      targetScale = 1 + (SEATED_SCALE - 1) * eased((boardProgress(mode) - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart));
    } else if (mode.kind === 'exiting-vehicle') {
      targetScale = SEATED_SCALE + (1 - SEATED_SCALE) * eased((mode.progress - BOARDING.exitSlideStart) / (1 - BOARDING.exitSlideStart));
    }
    this.currentScale += (targetScale - this.currentScale) * (snap ? 1 : approach(16, dt));
    this.root.scale.setScalar(this.currentScale);
    this.root.position.set(player.x, player.y, player.z);

    const exit = mode.kind === 'exiting-vehicle' && !skipFootIk && mode.progress > BOARDING.exitGroundedFrom ? mode : undefined;
    const standingUp = exit ? eased((exit.progress - BOARDING.exitGroundedFrom) / (1 - BOARDING.exitGroundedFrom)) : 0;
    const strideActive = !recovering && player.alive && !player.ragdoll && (mode.kind === 'on-foot' || mode.kind === 'bench' || (mode.kind === 'entering-vehicle' && mode.phase === 'approach'));
    const onGround = strideActive && player.grounded && !player.mantle && !player.swimming && player.chute === 'none';
    const slideAllowed = onGround && mode.kind === 'on-foot' && !gesture;
    const sliding = slideAllowed && player.sliding;
    this.slideTime = sliding ? this.slideTime + dt : 0;
    this.riseTime = sliding ? (this.slideTime >= TRANSITION.rise ? TRANSITION.rise : 0)
      : slideAllowed && !snap ? Math.max(0, this.riseTime - dt) : 0;
    const lowPose = sliding || this.riseTime > 0;
    const legsLead = onGround && !lowPose;
    const dx = player.x - this.lastRootX, dz = player.z - this.lastRootZ;
    const frameTravel = player.platform ? speed * simDt : Math.hypot(dx, dz);
    if (player.platform && !snap) this.feet.carry(dx - move.x * simDt, dz - move.z * simDt);
    this.lastRootX = player.x;
    this.lastRootZ = player.z;
    if ((strideActive && !lowPose) || recovering) {
      this.stride.advance(dt, {
        speed,
        travelled: frameTravel > LOCOMOTION.maxFrameTravel ? 0 : frameTravel,
        moveYaw: Math.atan2(move.x, move.z),
        aimYaw: player.yaw,
        crouch: player.crouched,
        sprinting: player.sprinting,
        wishing: player.wishing, walking: player.walking, ads,
      }, this.assets.gait, { stand: this.assets.standStance, crouch: this.assets.crouchStance });
    }
    if (snap || !legsLead || gesture || openingChest || consuming) this.match.reset();
    const match = legsLead && !gesture && !openingChest && !consuming ? this.match.advance(dt, {
      speed, vx: move.x, vz: move.z, yaw: player.yaw, facing: this.bodyYaw,
      walk: player.walking || ads, crouch: player.crouched, sprint: player.sprinting, wishing: player.wishing,
    }) : undefined;
    if (legsLead) {
      const moving = this.stride.move > 0;
      stepLegsFollow(this.legs, player.yaw, moving || mode.kind === 'bench', dt, wrapAngle(player.yaw + (moving ? this.stride.legsOffset : 0)));
      this.bodyYaw = this.legs.yaw;
    } else {
      const yawRate = mode.kind === 'driving' ? 28 : 14;
      this.bodyYaw = wrapAngle(this.bodyYaw + wrapAngle(player.yaw - this.bodyYaw) * approach(yawRate, dt));
      if (standingUp && ctx.vehicle) this.bodyYaw = wrapAngle(this.bodyYaw + wrapAngle(ctx.vehicle.car.yaw - this.bodyYaw) * standingUp);
      snapLegs(this.legs, this.bodyYaw);
    }
    this.root.rotation.order = 'XYZ';
    this.root.rotation.set(0, this.bodyYaw, 0);

    const targets = this.targets;
    targets.clear();
    const addTarget = (act: THREE.AnimationAction | undefined, w: number): void => {
      if (act && w > 0.001) targets.set(act, (targets.get(act) ?? 0) + w);
    };

    const carry = !recovering && mode.kind === 'on-foot' && player.alive && !player.ragdoll && !hammerActive && player.chute === 'none' && !player.swimming && !player.mantle && !openingChest && !consuming;
    const armedOnFoot = carry && !gesture && weapon !== null;
    const showHammer = !recovering && mode.kind === 'on-foot' && player.alive && !player.ragdoll && (hammerActive || hammerSwing > 0) && player.chute === 'none' && !player.swimming && !player.mantle && !openingChest && !consuming;
    const showHeal = mode.kind === 'on-foot' && player.alive && !player.ragdoll && consuming && activeHeal !== null;
    let discreteClip: string | null = null;
    let discreteRestartKey = '';

    if (player.ragdoll && (player.alive || !player.grounded)) {
      discreteClip = recoveryWeight(player, player.ragdoll) > 0 && this.actions.has('LayToIdle') ? 'LayToIdle' : 'Idle_Loop';
      discreteRestartKey = 'fall-' + discreteClip;
    } else if (!player.alive) {
      discreteClip = DEATH.clip;
      discreteRestartKey = 'death';
    } else if (mode.kind === 'driving') {
      discreteClip = 'Driving_Loop';
      discreteRestartKey = 'driving';
    } else if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
      if (boardProgress(mode) < BOARD_POSE.sitFrom) {
        discreteClip = 'Interact';
        discreteRestartKey = `board-interact-${mode.vehicleId}`;
      } else {
        discreteClip = 'Sitting_Enter';
        discreteRestartKey = `board-sit-${mode.vehicleId}`;
      }
    } else if (mode.kind === 'exiting-vehicle') {
      discreteClip = 'Sitting_Exit';
      discreteRestartKey = `exit-${mode.vehicleId}`;
    } else if (gesture && this.actions.has(GESTURE[gesture])) {
      discreteClip = GESTURE[gesture];
      discreteRestartKey = gesture;
    } else if (player.chute !== 'none') {
      discreteClip = 'Jump_Loop';
      discreteRestartKey = 'chute';
    } else if (player.mantle) {
      discreteClip = this.actions.has('Mantle_1m') ? 'Mantle_1m' : 'Jump_Start';
      discreteRestartKey = 'mantle';
    } else if (player.swimming) {
      discreteClip = speed > 0.5 ? 'Swim_Fwd_Loop' : 'Swim_Idle_Loop';
      discreteRestartKey = `swim-${discreteClip}`;
    } else if (sliding) {
      discreteClip = this.slideTime < TRANSITION.descend && this.actions.has('Slide_Start') ? 'Slide_Start'
        : this.actions.has('Slide_Loop') ? 'Slide_Loop' : 'Crouch_Fwd_Loop';
      discreteRestartKey = discreteClip;
    } else if (lowPose && this.actions.has('Slide_Exit')) {
      discreteClip = 'Slide_Exit';
      discreteRestartKey = discreteClip;
    } else if (openingChest && this.actions.has('Chest_Open')) {
      discreteClip = 'Chest_Open';
      discreteRestartKey = 'chest';
    } else if (consuming && this.actions.has('Consume')) {
      discreteClip = 'Consume';
      discreteRestartKey = 'consume';
    } else if (!player.grounded && (this.jumpTimer > 0 || player.airTime > AIR.freeFall)) {
      discreteClip = 'jump_start';
      discreteRestartKey = 'flight';
    } else if (this.landTimer > 0 && (speed < AIR.running || this.landTimer >= LOCOMOTION.landingSeconds - AIR.absorb)) {
      discreteClip = 'jump_land';
      discreteRestartKey = 'land';
    }

    const gesturing = gesture !== null || Object.hasOwn(GESTURE, this.lastDiscreteKey);
    let gaitDriven = false;
    const gaitContact: Record<FootSide, boolean> = { L: true, R: true };
    const gaitSwing: Record<FootSide, number> = { L: -1, R: -1 };

    if (recovering && this.actions.has('LayToIdle') && this.actions.has('Sitting_Exit')) {
      const key = (name: string, t: number, weight: number) => {
        const act = this.actions.get(name);
        if (!act) return;
        act.paused = true;
        act.time = act.getClip().duration * clamp(t, 0, BOARD_POSE.close);
        addTarget(act, weight);
      };
      key('LayToIdle', RECOVERY.wakeFrame * rise, 1 - turn);
      const idle = eased((progress - RECOVERY.settle) / (RECOVERY.upright - RECOVERY.settle));
      key('Sitting_Exit', (progress - RECOVERY.stand) / (RECOVERY.end - RECOVERY.stand), turn * (1 - idle));
      addTarget(this.actions.get('Idle_Loop'), idle);
      this.root.rotation.y = (1 - turn) * Math.PI / 2;
      this.lastDiscreteKey = 'recovery';
    } else if (discreteClip) {
      const act = this.actions.get(discreteClip);
      if (act && discreteRestartKey !== this.lastDiscreteKey) {
        act.reset();
        if (discreteClip === 'Slide_Exit') act.time = TRANSITION.push;
        act.play();
        this.playing.add(act);
      }
      if (act && player.mantle && discreteRestartKey === 'mantle') {
        act.paused = true;
        act.time = act.getClip().duration * clamp(player.mantle.t / player.mantle.dur, 0, BOARD_POSE.close);
      }
      if (act && discreteClip === 'LayToIdle' && player.ragdoll) {
        act.paused = true;
        act.time = act.getClip().duration * recoveryWeight(player, player.ragdoll);
      }
      if (act && ((mode.kind === 'entering-vehicle' && mode.phase === 'board') || mode.kind === 'exiting-vehicle')) {
        const progress = mode.kind === 'exiting-vehicle'
          ? (mode.progress - BOARDING.exitSlideStart) / (1 - BOARDING.exitSlideStart)
          : discreteClip === 'Interact' ? boardProgress(mode)
          : (boardProgress(mode) - BOARD_POSE.sitFrom) / (BOARDING.seatedAt - BOARD_POSE.sitFrom);
        act.paused = true;
        act.time = act.getClip().duration * clamp(progress, 0, BOARD_POSE.close);
      }
      if (act && discreteRestartKey === 'flight') {
        const t = clamp((1 - player.vy / MOVE.jumpSpeed) * 0.5, 0, 1);
        const apex = this.leftLead ? AIR.apexLeft : AIR.apexRight;
        act.paused = true;
        act.time = THREE.MathUtils.lerp(AIR.begin, apex, eased(t / AIR.apexAt));
        const land = this.actions.get('jump_land');
        const floor = player.vy < 0 ? ground?.(player.x, player.y, player.z) : undefined;
        const clearance = floor == null ? 0 : Math.max(0, player.y - floor);
        const falling = THREE.MathUtils.smoothstep(player.airTime, AIR.dropStart, AIR.dropFull)
          * THREE.MathUtils.smoothstep(clearance, 0, Math.max(0, -player.vy) * AIR.prepare);
        const prep = THREE.MathUtils.smoothstep(t, AIR.unfold, AIR.extend) * (1 - falling);
        if (falling) addTarget(this.actions.get('jump_loop'), falling);
        if (land) {
          land.paused = true;
          land.time = AIR.prep;
          addTarget(land, prep);
        }
        addTarget(act, 1 - prep - falling);
      } else if (act && discreteRestartKey === 'land') {
        const t = 1 - this.landTimer / LOCOMOTION.landingSeconds;
        act.paused = true;
        act.time = AIR.prep + t * THREE.MathUtils.lerp(AIR.loading, AIR.brace, this.impact);
        addTarget(act, 1);
      } else addTarget(act, 1);
      this.lastDiscreteKey = discreteRestartKey;
    } else {
      this.lastDiscreteKey = '';
      const moveWeight = this.stride.move;
      gaitDriven = moveWeight > LOCOMOTION.gaitDrivenAboveMove;
      for (const side of FOOT_SIDES) {
        gaitContact[side] = this.stride.contact[side];
        gaitSwing[side] = this.stride.swing[side];
      }

      const idleName = player.crouched ? 'Crouch_Idle_Loop' : 'Idle_Loop';
      const useLegSplit = armedOnFoot;
      if (match) {
        const act = (useLegSplit ? this.legActions : this.actions).get(match.key);
        if (act) {
          act.paused = true;
          act.time = match.phase * act.getClip().duration;
          addTarget(act, match.weight);
        }
      }
      const continuous = 1 - (match?.weight ?? 0);
      const idleMap = useLegSplit ? this.legActions : this.actions;
      const moveMap = useLegSplit ? this.legActions : this.actions;
      addTarget(idleMap.get(idleName) ?? this.actions.get(idleName), continuous * (1 - moveWeight));
      const { a, b, weight } = directionPair(Math.atan2(this.stride.cycle.x, this.stride.cycle.z));
      for (const tier of GAITS) {
        const amount = continuous * moveWeight * (this.stride.tierWeights[tier] ?? 0);
        if (!amount) continue;
        addTarget(moveMap.get(cycleKey(tier, a.name)), amount * (1 - weight));
        addTarget(moveMap.get(cycleKey(tier, b.name)), amount * weight);
      }
      if (useLegSplit) {
        const key = reloading ? 'pistol_reload' : this.gunHold.recoil > 0 ? 'pistol_shoot' : ads ? 'pistol_aim_neutral' : 'Pistol_Idle_Loop';
        const upper = this.actions.get(key + '_arms');
        if (upper && reloading) {
          upper.paused = true;
          upper.time = reloadProgress * upper.getClip().duration;
        }
        addTarget(upper, 1);
      }
    }

    this.layers(dt, player, weapon, ads || reloading, Boolean(ctx.phone),
      !discreteClip && !recovering && !showHammer && !gesture && player.alive, speed, addTarget);
    const slideRate = discreteClip === 'Slide_Start' ? TRANSITION.entryRate : TRANSITION.slideRate;
    const fade = snap ? 1 : approach(lowPose ? slideRate : gesturing ? TRANSITION.gestureRate : discreteRestartKey === 'flight' ? AIR.blend : 19, dt);
    for (const act of targets.keys()) if (!this.weights.has(act)) this.weights.set(act, 0);
    let centre = 0, range = 0, sum = 0;
    for (const [act, prev] of this.weights) {
      const target = targets.get(act) ?? 0;
      const rate = this.phaseDriven.has(act) && !snap && gaitDriven ? approach(LOCOMOTION.directionalFade, dt) : fade;
      const next = prev + (target - prev) * rate;
      this.weights.set(act, next);
      if (next < 0.002 && target === 0) {
        if (this.playing.delete(act)) act.stop();
        this.weights.delete(act);
        continue;
      }
      if (!this.playing.has(act)) {
        act.play();
        this.playing.add(act);
      }
      act.setEffectiveWeight(next);
      const motion = this.phaseDriven.get(act);
      if (motion) {
        act.time = samplePhase(motion, this.stride.phase, this.stride.cycle.duty) * act.getClip().duration;
        const chest = this.assets.motions.get(motion)?.take.chest;
        if (chest) {
          centre += chest[0] * next;
          range += chest[1] * next;
          sum += next;
        }
      }
    }
    this.mixer.update(dt);
    const nextPose = match?.key ?? (discreteRestartKey || (gaitDriven ? 'move' : 'idle'));
    this.inertia(dt, nextPose, snap || skipFootIk || recovering || !strideActive || lowPose);
    if (!player.alive) {
      const clipTime = this.actions.get(DEATH.clip)?.time ?? 0;
      const settled = clamp((clipTime - DEATH.liftStart) / DEATH.liftDuration, 0, 1);
      this.root.position.y += DEATH.floorLift * settled;
    }

    const canPlant = !discreteClip || discreteRestartKey === 'land' || discreteRestartKey === 'consume' || discreteRestartKey === 'chest';
    const pose = exit || (legsLead && !skipFootIk && canPlant) ? this.stridePose : undefined;
    this.stridePose.update(dt, this.stride, player.crouched || lowPose, snap || lowPose, gaitDriven, exit, match?.key.startsWith('turn') ? match.weight : 0);
    if (this.bones.hips) {
      if (discreteRestartKey === 'flight') {
        this.stridePose.airborne(this.bones.hips, this.root, dt);
      }
      pose?.placeHips(this.root, this.bones.hips, this.landTimer / LOCOMOTION.landingSeconds, exit ? standingUp : 1);
      const leanActive = !gesture && legsLead;
      this.lean.apply(dt, { vx: move.x, vz: move.z, yaw: this.bodyYaw, active: leanActive }, this.bones.hips);
    }

    if (mode.kind === 'driving' && this.bones.spines.length > 0) {
      const steerLean = clamp(steerAngle * 0.42, -0.25, 0.25);
      const lastSpine = this.bones.spines[this.bones.spines.length - 1];
      if (lastSpine) {
        lastSpine.rotation.y += steerLean;
        lastSpine.rotation.z -= steerLean * 0.35;
      }
      if (this.bones.head) this.bones.head.rotation.y += steerLean * 0.55;
    } else {
      const waking = recovering && progress > RECOVERY.settle;
      const aimActive = !gesture && !lowPose && (strideActive || waking) && player.chute === 'none' && !player.mantle && !player.swimming && !openingChest && !consuming;
      this.chestAim.apply(dt, {
        centre: sum ? centre / sum + this.bodyYaw : this.bodyYaw, range: sum ? range / sum : 0,
        airborne: discreteRestartKey === 'flight', active: aimActive, snap, influence: waking ? eased((progress - RECOVERY.settle) / (1 - RECOVERY.settle)) : 1,
        yaw: aimYaw, pitch: aimPitch, armed: armedOnFoot, ads,
        crouch: this.stridePose.crouch, move: this.stridePose.move, lateral: this.stridePose.move * this.stride.cycle.x,
        forward: this.stride.cycle.z, jog: (this.stride.tierWeights.jog ?? 0) + (this.stride.tierWeights.run ?? 0), sprint: this.stride.tierWeights.sprint ?? 0,
        reload: reloading ? Math.sin(Math.PI * reloadProgress) : 0, kick: this.gunHold.recoil,
      }, this.bones.spines, this.bones.head);
    }

    const idle = (mode.kind === 'driving' || (legsLead && !discreteClip && !gesture && speed < LOCOMOTION.idleSpeed)) && !reloading;
    this.life(this.root, this.bones, player, dt, speed, idle, ads || reloading || this.gunHold.recoil > 0,
      !lowPose && !armedOnFoot && !showHammer && !showHeal && !gesture && !openingChest && !consuming && !ctx.phone,
      touchdown, this.landTimer / LOCOMOTION.landingSeconds);
    this.root.updateMatrixWorld(true);
    if (player.swimming && discreteRestartKey.startsWith('swim-') && this.bones.head && ctx.waterline !== undefined) {
      const head = this.bones.head.getWorldPosition(this.swimmer);
      const target = clamp(ctx.waterline + SWIM.chin - head.y, 0, SWIM.maxRise);
      const smooth = THREE.MathUtils.lerp(this.buoyancy, target, approach(SWIM.follow, dt));
      this.buoyancy = snap ? target : clamp(smooth, target - SWIM.down, target + SWIM.up);
      this.root.position.y += this.buoyancy;
      this.root.updateMatrixWorld(true);
    } else this.buoyancy = 0;
    if (recovering) this.transfer(progress, player, this.bones.hips, this.bones.arms, this.feet.restLift);
    if (standingUp) this.feet.replant();
    this.feet.capture(pose);
    const plantActive =
      !skipFootIk && !recovering && !lowPose && !player.ragdoll && (
        (mode.kind === 'on-foot' && player.alive && player.grounded && !player.sliding && !player.mantle && !player.swimming && player.chute === 'none')
        || mode.kind === 'bench' || standingUp > 0 || (mode.kind === 'entering-vehicle' && mode.phase === 'approach')
      );
    this.forwardVec.set(Math.sin(this.bodyYaw), 0, Math.cos(this.bodyYaw));
    if (skipFootIk) this.feet.replant();
    else {
      this.feet.update(dt, {
        active: plantActive, travelYaw: Math.atan2(move.x, move.z), speed, lateral: this.stride.cycle.x, aimYaw: player.yaw,
        idle: (mode.kind === 'on-foot' || mode.kind === 'bench') && discreteClip === null && speed <= LOCOMOTION.idleSpeed,
        gaitDriven,
        gaitContact,
        gaitSwing,
        groundY: player.y,
        forward: this.forwardVec,
        ground,
      });
    }

    for (const side of FOOT_SIDES) this.contactNow[side] = gaitDriven && gaitContact[side] && this.feet.locked(side);
    if (legsLead && !discreteClip) this.match.remember(this.root, this.toeL, this.toeR, Number(this.feet.locked('L')) + 2 * Number(this.feet.locked('R')), dt);
    if (lowPose && !skipFootIk) this.surfaceContact(this.root, ground, player.y, 'slide', dt);
    this.gunHold.setWeapon(gesture ? null : weapon, this.assets.weapons);
    this.gunHold.setHealItem(activeHeal, this.assets.items);
    const onPhone = !!ctx.phone && carry && !gesture && !reloading && legsLead;
    const sprintPose = player.sprinting && (!trackMotion || speed > LOCOMOTION.sprintSpeed);
    this.gunHold.update(dt, carry, showHammer, hammerSwing, showHeal, aimYaw, aimPitch, sprintPose, ads, reloading, reloadProgress, this.bones.arms, this.bones.chest, this.stride.phase, legsLead ? speed : 0, this.chestAim.travelYaw);

    if (onPhone) this.handset ??= createPhonePose(this.root);
    this.handset?.update(onPhone, dt, this.bones.arms, this.bones.chest, this.bones.head, carry && !gesture);
    if (mode.kind === 'bench') this.bench(mode, this.root, this.bones.hips, this.bones.arms, this.bones.head);
    this.cabin(mode, ctx.vehicle, this.bones.hips, this.bones.arms, steerAngle, ground, ctx.passenger);

    this.fall(this.root, player, ground, dt);
    const transfer = mode.kind === 'exiting-vehicle' || (mode.kind === 'entering-vehicle' && mode.phase === 'board');
    const support = player.ragdoll ?? (!player.alive && player.grounded ? 'death' : null);
    if (!lowPose) {
      const probe = !skipFootIk && (transfer || support || gesture) ? ground : null;
      this.surfaceContact(this.root, probe, transfer && ctx.vehicle ? ctx.vehicle.air.y : player.y, support, dt);
    }
    const stepDown = !skipFootIk && (transfer || recovering || lowPose || !!support || !!gesture);
    this.shadows?.update(pose !== undefined, this.feet, this.bodyYaw, stepDown ? ground : null,
      transfer && ctx.vehicle ? ctx.vehicle.air.y : player.y);
    if (player.alive && player.chute === 'open' && !this.parachute && !this.parachuteRequested && this.bones.chest) {
      this.parachuteRequested = true;
      const chest = this.bones.chest;
      void loadParachuteAsset().then((template) => {
        if (this.disposed || !template || this.parachute) return;
        const clone = template.clone(true);
        clone.position.set(0, 0.2, -0.18);
        clone.visible = true;
        chest.add(clone);
        this.parachute = clone;
      });
    }
    if (this.parachute) {
      this.parachute.visible = player.alive && player.chute === 'open';
    }
  }

  dispose(scene: THREE.Scene): void {
    this.disposed = true;
    scene.remove(this.root);
    this.shadows?.dispose();
    this.handset?.dispose();
    this.gunHold.dispose();
    this.mixer.stopAllAction();
    for (const resource of this.owned) resource.dispose();
    this.owned.clear();
  }
}

export interface CharacterRigPool {
  readonly assets: CharacterAssets;
  getOrCreate(id: number, tintHex?: number, grounded?: boolean): CharacterRig;
  prune(activeIds: ReadonlySet<number>): void;
}

export async function createCharacterRigPool(scene: THREE.Scene): Promise<CharacterRigPool> {
  const assets = await loadCharacterAssets();
  const rigs = new Map<number, CharacterRig>();
  const contact = contactShadowTexture();
  return {
    assets,
    getOrCreate(id, tintHex, grounded) {
      let rig = rigs.get(id);
      if (!rig) {
        rig = new CharacterRig(assets, scene, tintHex, id === 1 || grounded ? contact : undefined, id);
        rigs.set(id, rig);
      }
      return rig;
    },
    prune(activeIds) {
      for (const [id, rig] of rigs) {
        if (!activeIds.has(id)) {
          rig.dispose(scene);
          rigs.delete(id);
        }
      }
    },
  };
}
