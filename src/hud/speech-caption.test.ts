import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpeechCaption } from './speech-caption.ts';

interface Node {
  className: string;
  textContent: string;
  readonly children: Node[];
  readonly classes: Set<string>;
  readonly classList: { add(name: string): void; remove(name: string): void; toggle(name: string, on: boolean): void };
  append(...nodes: Node[]): void;
  remove(): void;
}

function element(): Node {
  const classes = new Set<string>(), children: Node[] = [];
  return {
    className: '', textContent: '', children, classes,
    classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); } },
    append: (...nodes) => { children.push(...nodes); },
    remove() { children.length = 0; },
  };
}

test('a new line rises in its own bubble while the old one leaves with its words', () => {
  const page = globalThis as { document?: unknown }, before = page.document;
  page.document = { createElement: element };
  try {
    const root = element(), caption = createSpeechCaption(root as unknown as HTMLElement), bubbles = root.children[0]?.children ?? [];
    const visible = () => bubbles.filter(({ classes }) => classes.has('visible')).map(({ children }) => children.map(({ textContent }) => textContent).join(' '));
    assert.equal(bubbles.length, 2);
    assert.deepEqual(visible(), []);
    caption.show('Mia Cole', 'Hey there', false);
    assert.deepEqual(visible(), ['Mia Cole Hey there']);
    caption.show("Mia Cole's dog", 'Woof', true);
    assert.deepEqual(visible(), ["Mia Cole's dog Woof"]);
    assert.ok(bubbles.some(({ classes, children }) => !classes.has('visible') && children[1]?.textContent === 'Hey there'));
    assert.equal(bubbles.filter(({ classes }) => classes.has('dog')).length, 1);
    caption.hide();
    assert.deepEqual(visible(), []);
  } finally {
    page.document = before;
  }
});
