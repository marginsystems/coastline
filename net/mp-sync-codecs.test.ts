import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CAREER_REP, tierForRank } from '../sim/career-rep.ts';
import { COSMETIC_CATALOG } from '../sim/garage-cosmetics.ts';
import { THROWABLE_DEFS, THROWABLE_KINDS } from '../sim/throwables.ts';
import {
  compactRemoteDetonatePayload,
  compactRemoteThrowPayload,
  computeRemoteThrowableDamage,
  decodeRemoteLoadout,
  defaultRemoteLoadout,
  encodeRemoteLoadout,
  MP_SYNC,
  parseRemoteDetonatePayload,
  parseRemoteThrowPayload,
  remoteLoadoutEquals,
  validateIncomingRemoteThrow,
  type RemoteLoadoutProfile,
  type RemoteThrowPayload,
} from './mp-sync-codecs.ts';

test('MP_SYNC exposes expected protocol bounds and anti-spam limits', () => {
  assert.equal(MP_SYNC.maxThrowCoord, 10000);
  assert.equal(MP_SYNC.maxThrowSpeed, 60);
  assert.equal(MP_SYNC.maxCookSeconds, 6);
  assert.equal(MP_SYNC.maxRank, 25);
  assert.equal(MP_SYNC.maxDetonateRadius, 20);
  assert.equal(MP_SYNC.maxCosmeticStrLen, 96);
  assert.equal(MP_SYNC.remoteThrowCooldownMs, 250);
  assert.equal(MP_SYNC.maxRemoteThrowables, 12);
});

test('encodeRemoteLoadout and decodeRemoteLoadout round-trip deterministic compact strings', () => {
  const loadout: RemoteLoadoutProfile = {
    paint: 'sunset',
    underglow: 'cyan',
    underglowOn: true,
    rimFinish: 'gold',
    windowTint: 'limo',
    headlightTint: 'xenon',
    headlightsOff: false,
    careerRank: 12,
    careerTier: 'enforcer',
  };
  const encoded = encodeRemoteLoadout(loadout);
  assert.equal(encoded, 'v1|cyan|1|gold|limo|xenon|0|12|enforcer');
  assert.ok(encoded.length <= MP_SYNC.maxCosmeticStrLen);

  const decoded = decodeRemoteLoadout(encoded, 'sunset');
  assert.deepEqual(decoded, loadout);
  assert.equal(remoteLoadoutEquals(decoded, loadout), true);
});

test('encodeRemoteLoadout stays within maxCosmeticStrLen for all catalog entries and tiers', () => {
  for (const glow of COSMETIC_CATALOG.underglow) {
    for (const rim of COSMETIC_CATALOG.rimFinish) {
      for (const tint of COSMETIC_CATALOG.windowTint) {
        for (const lamp of COSMETIC_CATALOG.headlightTint) {
          for (const tierDef of CAREER_REP.tiers) {
            const sample: RemoteLoadoutProfile = {
              paint: 'midnight',
              underglow: glow.id,
              underglowOn: glow.id !== 'off',
              rimFinish: rim.id,
              windowTint: tint.id,
              headlightTint: lamp.id,
              headlightsOff: true,
              careerRank: tierDef.maxRank,
              careerTier: tierDef.tier,
            };
            const wire = encodeRemoteLoadout(sample);
            assert.ok(wire.length <= MP_SYNC.maxCosmeticStrLen);
            assert.deepEqual(decodeRemoteLoadout(wire, 'midnight'), sample);
          }
        }
      }
    }
  }
});

