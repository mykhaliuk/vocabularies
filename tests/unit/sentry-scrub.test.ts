import { describe, expect, test } from 'bun:test';
import {
  createTransport,
  defaultStackParser,
  linkedErrorsIntegration,
  NodeClient,
} from '@sentry/node';
import { beforeSend, withoutQueryValues } from '../../shared/sentry-scrub';
import type { ErrorEvent } from '@sentry/core';
import { DrizzleQueryError } from 'drizzle-orm/errors';

const TOKEN = 'kJ8_x-Qm3TzRb7VnLw2YpHs5DcGf9AeUi0OtXv4Nr6E';
const ORIGIN = 'https://vocabu.test';
const CALLBACK = `/api/auth/callback?token=${TOKEN}&x=keepme`;
const CLEAN_CALLBACK = '/api/auth/callback?token=[redacted]&x=keepme';

const scrub = (event: Omit<ErrorEvent, 'type'>) =>
  beforeSend({ type: undefined, ...event });

const scrubMessage = (message: string) => scrub({ message })?.message;

describe('a failed magic-link callback on the server', () => {
  test('keeps its shape and loses the token everywhere', () => {
    const event = scrub({
      transaction: `GET ${CALLBACK}`,
      request: {
        url: `${ORIGIN}${CALLBACK}`,
        query_string: `token=${TOKEN}&x=keepme`,
        headers: { referer: `${ORIGIN}${CALLBACK}` },
      },
      contexts: { nuxt: { method: 'GET', path: CALLBACK } },
    });

    expect(event).toEqual({
      type: undefined,
      transaction: `GET ${CLEAN_CALLBACK}`,
      request: {
        url: `${ORIGIN}${CLEAN_CALLBACK}`,
        query_string: 'token=[redacted]&x=keepme',
        headers: { referer: `${ORIGIN}${CLEAN_CALLBACK}` },
      },
      contexts: { nuxt: { method: 'GET', path: CLEAN_CALLBACK } },
    });
  });

  test.each([
    ['an object', { token: TOKEN, x: 'keepme' }],
    [
      'a list of pairs',
      [
        ['token', TOKEN],
        ['x', 'keepme'],
      ] as [string, string][],
    ],
  ])('loses the token from a query string given as %s', (_form, query) => {
    expect(scrub({ request: { query_string: query } })?.request).toEqual({
      query_string: [
        ['token', '[redacted]'],
        ['x', 'keepme'],
      ],
    });
  });
});

describe('an error in the browser', () => {
  test('loses the token from navigation, console and request breadcrumbs', () => {
    const event = scrub({
      breadcrumbs: [
        { category: 'navigation', data: { from: CALLBACK, to: '/feed' } },
        {
          category: 'console',
          message: `opened ${CALLBACK}`,
          data: { logger: 'console', arguments: [`opened ${CALLBACK}`] },
        },
        { category: 'fetch', data: { method: 'GET', url: CALLBACK } },
      ],
    });

    expect(event?.breadcrumbs).toEqual([
      { category: 'navigation', data: { from: CLEAN_CALLBACK, to: '/feed' } },
      {
        category: 'console',
        message: `opened ${CLEAN_CALLBACK}`,
        data: { logger: 'console' },
      },
      { category: 'fetch', data: { method: 'GET', url: CLEAN_CALLBACK } },
    ]);
  });

  test('loses the token from the error text and the stack frames', () => {
    const event = scrub({
      exception: {
        values: [
          {
            value: `[GET] "${CALLBACK}": 500`,
            stacktrace: {
              frames: [{ filename: CALLBACK, abs_path: ORIGIN + CALLBACK }],
            },
          },
        ],
      },
    });

    expect(event?.exception?.values).toEqual([
      {
        value: `[GET] "${CLEAN_CALLBACK}": 500`,
        stacktrace: {
          frames: [
            { filename: CLEAN_CALLBACK, abs_path: ORIGIN + CLEAN_CALLBACK },
          ],
        },
      },
    ]);
  });

  test('loses the signature and the key of a presigned storage URL', () => {
    expect(
      scrubMessage(
        '/a.jpg?X-Amz-Credential=AKIA%2F20261223&X-Amz-Expires=300&X-Amz-Signature=deadbeef',
      ),
    ).toBe(
      '/a.jpg?X-Amz-Credential=[redacted]&X-Amz-Expires=300&X-Amz-Signature=[redacted]',
    );
  });
});

