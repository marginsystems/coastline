import { BTN, withSlot, type InputFrame, type SimCommand } from '../sim/input.ts';
import { clamp, wrapAngle } from '../sim/math.ts';

export const INPUT_TUNE = {
  mouseSensitivity: 0.0038,
  adsSensitivityShare: 0.72,
  pitchMin: -1.32,
  pitchMax: 1.32,
  maxLockRejects: 2,
  maxQueuedCommands: 16,
  wheelDeadzonePx: 4,
  wheelSwapCooldownMs: 180,
  maxMouseDeltaPx: 240,
  driveCursorUnhidePx: 4,
} as const;

const DRIVE_CAPTURE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight']);

export function sanitizeMouseDelta(dx: number, dy: number): { readonly dx: number; readonly dy: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { dx: 0, dy: 0 };
  if (Math.abs(dx) > INPUT_TUNE.maxMouseDeltaPx || Math.abs(dy) > INPUT_TUNE.maxMouseDeltaPx) {
    return { dx: 0, dy: 0 };
  }
  return { dx, dy };
}

export function stepWheelSwap(
  deltaY: number,
  nowMs: number,
  lastEventMs: number,
): { readonly swap: boolean; readonly lastEventMs: number } {
  if (Math.abs(deltaY) <= INPUT_TUNE.wheelDeadzonePx) return { swap: false, lastEventMs };
  return { swap: nowMs - lastEventMs >= INPUT_TUNE.wheelSwapCooldownMs, lastEventMs: nowMs };
}

export interface DriveLook {
  readonly pixelsX: number;
  readonly pixelsY: number;
  readonly back: boolean;
}

export interface Controls {
  yaw: number;
  pitch: number;
  readonly locked: boolean;
  sensitivity: number;
  readonly lookBehind: boolean;
  readonly freeLookActive: boolean;
  freeLookYaw: number;
  freeLookPitch: number;
  readonly lastClickWasLock: boolean;
  onWeaponSwap(handler: () => void): void;
  queueCommand(cmd: SimCommand): void;
  sample(active: boolean, ads: boolean, driving: boolean, takeCommand?: boolean): InputFrame;
  readDriveLook(): DriveLook;
  look(dx: number, dy: number): void;
  requestLock(canvas: HTMLCanvasElement): void;
}