test('decodeRemoteLoadout falls back safely for older clients, missing payloads, and spoofed fields', () => {
  const legacy = decodeRemoteLoadout(undefined, 'cobalt');
  assert.deepEqual(legacy, {
    paint: 'cobalt',
    underglow: 'off',
    underglowOn: false,
    rimFinish: 'alloy',
    windowTint: 'clear',
    headlightTint: 'warm',
    headlightsOff: false,
    careerRank: 1,
    careerTier: 'rookie',
  });

  assert.deepEqual(decodeRemoteLoadout(null, 'red'), defaultRemoteLoadout('red'));
  assert.deepEqual(decodeRemoteLoadout('', 'blue'), defaultRemoteLoadout('blue'));
  assert.deepEqual(decodeRemoteLoadout(12345, 'white'), defaultRemoteLoadout('white'));
  assert.deepEqual(decodeRemoteLoadout('v2|cyan|1|gold|limo|xenon|0|12|enforcer', 'black'), defaultRemoteLoadout('black'));
  assert.deepEqual(decodeRemoteLoadout('v1|cyan|1|gold', 'cream'), defaultRemoteLoadout('cream'));
  assert.deepEqual(decodeRemoteLoadout('x'.repeat(MP_SYNC.maxCosmeticStrLen + 1), 'emerald'), defaultRemoteLoadout('emerald'));

  const clampedRank = decodeRemoteLoadout('v1|magenta|1|chrome|smoked|amber|1|999|legend', 'sunset');
  assert.equal(clampedRank.careerRank, 25);
  assert.equal(clampedRank.careerTier, 'legend');
  assert.equal(clampedRank.headlightsOff, true);

  const spoofedTier = decodeRemoteLoadout('v1|cyan|1|gold|limo|xenon|0|1|legend', 'silver');
  assert.equal(spoofedTier.careerRank, 1);
  assert.equal(spoofedTier.careerTier, tierForRank(1).tier);

  const offGlowForcedFalse = decodeRemoteLoadout('v1|off|1|alloy|clear|warm|0|5|rookie', 'silver');
  assert.equal(offGlowForcedFalse.underglow, 'off');
  assert.equal(offGlowForcedFalse.underglowOn, false);

  const bogusIds = decodeRemoteLoadout('v1|rainbow|1|titanium|mirror|laser|2|abc|boss', '  red|bad  ');
  assert.deepEqual(bogusIds, {
    paint: 'redbad',
    underglow: 'off',
    underglowOn: false,
    rimFinish: 'alloy',
    windowTint: 'clear',
    headlightTint: 'warm',
    headlightsOff: false,
    careerRank: 1,
    careerTier: 'rookie',
  });

  const emptyPaintFallback = decodeRemoteLoadout(undefined, '   ');
  assert.equal(emptyPaintFallback.paint, 'silver');
});

test('remoteLoadoutEquals detects changes on every field for zero-spam dirty checks', () => {
  const base: RemoteLoadoutProfile = {
    paint: 'sunset',
    underglow: 'cyan',
    underglowOn: true,
    rimFinish: 'gold',
    windowTint: 'limo',
    headlightTint: 'xenon',
    headlightsOff: false,
    careerRank: 12,
    careerTier: 'enforcer',
  };
  assert.equal(remoteLoadoutEquals(base, { ...base }), true);
  assert.equal(remoteLoadoutEquals(base, { ...base, paint: 'red' }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, underglow: 'magenta' }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, underglowOn: false }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, rimFinish: 'chrome' }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, windowTint: 'clear' }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, headlightTint: 'amber' }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, headlightsOff: true }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, careerRank: 13 }), false);
  assert.equal(remoteLoadoutEquals(base, { ...base, careerTier: 'apex' }), false);
});

test('parseRemoteThrowPayload and compactRemoteThrowPayload validate, clamp, and reject bad frames', () => {
  for (const tk of THROWABLE_KINDS) {
    const parsed = parseRemoteThrowPayload({
      tk,
      ox: 12.345,
      oy: 2.5,
      oz: -44.123,
      vx: 18.4,
      vy: 6.2,
      vz: -10.1,
      cook: 0.75,
    });
    assert.deepEqual(parsed, {
      tk,
      ox: 12.345,
      oy: 2.5,
      oz: -44.123,
      vx: 18.4,
      vy: 6.2,
      vz: -10.1,
      cook: 0.75,
    });
  }

  const clamped = parseRemoteThrowPayload({
    tk: 'frag',
    ox: 100,
    oy: 4,
    oz: -200,
    vx: 999,
    vy: -999,
    vz: 120,
    cook: 99,
  });
  assert.deepEqual(clamped, {
    tk: 'frag',
    ox: 100,
    oy: 4,
    oz: -200,
    vx: MP_SYNC.maxThrowSpeed,
    vy: -MP_SYNC.maxThrowSpeed,
    vz: MP_SYNC.maxThrowSpeed,
    cook: MP_SYNC.maxCookSeconds,
  });

  const negCook = parseRemoteThrowPayload({
    tk: 'smoke',
    ox: 0,
    oy: 1,
    oz: 0,
    vx: 1,
    vy: 2,
    vz: 3,
    cook: -2,
  });
  assert.equal(negCook?.cook, 0);

  const compact = compactRemoteThrowPayload({
    tk: 'emp',
    ox: 10.126,
    oy: -0.001,
    oz: -20.444,
    vx: 90,
    vy: -80,
    vz: 12.345,
    cook: 1.239,
  });
  assert.deepEqual(compact, {
    tk: 'emp',
    ox: 10.13,
    oy: 0,
    oz: -20.44,
    vx: 60,
    vy: -60,
    vz: 12.35,
    cook: 1.24,
  });
  assert.equal(Object.is(compact.oy, -0), false);

  assert.equal(parseRemoteThrowPayload(null), null);
  assert.equal(parseRemoteThrowPayload({ tk: 'nuke', ox: 0, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0, cook: 0 }), null);
  assert.equal(parseRemoteThrowPayload({ tk: 'frag', ox: Number.NaN, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0, cook: 0 }), null);
  assert.equal(parseRemoteThrowPayload({ tk: 'frag', ox: Number.POSITIVE_INFINITY, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0, cook: 0 }), null);
  assert.equal(parseRemoteThrowPayload({ tk: 'frag', ox: MP_SYNC.maxThrowCoord + 1, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0, cook: 0 }), null);
  assert.equal(parseRemoteThrowPayload({ tk: 'frag', ox: 0, oy: 0, oz: 0, vx: Number.NaN, vy: 0, vz: 0, cook: 0 }), null);
  assert.equal(parseRemoteThrowPayload({ tk: 'frag', ox: 0, oy: 0, oz: 0, vx: 0, vy: 0, vz: 0, cook: Number.POSITIVE_INFINITY }), null);
});

