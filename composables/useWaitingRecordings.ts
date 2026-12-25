import type { MediaView } from '~/server/utils/entry-view';
import type {
  OutboxItem,
  Recording,
  RemovedRecording,
  WordWithRecording,
} from '~/utils/outbox-store';
import { LOST_FILE } from '~/utils/recording-sender';
import type { WordMedia } from '~/utils/recording-sender';
import type { UploadSlot } from '~/utils/upload-file';

const CONFIRM_LIMIT_MS = 60_000;

export const ownRecordings = shallowRef<WordWithRecording[]>([]);
const removedRecordings = shallowRef<RemovedRecording[]>([]);
export const uploadShare = shallowRef<{ id: string; pct: number } | null>(null);

export const recordingOf = (id: string) =>
  ownRecordings.value.find((item) => item.id === id) ?? null;

const isBeforeServer = ({ state }: WordWithRecording) =>
  state !== 'recording-sent';

export const isHeldFromPolls = (id: string, mediaId: string) => {
  const own = recordingOf(id);
  if (own?.recording.mediaId === mediaId) return isBeforeServer(own);
  return removedRecordings.value.some((item) => item.mediaId === mediaId);
};

export const isDeviceAhead = (id: string) => {
  const own = recordingOf(id);
  if (own) return isBeforeServer(own);
  return removedRecordings.value.some((item) => item.id === id);
};

export const showRecordings = (items: OutboxItem[]) => {
  ownRecordings.value = items.filter(hasRecording);
  removedRecordings.value = items.filter(
    (item) => item.state === 'recording-removed',
  );
};

export const hasRecordingWork = () =>
  removedRecordings.value.length > 0 ||
  ownRecordings.value.some(({ state }) => state === 'recording-waiting');

const toOwnMedia = (recording: Recording): MediaView => ({
  mediaId: recording.mediaId,
  kind: recording.kind,
  status: 'processing',
  durationSec: recording.durationSec,
  width: null,
  height: null,
  peaks: null,
  error: null,
});

export const layRecording = (
  id: string,
  media: MediaView | null,
): MediaView | null => {
  const removed = removedRecordings.value.find((item) => item.id === id);
  const shown = media?.mediaId === removed?.mediaId ? null : media;
  const recording = recordingOf(id)?.recording;
  if (!recording) return shown;
  if (shown && shown.mediaId !== recording.mediaId) return shown;
  if (shown && shown.status !== 'processing') return shown;
  return recording.reason === LOST_FILE ? shown : toOwnMedia(recording);
};

export interface AttachRequest {
  id: string;
  owner: string | null;
  recording: Pick<Recording, 'mediaId' | 'type' | 'sizeBytes'>;
}

interface AttachAnswer {
  media: MediaView;
  upload: UploadSlot | null;
}

const isAttachAnswer = (answer: unknown): answer is AttachAnswer => {
  const { media, upload } = (answer ?? {}) as Partial<AttachAnswer>;
  if (typeof media?.mediaId !== 'string') return false;
  return upload === null || typeof upload?.uploadUrl === 'string';
};

export const attachRecording = async ({
  id,
  owner,
  recording: { mediaId, type, sizeBytes },
}: AttachRequest): Promise<AttachAnswer> => {
  const headers = await createOwnerHeaders(owner);
  const answer = await withTimeLimit(SEND_LIMIT_MS, (signal) =>
    $fetch<unknown>(`/api/entries/${encodeURIComponent(id)}/media`, {
      method: 'POST',
      credentials: 'include',
      headers,
      signal,
      body: { contentType: type, sizeBytes, mediaId },
    }),
  );
  if (!isAttachAnswer(answer)) throw new ForeignAnswerError();
  return answer;
};

const confirmRecording = async (owner: string, key: string) => {
  const headers = await createOwnerHeaders(owner);
  const answer = await withTimeLimit(CONFIRM_LIMIT_MS, (signal) =>
    $fetch<{ status?: unknown } | null>('/api/media/confirm', {
      method: 'POST',
      credentials: 'include',
      headers,
      signal,
      body: { key },
    }),
  );
  if (typeof answer?.status !== 'string') throw new ForeignAnswerError();
};

const removeMedia = async ({ id, owner, mediaId }: RemovedRecording) => {
  const headers = await createOwnerHeaders(owner);
  const answer = await withTimeLimit(SEND_LIMIT_MS, (signal) =>
    $fetch<unknown>(`/api/entries/${encodeURIComponent(id)}/media`, {
      method: 'DELETE',
      credentials: 'include',
      headers,
      signal,
      query: { mediaId },
    }),
  );
  if (answer) throw new ForeignAnswerError();
};

const NOT_FOUND = 404;

