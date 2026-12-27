import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'bun:test';

const SCRIPT = fileURLToPath(
  new URL('../../scripts/signin-gate.js', import.meta.url),
);

const build = (env: Record<string, string>) => {
  const result = Bun.spawnSync(['node', SCRIPT], {
    cwd: tmpdir(),
    env: { PATH: process.env.PATH ?? '', ...env },
  });
  return { code: result.exitCode, err: result.stderr.toString() };
};

describe('sign-in config gate', () => {
  test('a production build without the list fails and names the setting', () => {
    const result = build({ VERCEL_ENV: 'production' });

    expect(result.code).toBe(1);
    expect(result.err).toContain('SIGNIN_INVITED_EMAILS');
  });

  test('a production build with an empty list fails', () => {
    const result = build({
      VERCEL_ENV: 'production',
      SIGNIN_INVITED_EMAILS: '  ',
    });

    expect(result.code).toBe(1);
  });

  test('a production build with the list passes', () => {
    const result = build({
      VERCEL_ENV: 'production',
      SIGNIN_INVITED_EMAILS: 'mira@example.com',
    });

    expect(result.code).toBe(0);
  });

  test.each(['preview', 'development'])(
    'a %s build without the list passes',
    (stage) => {
      expect(build({ VERCEL_ENV: stage }).code).toBe(0);
    },
  );

  test('a build outside Vercel passes', () => {
    expect(build({}).code).toBe(0);
  });
});