export function createControls(
  win: Window,
  canvas: HTMLCanvasElement,
  canSwapShoulder?: () => boolean,
  building?: () => boolean,
  boarding?: () => boolean,
  canLock?: () => boolean,
): Controls {
  const keys = new Set<string>();
  let mouseLeft = false;
  let mouseRight = false;
  const keyZoom = () => keys.has('KeyV') && !lastDriving && !building?.();
  let yaw = 0;
  let pitch = -0.06;
  let freeLookYaw = 0;
  let freeLookPitch = 0;
  let locked = false;
  let sensitivity = 1;
  let everLocked = false;
  let softLockTried = false;
  let driveCursorHidden = false;
  let hiddenAnchorX: number | null = null;
  let hiddenAnchorY: number | null = null;
  let lastLockedClass = false;
  let lastHiddenClass = false;
  let shoulderLeft = false;
  let lastDriving = true;
  let lockAttempted = false;
  let lockRejects = 0;
  let lastClickWasLock = false;
  let driveLookX = 0;
  let driveLookY = 0;
  let lastClientX: number | null = null;
  let lastClientY: number | null = null;

  let jumpEdge = false;
  let crouchEdge = false;
  let reloadEdge = false;
  let interactFEdge = false;
  let interactEEdge = false;
  let fireEdge = false;
  let swapEdge = false;
  let actionEdges = 0;
  let slotEdge = 0;
  let lastWheelEventMs = -Infinity;
  const weaponSwapHandlers: (() => void)[] = [];
  const cmdQueue: SimCommand[] = [];

  const syncCanvasCursor = (): void => {
    const allowLock = canLock ? canLock() : true;
    const nextLocked = locked;
    const nextHidden = !locked && driveCursorHidden && lastDriving && allowLock;
    if (nextLocked !== lastLockedClass) {
      lastLockedClass = nextLocked;
      canvas.classList?.toggle('pointer-locked', nextLocked);
      win.document.body?.classList?.toggle('pointer-locked', nextLocked);
    }
    if (nextHidden !== lastHiddenClass) {
      lastHiddenClass = nextHidden;
      canvas.classList?.toggle('drive-cursor-hidden', nextHidden);
    }
  };

  const markLockRejected = (): void => {
    if (!lockAttempted) return;
    lockAttempted = false;
    lockRejects = everLocked ? lockRejects + 1 : INPUT_TUNE.maxLockRejects;
  };

  const requestLock = (target: HTMLCanvasElement): void => {
    if (win.document.pointerLockElement !== target && typeof target.requestPointerLock === 'function') {
      void Promise.resolve(target.requestPointerLock()).then(() => {
        if (win.document.pointerLockElement !== target) markLockRejected();
      }, markLockRejected);
    }
  };

  const isTextField = (target: EventTarget | null): boolean =>
    (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement) ||
    (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement);

  win.addEventListener('keydown', (e) => {
    if (isTextField(e.target)) return;
    const code = e.code;
    if (code === 'Tab' && locked && (canSwapShoulder ? canSwapShoulder() : !lastDriving)) {
      e.preventDefault();
      if (!keys.has(code)) shoulderLeft = !shoulderLeft;
      keys.add(code);
      return;
    }
    if ((code === 'KeyQ' || code === 'KeyR' || code === 'KeyE') && (building?.() || e.repeat)) return;
    const fresh = !keys.has(code);
    keys.add(code);
    if (!fresh) return;
    const allowLock = canLock ? canLock() : true;
    if (lastDriving && allowLock && DRIVE_CAPTURE_KEYS.has(code)) {
      if (!locked && !everLocked && !softLockTried && typeof canvas.requestPointerLock === 'function') {
        softLockTried = true;
        void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
      }
      if (!locked) {
        driveCursorHidden = true;
        hiddenAnchorX = lastClientX;
        hiddenAnchorY = lastClientY;
        syncCanvasCursor();
      }
    }
    if (code === 'Space') jumpEdge = true;
    else if (code === 'KeyC' || code === 'ControlLeft') crouchEdge = true;
    else if (code === 'KeyR') reloadEdge = true;
    else if (code === 'KeyF') interactFEdge = true;
    else if (code === 'KeyE') interactEEdge = true;
    else if (code === 'KeyQ') swapEdge = true;
    else if (code === 'KeyY' && (canSwapShoulder ? canSwapShoulder() : !lastDriving)) shoulderLeft = !shoulderLeft;
    else if (code === 'Digit0') actionEdges |= BTN.HOLSTER_P;
    else if (code === 'KeyI') actionEdges |= BTN.WALK_P;
    else if (code === 'KeyG') actionEdges |= BTN.DANCE_P;
    else if (code === 'KeyK') actionEdges |= BTN.TALK_P;
    else if (code === 'KeyL') actionEdges |= BTN.FOLD_P;
    else if (code === 'Digit1') slotEdge = 1;
    else if (code === 'Digit2') slotEdge = 2;
    else if (code === 'Digit3') slotEdge = 3;
    else if (code === 'Digit4') slotEdge = 4;
    else if (code === 'Digit5') slotEdge = 5;
    else if (code === 'Digit6') slotEdge = 6;
    else if (code === 'Digit7') slotEdge = 7;
  });

  win.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  win.addEventListener('blur', () => {
    keys.clear();
    mouseLeft = false;
    mouseRight = false;
    driveCursorHidden = false;
    lastClientX = null;
    lastClientY = null;
    syncCanvasCursor();
  });

  canvas.addEventListener('mousedown', (e) => {
    lastClickWasLock = false;
    const allowLock = canLock ? canLock() : true;
    if (e.button === 0) {
      const canTryLock = allowLock && typeof canvas.requestPointerLock === 'function'
        && (lastDriving
          ? (lockAttempted || everLocked || lockRejects < INPUT_TUNE.maxLockRejects)
          : (lockAttempted || lockRejects < INPUT_TUNE.maxLockRejects));
      if (!locked && canTryLock) {
        if (!lockAttempted) {
          lockAttempted = true;
          requestLock(canvas);
        }
        lastClickWasLock = true;
        return;
      }
      if (lastDriving) return;
      mouseLeft = true;
      fireEdge = true;
    } else if (e.button === 2) {
      mouseRight = true;
    }
  });

  win.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouseLeft = false;
    else if (e.button === 2) mouseRight = false;
  });

  win.addEventListener('contextmenu', (e) => {
    if (locked || e.target === canvas) e.preventDefault();
  });

  win.addEventListener('wheel', (e) => {
    if (!locked || lastDriving) return;
    const res = stepWheelSwap(e.deltaY, performance.now(), lastWheelEventMs);
    lastWheelEventMs = res.lastEventMs;
    if (res.swap) {
      swapEdge = true;
      for (const h of weaponSwapHandlers) h();
    }
  }, { passive: true });

  const orbit = (dx: number, dy: number, sens = INPUT_TUNE.mouseSensitivity * sensitivity) => {
    freeLookYaw = wrapAngle(freeLookYaw - dx * sens);
    freeLookPitch = clamp(freeLookPitch - dy * sens, -0.7, 0.7);
  };

  const look = (movedX: number, movedY: number): void => {
    const { dx, dy } = sanitizeMouseDelta(movedX, movedY);
    if (dx === 0 && dy === 0) return;
    if (lastDriving) {
      driveLookX += dx;
      driveLookY += dy;
      return;
    }
    const sens = INPUT_TUNE.mouseSensitivity * sensitivity * (mouseRight || keyZoom() ? INPUT_TUNE.adsSensitivityShare : 1);
    if (boarding?.() || keys.has('AltLeft') || keys.has('AltRight')) {
      orbit(dx, dy, sens);
    } else {
      yaw = wrapAngle(yaw - dx * sens);
      pitch = clamp(pitch - dy * sens, INPUT_TUNE.pitchMin, INPUT_TUNE.pitchMax);
    }
  };

  win.addEventListener('mousemove', (e) => {
    if (locked) {
      look(e.movementX, e.movementY);
      return;
    }
    if (e.target === canvas) {
      if (driveCursorHidden) {
        if (hiddenAnchorX === null || hiddenAnchorY === null) {
          hiddenAnchorX = e.clientX;
          hiddenAnchorY = e.clientY;
        } else if (Math.hypot(e.clientX - hiddenAnchorX, e.clientY - hiddenAnchorY) > INPUT_TUNE.driveCursorUnhidePx) {
          driveCursorHidden = false;
          hiddenAnchorX = null;
          hiddenAnchorY = null;
          syncCanvasCursor();
        }
      }
      if (lastClientX !== null && lastClientY !== null) {
        const rawDx = e.clientX - lastClientX;
        const rawDy = e.clientY - lastClientY;
        const { dx, dy } = sanitizeMouseDelta(rawDx, rawDy);
        if (boarding?.()) {
          orbit(dx, dy);
        } else if (lastDriving && !everLocked && (typeof canvas.requestPointerLock !== 'function' || lockRejects >= INPUT_TUNE.maxLockRejects)) {
          driveLookX += dx;
          driveLookY += dy;
        }
      }
      lastClientX = e.clientX;
      lastClientY = e.clientY;
    } else {
      if (driveCursorHidden) {
        driveCursorHidden = false;
        hiddenAnchorX = null;
        hiddenAnchorY = null;
        syncCanvasCursor();
      }
      lastClientX = null;
      lastClientY = null;
    }
  });

  win.document.addEventListener('pointerlockchange', () => {
    locked = win.document.pointerLockElement === canvas;
    lockAttempted = false;
    driveCursorHidden = false;
    hiddenAnchorX = null;
    hiddenAnchorY = null;
    if (locked) {
      everLocked = true;
      lockRejects = 0;
      lastClientX = null;
      lastClientY = null;
    } else {
      mouseLeft = false;
      mouseRight = false;
    }
    syncCanvasCursor();
  });

  win.document.addEventListener('pointerlockerror', markLockRejected);

  return {
    get yaw() { return yaw; },
    set yaw(v) { yaw = wrapAngle(v); },
    get pitch() { return pitch; },
    set pitch(v) { pitch = clamp(v, INPUT_TUNE.pitchMin, INPUT_TUNE.pitchMax); },
    get locked() { return locked; },
    get sensitivity() { return sensitivity; },
    set sensitivity(v) { sensitivity = clamp(v, 0.2, 3); },
    get lookBehind() { return mouseRight || keys.has('KeyC'); },
    get freeLookActive() { return keys.has('AltLeft') || keys.has('AltRight'); },
    get freeLookYaw() { return freeLookYaw; },
    set freeLookYaw(v) { freeLookYaw = v; },
    get freeLookPitch() { return freeLookPitch; },
    set freeLookPitch(v) { freeLookPitch = v; },
    get lastClickWasLock() { return lastClickWasLock; },
    onWeaponSwap(handler) {
      weaponSwapHandlers.push(handler);
    },
    queueCommand(cmd) {
      if (cmdQueue.length < INPUT_TUNE.maxQueuedCommands) cmdQueue.push(cmd);
    },
    readDriveLook() {
      const pixelsX = driveLookX;
      const pixelsY = driveLookY;
      driveLookX = 0;
      driveLookY = 0;
      return { pixelsX, pixelsY, back: mouseRight || keys.has('KeyC') };
    },
    look,
    requestLock,
    sample(active, ads, driving, takeCommand = true) {
      if (isTextField(win.document.activeElement)) active = false;
      if (!boarding?.() && !keys.has('AltLeft') && !keys.has('AltRight')) {
        freeLookYaw = freeLookPitch = 0;
      }
      if (lastDriving !== driving) {
        lastDriving = driving;
        lockAttempted = false;
        lockRejects = 0;
        driveCursorHidden = false;
        hiddenAnchorX = null;
        hiddenAnchorY = null;
        driveLookX = 0;
        driveLookY = 0;
        lastClientX = null;
        lastClientY = null;
        if (driving) mouseLeft = false;
      }
      syncCanvasCursor();
      let b = 0;
      if (active) {
        b |= BTN.ACTIVE;
        if (keys.has('KeyW') || keys.has('ArrowUp')) b |= BTN.FWD;
        if (keys.has('KeyS') || keys.has('ArrowDown')) b |= BTN.BACK;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) b |= BTN.LEFT;
        if (keys.has('KeyD') || keys.has('ArrowRight')) b |= BTN.RIGHT;
        if (keys.has('Space')) b |= BTN.JUMP;
        if (keys.has('ShiftLeft') || keys.has('ShiftRight')) b |= BTN.SPRINT;
        if (keys.has('KeyC') || keys.has('ControlLeft')) b |= BTN.CROUCH;
        if (!driving && mouseLeft) b |= BTN.FIRE;
        if (mouseRight || (!driving && (ads || keyZoom()))) b |= BTN.ADS;
        if (driving ? keys.has('KeyF') : (keys.has('KeyF') || keys.has('KeyE'))) b |= BTN.INTERACT;
        if (driving && keys.has('KeyH')) b |= BTN.HORN;
        if (shoulderLeft) b |= BTN.SHOULDER_L;
        if (jumpEdge) b |= BTN.JUMP_P;
        if (crouchEdge) b |= BTN.CROUCH_P;
        if (reloadEdge) b |= BTN.RELOAD_P;
        if (driving ? interactFEdge : (interactFEdge || interactEEdge)) b |= BTN.INTERACT_P;
        if (!driving && fireEdge) b |= BTN.FIRE_P;
        if (!driving) b |= actionEdges;
        if (!driving && swapEdge) b |= BTN.SWAP_P;
        if (!driving && slotEdge > 0) b = withSlot(b, slotEdge);
      }
      jumpEdge = false;
      crouchEdge = false;
      reloadEdge = false;
      interactFEdge = false;
      interactEEdge = false;
      fireEdge = false;
      actionEdges = 0;
      swapEdge = false;
      slotEdge = 0;
      const cmd = takeCommand ? cmdQueue.shift() : undefined;
      return cmd ? { b, yaw, pitch, cmd } : { b, yaw, pitch };
    },
  };
}
