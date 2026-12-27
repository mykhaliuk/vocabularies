<script setup lang="ts">
import { Loader2 } from 'lucide-vue-next';
import type { EntryDetailResponse } from '~/server/utils/entry-view';
import type { SpeakerView } from '~/server/utils/speaker-view';
import type { KnownSpeaker } from '~/composables/useWords';
import { GLOSS_MAX, STORY_MAX, WORD_MAX } from '~/shared/entry-limits';

// Compose bottom sheet (prototype compose.jsx / compose-dark screenshot),
// adapted to upload-first (VKB-67). Rises over the blurred app behind it.
const { t } = useI18n();
const { isOpen, close, notifyPosted, notifySaved, editedEntry, editedMedia } =
  useCompose();
const {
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
} = useMediaUpload();
// Shapes the picker only — the server stays the gate (ADR-0012).
const { entitlements } = useEntitlements();

// Cancel is closed while these run, so they must not be able to hang: a
// stalled write would otherwise leave the sheet with no way out at all.
const WRITE_TIMEOUT_MS = 15_000;

const premiumOpen = ref(false);
const confirmOpen = ref(false);

// A submit that finishes while "Discard this word?" is on screen must not
// answer it: onKeep parks here, and whatever the user taps decides.
let answerQuestion: ((keep: boolean) => void) | null = null;

const questionAnswered = () =>
  new Promise<boolean>((resolve) => {
    answerQuestion = resolve;
  });

const settleQuestion = (keep: boolean) => {
  if (keep) unaskCancel();
  confirmOpen.value = false;
  const notify = answerQuestion;
  answerQuestion = null;
  notify?.(keep);
};

const videoLimitLabel = computed(() => {
  const seconds = entitlements.value?.maxVideoDurationSec;
  return seconds === undefined
    ? ''
    : t('app.compose.media.seconds', { n: seconds });
});

const word = ref('');
const sid = ref<string | undefined>();
const confirmedSid = ref<string | undefined>();
const gloss = ref('');
const story = ref('');
const file = ref<File | null>(null);
const fileDurationSec = ref<number | undefined>();

const takeFile = (taken: File | null, durationSec?: number) => {
  file.value = taken;
  fileDurationSec.value = durationSec;
};

const wordInput = ref<HTMLInputElement | null>(null);
const speakerChips = ref<{ resetPanel: () => void } | null>(null);
const mediaPanel = ref<{ reset: () => void } | null>(null);

const isEditing = computed(() => editedEntry.value !== null);

const isKeptMediaDropped = ref(false);
const keptMedia = computed(() =>
  isKeptMediaDropped.value ? null : editedMedia.value,
);

// This sheet is writing the entry itself; cancel is closed for it (ADR-0016).
const isCommitting = ref(false);
const saveError = ref<string | undefined>();

const savedMediaId = ref<string | undefined>();
const hasWrittenFields = ref(false);
const hasDroppedMedia = ref(false);

// Anything past recall. A confirmed upload counts from 'finalizing' on: the
// confirm is already in the air, and ADR-0009 binds the clip to the word
// once processing finishes, whatever this sheet does next.
const isPartlySaved = computed(
  () =>
    savedMediaId.value !== undefined ||
    phase.value === 'finalizing' ||
    hasWrittenFields.value ||
    hasDroppedMedia.value,
);

// A different file is a different upload, whatever the last one achieved.
// The slot goes with it: it is signed against the previous file's length, so
// reusing it would have the next PUT refused.
watch(file, () => {
  savedMediaId.value = undefined;
  swap();
});

const speakersList = ref<KnownSpeaker[]>([]);

const chosenSpeaker = computed(() => {
  const chosen = speakersList.value.find(({ id }) => id === sid.value);
  if (!chosen) return null;
  const { name, tone, rel, birthday } = chosen;
  return { name, tone, rel, birthday };
});

const openedSid = () => editedEntry.value?.sid ?? undefined;

