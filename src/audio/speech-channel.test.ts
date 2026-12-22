import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpeechChannel, SPEECH } from './speech-channel.ts';

function stage() {
  const log: string[] = [];
  const channel = createSpeechChannel({
    show: (speaker, text, dog) => { log.push(`${speaker}: ${text}${dog ? ' (dog)' : ''}`); },
    hide: () => { log.push('hide'); },
    dispose: () => { log.push('gone'); },
  });
  return { log, channel };
}

test('one voice holds the channel until it has finished and taken a breath', () => {
  const { channel } = stage();
  channel.step(10);
  assert.ok(channel.quietFor(0));
  channel.take(2);
  channel.step(12);
  assert.equal(channel.quietFor(0), false);
  channel.step(12 + SPEECH.breath);
  assert.ok(channel.quietFor(0));
  assert.equal(channel.quietFor(5), false);
});

test('a caption stays readable for short lines and hides once', () => {
  const { log, channel } = stage();
  channel.step(1);
  channel.caption('Mia Cole', 'Hi', 0.5);
  channel.step(1 + SPEECH.captionLeast - 0.01);
  assert.deepEqual(log, ['Mia Cole: Hi']);
  channel.step(1 + SPEECH.captionLeast);
  channel.step(9);
  assert.deepEqual(log, ['Mia Cole: Hi', 'hide']);
  channel.caption("Mia Cole's dog", 'Woof', 4, true);
  channel.step(9 + 4);
  assert.equal(log.at(-1), "Mia Cole's dog: Woof (dog)");
  channel.step(9 + 4 + SPEECH.captionHold);
  assert.equal(log.at(-1), 'hide');
});
