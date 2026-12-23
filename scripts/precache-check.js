#!/usr/bin/env node
// One precache address that answers 404 stops the installation of the whole
// service worker, so every address in the built sw.js must exist in the output.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED_ADDRESSES = [
  { name: 'the app shell', pattern: /^\/app-shell$/ },
  {
    name: 'the English texts',
    pattern: /^\/_i18n\/[^/]+\/en\/messages\.json$/,
  },
  { name: 'the French texts', pattern: /^\/_i18n\/[^/]+\/fr\/messages\.json$/ },
  {
    name: 'the Ukrainian texts',
    pattern: /^\/_i18n\/[^/]+\/uk\/messages\.json$/,
  },
];

const ENTRY =
  /\{(?=[^{}]*\brevision["']?:)[^{}]*?\burl["']?:\s*["'`]([^"'`]+)["'`][^{}]*\}/g;

/** @param {string} workerSource */
export const readPrecacheAddresses = (workerSource) =>
  Array.from(workerSource.matchAll(ENTRY), ([, address = '']) =>
    address.startsWith('/') ? address : `/${address}`,
  );

/** @param {string} path */
const isFile = (path) => existsSync(path) && statSync(path).isFile();

// `<address>.html` alone does not count: Vercel answers 404 for the address.
/** @type {(outputDir: string, address: string) => boolean} */
const isServed = (outputDir, address) =>
  isFile(join(outputDir, address)) ||
  isFile(join(outputDir, address, 'index.html'));

/** @param {string} outputDir */
export const findPrecacheProblems = (outputDir) => {
  const addresses = readPrecacheAddresses(
    readFileSync(join(outputDir, 'sw.js'), 'utf8'),
  );
  const missing = addresses
    .filter((address) => !isServed(outputDir, address))
    .map((address) => `${address} is in the precache, but not in the output`);
  const absent = REQUIRED_ADDRESSES.filter(
    ({ pattern }) => !addresses.some((address) => pattern.test(address)),
  ).map(({ name }) => `the precache does not hold ${name}`);
  return { count: addresses.length, problems: [...missing, ...absent] };
};

const checkOutput = () => {
  const outputDir = resolve(process.argv[2] ?? '.output/public');
  const { count, problems } = findPrecacheProblems(outputDir);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`[precache] ${problem}`);
    process.exit(1);
  }
  console.log(`[precache] ${count} addresses exist in ${outputDir}`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) checkOutput();
