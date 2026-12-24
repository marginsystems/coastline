import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { wireMakerCredit, type MakerCredit } from './maker-credit.ts';

const LINK = 'https://mergestorm.ai/?utm_source=coastline&utm_medium=game&utm_campaign=built-by';

type Listener = (event: { readonly key: string; stopPropagation(): void; preventDefault(): void }) => void;

function wiredCredit(arcade: unknown) {
  const listeners = new Map<string, Listener>();
  const credit = { href: LINK, addEventListener: (type: string, listener: Listener) => { listeners.set(type, listener); } };
  wireMakerCredit(credit as unknown as MakerCredit, arcade);
  return (type: string, key = '') => {
    const result = { hiddenFromGame: false, leftToBrowser: true };
    listeners.get(type)?.({
      key,
      stopPropagation() { result.hiddenFromGame = true; },
      preventDefault() { result.leftToBrowser = false; },
    });
    return result;
  };
}

test('the loading screen says who built the game and links to them', () => {
  const screen = /<div id="boot-screen">([\s\S]*?)<canvas /.exec(readFileSync('index.html', 'utf8'))?.[1] ?? '';
  const [, attributes = '', text = ''] = /<a id="maker" ([^>]*)>([\s\S]*?)<\/a>/.exec(screen) ?? [];
  assert.equal(text.replace(/<[^>]*>/g, ''), 'Built by Mergestorm', 'index.html has no "Built by Mergestorm" line in #boot-screen');
  assert.deepEqual(attributes.replaceAll('&amp;', '&').split(' '), [`href="${LINK}"`, 'target="_blank"', 'rel="noopener"']);
});

test('a press on the credit never reaches the game', () => {
  const press = wiredCredit(undefined);
  assert.ok(press('pointerdown').hiddenFromGame);
  assert.ok(press('keydown', 'Enter').hiddenFromGame);
  assert.ok(!press('keydown', 'w').hiddenFromGame);
});

test('the arcade opens the link where the game may not, and any other page follows it', () => {
  const opened: string[] = [];
  const inArcade = wiredCredit({ open: (url: string) => opened.push(url) });
  assert.equal(inArcade('click').leftToBrowser, false);
  assert.deepEqual(opened, [LINK]);
  const refusing = { open: () => false };
  for (const other of [undefined, null, {}, refusing]) assert.equal(wiredCredit(other)('click').leftToBrowser, true);
});

test('the game starts without the credit', () => {
  assert.doesNotThrow(() => wireMakerCredit(null, undefined));
});