test('parseRemoteDetonatePayload and compactRemoteDetonatePayload validate and clamp radius', () => {
  assert.deepEqual(
    parseRemoteDetonatePayload({ tk: 'frag', x: 5.5, y: 1.2, z: -9.8, r: 9.5 }),
    { tk: 'frag', x: 5.5, y: 1.2, z: -9.8, r: 9.5 },
  );
  assert.deepEqual(
    parseRemoteDetonatePayload({ tk: 'emp', x: 0, y: 0, z: 0, r: 999 }),
    { tk: 'emp', x: 0, y: 0, z: 0, r: MP_SYNC.maxDetonateRadius },
  );
  assert.deepEqual(
    parseRemoteDetonatePayload({ tk: 'smoke', x: 0, y: 0, z: 0, r: 0.1 }),
    { tk: 'smoke', x: 0, y: 0, z: 0, r: MP_SYNC.minDetonateRadius },
  );
  assert.deepEqual(
    compactRemoteDetonatePayload({ tk: 'frag', x: 3.146, y: -0.002, z: 8.991, r: 50 }),
    { tk: 'frag', x: 3.15, y: 0, z: 8.99, r: 20 },
  );

  assert.equal(parseRemoteDetonatePayload(null), null);
  assert.equal(parseRemoteDetonatePayload({ tk: 'bad', x: 0, y: 0, z: 0, r: 5 }), null);
  assert.equal(parseRemoteDetonatePayload({ tk: 'frag', x: Number.NaN, y: 0, z: 0, r: 5 }), null);
  assert.equal(parseRemoteDetonatePayload({ tk: 'frag', x: 0, y: 0, z: -MP_SYNC.maxThrowCoord - 5, r: 5 }), null);
  assert.equal(parseRemoteDetonatePayload({ tk: 'frag', x: 0, y: 0, z: 0, r: Number.POSITIVE_INFINITY }), null);
});

test('validateIncomingRemoteThrow enforces sender state, origin proximity, cooldown, and active cap', () => {
  const senderView = {
    driving: false,
    player: { alive: true, x: 100, y: 1, z: 200 },
  };
  const validPayload: RemoteThrowPayload = {
    tk: 'frag',
    ox: 100.5,
    oy: 2.4,
    oz: 200.5,
    vx: 15,
    vy: 6,
    vz: 12,
    cook: 0.5,
  };

  assert.equal(validateIncomingRemoteThrow(senderView, validPayload, 1000, undefined), true);
  assert.equal(validateIncomingRemoteThrow({ alive: true, driving: false, x: 100, y: 1, z: 200 }, validPayload, 1000, 750), true);
  assert.equal(validateIncomingRemoteThrow(senderView, validPayload, 1000, 751), false);
  assert.equal(validateIncomingRemoteThrow(senderView, validPayload, 1000, 1200), false);
  assert.equal(validateIncomingRemoteThrow(undefined, validPayload, 1000, undefined), false);
  assert.equal(validateIncomingRemoteThrow({ driving: false, player: { alive: false, x: 100, y: 1, z: 200 } }, validPayload, 1000, undefined), false);
  assert.equal(validateIncomingRemoteThrow({ driving: true, player: { alive: true, x: 100, y: 1, z: 200 } }, validPayload, 1000, undefined), false);

  const teleportedOrigin: RemoteThrowPayload = { ...validPayload, ox: 120 };
  assert.equal(validateIncomingRemoteThrow(senderView, teleportedOrigin, 1000, undefined), false);

  const highOrigin: RemoteThrowPayload = { ...validPayload, oy: 12 };
  assert.equal(validateIncomingRemoteThrow(senderView, highOrigin, 1000, undefined), false);

  const supersonic: RemoteThrowPayload = { ...validPayload, vx: 50, vy: 50, vz: 50 };
  assert.equal(validateIncomingRemoteThrow(senderView, supersonic, 1000, undefined), false);

  assert.equal(validateIncomingRemoteThrow(senderView, validPayload, 1000, undefined, MP_SYNC.maxRemoteThrowables - 1), true);
  assert.equal(validateIncomingRemoteThrow(senderView, validPayload, 1000, undefined, MP_SYNC.maxRemoteThrowables), false);
});

