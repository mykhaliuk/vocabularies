import { canStillArrive, classifyFailure, readFailure } from './outbox-sender';
import { UploadError, isDeadSlot, isTemporaryRefusal } from './upload-file';
import type {
  OutboxItem,
  OutboxStore,
  RemovedRecording,
  SentWord,
} from './outbox-store';

const BAD_REQUEST = 400;
const FIRST_SERVER_ERROR = 500;
const FIRST_PAUSE_MS = 30_000;
const LONGEST_PAUSE_MS = 10 * 60_000;

export const CONFLICT = 'ENTRY_MOMENT_CONFLICT';
export const LOST_FILE = 'FILE_LOST';
const REFUSED_BY_STORAGE = 'STORAGE_REFUSED';
const REFUSED_BY_SERVER = 'REFUSED';

export type WordMedia = { isGone: true } | { mediaId: string | null };

interface RecordingSenderOptions {
  outbox: OutboxStore;
  attach: (
    item: SentWord,
  ) => Promise<{ upload: { uploadUrl: string; key: string } | null }>;
  upload: (
    item: SentWord,
    uploadUrl: string,
    file: Blob,
    signal: AbortSignal,
  ) => Promise<unknown>;
  confirm: (item: SentWord, key: string) => Promise<unknown>;
  removeMedia: (item: RemovedRecording) => Promise<unknown>;
  readMedia: (id: string) => Promise<WordMedia>;
  onAccepted: (item: SentWord) => Promise<unknown>;
  onRemoved: (item: RemovedRecording) => Promise<unknown>;
  onWordGone: (id: string) => Promise<unknown>;
  onChange: () => Promise<unknown>;
  canSettle: () => boolean;
  now?: () => number;
}

type Outcome = 'done' | 'later' | 'stop';

type SendableItem = SentWord | RemovedRecording;

const isSendable = (item: OutboxItem): item is SendableItem =>
  item.state === 'recording-waiting' || item.state === 'recording-removed';

const ageKey = (item: SendableItem) =>
  item.state === 'recording-removed' ? '' : item.keptAt;

const isRefusedByBucket = (error: unknown) =>
  error instanceof UploadError &&
  error.status < FIRST_SERVER_ERROR &&
  !isTemporaryRefusal(error);

