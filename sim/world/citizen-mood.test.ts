import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  advanceCitizenMood,
  CITIZEN_MOOD,
  createBaselineMood,
  createCitizenMemory,
  isBaselineMemory,
  moodBehaviorOf,
  recordCitizenInterruption,
  type CitizenScheduleTimes,
} from './citizen-mood.ts';

const SAMPLE_SCHEDULE: CitizenScheduleTimes = {
  wakeMin: 6 * 60 + 45,
  departMin: 7 * 60 + 30,
  workEndMin: 17 * 60 + 15,
  sleepMin: 22 * 60 + 45,
};

test('interrupting an evening commute by 2 hours causes sleep loss and tired/aggressive mood next morning', () => {
  const eveningTime = 18 * 60;
  const memory = createCitizenMemory(eveningTime);
  recordCitizenInterruption(memory, 120, 14, 16, eveningTime, true);

  assert.equal(memory.delayMinutes, 120);
  assert.equal(memory.pendingSleepShiftMinutes, 120);

  const nextMorning = 1440 + 7 * 60;
  advanceCitizenMood(memory, SAMPLE_SCHEDULE, nextMorning);

  assert.equal(memory.delayMinutes, 0);
  assert.equal(memory.pendingSleepShiftMinutes, 0);
  assert.ok(memory.energy < 70, `expected reduced morning energy, got ${memory.energy}`);
  assert.ok(memory.aggression > 50, `expected elevated morning aggression, got ${memory.aggression}`);
  assert.ok(memory.stress > 45, `expected elevated morning stress, got ${memory.stress}`);

  const behavior = moodBehaviorOf(memory);
  assert.equal(behavior.moodTag, 'aggressive');
  assert.ok(behavior.oversleepMinutes > 0);
  assert.ok(behavior.hornPatienceSeconds < 2.5);
  assert.ok(behavior.followGapMetres < 7.5);
});

test('calm rested nights recover mood bars back to baseline so memory can be pruned', () => {
  const baseline = moodBehaviorOf(createBaselineMood());
  assert.equal(baseline.moodTag, 'calm');
  assert.equal(baseline.oversleepMinutes, 0);

  const evening = 18 * 60;
  const memory = createCitizenMemory(evening);
  recordCitizenInterruption(memory, 90, 12, 14, evening, true);
  advanceCitizenMood(memory, SAMPLE_SCHEDULE, 1440 + 7 * 60);
  assert.equal(isBaselineMemory(memory, 1440 + 7 * 60), false);

  const afterCalmDays = 6 * 1440 + 8 * 60;
  advanceCitizenMood(memory, SAMPLE_SCHEDULE, afterCalmDays);
  assert.ok(memory.energy >= CITIZEN_MOOD.baselinePruneEnergy);
  assert.ok(memory.stress <= CITIZEN_MOOD.baselinePruneStress);
  assert.ok(memory.aggression <= CITIZEN_MOOD.baselinePruneAggression);
  assert.equal(isBaselineMemory(memory, afterCalmDays), true);
});

test('advancing across awake hours into sleep time still applies awake energy drain', () => {
  const start = 7 * 60;
  const untilLate = createCitizenMemory(start);
  const untilBedtime = createCitizenMemory(start);
  advanceCitizenMood(untilLate, SAMPLE_SCHEDULE, 23 * 60 + 30);
  advanceCitizenMood(untilBedtime, SAMPLE_SCHEDULE, SAMPLE_SCHEDULE.sleepMin);
  assert.ok(untilLate.energy < 65, `expected awake drain before sleep, got ${untilLate.energy}`);
  assert.equal(Math.round(untilLate.energy), Math.round(untilBedtime.energy));
});

test('advancing across a wake boundary drains prior day awake hours before settling overnight sleep', () => {
  const day5Start = 5 * 1440 + 6 * 60;
  const day6Morning = 6 * 1440 + 10 * 60;
  const direct = createCitizenMemory(day5Start);
  const stepped = createCitizenMemory(day5Start);
  direct.stress = 60;
  stepped.stress = 60;
  advanceCitizenMood(direct, SAMPLE_SCHEDULE, day6Morning);
  advanceCitizenMood(stepped, SAMPLE_SCHEDULE, 5 * 1440 + 23 * 60);
  advanceCitizenMood(stepped, SAMPLE_SCHEDULE, day6Morning);
  assert.ok(Math.abs(direct.stress - stepped.stress) < 1e-6);
  assert.ok(Math.abs(direct.energy - stepped.energy) < 1e-6);
});

test('delayed bedtime past midnight drains the post-midnight awake overflow when crossing midnight', () => {
  const start = 22 * 60;
  const mem = createCitizenMemory(start);
  mem.pendingSleepShiftMinutes = 120;
  mem.energy = 80;
  advanceCitizenMood(mem, SAMPLE_SCHEDULE, 1440 + 60);
  const expectedDrain = 2.75 * CITIZEN_MOOD.awakeEnergyDrainPerHour;
  assert.ok(Math.abs(mem.energy - (80 - expectedDrain)) < 0.01, `expected ${80 - expectedDrain}, got ${mem.energy}`);
});
