import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { VoiceSpeaker } from '../audio/npc-voices.ts';
import { createNpcVoiceSession } from './npc-voice-session.ts';

function fakeDom(): HTMLElement {
  const makeNode = () => {
    const classes = new Set<string>();
    const node = {
      className: '',
      textContent: '',
      children: [] as unknown[],
      classList: {
        add: (c: string) => { classes.add(c); },
        remove: (c: string) => { classes.delete(c); },
        toggle: (c: string, force?: boolean) => {
          if (force === undefined ? !classes.has(c) : force) classes.add(c);
          else classes.delete(c);
        },
      },
      setAttribute: () => undefined,
      append: (...items: unknown[]) => { node.children.push(...items); },
      appendChild: (item: unknown) => { node.children.push(item); return item; },
      remove: () => undefined,
    };
    return node;
  };
  const root = makeNode();
  Object.assign(globalThis, { document: { createElement: () => makeNode() } });
  return root as unknown as HTMLElement;
}

test('createNpcVoiceSession forwards alerts and triggers spatial voice lines', () => {
  const root = fakeDom();
  const alerts: string[] = [];
  const played: string[] = [];
  const speakers: VoiceSpeaker[] = [
    { id: 1, seed: 11, x: 2, z: 0, voice: 'casual', label: 'Malibu Local' },
  ];
  const session = createNpcVoiceSession(
    {
      voiceSpeakers: () => speakers,
      alert: (_x, _z, kind) => { alerts.push(kind); },
    },
    { playUrl: (url) => { played.push(url); } },
    root,
  );
  session.step(0, 0, 0, false, { rightX: 1, rightZ: 0 }, 5, 1 / 60);
  assert.equal(played.length, 1);
  session.onHorn(0, 0, 7);
  assert.deepEqual(alerts, ['horn']);
  session.onPanic(0, 0, 9);
  assert.deepEqual(alerts, ['horn', 'panic']);
  assert.ok(played.length >= 2);
  session.dispose();
});