const showPeople = (people: KnownSpeaker[]) => {
  const isOfOpening = confirmedSid.value === openedSid();
  const isUntouched = isOfOpening && sid.value === confirmedSid.value;
  speakersList.value = mergePeople(
    speakersList.value,
    people,
    isUntouched ? undefined : sid.value,
  );
  if (sid.value === undefined) chooseSpeaker(undefined);
};

const loadSpeakers = async () => {
  showPeople(await readKeptSpeakers());
  const people = await readPeople();
  if (people) showPeople((await readKeptPeople()) ?? people);
};

watch(peopleVersion, async () => {
  if (!isOpen.value) return;
  const people = await readKeptPeople();
  if (people) showPeople(people);
});

const onSpeakerCreated = (speaker: SpeakerView) => {
  if (speakersList.value.some(({ id }) => id === speaker.id)) return;
  speakersList.value = [...speakersList.value, speaker];
};

const keptName = computed(() => {
  const isInList = speakersList.value.some(
    ({ id }) => id === confirmedSid.value,
  );
  const isOfOpening = confirmedSid.value === openedSid();
  return isOfOpening && !isInList
    ? editedEntry.value?.speaker?.name
    : undefined;
});

const chooseSpeaker = (personId: string | undefined) => {
  const isBackToKept = personId === undefined && keptName.value !== undefined;
  sid.value = isBackToKept ? confirmedSid.value : personId;
};

const SPEAKER_NOT_FOUND = 'SPEAKER_NOT_FOUND';

const forgetGoneSpeaker = () => {
  sid.value = confirmedSid.value;
  saveError.value = t('app.compose.speaker.gone');
  void readPeople();
};

const isBusy = computed(
  () =>
    isCommitting.value ||
    phase.value === 'keeping' ||
    phase.value === 'creating' ||
    phase.value === 'uploading' ||
    phase.value === 'finalizing',
);
const isRecorderActive = ref(false);
const canPost = computed(
  () =>
    word.value.trim().length > 0 && !isBusy.value && !isRecorderActive.value,
);

// Only the row writes close the exit, and they are bounded below. Blocking
// the upload too would strand an edit behind a stalled connection for no
// gain: aborted bytes never confirm, so they never reach the word.
const isCancelBlocked = computed(() => isEditing.value && isCommitting.value);

const sheetTitle = computed(() =>
  isEditing.value ? t('app.compose.editTitle') : t('app.compose.title'),
);

const primaryLabel = computed(() => {
  if (isEditing.value) {
    return isBusy.value ? t('app.compose.saving') : t('app.compose.save');
  }
  return isBusy.value ? t('app.compose.keeping') : t('app.compose.keep');
});

// A media failure is reported inside the picker, next to the file it is
// about; everything else belongs to the form.
const formError = computed(() => {
  if (saveError.value !== undefined) return saveError.value;
  if (phase.value === 'error' && file.value === null) return errorMessage.value;
  return undefined;
});

// Async progress is otherwise invisible to a screen reader: the button label
// and the progress bar both change without moving focus.
const liveStatus = computed(() => {
  if (phase.value === 'uploading') {
    return t('app.compose.media.uploading', { pct: progress.value });
  }
  if (phase.value === 'keeping') return t('app.compose.media.keeping');
  if (phase.value === 'finalizing') return t('app.compose.media.finalizing');
  return '';
});

// The fields never carry over between openings.
const fillForm = () => {
  const entry = editedEntry.value;
  word.value = entry?.word ?? '';
  confirmedSid.value = entry?.sid ?? undefined;
  sid.value = confirmedSid.value;
  gloss.value = entry?.gloss ?? '';
  story.value = entry?.story ?? '';
  takeFile(null);
  isKeptMediaDropped.value = false;
  isCommitting.value = false;
  saveError.value = undefined;
  savedMediaId.value = undefined;
  hasWrittenFields.value = false;
  hasDroppedMedia.value = false;
  speakerChips.value?.resetPanel();
  reset();
};

