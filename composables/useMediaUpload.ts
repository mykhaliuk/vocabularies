import type { EntrySpeakerView, MediaView } from '~/server/utils/entry-view';
import {
  UploadAbort,
  UploadError,
  isAlreadyStored,
  isDeadSlot,
  putWithProgress,
} from '~/utils/upload-file';
import type { UploadSlot } from '~/utils/upload-file';
import type { Author } from './useWaitingWords';

export type ComposePhase =
  | 'idle'
  | 'keeping'
  | 'creating'
  | 'uploading'
  | 'finalizing'
  | 'done'
  | 'error';

export interface ComposeInput {
  word: string;
  gloss: string;
  sid: string | undefined;
  speaker: EntrySpeakerView | null;
  story: string;
  file: File | null;
  durationSec?: number;
}

export interface ComposeTarget {
  entryId: string | undefined;
}

interface PendingUpload {
  entryId: string;
  upload: UploadSlot | null;
  media: MediaView | null;
  isStored: boolean;
  openedFor: string | undefined;
}

const messageFromError = (error: unknown, fallback: string): string => {
  const data = (
    error as { data?: { statusMessage?: string; message?: string } }
  )?.data;
  return data?.statusMessage ?? data?.message ?? fallback;
};

const SETTLING_PHASES: ReadonlySet<ComposePhase> = new Set([
  'keeping',
  'creating',
  'uploading',
  'finalizing',
]);

const toMediaDeclaration = (file: File) => ({
  contentType: file.type,
  sizeBytes: file.size,
});

interface Draft {
  author: Promise<Author>;
  id: string;
  mediaId: string;
  content: string | null;
  file: File | null;
  triedAt: number | null;
}

const createIds = () => ({
  id: crypto.randomUUID(),
  mediaId: crypto.randomUUID().replaceAll('-', ''),
});

const describe = ({ word, gloss, sid, story }: ComposeInput) =>
  JSON.stringify([word, gloss, sid, story]);

const attachToEntry = async (entryId: string, file: File) => {
  const { upload } = await $fetch<{ upload: UploadSlot }>(
    `/api/entries/${encodeURIComponent(entryId)}/media`,
    {
      method: 'POST',
      credentials: 'include',
      body: toMediaDeclaration(file),
    },
  );
  return { upload, media: null };
};

