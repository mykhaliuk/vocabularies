import { describe, expect, test } from 'bun:test';
import { downloadFile } from '~/utils/download-file';
import { chooseMoments } from '~/utils/moment-choice';
import type { MomentState } from '~/utils/moment-choice';
import { withTimeLimit } from '~/utils/time-limit';

Object.assign(globalThis, { withTimeLimit });

const choose = (state: Partial<MomentState>) =>
  chooseMoments({
    newestFirst: [],
    isComplete: true,
    keptSizes: new Map(),
    knownSizes: new Map(),
    failed: new Set(),
    limitBytes: 100,
    ...state,
  });

describe('which moments the device keeps', () => {
  test('downloads the missing ones, newest first, and removes the rest', () => {
    const choice = choose({
      newestFirst: ['new', 'kept', 'older'],
      keptSizes: new Map([
        ['kept', 10],
        ['replaced', 10],
      ]),
    });
    expect(choice.toDownload).toEqual(['new', 'older']);
    expect(choice.toRemove).toEqual(['replaced']);
  });

  test('a new moment takes the room of the oldest ones', () => {
    const choice = choose({
      newestFirst: ['new', 'b', 'a'],
      keptSizes: new Map([
        ['b', 50],
        ['a', 49],
      ]),
      knownSizes: new Map([['new', 20]]),
    });
    expect(choice).toEqual({ toDownload: ['new'], toRemove: ['a'] });
  });

  test('a known size that does not fit ends the list without a request', () => {
    const choice = choose({
      newestFirst: ['a', 'large', 'small'],
      keptSizes: new Map([['a', 60]]),
      knownSizes: new Map([
        ['large', 50],
        ['small', 1],
      ]),
    });
    expect(choice).toEqual({ toDownload: [], toRemove: [] });
  });

  test('a moment that failed takes no room from the older ones', () => {
    const choice = choose({
      newestFirst: ['failed', 'a'],
      keptSizes: new Map([['a', 20]]),
      knownSizes: new Map([['failed', 90]]),
      failed: new Set(['failed']),
    });
    expect(choice).toEqual({ toDownload: [], toRemove: [] });
  });

  test('incomplete words do not say that a file has no word', () => {
    const keptSizes = new Map([['unknown', 40]]);
    expect(choose({ isComplete: false, keptSizes }).toRemove).toEqual([]);
  });
});

const serve = (answer: () => Response) =>
  Bun.serve({ port: 0, fetch: () => answer() });

describe('the download of a file', () => {
  test('gives the whole file with its type, after its size was accepted', async () => {
    const server = serve(
      () =>
        new Response('0123456789', {
          headers: { 'content-type': 'audio/mp4' },
        }),
    );
    const address = server.url.href;
    const sizes: number[] = [];
    const file = await downloadFile(address, (size) => sizes.push(size) > 0);
    expect(await file?.text()).toBe('0123456789');
    expect(file?.type).toBe('audio/mp4');
    expect(sizes).toEqual([10]);
    expect(await downloadFile(address, () => false)).toBeNull();
    await server.stop(true);
  });

  test('the page of an error is not a file', async () => {
    const server = serve(() => new Response('no', { status: 404 }));
    await expect(downloadFile(server.url.href, () => true)).rejects.toThrow();
    await server.stop(true);
  });
});

test('a time limit also ends an answer that stops after its headers', async () => {
  const server = serve(
    () =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(new Uint8Array(5)),
        }),
      ),
  );
  const request = withTimeLimit(200, async (signal) => {
    const answer = await fetch(server.url, { signal });
    return answer.text();
  });
  await expect(request).rejects.toThrow();
  await server.stop(true);
});