const readMedia = async (id: string): Promise<WordMedia> => {
  try {
    const { media } = await withTimeLimit(SEND_LIMIT_MS, (signal) =>
      fetchWord(id, { signal, retry: 0 }),
    );
    return { mediaId: media?.mediaId ?? null };
  } catch (error) {
    if ((error as { status?: number }).status === NOT_FOUND) {
      return { isGone: true };
    }
    throw error;
  }
};

const changeKeptWord = (
  change: Parameters<typeof keepWordChange<null>>[1],
): Promise<null> => keepWordChange(async () => null, change);

export const showOwnMoment = (id: string, media: MediaView) =>
  changeKeptWord((store, _, epoch) => store.showMoment(id, media, epoch));

const sender = createRecordingSender({
  outbox: deviceOutbox,
  attach: attachRecording,
  upload: async ({ id }, uploadUrl, file, signal) => {
    try {
      await uploadWhileItMoves({ uploadUrl }, file, {
        signal,
        onProgress: (pct) => {
          uploadShare.value = { id, pct };
        },
      });
    } finally {
      uploadShare.value = null;
    }
  },
  confirm: ({ owner }, key) => confirmRecording(owner, key),
  removeMedia,
  readMedia,
  onAccepted: async ({ id, recording }) => {
    noteSent();
    await showOwnMoment(id, toOwnMedia(recording));
  },
  onRemoved: ({ id, mediaId }) =>
    changeKeptWord((store, _, epoch) => store.removeMoment(id, epoch, mediaId)),
  onWordGone: (id) => hideEverywhere(id),
  onChange: () => refreshOutbox(),
  canSettle: () => readDeviceSession() === 'in',
});

const runRound = async () => {
  if (readDeviceSession() !== 'in') return;
  const owner = await readOwner();
  if (owner === null) return;
  await sender.runRound(owner);
  await forgetSettledRecordings();
  await leaveAfterRefusal();
};

let loop: Promise<void> | null = null;
let isRoundWanted = false;

const runRounds = async () => {
  do {
    isRoundWanted = false;
    try {
      await runRound();
    } catch (error) {
      console.error('[outbox] the round of recordings failed', error);
    }
  } while (isRoundWanted);
};

export const sendRecordings = (): Promise<void> => {
  if (loop) {
    isRoundWanted = true;
    return loop;
  }
  loop = runRounds().finally(() => {
    loop = null;
    readAgainAfterFailure();
  });
  return loop;
};

export const tryRecordingsNow = () => sender.endPauses();

export const retryRecording = async (id: string) => {
  sender.endPause(id);
  await deviceOutbox.retry(id);
  await refreshOutbox();
  await sendRecordings();
};

export const stopUpload = (id: string) => sender.abort(id);
export const stopAllUploads = () => sender.abortAll();

export const removeOwnRecording = async (id: string): Promise<boolean> => {
  if (!(await deviceOutbox.removeRecording(id))) return false;
  sender.abort(id);
  sender.endPause(id);
  await refreshOutbox();
  void sendRecordings();
  return true;
};

export const forgetReplacedRecording = async (id: string) => {
  if (recordingOf(id) === null) return;
  try {
    await deviceOutbox.forgetRecording(id);
    sender.abort(id);
    await refreshOutbox();
  } catch (error) {
    console.error('[outbox] the replaced recording stays for now', error);
  }
};

const isCopyNeeded = async ({ id, recording }: WordWithRecording) => {
  const kept = await readKeptWord(id);
  if (kept) {
    const { media } = kept;
    return (
      media?.mediaId === recording.mediaId && media.status === 'processing'
    );
  }
  return !(await readKeptFeed(1, null))?.isComplete;
};

export const forgetSettledRecordings = async () => {
  const sent = ownRecordings.value.filter((item) => !isBeforeServer(item));
  try {
    let hasRemoved = false;
    for (const item of sent) {
      if (await isCopyNeeded(item)) continue;
      await deviceOutbox.forgetRecording(item.id);
      hasRemoved = true;
    }
    if (hasRemoved) await refreshOutbox();
  } catch (error) {
    console.error('[outbox] the sent recordings stay for now', error);
  }
};

export const forgetSentRecordings = async () => {
  try {
    await deviceOutbox.removeSent();
  } catch (error) {
    console.error('[outbox] the sent recordings were not removed', error);
  }
};

export const readOwnFile = async (
  id: string,
  mediaId: string,
): Promise<Blob | null> => {
  if (recordingOf(id)?.recording.mediaId !== mediaId) return null;
  try {
    return await deviceOutbox.readFile(id);
  } catch (error) {
    console.error('[outbox] the recording cannot be read', error);
    return null;
  }
};