// Fill + focus when the sheet opens. The timer is cleared on close so focus
// is never moved into a sheet that has already gone inert.
let focusTimer: ReturnType<typeof setTimeout> | null = null;

watch(isOpen, (open) => {
  if (focusTimer !== null) clearTimeout(focusTimer);
  if (!open) {
    // The premium sheet teleports to <body>, so the closed sheet's `inert`
    // never reaches it — left open it would float over a closed compose.
    premiumOpen.value = false;
    mediaPanel.value?.reset();
    settleQuestion(true);
    return;
  }
  fillForm();
  if (!isEditing.value) startDraft();
  speakersList.value = [];
  void loadSpeakers();
  focusTimer = setTimeout(() => wordInput.value?.focus(), 280);
});

// Dismissing is a discard (VKB-154): the sheet goes at once and the composable
// deletes behind it, so a half-written word never survives as a text-only
// entry nobody asked for. The confirm is the guard against a mis-tap.
const hasContent = computed(
  () =>
    word.value.trim().length > 0 ||
    gloss.value.trim().length > 0 ||
    story.value.trim().length > 0 ||
    sid.value !== undefined ||
    !!file.value ||
    isRecorderActive.value,
);

// An edit opens full, so "is there anything here?" would ask on every
// dismissal. What is worth a confirm is what would be lost.
const hasFieldChanges = computed(() => {
  const entry = editedEntry.value;
  if (entry === null) return false;
  return (
    word.value !== entry.word ||
    gloss.value !== (entry.gloss ?? '') ||
    story.value !== (entry.story ?? '') ||
    sid.value !== confirmedSid.value
  );
});

const hasChanges = computed(
  () =>
    hasFieldChanges.value ||
    !!file.value ||
    isRecorderActive.value ||
    isKeptMediaDropped.value,
);

const isDirty = computed(() =>
  isEditing.value ? hasChanges.value : hasContent.value,
);

const discardNow = () => {
  settleQuestion(false);
  cancel();
  close();
};

const onCancel = () => {
  if (isCancelBlocked.value) return;
  if (isDirty.value) {
    askCancel();
    confirmOpen.value = true;
    return;
  }
  discardNow();
};

const keepEditing = () => {
  settleQuestion(true);
  void nextTick(() => {
    if (isOpen.value) wordInput.value?.focus();
  });
};

const onKeydown = (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || !isOpen.value) return;
  if (confirmOpen.value) {
    keepEditing();
    return;
  }
  // The premium sheet answers Escape itself; without this the compose sheet
  // would ask to discard a word the user never tried to dismiss.
  if (premiumOpen.value) return;
  onCancel();
};

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  if (focusTimer !== null) clearTimeout(focusTimer);
  window.removeEventListener('keydown', onKeydown);
  // The draft lives in this component, but `isOpen` outlives it: the tab and
  // detail shells mount a sheet each, so a back gesture mid-edit would raise
  // the other one over the next page with every field blank.
  if (isOpen.value) close();
});

const onKeep = async () => {
  if (!canPost.value) return;
  const result = await submit(
    {
      word: word.value,
      gloss: gloss.value,
      sid: sid.value,
      speaker: chosenSpeaker.value,
      story: story.value,
      file: file.value,
      durationSec: fileDurationSec.value,
    },
    { entryId: undefined },
  );
  if (!result) return; // phase === 'error', errorMessage shown inline
  // Asked mid-flight: their answer outranks the completion that landed under
  // it, because the request came first.
  if (confirmOpen.value && !(await questionAnswered())) return;
  notifyPosted();
  close();
  fillForm();
  await navigateTo('/feed');
};

