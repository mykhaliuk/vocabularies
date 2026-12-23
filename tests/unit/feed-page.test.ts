import { afterAll, expect, mock, test } from 'bun:test';

// A word can come twice through the join of pending uploads. The number of rows
// decides whether there is a next page: a device deletes what follows the end.

let rows: unknown[] = [];

const statement = () => {
  const query = Promise.resolve(rows) as Promise<unknown[]> &
    Record<string, () => unknown>;
  for (const method of ['from', 'leftJoin', 'where', 'orderBy', 'limit']) {
    query[method] = () => query;
  }
  return query;
};

const actualDb = { ...(await import('~/server/utils/db')) };
mock.module('~/server/utils/db', () => ({
  ...actualDb,
  useDb: () => ({ select: statement }),
}));
const { getFeedPage } = await import('~/server/domain/entries');

afterAll(() => {
  mock.module('~/server/utils/db', () => actualDb);
});

const row = (id: string) => ({
  entry: { id },
  speaker: null,
  media: null,
  pending: null,
});

test('a duplicate row does not end the feed', async () => {
  rows = [row('b'), row('b'), row('a')];
  const page = await getFeedPage('owner', { limit: 3, before: null });
  expect(page.words).toHaveLength(2);
  expect(page.hasNext).toBe(true);
});

test('fewer rows than the limit end the feed', async () => {
  rows = [row('b'), row('a')];
  const page = await getFeedPage('owner', { limit: 3, before: null });
  expect(page.hasNext).toBe(false);
});