describe('how a secret parameter is recognised', () => {
  test.each([
    ['an escaped name', `/cb?%74oken=${TOKEN}`, '/cb?%74oken=[redacted]'],
    ['any letter case', `/cb?pollKey=${TOKEN}`, '/cb?pollKey=[redacted]'],
    [
      'HTML-escaped markup',
      `/cb?x=1&amp;token=${TOKEN}`,
      '/cb?x=1&amp;token=[redacted]',
    ],
    [
      'a URL inside a query',
      `/r?to=/cb?token=${TOKEN}`,
      '/r?to=/cb?token=[redacted]',
    ],
    [
      'an escaped URL inside a query',
      `/r?to=%2Fcb%3Ftoken%3D${TOKEN}`,
      '/r?to=%2Fcb%3Ftoken%3D[redacted]',
    ],
    [
      'a URL escaped twice inside a query',
      `/r?to=%252Fcb%253Ftoken%253D${TOKEN}`,
      '/r?to=%252Fcb%253Ftoken%253D[redacted]',
    ],
  ])('%s', (_case, url, clean) => {
    expect(scrubMessage(url)).toBe(clean);
  });

  test('a malformed escape does not drop the event', () => {
    expect(scrubMessage(`/cb?%=1&token=${TOKEN}`)).toBe(
      '/cb?%=1&token=[redacted]',
    );
  });
});

const nest = (path: string) => ({ a: { b: { c: { d: { e: path } } } } });

test('a string at the depth limit is still cleaned', () => {
  expect(scrub({ contexts: { deep: nest(CALLBACK) } })?.contexts).toEqual({
    deep: nest(CLEAN_CALLBACK),
  });
});

test('values that are not secret stay readable', () => {
  const event = {
    message: '/login?error=token-invalid',
    contexts: { error: { code: 'ECONNREFUSED' } },
  };
  expect(scrub(structuredClone(event))).toEqual({ type: undefined, ...event });
});

test('an email address is still removed', () => {
  expect(scrubMessage('sign-in failed for ann@example.com')).toBe(
    'sign-in failed for <email>',
  );
});

describe('a failed database query', () => {
  const STORY = 'I think that is grandma\n    at 100% power';

  const reportOf = async (error: Error) => {
    const sent: string[] = [];
    const client = new NodeClient({
      dsn: 'https://key@sentry.test/1',
      integrations: [linkedErrorsIntegration()],
      beforeSend,
      stackParser: withoutQueryValues(defaultStackParser),
      transport: (options) =>
        createTransport(options, async ({ body }) => {
          sent.push(String(body));
          return {};
        }),
    });
    client.init();
    client.captureException(error, { originalException: error });
    await client.flush();
    return sent.join('');
  };

  const queryFailure = () =>
    new DrizzleQueryError(
      'insert into "entries" ("word", "story") values ($1, $2)',
      ['spaghetti', STORY],
      new Error('connection lost'),
    );

  test.each([
    ['itself', queryFailure()],
    ['as a cause', new Error('sign-in failed', { cause: queryFailure() })],
  ])('reported %s keeps its reason and no value', async (_form, error) => {
    const report = await reportOf(error);
    const { exception } = JSON.parse(report.split('\n').at(-1) ?? '');
    const query = exception.values.find(({ value }: { value: string }) =>
      value.startsWith('Failed query: '),
    );

    expect(query.value).toEndWith('params: [redacted]');
    expect(query.stacktrace.frames.at(-1).function).toBe('queryFailure');
    expect(report).toContain('connection lost');
    expect(report).not.toMatch(/spaghetti|grandma|power/);
  });
});
