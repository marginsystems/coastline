import { createPoseInertia } from './pose-inertia.ts';
import { createTransitionClips } from './transition-clips.ts';
import { createActionLayers } from './action-layers.ts';
import { actionBank } from './action-bank.ts';
import { createPhonePose } from './phone-pose.ts';
import { createSurfaceContact } from './surface-contact.ts';
import { dressPlayer } from './appearance.ts';
import { createRoomFill, type RoomFill } from './room-fill.ts';
import { createCharacterSurface, type CharacterSurface } from './character-surface.ts';
import { selectDeathClip, selectLandingSpec, selectVaultClip, type LandingSpec } from './combat-pose.ts';
import { createLivingPose } from './living-pose.ts';
import { createFallPose, recoveryWeight } from './fall-pose.ts';
import type { ObstacleProbe } from './ragdoll-physics.ts';
import type { Physics } from '../../sim/physics.ts';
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
import { adsAimScale, adsUpperFireWeight, maxActionWeight } from './clavicle-sanitize.ts';
import { loadCharacterAssets, loadParachuteAsset, type CharacterAssets } from './character-assets.ts';
import { contactShadowTexture } from '../world/textures.ts';
import { createFootShadow } from './foot-shadow.ts';
import { createFootPlanter, type FootPlanter, type GroundProbe } from './foot-plant.ts';
import { FOOT_SIDES, type FootSide } from './gait.ts';
import { createGroundMotion } from './ground-motion.ts';
import { createGunHold, type GunHold } from './gun-hold.ts';
import { BOARDING, boardProgress, eased } from '../../sim/boarding.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { CABIN, createCabinPose, seatPoseOnVehicle } from './cabin-pose.ts';
import { canUseCarLocalBoarding, carLocalClipName, carLocalClipPhase, carLocalSeatedFit, createCarLocalBoarding } from './car-local-boarding.ts';
import { collectRigBones, type RigBones } from './ik.ts';
import { createLegsFollow, snapLegs, stepLegsFollow } from './legs-follow.ts';
import { directionPair, prefixedCycleKey, samplePhase } from './eight-way.ts';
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
  readonly shoreFloor?: number | undefined;
  readonly waterline?: number | undefined;
  readonly ground: GroundProbe | null;
  readonly obstacle?: ObstacleProbe | null;
  readonly physics?: Physics | null;
  readonly alpha?: number;
  readonly simPlayer?: PlayerState;
  readonly wetness?: number; readonly skipFootIk?: boolean; readonly useReportedMotion?: boolean; readonly culled?: boolean;
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const SEATED_SCALE = CABIN.bodyScale;
const SWIM = { chin: 0.032, maxRise: 0.99, follow: 19, up: 0.005, down: 0.08 } as const;
const AIR = { takeoff: 0.36, freeFall: 0.10, riseThreshold: 1.2, soft: 3.5, hard: 10.2, runningLand: 1.8, runningJumpSpeed: 2.0, standLandSeconds: 0.24, runLandSeconds: 0.13, blend: 18 } as const;
const BOARD_POSE = { sitFrom: 0.31, close: 0.99 } as const;
const LOCOMOTION = {
  idleSpeed: 0.14, sprintSpeed: 5.4, gaitDrivenAboveMove: 0.28,
  directionalFade: 14, baseFade: 13, crouchFade: 3.6, maxFrameTravel: 1.5,
  travelTurnRate: 11, aimTurnRate: 16, combatHoldSeconds: 1.15, minTravelYawSpeed: 0.2,
} as const;
const TRANSITION = { descend: 0.54, rise: 0.235, push: 0.133, slideRate: 14, entryRate: 13, gestureRate: 7.5 } as const;
const GESTURE = { dance: 'Dance_Loop', talk: 'Idle_Talking_Loop', fold: 'Idle_FoldArms_Loop' } as const;
const DEATH = { clip: 'Death01', floorLift: 0.079, liftStart: 0.685, liftDuration: 0.59 } as const;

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
  private readonly chestAim: ReturnType<typeof createChestAim>;
  private readonly gunHold: GunHold;
  private readonly bench: ReturnType<typeof createBenchPose>;
  private readonly transfer: ReturnType<typeof createBedTransfer>;
  private readonly inertia: ReturnType<typeof createPoseInertia>;
  private readonly transitions = createTransitionClips();
  private readonly layers: ReturnType<typeof createActionLayers>;
  private readonly actions: ReturnType<typeof actionBank>;
  private readonly surface: CharacterSurface;
  private readonly roomFill: RoomFill;
  private readonly life: ReturnType<typeof createLivingPose>;
  private handset?: ReturnType<typeof createPhonePose>;
  private readonly surfaceContact: ReturnType<typeof createSurfaceContact>;
  private readonly fall: ReturnType<typeof createFallPose>;
  private readonly cabin: ReturnType<typeof createCabinPose>;
  private readonly carLocal: ReturnType<typeof createCarLocalBoarding>;
  private wasCarLocal = false;
  private readonly legActions: ReturnType<typeof actionBank>;
  private readonly adsLegActions: ReturnType<typeof actionBank>;
  private readonly weights = new Map<THREE.AnimationAction, number>();
  private readonly targets = new Map<THREE.AnimationAction, number>();
  private readonly playing = new Set<THREE.AnimationAction>();
  private wasCulled = false;
  private parachute: THREE.Object3D | null;
  private parachuteRequested = false;
  private disposed = false;
  private readonly stridePose = createStridePose();
  private readonly stride = createStride();
  private readonly legs = createLegsFollow(0);
  private readonly phaseDriven = new Map<THREE.AnimationAction, string>();
  private lastRootX = 0;
  private lastRootZ = 0;
  private bodyYaw = 0;
  private primedYaw = false;
  private jumpTimer = 0;
  private combatHold = 0;
  private buoyancy = 0;
  private readonly swimmer = new THREE.Vector3();
  private landTimer = 0;
  private landDuration: number = AIR.standLandSeconds;
  private landSpec: LandingSpec = { clip: 'jump_land', duration: AIR.standLandSeconds, weight: 0.42, fullBody: false, trimEnd: 0.5 };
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
    this.model = assets.instance(this.owned, seed === 1);
    dressPlayer(this.model, seed, tintHex);
    this.surface = createCharacterSurface(this.model);
    this.roomFill = createRoomFill(this.model);
    receiveBuildingSun(this.model, true);
    poseOncePerTick(this.model);
    this.root.add(this.model);
    scene.add(this.root);

    this.bones = collectRigBones(this.model);
    this.root.updateMatrixWorld(true);
    this.chestAim = createChestAim(this.bones.chest);
    this.mixer = new THREE.AnimationMixer(this.model);

    this.actions = actionBank(this.mixer, assets.clips, this.phaseDriven, assets.motions);
    this.inertia = createPoseInertia(this.model);
    this.layers = createActionLayers(this.actions);
    this.legActions = actionBank(this.mixer, assets.legsClips, this.phaseDriven, assets.motions);
    this.adsLegActions = actionBank(this.mixer, assets.adsLegsClips, this.phaseDriven, assets.motions);

    this.feet = createFootPlanter(this.model);
    this.cabin = createCabinPose(this.model);
    this.carLocal = createCarLocalBoarding(this.model);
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

  refreshAppearance(): void { this.surface.resync(); }
  kickGun(amount: number): void { this.gunHold.kick(amount); this.combatHold = LOCOMOTION.combatHoldSeconds; }
  muzzleWorld(out: THREE.Vector3): THREE.Vector3 { return this.gunHold.muzzleWorld(out); }

  update(ctx: CharacterUpdateContext): void {
    const { dt, simDt = dt, player, weapon, activeHeal, hammerActive, hammerSwing, ads, reloading, reloadProgress = 0, openingChest, consuming, steerAngle, ground, skipFootIk = false, useReportedMotion = false, culled = false } = ctx;
    const groundY = ctx.shoreFloor ?? player.y;
    if (culled) {
      if (player.jumpEvent) player.jumpEvent = false;
      if (player.landSpeed > 0) player.landSpeed = 0;
      this.lastRootX = player.x;
      this.lastRootZ = player.z;
      this.root.position.set(player.x, groundY, player.z);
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
    const respawned = player.alive && this.lastDiscreteKey.startsWith('death-');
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
      if (player.mode.kind === 'on-foot' && this.lastModeKind !== 'exiting-vehicle') this.feet.replant();
      this.lastModeKind = player.mode.kind;
    }

    const mode = player.mode;
    const gesture = mode.kind === 'on-foot' && player.alive && !hammerActive && !player.ragdoll ? player.gesture : null;
    const trackMotion = !player.platform && !useReportedMotion && mode.kind === 'on-foot' && player.alive && player.grounded
      && !player.sliding && !player.mantle && !player.ragdoll && !player.swimming && player.chute === 'none';
    const move = this.groundMotion.update(simDt, player, trackMotion);
    const speed = Math.hypot(move.x, move.z);

    const touchdown = player.landSpeed;
    if (player.jumpEvent) {
      this.jumpTimer = AIR.takeoff;
      player.jumpEvent = false;
    }
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    if (player.landSpeed > AIR.soft && player.grounded) {
      this.landSpec = selectLandingSpec(player.landSpeed, speed, weapon !== null && this.assets.hasRifleClips, (n) => this.actions.has(n));
      this.landDuration = this.landSpec.duration;
      this.landTimer = this.landDuration;
      player.landSpeed = 0;
    } else if (player.landSpeed > 0) player.landSpeed = 0;
    this.landTimer = Math.max(0, this.landTimer - dt);
    this.surface.update(mode.kind === 'driving' ? 0 : (ctx.wetness ?? 0), dt, snap);
    this.roomFill.update(player.x, groundY, player.z, dt, snap);

    const useCarLocal = canUseCarLocalBoarding(mode, ctx.vehicle, Boolean(ctx.passenger), (n) => this.actions.has(n));
    let targetScale = 1;
    if (useCarLocal) {
      targetScale = 1 + (SEATED_SCALE - 1) * carLocalSeatedFit(mode);
    } else if (mode.kind === 'driving') targetScale = SEATED_SCALE;
    else if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
      targetScale = 1 + (SEATED_SCALE - 1) * eased((boardProgress(mode) - BOARDING.boardSlideStart) / (BOARDING.seatedAt - BOARDING.boardSlideStart));
    } else if (mode.kind === 'exiting-vehicle') {
      targetScale = SEATED_SCALE + (1 - SEATED_SCALE) * eased((mode.progress - BOARDING.exitSlideStart) / (1 - BOARDING.exitSlideStart));
    }
    this.currentScale = useCarLocal ? targetScale : this.currentScale + (targetScale - this.currentScale) * (snap ? 1 : approach(16, dt));
    this.root.scale.setScalar(this.currentScale);
    const drivingVehicle = mode.kind === 'driving' && ctx.vehicle && ctx.vehicle.id === mode.vehicleId ? ctx.vehicle : undefined;
    if (drivingVehicle) seatPoseOnVehicle(drivingVehicle, Boolean(ctx.passenger), this.root.position, this.root.rotation);
    else this.root.position.set(player.x, groundY, player.z);

    const exit = mode.kind === 'exiting-vehicle' && !useCarLocal && !skipFootIk && mode.progress > BOARDING.exitGroundedFrom ? mode : undefined;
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

    const carry = !recovering && mode.kind === 'on-foot' && player.alive && !player.ragdoll && !hammerActive && player.chute === 'none' && !player.swimming && !player.mantle && !openingChest && !consuming;
    const armedOnFoot = carry && !gesture && weapon !== null;
    if (armedOnFoot && (ads || reloading || this.gunHold.recoil > 0.01 || Math.abs(ctx.recoilPitch ?? 0) > 0.001)) {
      this.combatHold = LOCOMOTION.combatHoldSeconds;
    } else {
      this.combatHold = Math.max(0, this.combatHold - dt);
    }
    const combatStrafe = armedOnFoot && (ads || reloading || this.combatHold > 0 || player.crouched);
    const orientToTravel = legsLead && !combatStrafe && mode.kind !== 'bench';

    const dx = player.x - this.lastRootX, dz = player.z - this.lastRootZ;
    const frameTravel = player.platform ? speed * simDt : Math.hypot(dx, dz);
    if (player.platform && !snap) this.feet.carry(dx - move.x * simDt, dz - move.z * simDt);
    this.lastRootX = player.x;
    this.lastRootZ = player.z;
    const moveYaw = speed > LOCOMOTION.minTravelYawSpeed ? Math.atan2(move.x, move.z) : this.bodyYaw;

    if (legsLead) {
      if (orientToTravel) {
        if (speed > LOCOMOTION.minTravelYawSpeed) {
          this.bodyYaw = wrapAngle(this.bodyYaw + wrapAngle(moveYaw - this.bodyYaw) * approach(LOCOMOTION.travelTurnRate, dt));
        } else if (armedOnFoot) {
          this.bodyYaw = wrapAngle(this.bodyYaw + wrapAngle(player.yaw - this.bodyYaw) * approach(LOCOMOTION.aimTurnRate, dt));
        }
        snapLegs(this.legs, this.bodyYaw);
      } else {
        const moving = speed > LOCOMOTION.idleSpeed;
        stepLegsFollow(this.legs, player.yaw, moving || mode.kind === 'bench', dt, player.yaw);
        this.bodyYaw = this.legs.yaw;
      }
    } else {
      const yawRate = mode.kind === 'driving' ? 28 : 14;
      const airGoal = !player.grounded && !combatStrafe && speed > LOCOMOTION.minTravelYawSpeed ? moveYaw : player.yaw;
      this.bodyYaw = wrapAngle(this.bodyYaw + wrapAngle(airGoal - this.bodyYaw) * approach(yawRate, dt));
      if (standingUp && ctx.vehicle) this.bodyYaw = wrapAngle(this.bodyYaw + wrapAngle(ctx.vehicle.car.yaw - this.bodyYaw) * standingUp);
      if (useCarLocal && ctx.vehicle && ((mode.kind === 'exiting-vehicle' && mode.progress > 0.9) || (mode.kind === 'entering-vehicle' && boardProgress(mode) > 0.9))) {
        this.bodyYaw = ctx.vehicle.car.yaw;
      }
      snapLegs(this.legs, this.bodyYaw);
    }
    if (drivingVehicle) { this.bodyYaw = drivingVehicle.car.yaw; snapLegs(this.legs, this.bodyYaw); }
    else if (mode.kind === 'driving' && ctx.vehicle) { this.root.rotation.order = 'YXZ'; this.root.rotation.set(ctx.vehicle.air.pitch ?? 0, this.bodyYaw, ctx.vehicle.air.roll ?? 0); }
    else { this.root.rotation.order = 'XYZ'; this.root.rotation.set(0, this.bodyYaw, 0); }

    const useRiflePack = armedOnFoot && this.assets.hasRifleClips;
    const prefix: '' | 'rifle_' = useRiflePack && !orientToTravel ? 'rifle_' : '';

    if ((strideActive && !lowPose) || recovering) {
      this.stride.advance(dt, {
        speed,
        travelled: frameTravel > LOCOMOTION.maxFrameTravel ? 0 : frameTravel,
        moveYaw,
        aimYaw: player.yaw,
        facingYaw: this.bodyYaw,
        orientToTravel,
        crouch: player.crouched,
        sprinting: player.sprinting,
        wishing: player.wishing,
        walking: player.walking,
        ads,
        motions: this.assets.motions,
        prefix,
      }, this.assets.gait, { stand: this.assets.standStance, crouch: this.assets.crouchStance });
    }

    const targets = this.targets;
    targets.clear();
    const addTarget = (act: THREE.AnimationAction | undefined, w: number): void => {
      if (act && w > 0.001) targets.set(act, (targets.get(act) ?? 0) + w);
    };

    const showHammer = !recovering && mode.kind === 'on-foot' && player.alive && !player.ragdoll && (hammerActive || hammerSwing > 0) && player.chute === 'none' && !player.swimming && !player.mantle && !openingChest && !consuming;
    const showHeal = mode.kind === 'on-foot' && player.alive && !player.ragdoll && consuming && activeHeal !== null;
    let discreteClip: string | null = null;
    let discreteRestartKey = '';

    if (player.ragdoll && (player.alive || !player.grounded)) {
      const getUpClip = this.actions.has('get_up') ? 'get_up' : this.actions.has('LayToIdle') ? 'LayToIdle' : 'Idle_Loop';
      discreteClip = recoveryWeight(player, player.ragdoll) > 0 ? getUpClip : 'Idle_Loop';
      discreteRestartKey = 'fall-' + discreteClip;
    } else if (!player.alive) {
      discreteClip = selectDeathClip(player, (n) => this.actions.has(n));
      discreteRestartKey = 'death-' + discreteClip;
    } else if (mode.kind === 'driving') {
      discreteClip = 'Driving_Loop';
      discreteRestartKey = 'driving';
    } else if (useCarLocal) {
      discreteClip = carLocalClipName(mode, Boolean(ctx.passenger));
      discreteRestartKey = `car-local-${discreteClip}-${'vehicleId' in mode ? mode.vehicleId : 0}`;
    } else if (mode.kind === 'entering-vehicle' && mode.phase === 'eject') {
      discreteClip = this.actions.has('Interact') ? 'Interact' : 'idle';
      discreteRestartKey = `eject-occupant-${mode.vehicleId}`;
    } else if (mode.kind === 'entering-vehicle' && mode.phase === 'board') {
      if (boardProgress(mode) < BOARD_POSE.sitFrom) {
        discreteClip = this.actions.has('idle') ? 'idle' : 'Interact';
        discreteRestartKey = `board-interact-${mode.vehicleId}`;
      } else {
        discreteClip = this.actions.has('car_sit_enter') ? 'car_sit_enter' : 'Sitting_Enter';
        discreteRestartKey = `board-sit-${mode.vehicleId}`;
      }
    } else if (mode.kind === 'exiting-vehicle') {
      discreteClip = this.actions.has('car_sit_exit') ? 'car_sit_exit' : 'Sitting_Exit';
      discreteRestartKey = `exit-${mode.vehicleId}`;
    } else if (gesture && this.actions.has(GESTURE[gesture])) {
      discreteClip = GESTURE[gesture];
      discreteRestartKey = gesture;
    } else if (player.chute !== 'none') {
      discreteClip = 'Jump_Loop';
      discreteRestartKey = 'chute';
    } else if (player.mantle) {
      discreteClip = selectVaultClip(player.mantle.vault, player.mantle.peakY, (n) => this.actions.has(n));
      discreteRestartKey = 'mantle-' + discreteClip;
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
    } else if (openingChest && (this.actions.has('chest_open') || this.actions.has('Chest_Open'))) {
      discreteClip = this.actions.has('chest_open') ? 'chest_open' : 'Chest_Open';
      discreteRestartKey = 'chest';
    } else if (consuming && (this.actions.has('drink_heal') || this.actions.has('Consume'))) {
      discreteClip = this.actions.has('drink_heal') ? 'drink_heal' : 'Consume';
      discreteRestartKey = 'consume';
    } else if (this.landTimer > 0 && this.landSpec.fullBody && onGround && !player.crouched && this.actions.has(this.landSpec.clip)) {
      discreteClip = this.landSpec.clip;
      discreteRestartKey = 'land-' + discreteClip;
    } else if (!player.grounded && (this.jumpTimer > 0 || player.airTime > AIR.freeFall)) {
      if (this.jumpTimer > 0 && player.vy > AIR.riseThreshold) {
        discreteClip = useRiflePack && this.actions.has('rifle_jump_start') ? 'rifle_jump_start'
          : speed > AIR.runningJumpSpeed && this.actions.has('jump_run') ? 'jump_run' : 'jump_start';
        discreteRestartKey = 'jump-rise';
      } else {
        discreteClip = useRiflePack && this.actions.has('rifle_jump_loop') ? 'rifle_jump_loop' : 'jump_loop';
        discreteRestartKey = 'jump-fall';
      }
    }

    const gesturing = gesture !== null || Object.hasOwn(GESTURE, this.lastDiscreteKey);
    const tr = this.transitions.update({ dt, active: legsLead && !discreteClip && !gesture && !recovering && mode.kind === 'on-foot', snap, crouched: player.crouched, wishing: player.wishing, speed, bodyYaw: this.bodyYaw, moveYaw, orientToTravel, useRiflePack });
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
      addTarget(this.actions.get('idle') ?? this.actions.get('Idle_Loop'), idle);
      this.root.rotation.y = (1 - turn) * Math.PI / 2;
      this.lastDiscreteKey = 'recovery';
    } else if (discreteClip) {
      const act = this.actions.get(discreteClip);
      if (act && discreteRestartKey !== this.lastDiscreteKey) {
        act.paused = false;
        act.reset();
        if (discreteClip === 'Slide_Exit') act.time = TRANSITION.push;
        act.play();
        this.playing.add(act);
      }
      if (act && player.mantle && discreteRestartKey.startsWith('mantle-')) {
        act.paused = true;
        act.time = act.getClip().duration * clamp(player.mantle.t / player.mantle.dur, 0, BOARD_POSE.close);
      } else if (act && discreteRestartKey.startsWith('land-')) {
        act.paused = true;
        act.time = act.getClip().duration * clamp(1 - this.landTimer / Math.max(0.05, this.landDuration), 0, 1) * this.landSpec.trimEnd;
      }
      if (act && (discreteClip === 'LayToIdle' || discreteClip === 'get_up') && player.ragdoll) {
        act.paused = true;
        act.time = act.getClip().duration * recoveryWeight(player, player.ragdoll);
      }
      if (act && useCarLocal) {
        act.paused = true;
        act.time = act.getClip().duration * clamp(carLocalClipPhase(mode), 0, BOARD_POSE.close);
      } else if (act && ((mode.kind === 'entering-vehicle' && mode.phase === 'board') || mode.kind === 'exiting-vehicle')) {
        const pgr = mode.kind === 'exiting-vehicle'
          ? (mode.progress - BOARDING.exitSlideStart) / (1 - BOARDING.exitSlideStart)
          : discreteClip === 'Interact' || discreteClip === 'idle' ? boardProgress(mode)
          : (boardProgress(mode) - BOARD_POSE.sitFrom) / (BOARDING.seatedAt - BOARD_POSE.sitFrom);
        const clipU = discreteClip === 'car_sit_enter' ? 0.14 + clamp(pgr, 0, 1) * 0.84
          : clamp(pgr, 0, BOARD_POSE.close);
        act.paused = true;
        act.time = act.getClip().duration * clipU;
      }
      addTarget(act, 1);
      this.lastDiscreteKey = discreteRestartKey;
    } else {
      this.lastDiscreteKey = '';
      const moveWeight = this.stride.move;
      gaitDriven = moveWeight > LOCOMOTION.gaitDrivenAboveMove;
      for (const side of FOOT_SIDES) {
        gaitContact[side] = this.stride.contact[side];
        gaitSwing[side] = this.stride.swing[side];
      }

      const idleName = player.crouched
        ? (useRiflePack ? 'rifle_crouch_idle' : this.actions.has('crouch_idle') ? 'crouch_idle' : 'Crouch_Idle_Loop')
        : useRiflePack
          ? (ads ? (this.actions.has('rifle_ads_idle') ? 'rifle_ads_idle' : 'rifle_aim_idle') : combatStrafe ? 'rifle_aim_idle' : 'rifle_idle')
          : (this.actions.has('idle') ? 'idle' : 'Idle_Loop');

      const useLegSplit = armedOnFoot && !useRiflePack;
      const useAdsSplit = useRiflePack && ads && !reloading && this.adsLegActions.has(idleName);
      const moveMap = useLegSplit ? this.legActions : useAdsSplit ? this.adsLegActions : this.actions;
      const landAct = this.landTimer > 0 && !this.landSpec.fullBody ? this.actions.get(this.landSpec.clip) : undefined;
      let landWeight = 0;
      if (landAct) {
        const u = clamp(1 - this.landTimer / Math.max(0.05, this.landDuration), 0, 1);
        landAct.paused = true;
        landAct.time = u * Math.min(landAct.getClip().duration * this.landSpec.trimEnd, 0.36);
        landWeight = Math.sin(Math.PI * u) * this.landSpec.weight;
        addTarget(landAct, landWeight);
      }
      const trAct = tr.clip && tr.weight > 0.01 && landWeight < 0.05 ? (moveMap.get(tr.clip) ?? this.actions.get(tr.clip)) : undefined;
      const trWeight = trAct ? tr.weight : 0;
      if (trAct) {
        trAct.paused = true;
        trAct.time = tr.phase * trAct.getClip().duration;
        addTarget(trAct, trWeight);
      }
      const locoScale = Math.max(0, 1 - landWeight - trWeight);
      const aimScale = adsAimScale(useAdsSplit, Boolean(trAct && tr.clip && this.adsLegActions.has(tr.clip)), landWeight, locoScale);
      addTarget(moveMap.get(idleName) ?? this.actions.get(idleName) ?? this.actions.get('Idle_Loop'), (1 - moveWeight) * locoScale);

      if (orientToTravel) {
        for (const tier of GAITS) {
          const amount = moveWeight * locoScale * (this.stride.tierWeights[tier] ?? 0);
          if (!amount) continue;
          const key = prefixedCycleKey('', tier, 'F');
          addTarget(moveMap.get(key), amount);
        }
      } else {
        const { a, b, weight } = directionPair(Math.atan2(this.stride.cycle.x, this.stride.cycle.z));
        for (const tier of GAITS) {
          const amount = moveWeight * locoScale * (this.stride.tierWeights[tier] ?? 0);
          if (!amount) continue;
          const keyA = prefixedCycleKey(prefix, tier, a.name);
          const keyB = prefixedCycleKey(prefix, tier, b.name);
          addTarget(moveMap.get(keyA) ?? moveMap.get(prefixedCycleKey('', tier, a.name)), amount * (1 - weight));
          addTarget(moveMap.get(keyB) ?? moveMap.get(prefixedCycleKey('', tier, b.name)), amount * weight);
        }
      }

      if (showHammer && hammerSwing > 0 && this.actions.has('hammer_swing')) {
        const swingAct = this.actions.get('hammer_swing_torso');
        const swingU = clamp(1 - hammerSwing / 0.36, 0, 1);
        if (swingAct) { swingAct.paused = true; swingAct.time = swingU * swingAct.getClip().duration; addTarget(swingAct, Math.sin(Math.PI * swingU) * 0.85); }
      } else if (useRiflePack && (reloading || this.gunHold.recoil > 0.05)) {
        const fireWeight = Math.min(0.65, this.gunHold.recoil);
        if (useAdsSplit) addTarget(this.actions.get(idleName + '_aim'), aimScale);
        const upperKey = reloading
          ? (player.crouched ? 'rifle_reload_crouch' : speed > 2.8 ? 'rifle_reload_run' : speed > 0.4 ? 'rifle_reload_walk' : 'rifle_reload')
          : 'rifle_fire';
        const upper = this.actions.get(upperKey + '_arms');
        if (upper && reloading) {
          upper.paused = true;
          upper.time = reloadProgress * upper.getClip().duration;
        }
        addTarget(upper, adsUpperFireWeight(reloading, useAdsSplit, aimScale, fireWeight));
      } else if (useAdsSplit) {
        addTarget(this.actions.get(idleName + '_aim'), aimScale);
      } else if (useLegSplit) {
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
    const isAir = discreteRestartKey === 'jump-rise' || discreteRestartKey === 'jump-fall';
    const crouchKey = useRiflePack ? 'rifle_crouch_idle' : this.actions.has('crouch_idle') ? 'crouch_idle' : 'Crouch_Idle_Loop';
    const crouchW = maxActionWeight(this.weights, this.actions.get(crouchKey), this.legActions.get(crouchKey), this.adsLegActions.get(crouchKey));
    const crouchShift = (player.crouched && crouchW < 0.98) || (!player.crouched && crouchW > 0.02);
    const carLocalTransition = useCarLocal || this.wasCarLocal;
    this.wasCarLocal = useCarLocal;
    const fade = snap || carLocalTransition ? 1 : approach(lowPose ? slideRate : gesturing ? TRANSITION.gestureRate : isAir ? AIR.blend : crouchShift ? LOCOMOTION.crouchFade : LOCOMOTION.baseFade, dt);
    for (const act of targets.keys()) if (!this.weights.has(act)) this.weights.set(act, 0);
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
        act.time = samplePhase(motion, this.stride.phase, this.stride.cycle.duty, this.assets.motions) * act.getClip().duration;
      }
    }

    this.mixer.update(dt);
    const nextPose = discreteRestartKey || (combatStrafe ? 'combat' : gaitDriven ? 'move' : 'idle');
    this.inertia(dt, nextPose, snap || skipFootIk || recovering || !strideActive || lowPose);
    if (!player.alive && discreteClip === DEATH.clip) {
      const clipTime = this.actions.get(DEATH.clip)?.time ?? 0;
      const settled = clamp((clipTime - DEATH.liftStart) / DEATH.liftDuration, 0, 1);
      this.root.position.y += DEATH.floorLift * settled;
    }

    const canPlant = !discreteClip || discreteRestartKey === 'consume' || discreteRestartKey === 'chest';
    const pose = exit || (legsLead && !skipFootIk && canPlant) ? this.stridePose : undefined;
    this.stridePose.update(dt, this.stride, player.crouched || lowPose, snap || lowPose, gaitDriven, exit, 0);
    if (this.bones.hips) {
      pose?.placeHips(this.root, this.bones.hips, this.landTimer / Math.max(0.05, this.landDuration), exit ? standingUp : 1);
      const leanActive = !gesture && legsLead;
      this.lean.apply(dt, { vx: move.x, vz: move.z, yaw: this.bodyYaw, active: leanActive, ads }, this.bones.hips);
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
        bodyYaw: this.bodyYaw,
        airborne: isAir,
        active: aimActive,
        snap,
        influence: waking ? eased((progress - RECOVERY.settle) / (1 - RECOVERY.settle)) : 1,
        yaw: aimYaw,
        pitch: aimPitch,
        armed: armedOnFoot,
        combatAim: combatStrafe || (armedOnFoot && (ads || reloading || speed < 0.25)),
        ads,
        crouched: player.crouched,
        reload: reloading ? Math.sin(Math.PI * reloadProgress) : 0,
        kick: this.gunHold.recoil,
      }, this.bones.spines, this.bones.head);
    }

    const idle = (mode.kind === 'driving' || (legsLead && !discreteClip && !gesture && speed < LOCOMOTION.idleSpeed)) && !reloading;
    this.life(this.root, this.bones, player, dt, speed, idle, ads || reloading || this.gunHold.recoil > 0,
      !lowPose && !armedOnFoot && !showHammer && !showHeal && !gesture && !openingChest && !consuming && !ctx.phone,
      touchdown, this.landTimer / Math.max(0.05, this.landDuration));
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
    this.feet.capture(pose);
    const plantActive =
      !skipFootIk && !recovering && !lowPose && !player.ragdoll && !useCarLocal && (
        (mode.kind === 'on-foot' && player.alive && player.grounded && !player.sliding && !player.mantle && !player.swimming && player.chute === 'none')
        || mode.kind === 'bench' || standingUp > 0
        || (mode.kind === 'entering-vehicle' && (mode.phase === 'approach' || mode.phase === 'eject' || (mode.phase === 'board' && boardProgress(mode) <= BOARDING.boardSlideStart)))
      );
    this.forwardVec.set(Math.sin(this.bodyYaw), 0, Math.cos(this.bodyYaw));
    if (skipFootIk) this.feet.replant();
    else {
      this.feet.update(dt, {
        active: plantActive,
        travelYaw: moveYaw,
        speed,
        lateral: this.stride.cycle.x,
        aimYaw: player.yaw,
        bodyYaw: this.bodyYaw,
        idle: (((mode.kind === 'on-foot' || mode.kind === 'bench') && discreteClip === null && speed <= LOCOMOTION.idleSpeed && !tr.turning && tr.weight <= 0.15) || standingUp > 0),
        gaitDriven,
        gaitContact,
        gaitSwing,
        groundY,
        forward: this.forwardVec,
        ground,
      });
    }

    for (const side of FOOT_SIDES) this.contactNow[side] = gaitDriven && gaitContact[side] && this.feet.locked(side);
    if (lowPose && !skipFootIk) this.surfaceContact(this.root, ground, groundY, 'slide', dt);
    this.gunHold.setWeapon(gesture ? null : weapon, this.assets.weapons);
    this.gunHold.setHealItem(activeHeal, this.assets.items);
    const onPhone = !!ctx.phone && carry && !gesture && !reloading && legsLead;
    const sprintPose = !combatStrafe && (player.sprinting || speed > LOCOMOTION.sprintSpeed);
    const gunYaw = combatStrafe || ads || reloading || speed < 0.25 ? aimYaw : this.bodyYaw;
    const gunPitch = combatStrafe || ads || reloading || speed < 0.25 ? aimPitch : 0;
    this.gunHold.update(dt, carry, showHammer, hammerSwing, showHeal, gunYaw, gunPitch, sprintPose, ads, reloading, reloadProgress, this.bones.arms, this.bones.chest, this.stride.phase, legsLead ? speed : 0, 0, this.bones.head);

    if (onPhone) this.handset ??= createPhonePose(this.root);
    this.handset?.update(onPhone, dt, this.bones.arms, this.bones.chest, this.bones.head, carry && !gesture);
    if (mode.kind === 'bench') this.bench(mode, this.root, this.bones.hips, this.bones.arms, this.bones.head);
    if (useCarLocal && ctx.vehicle) {
      this.carLocal(this.root, mode, ctx.vehicle, this.bones.hips, this.bones.arms, steerAngle, ground, Boolean(ctx.passenger));
    } else {
      this.cabin(mode, ctx.vehicle, this.bones.hips, this.bones.arms, steerAngle, ground, ctx.passenger);
    }

    this.fall(this.root, player, ground, ctx.physics ? simDt : dt, ctx.obstacle ?? null, ctx.physics ?? null, ctx.alpha ?? 1, ctx.simPlayer);
    const transfer = mode.kind === 'exiting-vehicle' || (mode.kind === 'entering-vehicle' && mode.phase === 'board');
    const support = player.ragdoll ?? (!player.alive && player.grounded ? 'death' : null);
    if (!lowPose) {
      const probe = !skipFootIk && (transfer || support || gesture) ? ground : null;
      this.surfaceContact(this.root, probe, transfer && ctx.vehicle ? ctx.vehicle.air.y : groundY, support, dt);
    }
    if (recovering || mode.kind === 'exiting-vehicle') this.feet.snapshot();
    const stepDown = !skipFootIk && (transfer || recovering || lowPose || !!support || !!gesture);
    this.shadows?.update(pose !== undefined, this.feet, this.bodyYaw, stepDown ? ground : null,
      transfer && ctx.vehicle ? ctx.vehicle.air.y : groundY);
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
    this.disposed = true; this.fall.dispose(); scene.remove(this.root);
    this.shadows?.dispose(); this.handset?.dispose(); this.gunHold.dispose();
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