test('computeRemoteThrowableDamage strictly bounds frag, EMP, and smoke effects', () => {
  const onFoot = { alive: true, shield: 40, recovery: 0, mode: { kind: 'on-foot' } };
  const driving = { alive: true, shield: 50, recovery: 0, mode: { kind: 'driving' } };

  const directFrag = computeRemoteThrowableDamage('frag', onFoot, 0, 999);
  assert.equal(directFrag.damage, THROWABLE_DEFS.frag.maxActorDamage);
  assert.equal(directFrag.shieldDamage, 40);
  assert.equal(directFrag.hpDamage, THROWABLE_DEFS.frag.maxActorDamage - 40);
  assert.equal(directFrag.vehicleDamage, 0);
  assert.equal(directFrag.empStallSeconds, 0);

  const midFrag = computeRemoteThrowableDamage('frag', onFoot, THROWABLE_DEFS.frag.blastRadius * 0.5, 999);
  assert.equal(midFrag.damage, Math.round(THROWABLE_DEFS.frag.maxActorDamage * 0.25));
  assert.equal(midFrag.shieldDamage, midFrag.damage);
  assert.equal(midFrag.hpDamage, 0);

  const edgeFrag = computeRemoteThrowableDamage('frag', onFoot, THROWABLE_DEFS.frag.blastRadius, 999);
  assert.equal(edgeFrag.damage, 0);

  const carFrag = computeRemoteThrowableDamage('frag', driving, 0, THROWABLE_DEFS.frag.blastRadius);
  assert.equal(carFrag.damage, 0);
  assert.equal(carFrag.vehicleDamage, THROWABLE_DEFS.frag.maxVehicleDamage);
  assert.equal(carFrag.empStallSeconds, 0);

  const footEmp = computeRemoteThrowableDamage('emp', onFoot, 0, 999);
  assert.equal(footEmp.damage, 0);
  assert.equal(footEmp.hpDamage, 0);
  assert.equal(footEmp.shieldDamage, 40);
  assert.equal(footEmp.empStallSeconds, 0);

  const maxShieldVictim = { alive: true, shield: 100, recovery: 0, mode: { kind: 'on-foot' } };
  const cappedEmp = computeRemoteThrowableDamage('emp', maxShieldVictim, 0, THROWABLE_DEFS.emp.empRadius);
  assert.equal(cappedEmp.shieldDamage, THROWABLE_DEFS.emp.maxShieldDamage);
  assert.equal(cappedEmp.hpDamage, 0);

  const carEmp = computeRemoteThrowableDamage('emp', driving, 4, THROWABLE_DEFS.emp.empRadius);
  assert.equal(carEmp.damage, 0);
  assert.ok(carEmp.shieldDamage > 0 && carEmp.shieldDamage <= driving.shield);
  assert.equal(carEmp.empStallSeconds, THROWABLE_DEFS.emp.vehicleStallSeconds);

  const farCarEmp = computeRemoteThrowableDamage('emp', driving, THROWABLE_DEFS.emp.empRadius + 0.1, 999);
  assert.equal(farCarEmp.shieldDamage, 0);
  assert.equal(farCarEmp.empStallSeconds, 0);

  const smoke = computeRemoteThrowableDamage('smoke', driving, 0, 10);
  assert.deepEqual(smoke, { damage: 0, hpDamage: 0, shieldDamage: 0, vehicleDamage: 0, empStallSeconds: 0 });

  const dead = computeRemoteThrowableDamage('frag', { alive: false, shield: 50, recovery: 0 }, 0, 9.5);
  assert.equal(dead.damage, 0);

  const recovering = computeRemoteThrowableDamage('frag', { alive: true, shield: 50, recovery: 1.2 }, 0, 9.5);
  assert.equal(recovering.damage, 0);

  const badDist = computeRemoteThrowableDamage('frag', onFoot, Number.NaN, 9.5);
  assert.equal(badDist.damage, 0);
});
