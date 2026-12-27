import { afterAll, beforeAll, beforeEach, expect, mock, test } from 'bun:test';
import * as h3 from 'h3';
import type { H3Event } from 'h3';
import * as realDomain from '../../server/domain/auth';
import * as realEmail from '../../server/utils/email';
import * as realLimits from '../../server/utils/magic-link-ratelimit';

const STUBS: Record<string, unknown> = {
  defineEventHandler: (handler: unknown) => handler,
  createError: h3.createError,
  readValidatedBody: h3.readValidatedBody,
  getRequestIP: () => '203.0.113.7',
  getRequestHeaders: () => ({}),
  getCookie: () => undefined,
  getHeader: () => undefined,
  setResponseHeader: () => {},
};
const ENV: Record<string, string> = {
  APP_ENV: 'production',
  APP_URL: 'https://vocabu.test',
};

const globals = globalThis as unknown as Record<string, unknown>;
const savedGlobals: Record<string, unknown> = {};
const savedEnv: Record<string, string | undefined> = {};
const actualDomain = { ...realDomain };
const actualEmail = { ...realEmail };
const actualLimits = { ...realLimits };

let accounts: string[] = [];
let mintedFor: string[] = [];
let mailedTo: string[] = [];

beforeAll(() => {
  for (const name of Object.keys(STUBS)) savedGlobals[name] = globals[name];
  for (const name of [...Object.keys(ENV), 'SIGNIN_INVITED_EMAILS']) {
    savedEnv[name] = process.env[name];
  }
  Object.assign(globals, STUBS);
  Object.assign(process.env, ENV);
  mock.module('../../server/domain/auth', () => ({
    ...actualDomain,
    hasAccountFor: async (email: string) => accounts.includes(email),
    mintSigninToken: async ({ email }: { email: string }) => {
      mintedFor.push(email);
    },
  }));
  mock.module('../../server/utils/email', () => ({
    ...actualEmail,
    useEmail: () => ({
      sendMagicLink: async (email: string) => {
        mailedTo.push(email);
      },
    }),
  }));
  mock.module('../../server/utils/magic-link-ratelimit', () => ({
    ...actualLimits,
    checkMagicLinkRateLimits: async () => ({ allowed: true, reset: 0 }),
  }));
});

afterAll(() => {
  Object.assign(globals, savedGlobals);
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  mock.module('../../server/domain/auth', () => actualDomain);
  mock.module('../../server/utils/email', () => actualEmail);
  mock.module('../../server/utils/magic-link-ratelimit', () => actualLimits);
});

beforeEach(() => {
  accounts = [];
  mintedFor = [];
  mailedTo = [];
  process.env.SIGNIN_INVITED_EMAILS = 'mira@example.com';
});

const askForLink = async (email: string) => {
  const { default: handler } =
    (await import('../../server/api/auth/magic-link.post.ts')) as {
      default: (event: H3Event) => Promise<unknown>;
    };
  const request = { method: 'POST', url: '/', headers: {}, body: { email } };
  const event = h3.createEvent(request as never, {} as never);
  try {
    return { answer: await handler(event), statusCode: 200 };
  } catch (error) {
    const { statusCode, statusMessage } = error as h3.H3Error;
    return { answer: statusMessage, statusCode };
  }
};

test('an address that is not invited gets a refusal, no token and no email', async () => {
  const result = await askForLink('stranger@example.com');

  expect(result).toEqual({ answer: 'invite only', statusCode: 403 });
  expect(mintedFor).toEqual([]);
  expect(mailedTo).toEqual([]);
});

test('an invited address without an account gets the link', async () => {
  const result = await askForLink('Mira@Example.com');

  expect(result.statusCode).toBe(200);
  expect(mintedFor).toEqual(['mira@example.com']);
  expect(mailedTo).toEqual(['mira@example.com']);
});

test('an address with an account gets the link when the list does not hold it', async () => {
  accounts = ['owner@example.com'];

  const result = await askForLink('owner@example.com');

  expect(result.statusCode).toBe(200);
  expect(mailedTo).toEqual(['owner@example.com']);
});

test('the star lets each address get the link', async () => {
  process.env.SIGNIN_INVITED_EMAILS = '*';

  const result = await askForLink('stranger@example.com');

  expect(result.statusCode).toBe(200);
  expect(mailedTo).toEqual(['stranger@example.com']);
});
