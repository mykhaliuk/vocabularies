import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from 'bun:test';
import { createMomentSource } from '~/utils/moment-source';
import type { MomentSource, NetworkAnswer } from '~/utils/moment-source';

const FILE = new Blob(['file']);
const LATE_MS = 60;
const NETWORK: NetworkAnswer = { url: 'signed' };
const NO_ANSWER: NetworkAnswer = { failure: 'no-answer' };

let created: ReturnType<typeof spyOn>;
let revoked: ReturnType<typeof spyOn>;

beforeAll(() => {
  created = spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:kept');
  revoked = spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
beforeEach(() => {
  created.mockClear();
  revoked.mockClear();
});
afterAll(() => {
  created.mockRestore();
  revoked.mockRestore();
});

const setUp = ({
  kept = null as Blob | null,
  lookupMs = 0,
  network = NETWORK as NetworkAnswer,
  isOffline = false,
}) => {
  const asked: boolean[] = [];
  const state = { network };
  const source = createMomentSource({
    readKept: async () => {
      if (lookupMs > 0) await Bun.sleep(lookupMs);
      return kept;
    },
    askNetwork: async (isFresh) => {
      asked.push(isFresh);
      return state.network;
    },
    isOffline: () => isOffline,
    lookupLimitMs: 20,
  });
  return { source, asked, state };
};

const take = (next: MomentSource) =>
  'use' in next ? next.use() : `failure: ${next.failure}`;

describe('the source of a moment', () => {
  test('without a file it streams, with a fresh address after a failure', async () => {
    const { source, asked } = setUp({});
    expect(take(await source.open(false))).toBe('signed');
    await source.open(true);
    expect(asked).toEqual([false, true]);
  });

  test('a slow lookup does not hold the start', async () => {
    const { source } = setUp({ kept: FILE, lookupMs: LATE_MS });
    expect(take(await source.open(false))).toBe('signed');
  });

  test('a late lookup still decides when the network gives no answer', async () => {
    const late = setUp({ kept: FILE, lookupMs: LATE_MS, network: NO_ANSWER });
    expect(take(await late.source.open(false))).toBe('blob:kept');
    const none = setUp({ lookupMs: LATE_MS, network: NO_ANSWER });
    expect(take(await none.source.open(false))).toBe('failure: absent');
  });

  test('a refusal is not the same as no connection', async () => {
    const { source } = setUp({ network: { failure: 'refused' } });
    expect(take(await source.open(false))).toBe('failure: broken');
  });

  test('a kept file that fails gives way to a fresh address', async () => {
    const { source, asked } = setUp({ kept: FILE });
    expect(take(await source.open(false))).toBe('blob:kept');
    expect(asked).toEqual([]);
    expect(take(await source.openAgain())).toBe('signed');
    expect(asked).toEqual([true]);
    expect(revoked).toHaveBeenCalledTimes(1);
  });

  test('an answer that nobody uses changes nothing', async () => {
    const { source } = setUp({ kept: FILE });
    await source.open(false);
    expect(created).not.toHaveBeenCalled();
    take(await source.open(false));
    await source.openAgain();
    expect(revoked).not.toHaveBeenCalled();
    expect(source.isFromDevice()).toBe(true);
  });

  test('a kept file that fails without a network is not called absent', async () => {
    const { source, state } = setUp({ kept: FILE, isOffline: true });
    take(await source.open(false));
    state.network = NO_ANSWER;
    expect(take(await source.openAgain())).toBe('failure: broken');
    expect(source.explainFailure()).toBe('broken');
  });

  test('a stream that broke is absent only without a network', async () => {
    for (const isOffline of [true, false]) {
      const { source } = setUp({ isOffline });
      take(await source.open(false));
      take(await source.openAgain());
      expect(source.explainFailure()).toBe(isOffline ? 'absent' : 'broken');
    }
  });
});