const writeFields = (entryId: string) =>
  keepWordChange(
    () =>
      $fetch<EntryDetailResponse>(
        `/api/entries/${encodeURIComponent(entryId)}`,
        {
          method: 'PATCH',
          credentials: 'include',
          timeout: WRITE_TIMEOUT_MS,
          body: {
            word: word.value.trim(),
            gloss: gloss.value.trim(),
            story: story.value.trim(),
            ...(sid.value === confirmedSid.value
              ? {}
              : { sid: sid.value ?? null }),
          },
        },
      ),
    (store, answer, epoch) => store.changeWord(answer.entry, epoch),
  );

const dropMediaOnServer = (entryId: string) =>
  keepWordChange(
    () =>
      $fetch(`/api/entries/${encodeURIComponent(entryId)}/media`, {
        method: 'DELETE',
        credentials: 'include',
        timeout: WRITE_TIMEOUT_MS,
      }),
    (store, _answer, epoch) => store.removeMoment(entryId, epoch),
  );

const dropMedia = async (entryId: string) => {
  const isOwn =
    recordingOf(entryId)?.recording.mediaId === editedMedia.value?.mediaId;
  if (isOwn && (await removeOwnRecording(entryId))) return;
  await dropMediaOnServer(entryId);
};

// First and alone, and the row writes last — ADR-0016.
const saveMedia = async (entryId: string) => {
  if (file.value === null || savedMediaId.value) return true;
  const result = await submit(
    {
      word: word.value,
      gloss: gloss.value,
      sid: sid.value,
      speaker: chosenSpeaker.value,
      story: story.value,
      file: file.value,
    },
    { entryId },
  );
  if (result === null) return false;
  savedMediaId.value = result.mediaId;
  return true;
};

// Fields before removal — ADR-0016. Untouched fields are not written at
// all, so a removal that fails on its own cannot report text as saved.
const commitChanges = async (entryId: string) => {
  isCommitting.value = true;
  try {
    if (hasFieldChanges.value) {
      const writtenSid = sid.value;
      await writeFields(entryId);
      confirmedSid.value = writtenSid;
      hasWrittenFields.value = true;
    }
    if (file.value === null && isKeptMediaDropped.value) {
      await dropMedia(entryId);
      hasDroppedMedia.value = true;
    }
    return true;
  } catch (error) {
    console.error('[ComposeSheet] saving the changes failed', error);
    if (readFailure(error).code === SPEAKER_NOT_FOUND) forgetGoneSpeaker();
    else saveError.value = t('app.compose.saveFailed');
    return false;
  } finally {
    isCommitting.value = false;
  }
};

const announceNewMoment = async (entryId: string, newMediaId: string) => {
  if (!(await waitForNewMoment(entryId, newMediaId))) return;
  await forgetReplacedRecording(entryId);
  notifySaved(entryId);
};

const onSave = async () => {
  const entry = editedEntry.value;
  if (entry === null || !canPost.value) return;
  saveError.value = undefined;

  const isSaved =
    (await saveMedia(entry.id)) && (await commitChanges(entry.id));

  // Announced on what landed, not on whether everything did: a half-applied
  // save still leaves the detail screen behind this sheet showing a word the
  // row no longer has, and re-opening the editor would prefill from it.
  if (isPartlySaved.value) {
    if (savedMediaId.value) {
      void announceNewMoment(entry.id, savedMediaId.value);
    }
    notifySaved(entry.id);
  }
  if (isSaved) close();
};

const onPrimary = async () => {
  if (isEditing.value) await onSave();
  else await onKeep();
};
</script>

