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

const globals = globalThis as unknown as Record<string, unknown>;
const savedGlobals: Record<string, unknown> = {};
const actualDomain = { ...realDomain };
const actualEmail = { ...realEmail };
const actualLimits = { ...realLimits };

let canSignIn = false;
let limitAllows = true;
let askedAbout: string[] = [];
let mintedFor: string[] = [];
let mailedTo: string[] = [];

beforeAll(() => {
  for (const name of Object.keys(STUBS)) savedGlobals[name] = globals[name];
  Object.assign(globals, STUBS);
  mock.module('../../server/domain/auth', () => ({
    ...actualDomain,
    canSignInWith: async (email: string) => {
      askedAbout.push(email);
      return canSignIn;
    },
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
    checkMagicLinkRateLimits: async () => ({
      allowed: limitAllows,
      reset: 0,
    }),
  }));
});

afterAll(() => {
  Object.assign(globals, savedGlobals);
  mock.module('../../server/domain/auth', () => actualDomain);
  mock.module('../../server/utils/email', () => actualEmail);
  mock.module('../../server/utils/magic-link-ratelimit', () => actualLimits);
});

beforeEach(() => {
  canSignIn = false;
  limitAllows = true;
  askedAbout = [];
  mintedFor = [];
  mailedTo = [];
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

test('an address that cannot sign in gets a refusal, no token and no email', async () => {
  const result = await askForLink('stranger@example.com');

  expect(result).toEqual({ answer: 'invite only', statusCode: 403 });
  expect(mintedFor).toEqual([]);
  expect(mailedTo).toEqual([]);
});

test('an address in another case is checked, and gets the link, in lower case', async () => {
  canSignIn = true;

  const result = await askForLink('Mira@Example.com');

  expect(result.statusCode).toBe(200);
  expect(askedAbout).toEqual(['mira@example.com']);
  expect(mintedFor).toEqual(['mira@example.com']);
  expect(mailedTo).toEqual(['mira@example.com']);
});

test('a request over the limit is refused before the address is looked at', async () => {
  limitAllows = false;

  const result = await askForLink('stranger@example.com');

  expect(result.statusCode).toBe(429);
  expect(askedAbout).toEqual([]);
});
