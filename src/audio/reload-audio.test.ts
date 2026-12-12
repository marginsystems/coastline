import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WEAPON_IDS, WEAPONS } from '../../sim/weapons.ts';
import { createReloadAudio, reloadScheduleFor } from './reload-audio.ts';

test('reloadScheduleFor builds ordered, weapon-specific foley stages within reload duration', () => {
  for (const weaponId of WEAPON_IDS) {
    const duration = WEAPONS[weaponId].reloadSeconds;
    const cues = reloadScheduleFor(weaponId, duration);
    assert.ok(cues.length >= 2, `${weaponId} should schedule multiple reload foley stages`);
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      assert.ok(cue !== undefined);
      assert.ok(cue.delaySec > 0 && cue.delaySec < duration, `${weaponId} cue ${i} must fall within reload duration`);
      if (i > 0) {
        const prev = cues[i - 1];
        assert.ok(prev !== undefined && cue.delaySec > prev.delaySec, `${weaponId} cues must strictly increase`);
      }
    }
  }

  assert.deepEqual(
    reloadScheduleFor('ar', 2.0).map((c) => c.stage),
    ['mag-out', 'mag-in', 'bolt'],
  );
  assert.deepEqual(
    reloadScheduleFor('smg', 1.6).map((c) => c.stage),
    ['mag-out', 'mag-in', 'bolt'],
  );
  assert.deepEqual(
    reloadScheduleFor('sniper', 2.7).map((c) => c.stage),
    ['mag-out', 'mag-in', 'bolt', 'rack'],
  );

  const shotgunFull = reloadScheduleFor('shotgun', 2.4);
  assert.equal(shotgunFull[shotgunFull.length - 1]?.stage, 'rack');
  assert.ok(shotgunFull.slice(0, -1).every((c) => c.stage === 'shell-in'));
  assert.ok(shotgunFull.length >= 3);

  const shotgunShort = reloadScheduleFor('shotgun', 0.52);
  assert.deepEqual(
    shotgunShort.map((c) => c.stage),
    ['shell-in', 'rack'],
  );

  assert.deepEqual(reloadScheduleFor('ar', 0), []);
  assert.deepEqual(reloadScheduleFor('smg', -1), []);
  assert.deepEqual(reloadScheduleFor('sniper', Number.NaN), []);
});

test('reloadScheduleFor scales cue timings linearly with reload duration', () => {
  const base = reloadScheduleFor('ar', 2.0);
  const fast = reloadScheduleFor('ar', 1.0);
  assert.equal(base.length, fast.length);
  for (let i = 0; i < base.length; i++) {
    const b = base[i];
    const f = fast[i];
    assert.ok(b !== undefined && f !== undefined);
    assert.equal(b.stage, f.stage);
    assert.ok(Math.abs(b.delaySec - f.delaySec * 2) < 1e-9);
  }
});

test('createReloadAudio runs safely in Node across full reload, cancel, shield, and active-reload lifecycle', () => {
  const audio = createReloadAudio();
  assert.doesNotThrow(() => {
    audio.unlock();
    audio.setVolume(0.8, false);
    for (const weaponId of WEAPON_IDS) {
      audio.startReload(weaponId, WEAPONS[weaponId].reloadSeconds);
      audio.cancelReload();
    }
    audio.playShellInsert();
    audio.playShieldHit(false);
    audio.playShieldHit(true);
    audio.playActiveReload(true);
    audio.playActiveReload(false);
    audio.setVolume(0, true);
    audio.startReload('ar', 2.0);
    audio.cancelReload();
  });
});