<template>
  <!-- `inert` (not just aria-hidden) so the closed sheet's fields and buttons
       leave the tab order entirely — aria-hidden alone would keep them
       keyboard-focusable inside a hidden subtree. -->
  <div
    class="compose"
    :class="{ 'compose--open': isOpen }"
    :aria-hidden="!isOpen"
    :inert="!isOpen"
  >
    <div class="compose__scrim" @click="onCancel" />

    <section
      class="compose__sheet"
      role="dialog"
      aria-modal="true"
      :aria-label="sheetTitle"
      :inert="confirmOpen"
    >
      <div class="compose__handle" aria-hidden="true" />

      <header class="compose__header">
        <button
          type="button"
          class="compose__cancel"
          :disabled="isCancelBlocked"
          @click="onCancel"
        >
          {{ t('app.compose.cancel') }}
        </button>
        <span class="compose__title">{{ sheetTitle }}</span>
        <span class="compose__header-spacer" aria-hidden="true" />
      </header>

      <div class="compose__body">
        <label class="compose__field-label" for="compose-word">
          {{ t('app.compose.wordLabel') }}
        </label>
        <input
          id="compose-word"
          :maxlength="WORD_MAX"
          ref="wordInput"
          v-model="word"
          class="compose__word"
          :class="{ 'compose__word--filled': word.length > 0 }"
          :placeholder="t('app.compose.wordPlaceholder')"
          autocomplete="off"
        />

        <div class="compose__field">
          <span class="compose__field-label">
            {{ t('app.compose.speakerLabel') }}
          </span>
          <ComposeSpeakerChips
            ref="speakerChips"
            class="compose__chips"
            :speakers="speakersList"
            :selected="sid"
            :kept-name="keptName"
            :is-kept-chosen="sid === confirmedSid"
            @update:selected="chooseSpeaker"
            @created="onSpeakerCreated"
          />
        </div>

        <div class="compose__field">
          <label class="compose__field-label" for="compose-gloss">
            {{ t('app.compose.glossLabel') }}
          </label>
          <input
            id="compose-gloss"
            :maxlength="GLOSS_MAX"
            v-model="gloss"
            class="compose__input"
            :placeholder="t('app.compose.glossPlaceholder')"
            autocomplete="off"
          />
        </div>

        <div class="compose__field">
          <label class="compose__field-label" for="compose-story">
            {{ t('app.compose.storyLabel') }}
          </label>
          <textarea
            id="compose-story"
            :maxlength="STORY_MAX"
            v-model="story"
            class="compose__input compose__textarea"
            rows="3"
            :placeholder="t('app.compose.storyPlaceholder')"
          />
        </div>

        <ComposeMediaAttach
          ref="mediaPanel"
          :file="file"
          :kept-media="keptMedia"
          :phase="phase"
          :progress="progress"
          :entitlements="entitlements"
          :error-code="errorCode"
          :error-message="errorMessage"
          :is-locked="isBusy"
          @update:file="takeFile"
          @remove-kept="isKeptMediaDropped = true"
          @retry="onPrimary"
          @update:is-recorder-active="isRecorderActive = $event"
          @see-premium="premiumOpen = true"
        />

        <p v-if="formError" class="compose__error" role="alert">
          {{ formError }}
        </p>
      </div>

      <!-- Primary action in the thumb zone (prototype compose.jsx): a filled
           --primary-action surface, so the accent never has to carry text
           contrast on its own. -->
      <div class="compose__footer">
        <VButton full size="lg" :disabled="!canPost" @click="onPrimary">
          <template v-if="isBusy" #left>
            <Loader2 :size="16" class="compose__spin" />
          </template>
          {{ primaryLabel }}
        </VButton>
      </div>

      <span class="compose__live" role="status" aria-live="polite">
        {{ liveStatus }}
      </span>
    </section>

    <ComposeDiscardSheet
      :open="confirmOpen"
      :is-edit="isEditing"
      :is-partly-saved="isPartlySaved"
      @confirm="discardNow"
      @cancel="keepEditing"
    />

    <ComposePremiumSheet
      :open="premiumOpen"
      :video-limit-label="videoLimitLabel"
      @close="premiumOpen = false"
    />
  </div>
</template>

<style scoped>
.compose {
  position: fixed;
  inset: 0;
  z-index: 60;
  pointer-events: none;
}
.compose--open {
  pointer-events: auto;
}

