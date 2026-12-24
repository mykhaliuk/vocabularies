import type { MediaPlaybackUrls } from '~/server/utils/entry-view';

const MOMENTS_LIMIT = 25;
const MOMENTS_LIMIT_BYTES = 50 * 1024 * 1024;
const MIN_FREED_BYTES = 5 * 1024 * 1024;
const STATUS_TIMEOUT_MS = 10_000;

let limitBytes = MOMENTS_LIMIT_BYTES;
const knownSizes = new Map<string, number>();
const failed = new Set<string>();

const isSessionOver = () => readDeviceSession() !== 'in' || isEraseOwed();

const askForAddress = async (mediaId: string): Promise<string | null> => {
  try {
    const answer = await withTimeLimit(STATUS_TIMEOUT_MS, (signal) =>
      $fetch<Partial<MediaPlaybackUrls>>('/api/media/status', {
        query: { mediaId },
        credentials: 'include',
        signal,
        retry: false,
      }),
    );
    return answer.audioUrl ?? answer.videoUrl ?? null;
  } catch (error) {
    const hasAnswer = (error as { status?: number }).status !== undefined;
    if (hasAnswer) return null;
    throw error;
  }
};

const makeRoom = async (
  epoch: string,
  newestFirst: string[],
  failedBytes: number,
) => {
  const sizes = await readMomentSizes(epoch);
  const withoutWord = [...sizes.keys()].filter(
    (id) => !newestFirst.includes(id),
  );
  const oldestFirst = [
    ...withoutWord,
    ...newestFirst.filter((id) => sizes.has(id)).reverse(),
  ];
  const neededBytes = Math.max(MIN_FREED_BYTES, failedBytes);
  const toRemove: string[] = [];
  let freedBytes = 0;
  let leftBytes = 0;
  for (const id of oldestFirst) {
    const sizeBytes = sizes.get(id) ?? 0;
    if (freedBytes < neededBytes) {
      toRemove.push(id);
      freedBytes += sizeBytes;
    } else {
      leftBytes += sizeBytes;
    }
  }
  limitBytes = leftBytes;
  await removeMomentFiles(epoch, toRemove);
};

const removeWhenSessionEnded = async (epoch: string, id: string) => {
  const now = await readKeptEpochOnDevice();
  if (isSessionOver() || (now.isOnDisk && now.epoch !== epoch)) {
    await deleteMomentCache(epoch);
  } else if (!now.isOnDisk) {
    await removeMomentFiles(epoch, [id]);
  }
};

const readState = async () => {
  const { epoch, isOnDisk, isComplete, newestFirst } =
    await readNewestMoments(MOMENTS_LIMIT);
  if (epoch === null || !isOnDisk || isSessionOver()) return null;
  const keptSizes = await readMomentSizes(epoch);
  const choose = () =>
    chooseMoments({
      newestFirst,
      isComplete,
      keptSizes,
      knownSizes,
      failed,
      limitBytes,
    });
  return { epoch, newestFirst, choose };
};

type State = NonNullable<Awaited<ReturnType<typeof readState>>>;

const copyOne = async (id: string, { epoch, newestFirst, choose }: State) => {
  const address = await askForAddress(id);
  if (address === null) {
    failed.add(id);
    return;
  }
  try {
    const file = await downloadFile(address, (sizeBytes) => {
      knownSizes.set(id, sizeBytes);
      return choose().toDownload.includes(id);
    });
    if (file === null) return;
    await removeMomentFiles(epoch, choose().toRemove);
    await writeMomentFile(epoch, id, file);
  } catch (error) {
    console.error('[kept-moments] copy of one failed', error);
    failed.add(id);
    if (isQuotaError(error)) {
      await makeRoom(epoch, newestFirst, knownSizes.get(id) ?? 0);
    }
    return;
  }
  await removeWhenSessionEnded(epoch, id);
};

const run = async () => {
  for (;;) {
    const state = await readState();
    if (state === null) return;
    const { toDownload, toRemove } = state.choose();
    await removeMomentFiles(state.epoch, toRemove);
    const next = toDownload[0];
    if (next === undefined) return;
    await copyOne(next, state);
  }
};

let isRunning = false;
let isRunWanted = false;
let hasReturned = false;

export const copyMoments = async (isReturn = false) => {
  if (!canKeepFiles()) return;
  isRunWanted = true;
  hasReturned ||= isReturn;
  if (isRunning) return;
  isRunning = true;
  while (isRunWanted) {
    isRunWanted = false;
    if (hasReturned) failed.clear();
    hasReturned = false;
    try {
      await run();
    } catch (error) {
      console.error('[kept-moments] copy failed', error);
    }
  }
  isRunning = false;
};

export const readKeptMoment = async (mediaId: string): Promise<Blob | null> => {
  if (isSessionOver()) return null;
  try {
    const { epoch } = await readKeptEpochOnDevice();
    return epoch === null ? null : await readMomentFile(epoch, mediaId);
  } catch (error) {
    console.error('[kept-moments] read failed', error);
    return null;
  }
};

export const sweepMoments = async () => {
  try {
    const namesBeforeEpoch = await listMomentCaches();
    if (namesBeforeEpoch.length === 0) return;
    const { epoch, isOnDisk } = await readKeptEpochOnDevice();
    if (isSessionOver()) await deleteMomentCachesExcept(null, namesBeforeEpoch);
    else if (isOnDisk) await deleteMomentCachesExcept(epoch, namesBeforeEpoch);
  } catch (error) {
    console.error('[kept-moments] sweep failed', error);
  }
};

export const giveMomentsUpForWords = async () => {
  limitBytes = 0;
  try {
    await deleteMomentCachesExcept(null, await listMomentCaches());
  } catch (error) {
    console.error('[kept-moments] removal failed', error);
  }
};