test('cancelReload ramps active reload bus cleanly to zero and clears pending WebAudio timers', () => {
  const rampedTargets: number[] = [];
  let createdOscillators = 0;
  let stoppedSources = 0;

  class FakeAudioParam {
    value = 1;
    setValueAtTime(v: number): this {
      this.value = v;
      return this;
    }
    setTargetAtTime(v: number): this {
      this.value = v;
      return this;
    }
    exponentialRampToValueAtTime(v: number): this {
      this.value = v;
      return this;
    }
    linearRampToValueAtTime(v: number): this {
      this.value = v;
      rampedTargets.push(v);
      return this;
    }
    cancelScheduledValues(): this {
      return this;
    }
  }

  class FakeNode {
    connect(dest: FakeNode): FakeNode {
      return dest;
    }
  }

  class FakeGainNode extends FakeNode {
    readonly gain = new FakeAudioParam();
  }

  class FakeBiquadFilterNode extends FakeNode {
    type: BiquadFilterType = 'bandpass';
    readonly frequency = new FakeAudioParam();
    readonly Q = new FakeAudioParam();
  }

  class FakeSourceNode extends FakeNode {
    buffer: unknown = null;
    type: OscillatorType = 'sine';
    readonly frequency = new FakeAudioParam();
    onended: (() => void) | null = null;
    start(): void {}
    stop(): void {
      stoppedSources += 1;
    }
  }

  class FakeAudioContext {
    currentTime = 1.5;
    sampleRate = 48000;
    state: AudioContextState = 'running';
    readonly destination = new FakeNode();
    createGain(): FakeGainNode {
      return new FakeGainNode();
    }
    createBiquadFilter(): FakeBiquadFilterNode {
      return new FakeBiquadFilterNode();
    }
    createOscillator(): FakeSourceNode {
      createdOscillators += 1;
      return new FakeSourceNode();
    }
    createBufferSource(): FakeSourceNode {
      return new FakeSourceNode();
    }
    createBuffer(_ch: number, len: number): { getChannelData(): Float32Array } {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    resume(): Promise<void> {
      return Promise.resolve();
    }
    suspend(): Promise<void> {
      return Promise.resolve();
    }
  }

  const prevAudioContext = globalThis.AudioContext;
  Object.defineProperty(globalThis, 'AudioContext', {
    configurable: true,
    writable: true,
    value: FakeAudioContext,
  });

  try {
    const audio = createReloadAudio();
    audio.unlock();
    audio.setVolume(0.75, false);
    audio.startReload('ar', 2.0);
    audio.playShellInsert();
    const oscBeforeCancel = createdOscillators;
    assert.ok(oscBeforeCancel > 0, 'playShellInsert should synthesize reload tones');

    audio.cancelReload();
    assert.ok(rampedTargets.includes(0), 'cancelReload should ramp reload bus gain down to 0');
    assert.ok(stoppedSources > 0, 'cancelReload should stop active reload sources');

    audio.playActiveReload(true);
    audio.playActiveReload(false);
    audio.playShieldHit(false);
    audio.playShieldHit(true);
    assert.ok(createdOscillators > oscBeforeCancel, 'active reload and shield cues should synthesize tones');
  } finally {
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true,
      writable: true,
      value: prevAudioContext,
    });
  }
});

test('createReloadAudio suspends on document.hidden visibilitychange and resumes when visible', () => {
  let suspendCalls = 0;
  let resumeCalls = 0;
  const listeners = new Map<string, () => void>();
  let hiddenFlag = false;

  class MinimalAudioParam {
    value = 1;
    setValueAtTime(v: number): this { this.value = v; return this; }
    setTargetAtTime(v: number): this { this.value = v; return this; }
    exponentialRampToValueAtTime(v: number): this { this.value = v; return this; }
    linearRampToValueAtTime(v: number): this { this.value = v; return this; }
    cancelScheduledValues(): this { return this; }
  }
  class MinimalNode {
    connect(dest: MinimalNode): MinimalNode { return dest; }
  }
  class MinimalGain extends MinimalNode {
    readonly gain = new MinimalAudioParam();
  }
  class MinimalCtx {
    currentTime = 0;
    sampleRate = 48000;
    state: AudioContextState = 'running';
    readonly destination = new MinimalNode();
    createGain(): MinimalGain { return new MinimalGain(); }
    createBuffer(_ch: number, len: number): { getChannelData(): Float32Array } {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    suspend(): Promise<void> {
      suspendCalls += 1;
      this.state = 'suspended';
      return Promise.resolve();
    }
    resume(): Promise<void> {
      resumeCalls += 1;
      this.state = 'running';
      return Promise.resolve();
    }
  }

  const prevAudioContext = globalThis.AudioContext;
  const prevDocument = globalThis.document;
  Object.defineProperty(globalThis, 'AudioContext', {
    configurable: true,
    writable: true,
    value: MinimalCtx,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: {
      get hidden() {
        return hiddenFlag;
      },
      addEventListener(event: string, fn: () => void) {
        listeners.set(event, fn);
      },
    },
  });

  try {
    const audio = createReloadAudio();
    audio.unlock();
    const onVisibility = listeners.get('visibilitychange');
    assert.ok(onVisibility !== undefined, 'should register visibilitychange handler');

    hiddenFlag = true;
    onVisibility();
    assert.equal(suspendCalls, 1);

    hiddenFlag = false;
    onVisibility();
    assert.equal(resumeCalls, 1);
  } finally {
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true,
      writable: true,
      value: prevAudioContext,
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: prevDocument,
    });
  }
});
