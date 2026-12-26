import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import * as h3 from 'h3';
import type { H3Event } from 'h3';
import * as realAuth from '../../server/utils/auth';

// The request contract of every validating route: what is accepted, what the
// handler receives, and the 400 a client gets otherwise. Each handler runs up
// to the validation under test and no further, so no database is needed.

class Accepted extends Error {
  constructor(readonly value: unknown) {
    super('accepted');
  }
}

type Parse = (data: unknown) => unknown;
type Source = 'params' | 'query' | 'body';

interface RequestInput {
  params?: Record<string, string>;
  query?: string;
  body?: unknown;
}

let stopAt: Source = 'body';

const stopAfter =
  (
    source: Source,
    validate: (event: H3Event, parse: Parse) => Promise<unknown>,
  ) =>
  async (event: H3Event, parse: Parse) => {
    const value = await validate(event, parse);
    if (source === stopAt) throw new Accepted(value);
    return value;
  };

const STUBS: Record<string, unknown> = {
  defineEventHandler: (handler: unknown) => handler,
  createError: h3.createError,
  readRawBody: h3.readRawBody,
  getValidatedRouterParams: stopAfter('params', h3.getValidatedRouterParams),
  getValidatedQuery: stopAfter('query', h3.getValidatedQuery),
  readValidatedBody: stopAfter('body', h3.readValidatedBody),
  // The first call media/process makes once its body is accepted.
  setResponseHeader: () => {
    throw new Accepted(null);
  },
};
const STUBBED_ENV = {
  APP_ENV: 'local',
  QSTASH_CURRENT_SIGNING_KEY: undefined,
  QSTASH_NEXT_SIGNING_KEY: undefined,
};

const globals = globalThis as unknown as Record<string, unknown>;
const savedGlobals: Record<string, unknown> = {};
const savedEnv: Record<string, string | undefined> = {};
const actualAuth = { ...realAuth };

const assignEnv = (values: Record<string, string | undefined>) => {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
};

beforeAll(() => {
  for (const name of Object.keys(STUBS)) savedGlobals[name] = globals[name];
  for (const name of Object.keys(STUBBED_ENV)) {
    savedEnv[name] = process.env[name];
  }
  Object.assign(globals, STUBS);
  assignEnv(STUBBED_ENV);
  mock.module('../../server/utils/auth', () => ({
    ...actualAuth,
    requireUser: async () => ({ user: { id: UUID } }),
  }));
});

afterAll(() => {
  Object.assign(globals, savedGlobals);
  assignEnv(savedEnv);
  mock.module('../../server/utils/auth', () => actualAuth);
});

const send = async (route: string, source: Source, input: RequestInput) => {
  const { default: handler } = (await import(
    `../../server/api/${route}.ts`
  )) as { default: (event: H3Event) => Promise<unknown> };
  const request = {
    method: input.body === undefined ? 'GET' : 'POST',
    url: `/?${input.query ?? ''}`,
    headers: {},
    body: input.body,
  };
  const event = h3.createEvent(request as never, {} as never);
  event.context.params = input.params ?? { id: UUID };
  stopAt = source;
  try {
    await handler(event);
  } catch (error) {
    if (error instanceof Accepted) return { accepted: error.value };
    const { statusCode, statusMessage } = error as h3.H3Error;
    return { statusCode, statusMessage };
  }
  throw new Error(`${route} did not reach its ${source} validation`);
};

const UUID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
// The right shape, but no RFC 9562 version or variant.
const LOOSE_UUID = '11111111-1111-1111-1111-111111111111';
const POLL_KEY = 'k'.repeat(43);
const MAX_BYTES = 250 * 1024 * 1024;
const REJECTED = { statusCode: 400, statusMessage: 'Validation Error' };

const describeBody = (
  route: string,
  { accepts, rejects }: { accepts: [unknown, unknown][]; rejects: unknown[] },
) => {
  describe(`${route} body`, () => {
    test.each(accepts)('accepts %j', async (body, parsed) => {
      expect(await send(route, 'body', { body })).toEqual({ accepted: parsed });
    });
    test.each(rejects.map((body) => [body]))('rejects %j', async (body) => {
      expect(await send(route, 'body', { body })).toEqual(REJECTED);
    });
  });
};