export const createRecordingSender = ({
  outbox,
  attach,
  upload,
  confirm,
  removeMedia,
  readMedia,
  onAccepted,
  onRemoved,
  onWordGone,
  onChange,
  canSettle,
  now = Date.now,
}: RecordingSenderOptions) => {
  const pauses = new Map<string, { count: number; until: number }>();
  let current: { id: string; abort: () => void } | null = null;
  let signals = 0;

  const pause = (id: string) => {
    const count = (pauses.get(id)?.count ?? 0) + 1;
    const pauseMs = Math.min(
      FIRST_PAUSE_MS * 2 ** (count - 1),
      LONGEST_PAUSE_MS,
    );
    pauses.set(id, { count, until: now() + pauseMs });
  };

  const endPauses = () => {
    signals += 1;
    pauses.clear();
  };
  const endPause = (id: string) => {
    signals += 1;
    pauses.delete(id);
  };

  const abort = (id: string) => {
    if (current?.id === id) current.abort();
  };

  const abortAll = () => current?.abort();

  const refuse = async (id: string, reason: string): Promise<Outcome> => {
    await outbox.refuseRecording(id, reason);
    return 'done';
  };

  const settle = async (item: SentWord): Promise<Outcome> => {
    await onAccepted(item);
    if (canSettle()) await outbox.settleRecording(item.id);
    return 'done';
  };

  const forgetWord = async (id: string): Promise<Outcome> => {
    await onWordGone(id);
    await outbox.forgetRecording(id);
    return 'done';
  };

  const followRemovedRow = async (item: SentWord): Promise<Outcome> => {
    let media: WordMedia;
    try {
      media = await readMedia(item.id);
    } catch {
      return 'later';
    }
    if ('isGone' in media) return forgetWord(item.id);
    if (media.mediaId !== null) return refuse(item.id, CONFLICT);
    await outbox.forgetRecording(item.id);
    return 'done';
  };

  const explainFailure = async (
    error: unknown,
    item: SentWord,
  ): Promise<Outcome> => {
    const { code } = readFailure(error);
    if (code === 'ENTRY_NOT_FOUND') return forgetWord(item.id);
    if (code === 'MEDIA_NOT_FOUND') return followRemovedRow(item);
    const failure = classifyFailure(error);
    if (failure !== 'refused') return failure;
    return refuse(item.id, code ?? REFUSED_BY_SERVER);
  };

  const tryConfirm = async (
    item: SentWord,
    key: string,
  ): Promise<Outcome | 'absent'> => {
    try {
      await confirm(item, key);
    } catch (error) {
      const { status, code } = readFailure(error);
      const isAbsent = status === BAD_REQUEST && code === undefined;
      return isAbsent ? 'absent' : explainFailure(error, item);
    }
    return settle(item);
  };

  const put = async (item: SentWord, uploadUrl: string, file: Blob) => {
    const controller = new AbortController();
    current = { id: item.id, abort: () => controller.abort() };
    try {
      await upload(item, uploadUrl, file, controller.signal);
      return null;
    } catch (error) {
      return error;
    } finally {
      current = null;
    }
  };

  const sendFile = async (id: string): Promise<Outcome> => {
    const file = await outbox.readFile(id);
    const item = await outbox.startAttach(id, now());
    if (!item) return 'done';
    if (!file) return refuse(id, LOST_FILE);

    const { upload: slot } = await attach(item);
    if (slot === null) return settle(item);
    const noted = await outbox.noteKey(id, slot.key);
    if (!noted) return 'done';

    const refusal = await put(noted, slot.uploadUrl, file);
    if (!(await outbox.readWaitingRecording(id))) return 'done';
    if (refusal !== null) {
      const isFirstDeadSlot = isDeadSlot(refusal) && !pauses.has(id);
      if (isFirstDeadSlot || !isRefusedByBucket(refusal)) return 'later';
    }
    const outcome = await tryConfirm(noted, slot.key);
    if (outcome !== 'absent') return outcome;
    return refuse(id, refusal ? REFUSED_BY_STORAGE : REFUSED_BY_SERVER);
  };

  const sendRecording = async (id: string): Promise<Outcome> => {
    const item = await outbox.readWaitingRecording(id);
    if (!item) return 'done';
    try {
      const { key } = item.recording;
      if (key !== null) {
        const outcome = await tryConfirm(item, key);
        if (outcome !== 'absent') return outcome;
      }
      return await sendFile(id);
    } catch (error) {
      return explainFailure(error, item);
    }
  };

  const sendRemoval = async (item: RemovedRecording): Promise<Outcome> => {
    try {
      await removeMedia(item);
    } catch (error) {
      if (readFailure(error).code !== 'ENTRY_NOT_FOUND') {
        return classifyFailure(error) === 'stop' ? 'stop' : 'later';
      }
    }
    if (canStillArrive(item.lastAttachAt, now())) return 'done';
    await onRemoved(item);
    await outbox.finishRemoval(item.id);
    return 'done';
  };

  const isPaused = (id: string) => (pauses.get(id)?.until ?? 0) > now();

  const runRound = async (owner: string) => {
    const waiting = (await outbox.list(owner)).filter(isSendable);
    waiting.sort((a, b) => ageKey(a).localeCompare(ageKey(b)));
    for (const item of waiting) {
      if (isPaused(item.id)) continue;
      const signalsBefore = signals;
      const outcome =
        item.state === 'recording-removed'
          ? await sendRemoval(item)
          : await sendRecording(item.id);
      await onChange();
      if (outcome === 'stop') return;
      if (outcome === 'done') pauses.delete(item.id);
      else if (signals === signalsBefore) pause(item.id);
    }
  };

  return { runRound, abort, abortAll, endPause, endPauses };
};