.compose__scrim {
  position: absolute;
  inset: 0;
  background: var(--scrim);
  opacity: 0;
  backdrop-filter: blur(0);
  transition:
    opacity var(--dur-base) var(--ease-out),
    backdrop-filter var(--dur-base);
}
.compose--open .compose__scrim {
  opacity: 1;
  backdrop-filter: blur(5px);
}

.compose__sheet {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--app-column);
  margin-inline: auto;
  max-height: 94%;
  background: var(--surface);
  border-top-left-radius: var(--r-xl);
  border-top-right-radius: var(--r-xl);
  box-shadow: var(--shadow-lg);
  transform: translateY(110%);
  transition: transform var(--dur-slow) var(--ease-out);
}
.compose--open .compose__sheet {
  transform: translateY(0);
}

.compose__handle {
  width: 40px;
  height: 4px;
  margin: 10px auto 0;
  border-radius: var(--r-pill);
  background: var(--hairline-2);
}

.compose__header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 18px 12px;
  border-bottom: 1px solid var(--hairline);
}
.compose__title {
  font-family: var(--font-sans);
  font-size: var(--text-base);
  font-weight: var(--w-bold);
  color: var(--ink);
}
.compose__cancel {
  display: inline-flex;
  align-items: center;
  min-height: var(--tap-min);
  border: 0;
  background: transparent;
  padding: 8px 4px;
  font-family: var(--font-sans);
  font-size: 15px;
  font-weight: var(--w-medium);
  color: var(--ink-2);
  cursor: pointer;
}
.compose__cancel:disabled {
  color: var(--ink-3);
  cursor: default;
}

/* Balances the cancel button so the title stays optically centred. */
.compose__header-spacer {
  width: 62px;
}

.compose__footer {
  flex: 0 0 auto;
  padding: 12px 18px calc(14px + var(--safe-bottom));
  border-top: 1px solid var(--hairline);
  background: var(--surface);
}

/* Visually hidden, but announced: upload/processing progress for AT. */
.compose__live {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
.compose__spin {
  animation: vspin 0.8s linear infinite;
}

.compose__body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 18px 20px;
}

.compose__field-label {
  display: block;
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: var(--w-bold);
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--ink-3);
}

.compose__word {
  width: 100%;
  box-sizing: border-box;
  margin-top: 6px;
  padding: 6px 2px 12px;
  border: 0;
  border-bottom: 2px solid var(--hairline-2);
  outline: 0;
  background: transparent;
  font-family: var(--font-sans);
  font-size: 26px;
  font-weight: var(--w-bold);
  letter-spacing: -0.02em;
  color: var(--ink);
  transition: border-color var(--dur-fast);
}
/* An input cuts an overlong placeholder with no ellipsis and no signal.
   `em`, not a rem token: it resolves against the field's own px size, so the
   hint cannot outgrow the headword when the root font-size is raised. */
.compose__word::placeholder {
  font-size: 0.77em;
  font-weight: var(--w-regular);
}

.compose__word:focus,
.compose__word--filled {
  border-bottom-color: var(--primary);
}

.compose__field {
  margin-top: 18px;
}

.compose__chips {
  margin-top: 7px;
}

.compose__input {
  width: 100%;
  box-sizing: border-box;
  margin-top: 7px;
  padding: 13px 14px;
  border: 1.5px solid var(--hairline-2);
  border-radius: var(--r-sm);
  outline: 0;
  background: var(--surface);
  font-family: var(--font-sans);
  font-size: var(--text-base);
  color: var(--ink);
  transition: border-color var(--dur-fast);
}
.compose__input:focus {
  border-color: var(--primary);
}
.compose__textarea {
  resize: none;
  line-height: var(--leading-normal);
}

.compose__error {
  margin: 14px 0 0;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  color: var(--danger);
}

@media (prefers-reduced-motion: reduce) {
  .compose__sheet,
  .compose__scrim,
  .compose__word {
    transition: none;
  }
  .compose__spin {
    animation: none;
  }
}
</style>