const same = (body: unknown): [unknown, unknown] => [body, body];

describeBody('auth/magic-link.post', {
  accepts: [
    same({ email: "o'Neil+tag@Example.com" }),
    same({ email: 'a@b.co', pollKey: POLL_KEY }),
    [{ email: 'a@b.co', extra: 1 }, { email: 'a@b.co' }],
  ],
  rejects: [
    {},
    { email: '' },
    { email: ' a@b.co' },
    { email: 'a@b' },
    { email: 'a..b@c.co' },
    { email: 'ü@b.co' },
    { email: `${'a'.repeat(250)}@b.co` },
    { email: 'a@b.co', pollKey: 'short' },
    { email: 'a@b.co', pollKey: null },
  ],
});

describeBody('auth/poll.post', {
  accepts: [same({ pollKey: POLL_KEY })],
  rejects: [{}, { pollKey: 'short' }, { pollKey: 1 }, []],
});

describeBody('auth/confirm.post', {
  accepts: [same({ pollKey: POLL_KEY, code: '0123' })],
  rejects: [
    { pollKey: POLL_KEY },
    { pollKey: POLL_KEY, code: 1234 },
    { pollKey: POLL_KEY, code: '12345' },
  ],
});

const UPLOAD = { contentType: 'audio/mp4', sizeBytes: 1 };
const BAD_UPLOADS = [
  {},
  { ...UPLOAD, contentType: 'text/html' },
  { ...UPLOAD, sizeBytes: 0 },
  { ...UPLOAD, sizeBytes: 1.5 },
  { ...UPLOAD, sizeBytes: '1' },
  { ...UPLOAD, sizeBytes: MAX_BYTES + 1 },
];

for (const route of ['media/upload.post', 'entries/[id]/media.post']) {
  describeBody(route, {
    accepts: [same(UPLOAD), same({ ...UPLOAD, sizeBytes: MAX_BYTES })],
    rejects: BAD_UPLOADS,
  });
}

describeBody('entries/index.post', {
  accepts: [
    [{ word: '  bapple ' }, { word: 'bapple' }],
    [
      { word: 'w', gloss: ' ', story: ' s ', collection: ' c ', sid: UUID },
      { word: 'w', gloss: '', story: 's', collection: 'c', sid: UUID },
    ],
    same({ word: 'w', sid: LOOSE_UUID }),
    [
      {
        word: 'w',
        sid: UUID,
        speaker: { name: ' Mira ', tone: 'rose', rel: 'x' },
      },
      { word: 'w', sid: UUID, speaker: { name: 'Mira', tone: 'rose' } },
    ],
    same({ word: 'w', media: UPLOAD }),
    same({ id: UUID, word: 'w', saidAt: '2026-01-02' }),
    [{ word: ` ${'w'.repeat(200)} ` }, { word: 'w'.repeat(200) }],
  ],
  rejects: [
    {},
    { word: '   ' },
    { word: 'w'.repeat(201) },
    { word: 'w', gloss: null },
    { word: 'w', gloss: 'g'.repeat(501) },
    { word: 'w', story: 's'.repeat(5001) },
    { word: 'w', sid: 'not-a-uuid' },
    { word: 'w', sid: null },
    { word: 'w', sid: UUID, speaker: { name: ' ', tone: 'rose' } },
    { word: 'w', sid: UUID, speaker: { name: 'n'.repeat(201), tone: 'rose' } },
    { word: 'w', sid: UUID, speaker: { name: 'Mira', tone: null } },
    { word: 'w', id: UUID, media: UPLOAD },
    { word: 'w', saidAt: '2999-01-01' },
    ...BAD_UPLOADS.map((media) => ({ word: 'w', media })),
  ],
});

describeBody('entries/[id].patch', {
  accepts: [same({ sid: LOOSE_UUID }), same({ sid: null })],
  rejects: [{}, { id: UUID }, { sid: 'not-a-uuid' }],
});