export const useMediaUpload = () => {
  const phase = ref<ComposePhase>('idle');
  const progress = ref(0);
  const errorMessage = ref<string | undefined>();
  const errorCode = ref<string | undefined>();

  let resumeFrom: PendingUpload | null = null;

  let runId = 0;

  let draft: Draft | null = null;

  const startDraft = () => {
    draft = {
      author: identifyAuthor(),
      ...createIds(),
      content: null,
      file: null,
      triedAt: null,
    };
  };

  const deleteTry = async (abandoned: Draft | null) => {
    if (abandoned === null || abandoned.triedAt === null) return;
    const { id, triedAt, author } = abandoned;
    abandoned.triedAt = null;
    await deleteEarlierTry(id, await author, triedAt);
  };

  const openTry = async (input: ComposeInput): Promise<Draft> => {
    const open = draft;
    if (open === null) throw new Error('[useMediaUpload] no draft is open');
    const content = describe(input);
    const isChanged =
      open.content !== null &&
      (open.content !== content || open.file !== input.file);
    if (isChanged) {
      resumeFrom = null;
      await deleteTry(open);
      Object.assign(open, createIds());
    }
    open.content = content;
    open.file = input.file;
    return open;
  };

  const keepWord = async (input: ComposeInput, open: Draft) => {
    const { id, mediaId } = open;
    const author = await open.author;
    open.triedAt = Date.now();
    return keepNewWord(
      {
        id,
        word: input.word.trim(),
        gloss: input.gloss.trim() || null,
        story: input.story.trim() || null,
        sid: input.sid ?? null,
        speaker: input.speaker,
        saidAt: toLocalDay(new Date()),
      },
      author,
      input.file && {
        mediaId,
        file: input.file,
        durationSec: input.durationSec,
      },
    );
  };

  const attachToNewWord = async (
    { id, mediaId, author }: Draft,
    file: File,
  ) => {
    const { owner } = await author;
    const recording = { mediaId, type: file.type, sizeBytes: file.size };
    return attachRecording({ id, owner, recording });
  };

  let cancelledThrough = 0;

  let questionedRun = 0;

  const uploads = new Map<number, XMLHttpRequest>();

  const isCancelled = (run: number) => run <= cancelledThrough;

  const reset = () => {
    phase.value = 'idle';
    progress.value = 0;
    errorMessage.value = undefined;
    errorCode.value = undefined;
    resumeFrom = null;
    questionedRun = 0;
  };

  const fail = (error: unknown, fallback: string) => {
    const data = (error as { data?: { data?: { code?: string } } })?.data;
    if (error instanceof NotKeptError) errorCode.value = error.reason;
    else {
      errorCode.value =
        error instanceof UploadError ? error.code : data?.data?.code;
    }
    errorMessage.value = messageFromError(error, fallback);
    phase.value = 'error';
    return null;
  };

  const swap = () => {
    phase.value = 'idle';
    progress.value = 0;
    errorMessage.value = undefined;
    errorCode.value = undefined;
    if (resumeFrom !== null) {
      resumeFrom = { ...resumeFrom, upload: null, isStored: false };
    }
  };

  const abandonRun = (run: number) => {
    if (run === runId) reset();
    return null;
  };

  const discardRun = (run: number, entryId: string, isOwnEntry: boolean) => {
    if (isOwnEntry) void requestDeletion(entryId);
    return abandonRun(run);
  };

  const askCancel = () => {
    questionedRun = runId;
  };

  const unaskCancel = () => {
    questionedRun = 0;
  };

  const cancel = () => {
    cancelledThrough = runId;
    for (const xhr of uploads.values()) xhr.abort();
    if (SETTLING_PHASES.has(phase.value)) return;
    const asked = questionedRun === runId;
    const pending = phase.value === 'done' && !asked ? null : resumeFrom;
    if (pending === null) {
      void deleteTry(draft);
      abandonRun(runId);
      return;
    }
    discardRun(runId, pending.entryId, pending.openedFor === undefined);
  };

  const submit = async (
    input: ComposeInput,
    target: ComposeTarget,
  ): Promise<{ entryId: string; mediaId?: string } | null> => {
    const run = ++runId;
    errorMessage.value = undefined;
    errorCode.value = undefined;

    const attachTo = target.entryId;
    const { file } = input;
    const isOwnEntry = attachTo === undefined;

    if (resumeFrom && resumeFrom.openedFor !== attachTo) resumeFrom = null;

    if (attachTo !== undefined && file === null) {
      phase.value = 'done';
      return { entryId: attachTo };
    }

    let slot: UploadSlot | null = null;
    let open: Draft | null = null;
    const finish = (entryId: string, mediaId?: string) => {
      if (open !== null) open.triedAt = null;
      phase.value = 'done';
      return { entryId, mediaId };
    };
    let pending = resumeFrom;
    progress.value = 0;
    phase.value = 'creating';
    try {
      if (isOwnEntry) open = await openTry(input);
      if (isCancelled(run)) return abandonRun(run);
      pending = resumeFrom;
      if (pending === null && open !== null) {
        if (file !== null) phase.value = 'keeping';
        const place = await keepWord(input, open);
        pending = {
          entryId: open.id,
          upload: null,
          media: null,
          isStored: false,
          openedFor: attachTo,
        };
        if (isCancelled(run)) return discardRun(run, pending.entryId, true);
        resumeFrom = pending;
        if (file === null || place === 'device') {
          return finish(pending.entryId);
        }
      }
      if (file === null) throw new Error('[useMediaUpload] no file to attach');
      const entryId = pending?.entryId ?? attachTo;
      if (entryId === undefined) throw new Error('[useMediaUpload] no word');
      pending ??= {
        entryId,
        upload: null,
        media: null,
        isStored: false,
        openedFor: attachTo,
      };
      slot = pending.upload;
      phase.value = 'creating';
      if (slot === null) {
        const attached =
          open === null
            ? await attachToEntry(entryId, file)
            : await attachToNewWord(open, file);
        slot = attached.upload;
        if (isCancelled(run)) return discardRun(run, entryId, isOwnEntry);
        if (slot === null) {
          if (attached.media) await showOwnMoment(entryId, attached.media);
          return finish(entryId, open?.mediaId);
        }
        pending = { ...pending, ...attached, isStored: false };
        resumeFrom = pending;
      }
    } catch (error) {
      if (isCancelled(run)) {
        if (pending) return discardRun(run, pending.entryId, isOwnEntry);
        void deleteTry(open);
        return abandonRun(run);
      }
      const isNewWord = isOwnEntry && resumeFrom === null;
      return fail(
        error,
        isNewWord
          ? 'Could not save this word.'
          : 'Could not attach this media.',
      );
    }

    const { entryId, media } = pending;
    if (!pending.isStored) {
      phase.value = 'uploading';
      progress.value = 0;
      try {
        await putWithProgress(
          slot,
          file,
          (pct) => {
            if (!isCancelled(run)) progress.value = pct;
          },
          (xhr) => {
            uploads.set(run, xhr);
          },
        );
      } catch (error) {
        if (!isCancelled(run) && !isAlreadyStored(error)) {
          if (error instanceof UploadAbort) {
            phase.value = 'idle';
            return null;
          }
          if (isDeadSlot(error)) {
            resumeFrom = { ...pending, upload: null };
          }
          return fail(error, 'The upload did not finish.');
        }
      } finally {
        uploads.delete(run);
      }
    }

    if (isCancelled(run)) return discardRun(run, entryId, isOwnEntry);

    if (resumeFrom === pending) resumeFrom = { ...pending, isStored: true };

    phase.value = 'finalizing';
    try {
      await keepWordChange(
        () =>
          $fetch('/api/media/confirm', {
            method: 'POST',
            credentials: 'include',
            body: { key: slot.key },
          }),
        (store, _answer, epoch) =>
          media === null
            ? store.noteChange(epoch)
            : store.showMoment(entryId, media, epoch),
      );
    } catch (error) {
      if (!isCancelled(run)) {
        return fail(error, 'We could not start processing.');
      }
    }

    if (isCancelled(run)) return discardRun(run, entryId, isOwnEntry);

    return finish(entryId, slot.mediaId);
  };

  return {
    startDraft,
    phase,
    progress,
    errorMessage,
    errorCode,
    submit,
    reset,
    swap,
    cancel,
    askCancel,
    unaskCancel,
  };
};
