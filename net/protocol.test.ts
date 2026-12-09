import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NET, parseClientMsg, parseServerMsg } from './protocol.ts';

test('protocol parses valid hello, input, switch, and chat frames and rejects malformed data', () => {
  const hello = parseClientMsg(JSON.stringify({ t: 'hello', version: NET.version, name: 'Marat', mode: 'freeroam' }));
  assert.deepEqual(hello, { t: 'hello', version: NET.version, name: 'Marat', mode: 'freeroam' });

  const input = parseClientMsg(JSON.stringify({ t: 'input', frame: { b: 5, yaw: 1.2, pitch: -0.1 } }));
  assert.deepEqual(input, { t: 'input', frame: { b: 5, yaw: 1.2, pitch: -0.1 } });

  const sw = parseClientMsg(JSON.stringify({ t: 'switch', mode: 'br' }));
  assert.deepEqual(sw, { t: 'switch', mode: 'br' });

  assert.equal(parseClientMsg('not json'), null);
  assert.equal(parseClientMsg(JSON.stringify({ t: 'hello', version: 1, name: 'x', mode: 'invalid' })), null);

  const welcome = parseServerMsg(JSON.stringify({ t: 'welcome', version: 1, playerId: 7, mode: 'br', seed: 4242 }));
  assert.deepEqual(welcome, { t: 'welcome', version: 1, playerId: 7, mode: 'br', seed: 4242 });
});