describeBody('speakers/index.post', {
  accepts: [
    [
      { name: ' Mila ', rel: ' ', birthday: '2020-02-29' },
      { name: 'Mila', rel: '', birthday: '2020-02-29' },
    ],
    same({ id: UUID, name: 'Mila' }),
  ],
  rejects: [
    {},
    { id: 'nope', name: 'Mila' },
    { name: ' ' },
    { name: 'Mila', rel: null },
    { name: 'Mila', birthday: '2021-02-29' },
  ],
});

describeBody('speakers/[id].patch', {
  accepts: [
    [{ name: ' Mila ' }, { name: 'Mila' }],
    same({ rel: null, birthday: null }),
    same({ name: 'n'.repeat(200), rel: '', birthday: '2020-02-29' }),
  ],
  rejects: [
    {},
    { name: ' ' },
    { name: null },
    { name: 'n'.repeat(201) },
    { rel: 'r'.repeat(201) },
    { birthday: '2021-02-29' },
    { tone: 'rose' },
  ],
});

describeBody('me/index.patch', {
  accepts: [[{ displayName: ' Bob ' }, { displayName: 'Bob' }]],
  rejects: [{}, { displayName: ' ' }],
});

describeBody('me/avatar.post', {
  accepts: [same({ contentType: 'image/png' })],
  rejects: [{}, { contentType: 'image/svg+xml' }],
});

for (const route of ['me/avatar/confirm.post', 'media/confirm.post']) {
  describeBody(route, {
    accepts: [same({ key: '' })],
    rejects: [{}, { key: 1 }],
  });
}

describe('media/process.post body', () => {
  test.each([UUID, LOOSE_UUID])('accepts userId %s', async (userId) => {
    const body = JSON.stringify({ key: 'k', userId });
    expect(await send('media/process.post', 'body', { body })).toEqual({
      accepted: null,
    });
  });
  test.each(['{', '{}', '{"key":"k","userId":"nope"}'])(
    'rejects %s',
    async (body) => {
      expect(await send('media/process.post', 'body', { body })).toEqual({
        statusCode: 400,
        statusMessage: 'invalid body',
      });
    },
  );
});

describe.each([
  'entries/[id].get',
  'entries/[id].patch',
  'entries/[id].delete',
  'entries/[id]/media.post',
  'entries/[id]/media.delete',
  'speakers/[id].patch',
  'speakers/[id].delete',
])('%s params', (route) => {
  test.each([UUID, UUID.toUpperCase(), LOOSE_UUID])(
    'accepts %s',
    async (id) => {
      const params = { id };
      expect(await send(route, 'params', { params })).toEqual({
        accepted: params,
      });
    },
  );
  test.each(['nope', ` ${UUID}`, UUID.replaceAll('-', '')])(
    'rejects %j',
    async (id) => {
      expect(await send(route, 'params', { params: { id } })).toEqual(REJECTED);
    },
  );
});

describe('entries/index.get query', () => {
  const cursor = `2026-01-02T03:04:05.678Z_${LOOSE_UUID}`;
  test.each([
    ['', { limit: 20 }],
    ['limit=50', { limit: 50 }],
    ['limit=1e1', { limit: 10 }],
    [`cursor=${cursor}`, { limit: 20, cursor }],
  ] as [string, unknown][])('accepts %j', async (query, parsed) => {
    expect(await send('entries/index.get', 'query', { query })).toEqual({
      accepted: parsed,
    });
  });
  test.each([
    'limit=',
    'limit=0',
    'limit=51',
    'limit=2.5',
    'limit=abc',
    'limit=Infinity',
    'limit=1&limit=2',
    'cursor=nope',
  ])('rejects %j', async (query) => {
    expect(await send('entries/index.get', 'query', { query })).toEqual(
      REJECTED,
    );
  });
});

describe('media/status.get query', () => {
  test('accepts a media id', async () => {
    const query = 'mediaId=newmedia01';
    expect(await send('media/status.get', 'query', { query })).toEqual({
      accepted: { mediaId: 'newmedia01' },
    });
  });
  test.each(['', 'mediaId=short'])('rejects %j', async (query) => {
    expect(await send('media/status.get', 'query', { query })).toEqual(
      REJECTED,
    );
  });
});
