import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatSubtitleText, SUBTITLE } from './npc-subtitle.ts';

test('formatSubtitleText trims whitespace and bounds long lines cleanly', () => {
  assert.equal(formatSubtitleText('  Hey there.  '), 'Hey there.');
  const long = 'a'.repeat(SUBTITLE.maxChars + 20);
  const formatted = formatSubtitleText(long);
  assert.equal(formatted.length, SUBTITLE.maxChars);
  assert.ok(formatted.endsWith('…'));
});
