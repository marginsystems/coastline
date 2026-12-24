import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const GUIDE = readFileSync('REMIX.md', 'utf8');
const PROSE = GUIDE.replace(/^```[\s\S]*?^```$/gm, '');
const NEW_FILES = new Set(['src/character/cat.ts']);
const LISTED_PATH = /^(?:src|sim|net|public|test|licenses)\/[^\s*]*$|^[\w.-]+\.(?:md|html)$|^LICENSE$/;

const quoted = (text: string): string[] => [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '');
const linesOf = (path: string): string[] => readFileSync(path, 'utf8').split('\n');

function constantBody(source: string, name: string): string | null {
  const start = new RegExp(`^(?:export )?const ${name}\\b.*= [{[]`, 'm').exec(source);
  if (!start) return null;
  const rest = source.slice(start.index);
  const end = /^[}\]]/m.exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

test('every file named in REMIX.md exists', () => {
  const paths = quoted(PROSE).filter((text) => LISTED_PATH.test(text) && !NEW_FILES.has(text));
  assert.ok(paths.length > 40, `only ${paths.length} files found in the guide`);
  for (const path of paths) assert.ok(existsSync(path), `REMIX.md names ${path}, which does not exist`);
});

test('every value in the number table is in the file next to it', () => {
  const section = PROSE.split('## Change the numbers')[1]?.split('\n## ')[0] ?? '';
  const rows = section.split('\n').filter((line) => line.startsWith('| `')).map((line) => line.split(' | '));
  assert.ok(rows.length >= 15, `only ${rows.length} rows found`);
  for (const [names = '', files = ''] of rows) {
    const sources = quoted(files).map((path) => readFileSync(path, 'utf8'));
    for (const value of quoted(names)) {
      const [name = '', ...keys] = value.split('.');
      const body = sources.map((source) => constantBody(source, name)).find((found) => found !== null) ?? '';
      let rest = body;
      for (const key of keys) {
        const at = new RegExp(`\\b${key}: `).exec(rest);
        assert.ok(at, `REMIX.md names ${value}, which is not in ${files}`);
        rest = rest.slice(at.index);
      }
    }
  }
});

test('every other constant and function REMIX.md names with a file is in that file', () => {
  const mentions = [...PROSE.matchAll(/`(\w+)`(?:, | and `(\w+)`)? (?:in|of) `((?:src|sim)\/[^`]+\.ts)`/g)];
  assert.ok(mentions.length > 15, `only ${mentions.length} mentions found`);
  for (const [, first = '', second, path = ''] of mentions) {
    const source = readFileSync(path, 'utf8');
    for (const name of second ? [first, second] : [first]) {
      assert.match(source, new RegExp(`\\b${name}\\b`), `REMIX.md names ${name} in ${path}`);
    }
  }
});

test('every edit REMIX.md asks for fits the code, before or after it is made', () => {
  const blocks = [...GUIDE.matchAll(/^```diff\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? '');
  const edits = blocks.flatMap((block) => block.split(/^--- /m).slice(1));
  assert.ok(edits.length >= 7, `only ${edits.length} edits found`);
  for (const edit of edits) {
    const [path = '', ...body] = edit.trimEnd().split('\n');
    const source = linesOf(path);
    const wanted = (signs: string): string[] => body.filter((line) => signs.includes(line.charAt(0))).map((line) => line.slice(1));
    const fits = (lines: readonly string[]): boolean => lines.every((line) => source.filter((other) => other === line).length === 1);
    assert.ok(fits(wanted(' -')) || fits(wanted(' +')), `the edit REMIX.md gives for ${path} no longer fits, update the guide`);
  }
});
