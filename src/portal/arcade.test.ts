import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPRINT_COURSES } from '../../sim/sprint.ts';
import { ARCADE, createArcadeScores, createDirectSender, findScoreSender, type SendScore } from './arcade.ts';

function recorder(): { send: SendScore; sent: Parameters<SendScore>[] } {
  const sent: Parameters<SendScore>[] = [];
  return { send: (...score) => void sent.push(score), sent };
}

const page = (hostname: string): object => {
  const root: { parent?: object; location: { hostname: string } } = { location: { hostname } };
  root.parent = root;
  return root;
};

test('only a longer drift and a faster sprint are reported, each on its own board', () => {
  const { send, sent } = recorder();
  const scores = createArcadeScores(send);
  scores.drift(812.4);
  scores.drift(300);
  scores.drift(4100);
  scores.sprint('downtown-circuit', 71.2504);
  scores.sprint('downtown-circuit', 74);
  scores.sprint('latigo-canyon-touge', 101);
  scores.sprint('downtown-circuit', 64.9);
  assert.deepEqual(sent, [
    [812, 'pts', 'drift'],
    [4100, 'pts', 'drift'],
    [71250, 'ms', 'downtown-circuit'],
    [101000, 'ms', 'latigo-canyon-touge'],
    [64900, 'ms', 'downtown-circuit'],
  ]);
});

test('nothing that is not a score is sent', () => {
  const { send, sent } = recorder();
  const scores = createArcadeScores(send);
  scores.drift(0);
  scores.drift(Number.NaN);
  scores.sprint('downtown-circuit', 0);
  createArcadeScores(null).drift(500);
  assert.deepEqual(sent, []);
});

test('the arcade takes the name of every board', () => {
  const boards = [ARCADE.driftBoard, ...SPRINT_COURSES.map(({ id }) => id)];
  assert.equal(new Set(boards).size, boards.length);
  for (const board of boards) assert.match(board, /^(?=.{1,32}$)[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

test('a page inside the arcade hands its scores to the arcade', () => {
  const calls: unknown[][] = [];
  const send = findScoreSender({ [ARCADE.global]: { score: (...args: unknown[]) => calls.push(args) } });
  assert.ok(send);
  send(900, 'pts', 'drift');
  assert.deepEqual(calls, [[900, { unit: 'pts', board: 'drift' }]]);
});

test('scores go straight to the arcade from the own address of the game, and from nowhere else', () => {
  assert.ok(findScoreSender(page(ARCADE.ownHost)));
  for (const host of ['localhost', 'openwebarcade.com', 'play.openwebarcade.com', 'another-game.openwebarcade.com', 'coastline.openwebarcade.com.example.org']) assert.equal(findScoreSender(page(host)), null, host);
  assert.equal(findScoreSender({ parent: {}, location: { hostname: ARCADE.ownHost } }), null);
});

test('a direct score carries the session of the player and a guest tag for a player without one', () => {
  const calls: { readonly url: string; readonly init: RequestInit | undefined }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response('{}');
  };
  createDirectSender(() => ({ name: 'Guest 4821', token: 'c0ffee' }), fetcher)(900, 'pts', 'drift');
  const [call] = calls;
  assert.equal(call?.url, 'https://openwebarcade.com/api/scores');
  assert.equal(call?.init?.credentials, 'include');
  assert.deepEqual(JSON.parse(String(call?.init?.body)), { game: 'coastline', score: 900, unit: 'pts', board: 'drift', source: 'sdk', player_name: 'Guest 4821', guest_token: 'c0ffee' });
});

test('a score that did not get through does not hold back a lower one', async () => {
  const sent: number[] = [], replies = [false, true, true];
  const scores = createArcadeScores((value) => {
    sent.push(value);
    return Promise.resolve(replies[sent.length - 1] ?? true);
  });
  for (const points of [812, 500, 400, 900]) {
    scores.drift(points);
    await Promise.resolve();
  }
  assert.deepEqual(sent, [812, 500, 900]);
});

test('a direct score tells whether the arcade took it', async () => {
  const guest = () => ({ name: 'Guest 4821', token: 'c0ffee' });
  assert.equal(await createDirectSender(guest, async () => new Response('{}'))(900, 'pts', 'drift'), true);
  assert.equal(await createDirectSender(guest, async () => new Response('{}', { status: 503 }))(900, 'pts', 'drift'), false);
  assert.equal(await createDirectSender(guest, async () => { throw new TypeError('offline'); })(900, 'pts', 'drift'), false);
});
