import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import * as Sentry from '@sentry/nuxt';
import { Client } from '@upstash/qstash';
import * as h3 from 'h3';
import type { H3Event } from 'h3';
import * as realAuthDomain from '../../server/domain/auth';
import * as realMediaDomain from '../../server/domain/media';
import * as realAuth from '../../server/utils/auth';
import * as realStorage from '../../server/utils/storage';

const USER_ID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const MEDIA_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const POLL_KEY = 'k'.repeat(43);

const failure = new Error('connection lost');
const fail = async () => {
  throw failure;
};

const globals = globalThis as unknown as Record<string, unknown>;
const H3_GLOBALS = {
  defineEventHandler: (handler: unknown) => handler,
  createError: h3.createError,
  getQuery: h3.getQuery,
  getRequestHeader: h3.getRequestHeader,
  getRequestIP: () => undefined,
  readValidatedBody: h3.readValidatedBody,
  sendRedirect: (_event: H3Event, location: string) => location,
  setResponseHeader: () => {},
  setNewSessionCookie: () => {},
};
const savedGlobals: Record<string, unknown> = {};
const savedEnv = { ...process.env };

const actual = {
  authDomain: { ...realAuthDomain },
  mediaDomain: { ...realMediaDomain },
  auth: { ...realAuth },
  storage: { ...realStorage },
};

let createSession: () => Promise<unknown> = fail;

beforeAll(() => {
  for (const name of Object.keys(H3_GLOBALS))
    savedGlobals[name] = globals[name];
  Object.assign(globals, H3_GLOBALS);
  process.env.JWT_SECRET ??= 's'.repeat(32);
  mock.module('../../server/domain/auth', () => ({
    ...actual.authDomain,
    consumeSigninToken: async () => ({
      email: 'a@vocabu.test',
      expiresAt: new Date(Date.now() + 60_000),
      pollKeyHash: Buffer.from('hash'),
    }),
    canSignInWith: async () => true,
    createSessionForEmail: () => createSession(),
    armClaimConfirmation: fail,
    consumeConfirmAttempt: async () => ({
      confirmCodeHash: actual.auth.hashToken('1234'),
      attempts: 1,
    }),
    claimAndMintSession: fail,
  }));
  mock.module('../../server/domain/media', () => ({
    ...actual.mediaDomain,
    getOwnMedia: async () => ({}),
  }));
  mock.module('../../server/utils/auth', () => ({
    ...actual.auth,
    requireUser: async () => ({ user: { id: USER_ID } }),
    setSessionCookie: () => {},
  }));
  mock.module('../../server/utils/storage', () => ({
    ...actual.storage,
    headObject: fail,
    presignPut: fail,
  }));
});

afterAll(() => {
  Object.assign(globals, savedGlobals);
  for (const name of Object.keys(process.env)) {
    if (!(name in savedEnv)) delete process.env[name];
  }
  Object.assign(process.env, savedEnv);
  mock.module('../../server/domain/auth', () => actual.authDomain);
  mock.module('../../server/domain/media', () => actual.mediaDomain);
  mock.module('../../server/utils/auth', () => actual.auth);
  mock.module('../../server/utils/storage', () => actual.storage);
});

let capture: ReturnType<typeof spyOn<typeof Sentry, 'captureException'>>;

beforeEach(() => {
  capture = spyOn(Sentry, 'captureException').mockReturnValue('id');
  spyOn(console, 'error').mockImplementation(() => {});
  spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
});

const call = async (route: string, input: { url?: string; body?: unknown }) => {
  const { default: handler } = (await import(
    `../../server/api/${route}.ts`
  )) as { default: (event: H3Event) => Promise<unknown> };
  const request = {
    method: input.body === undefined ? 'GET' : 'POST',
    url: input.url ?? '/',
    headers: {},
    body: input.body,
  };
  return handler(h3.createEvent(request as never, {} as never));
};

