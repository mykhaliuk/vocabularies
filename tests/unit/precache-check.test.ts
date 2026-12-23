import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { findPrecacheProblems } from '../../scripts/precache-check.js';

const REQUIRED = [
  'app-shell',
  '_i18n/h/en/messages.json',
  '_i18n/h/fr/messages.json',
  '_i18n/h/uk/messages.json',
];

let output = '';

const write = (path: string, content = '') => {
  const target = join(output, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
};

const writeWorker = (addresses: string[]) => {
  const entries = addresses.map((url) => `{"revision":"1","url":"${url}"}`);
  write('sw.js', `precacheAndRoute([${entries.join(',')}]);`);
};

beforeEach(() => {
  output = mkdtempSync(join(tmpdir(), 'precache-'));
  write('app-shell/index.html');
  for (const path of REQUIRED.slice(1)) write(path);
});

afterEach(() => rmSync(output, { recursive: true, force: true }));

test('files and folder pages are served', () => {
  write('index.html');
  write('_nuxt/a.js');
  writeWorker([...REQUIRED, '/', '_nuxt/a.js']);

  expect(findPrecacheProblems(output)).toEqual({ count: 6, problems: [] });
});

test('/200 is a problem although 200.html exists', () => {
  write('200.html');
  writeWorker([...REQUIRED, '200']);

  expect(findPrecacheProblems(output).problems).toEqual([
    '/200 is in the precache, but not in the output',
  ]);
});

test('a worker without the shell or a language is a problem', () => {
  writeWorker(['_i18n/h/en/messages.json', '_i18n/h/fr/messages.json']);

  expect(findPrecacheProblems(output).problems).toEqual([
    'the precache does not hold the app shell',
    'the precache does not hold the Ukrainian texts',
  ]);
});