describe('a sign-in link that fails', () => {
  test('reports the reason and sends the person to the sign-in page', async () => {
    createSession = fail;

    const location = await call('auth/callback.get', { url: '/?token=t' });

    expect(location).toBe('/login?error=signin-failed');
    expect(capture.mock.calls).toEqual([
      [failure, { tags: { source: 'auth-callback' } }],
    ]);
  });

  test('reports a code that was not made and still signs in', async () => {
    createSession = async () => ({ id: MEDIA_ID, userId: USER_ID });

    const location = await call('auth/callback.get', { url: '/?token=t' });

    expect(location).toBe('/feed');
    expect(capture.mock.calls).toEqual([
      [failure, { tags: { source: 'auth-confirm-code' } }],
    ]);
  });
});

describe('an answer that replaces a caught error', () => {
  test.each([
    [
      'auth/confirm.post',
      { pollKey: POLL_KEY, code: '1234' },
      500,
      'sign-in failed',
    ],
    [
      'me/avatar/confirm.post',
      { key: `avatars/${USER_ID}/${MEDIA_ID}.png` },
      503,
      'storage unavailable',
    ],
    [
      'media/confirm.post',
      { key: `${USER_ID}/m0m1m2m3m4m5/original.m4a` },
      503,
      'storage unavailable',
    ],
  ])('%s keeps the reason', async (route, body, statusCode, message) => {
    const error = await call(route, { body }).then(
      () => null,
      (thrown: h3.H3Error) => thrown,
    );

    expect(error).toMatchObject({ statusCode, message });
    expect(error?.cause).toBe(failure);
  });

  test('an upload slot that cannot be signed keeps the reason', async () => {
    const { toHttpError } = await import('../../server/utils/http-errors');
    const user = {
      id: USER_ID,
      entitlements: { videoUpload: true, maxUploadBytes: 100 },
    };

    const error = await actual.mediaDomain
      .mintUploadSlot(user as never, { contentType: 'audio/mp4', sizeBytes: 1 })
      .catch((thrown) => toHttpError(thrown));

    expect(error).toMatchObject({
      statusCode: 503,
      message: 'storage unavailable',
      data: { code: 'STORAGE_UNAVAILABLE' },
      cause: { cause: failure },
    });
  });
});

describe('a media queue that does not take the job', () => {
  const QUEUE_ENV = {
    QSTASH_TOKEN: 'token',
    QSTASH_CURRENT_SIGNING_KEY: 'current',
    QSTASH_NEXT_SIGNING_KEY: 'next',
    QSTASH_QUEUE_NAME: 'queue',
  };

  const enqueue = async (freshCopy: string, runJob: () => Promise<void>) => {
    process.env.APP_ENV = 'production';
    process.env.APP_URL = 'https://vocabu.test';
    const queue = (await import(
      `../../server/utils/media-queue.ts?${freshCopy}`
    )) as typeof import('../../server/utils/media-queue');
    return queue.enqueueMediaProcessing('key', USER_ID, runJob);
  };

  test('reports the reason before the server does the job itself', async () => {
    Object.assign(process.env, QUEUE_ENV);
    spyOn(Client.prototype, 'queue').mockReturnValue({
      upsert: fail,
    } as never);
    const runJob = mock(async () => {
      expect(capture.mock.calls).toEqual([
        [failure, { tags: { source: 'media-queue' } }],
      ]);
    });

    expect(await enqueue('down', runJob)).toBe('inline-blocking');
    expect(runJob).toHaveBeenCalledTimes(1);
  });

  test('reports a missing configuration', async () => {
    for (const name of Object.keys(QUEUE_ENV)) delete process.env[name];

    expect(await enqueue('unset', async () => {})).toBe('inline-blocking');
    expect(capture.mock.calls).toEqual([
      [
        new Error('[media-queue] QStash is not configured'),
        { tags: { source: 'media-queue' } },
      ],
    ]);
  });
});
