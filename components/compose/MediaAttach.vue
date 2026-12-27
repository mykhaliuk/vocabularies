<script setup lang="ts">
import {
  AlertCircle,
  Check,
  Loader2,
  Lock,
  Mic,
  Repeat,
  RefreshCw,
  Upload,
  Video,
  X,
} from 'lucide-vue-next';
import type { ComposePhase } from '~/composables/useMediaUpload';
import type { Entitlements } from '~/server/utils/entitlements';
import type { MediaView } from '~/server/utils/entry-view';
import { canRecordVoice, type VoiceClip } from '~/composables/useVoiceRecorder';
import {
  ALLOWED_MEDIA_CONTENT_TYPES,
  AUDIO_ACCEPT,
  AUDIO_VIDEO_ACCEPT,
  TYPE_BY_EXTENSION,
} from '~/shared/media-types';

const props = defineProps<{
  file: File | null;
  // The clip the word being edited already carries, until it is removed or a
  // replacement is picked; always null while composing a fresh word.
  keptMedia: MediaView | null;
  phase: ComposePhase;
  isLocked: boolean;
  progress: number;
  entitlements: Entitlements | null;
  errorCode: string | undefined;
  errorMessage: string | undefined;
}>();

const emit = defineEmits<{
  'update:file': [file: File | null, durationSec?: number];
  'remove-kept': [];
  'update:is-recorder-active': [boolean];
  retry: [];
  'see-premium': [];
}>();

const { t } = useI18n();

// The same roster POST /api/entries validates against (shared/media-types).
// Anything outside it would be rejected with a bare validation error, so
// catch it here and say something a person can act on.
const ALLOWED_TYPES: ReadonlySet<string> = new Set(ALLOWED_MEDIA_CONTENT_TYPES);

// Kind inference for files that already passed the roster gate, so the MIME
// type is always present and decides alone.
const isVideoFile = (file: File): boolean => file.type.startsWith('video/');

const canUploadVideo = computed(() => props.entitlements?.videoUpload === true);
const limits = computed(() => props.entitlements);

const inputRef = ref<HTMLInputElement | null>(null);
const dragging = ref(false);
const localError = ref<string | undefined>();

const recordedClip = shallowRef<VoiceClip | null>(null);
const recordedPlayer = ref<{ pause: () => void } | null>(null);
const isChoosing = ref(false);
let latestPick = 0;

const voice = useVoiceRecorder({
  readLimitSec: () => limits.value?.maxAudioDurationSec ?? 0,
  onClip: (clip) => {
    recordedClip.value = clip;
    emit('update:file', clip.file, clip.durationSec);
  },
});
const {
  phase: voicePhase,
  isActive: isRecorderActive,
  failure: voiceFailure,
  elapsedSec,
  liveLevels,
} = voice;

watch(isRecorderActive, (isActive) =>
  emit('update:is-recorder-active', isActive),
);

const isRecordingSupported = ref(false);
onMounted(() => {
  isRecordingSupported.value = canRecordVoice();
});
const canRecord = computed(
  () => isRecordingSupported.value && limits.value !== null,
);

const isRecordedFile = computed(
  () => recordedClip.value !== null && recordedClip.value.file === props.file,
);
const hasClip = computed(() => props.file !== null || props.keptMedia !== null);

watch(
  () => props.file,
  () => {
    isChoosing.value = false;
    if (!isRecordedFile.value) recordedClip.value = null;
  },
);

const selectedIsVideo = computed(() =>
  props.file ? isVideoFile(props.file) : false,
);

// "3 min" reads better than "180 s"; anything under a minute stays in seconds.
const durationLabel = (seconds: number): string =>
  seconds >= 60 && seconds % 60 === 0
    ? t('app.compose.media.minutes', { n: seconds / 60 })
    : t('app.compose.media.seconds', { n: seconds });

const audioLimitLabel = computed(() =>
  limits.value ? durationLabel(limits.value.maxAudioDurationSec) : '',
);
const videoLimitLabel = computed(() =>
  limits.value ? durationLabel(limits.value.maxVideoDurationSec) : '',
);

// MP4-family containers state their duration in moov/mvhd regardless of the
// codec, so they get a byte-level read FIRST: the media-element probe below
// goes blind exactly when the codec is undecodable (ALAC in .m4a fires
// `error`), which used to fail open and ship a too-long file to the server.
const MP4_FAMILY_TYPES = new Set([
  'audio/mp4',
  'audio/x-m4a',
  'audio/3gpp',
  'video/mp4',
  'video/quicktime',
  'video/3gpp',
]);

const isMp4Family = (file: File): boolean => MP4_FAMILY_TYPES.has(file.type);

// Best-effort client-side duration guard, mirroring the server's caps so a
// client rejection reads exactly like a server rejection. Resolves true when
// the container is unreadable — the server still checks.
const probeElementDuration = (file: File, limitSec: number) =>
  new Promise<boolean>((resolve) => {
    const element = document.createElement(
      isVideoFile(file) ? 'video' : 'audio',
    );
    const url = URL.createObjectURL(file);
    const done = (ok: boolean) => {
      URL.revokeObjectURL(url);
      element.removeAttribute('src');
      resolve(ok);
    };
    const timer = setTimeout(() => done(true), 3000);
    element.preload = 'metadata';
    element.addEventListener('loadedmetadata', () => {
      clearTimeout(timer);
      done(
        !Number.isFinite(element.duration) || element.duration <= limitSec + 1,
      );
    });
    element.addEventListener('error', () => {
      clearTimeout(timer);
      done(true);
    });
    element.src = url;
  });

const withinDuration = async (
  file: File,
  limitSec: number,
): Promise<boolean> => {
  if (isMp4Family(file)) {
    const containerSec = await readMp4DurationSec(file);
    if (containerSec !== undefined) return containerSec <= limitSec + 1;
  }
  return probeElementDuration(file, limitSec);
};

// iOS pickers routinely deliver a file with an empty (or vendor) MIME type;
// the extension still names the container, so a roster type inferred from it
// keeps the gate honest without turning away a perfectly valid clip. The
// rebuilt File carries the inferred type into the upload headers too.
const withRosterType = (file: File): File | null => {
  if (ALLOWED_TYPES.has(file.type)) return file;
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1);
  const inferred = TYPE_BY_EXTENSION[extension.toLowerCase()];
  if (inferred === undefined) return null;
  return new File([file], file.name, {
    type: inferred,
    lastModified: file.lastModified,
  });
};

const accept = async (picked: File | undefined) => {
  if (!picked) return;
  forgetProblems();
  latestPick += 1;
  const pick = latestPick;

  // Strict roster gate: the server requires a contentType from the same
  // roster, so anything outside it would only die later as a bare 400 —
  // say it here instead.
  const file = withRosterType(picked);
  if (file === null) {
    localError.value = t('app.compose.media.invalidType');
    return;
  }

  // Without entitlements we cannot state a limit we are sure of, so the local
  // guards are skipped rather than guessed. The server still enforces both.
  const caps = limits.value;
  if (caps) {
    if (file.size > caps.maxUploadBytes) {
      localError.value = t('app.compose.media.tooBig');
      return;
    }
    const limitSec = isVideoFile(file)
      ? caps.maxVideoDurationSec
      : caps.maxAudioDurationSec;
    const isWithinDuration = await withinDuration(file, limitSec);
    if (pick !== latestPick) return;
    if (!isWithinDuration) {
      localError.value = t('app.compose.media.tooLong', {
        video: durationLabel(caps.maxVideoDurationSec),
        audio: durationLabel(caps.maxAudioDurationSec),
      });
      return;
    }
  }

  emit('update:file', file);
};

const onPick = (event: Event) => {
  const input = event.target as HTMLInputElement;
  void accept(input.files?.[0]);
  input.value = '';
};

const onDrop = (event: DragEvent) => {
  event.preventDefault();
  dragging.value = false;
  void accept(event.dataTransfer?.files?.[0]);
};

const openPicker = () => inputRef.value?.click();

const forgetProblems = () => {
  localError.value = undefined;
  voiceFailure.value = null;
};

const startRecording = () => {
  forgetProblems();
  latestPick += 1;
  void voice.start();
};

const replaceClip = () => {
  if (canRecord.value) isChoosing.value = true;
  else openPicker();
};

const keepClip = () => {
  forgetProblems();
  latestPick += 1;
  isChoosing.value = false;
};

const reset = () => {
  voice.discard();
  recordedPlayer.value?.pause();
  forgetProblems();
  latestPick += 1;
  isChoosing.value = false;
};

defineExpose({ reset });

const clearFile = () => {
  forgetProblems();
  emit('update:file', null);
};

const isUploading = computed(
  () => props.phase === 'creating' || props.phase === 'uploading',
);
const isFinalizing = computed(() => props.phase === 'finalizing');
const isKeeping = computed(() => props.phase === 'keeping');
const isBusy = computed(
  () => isUploading.value || isFinalizing.value || isKeeping.value,
);
watch(isBusy, (isSending) => {
  if (isSending) forgetProblems();
});
const busyLabel = computed(() => {
  if (isKeeping.value) return t('app.compose.media.keeping');
  if (isFinalizing.value) return t('app.compose.media.normalizing');
  return t('app.compose.media.uploadingFile', { name: props.file?.name ?? '' });
});
const isEntitlementFailure = computed(
  () => props.errorCode === 'VIDEO_UPLOAD_FORBIDDEN',
);
const isNotKept = computed(
  () => props.errorCode === 'no-room' || props.errorCode === 'blocked',
);
const failTitle = computed(() => {
  if (localError.value) return localError.value;
  if (isEntitlementFailure.value) return t('app.compose.media.failVideoTitle');
  if (props.errorCode === 'no-room') return t('app.compose.media.noRoomTitle');
  if (isNotKept.value) return t('app.compose.media.notKeptTitle');
  return t('app.compose.media.failTitle');
});
const failBody = computed(() => {
  if (isEntitlementFailure.value) return t('app.compose.media.failVideoBody');
  if (isNotKept.value) return t('app.compose.media.notKeptBody');
  return props.errorMessage ?? t('app.compose.media.failBody');
});
// A failure belongs to this panel only when media was actually involved. The
// entitlement rejection counts even without a file still held, since it IS the
// media verdict.
const isMediaFailure = computed(
  () =>
    props.phase === 'error' &&
    (props.file !== null || isEntitlementFailure.value),
);

// Only free users can be offered the picker without video; premium's combined
// control accepts both. While entitlements are unresolved the filter stays
// wide open — narrowing it would GUESS a tier and block a premium user's
// video pick; the guards are skipped, and the server stays the gate.
const acceptAttribute = computed(() => {
  if (limits.value === null) return AUDIO_VIDEO_ACCEPT;
  return canUploadVideo.value ? AUDIO_VIDEO_ACCEPT : AUDIO_ACCEPT;
});

// A static bar field that reads as a waveform while bytes move. Heights are
// deterministic (no Math.random, so SSR and client agree) and the lit count
// tracks progress left to right.
const BAR_COUNT = 32;
const bars = Array.from({ length: BAR_COUNT }, (_, index) =>
  Math.round(16 + Math.abs(Math.sin(index * 1.7 + 3)) * 84),
);
const litBars = computed(() => Math.round((props.progress / 100) * BAR_COUNT));

const voiceProblem = computed(() => {
  if (voiceFailure.value === null) return null;
  return voiceFailure.value === 'empty'
    ? {
        title: t('app.compose.media.emptyTitle'),
        body: t('app.compose.media.emptyBody'),
      }
    : {
        title: t('app.compose.media.refusedTitle'),
        body: t('app.compose.media.refusedBody'),
      };
});
const problem = computed(() =>
  localError.value
    ? { title: localError.value, body: undefined }
    : voiceProblem.value,
);

const voiceStatus = computed(() => {
  if (voicePhase.value === 'asking') return t('app.compose.media.asking');
  if (isRecorderActive.value) return t('app.compose.media.recording');
  if (!isRecordedFile.value) return '';
  return recordedClip.value?.isCutShort
    ? t('app.compose.media.stoppedEarlyTitle')
    : t('app.compose.media.keptVoice');
});

const panel = ref<HTMLElement | null>(null);
watch(
  voicePhase,
  () => {
    if (document.activeElement !== document.body) return;
    const next =
      panel.value?.querySelector<HTMLElement>('.audio__row') ??
      panel.value?.querySelector<HTMLElement>('button');
    next?.focus({ preventScroll: true });
  },
  { flush: 'post' },
);

const uploadLabel = computed(() =>
  canUploadVideo.value
    ? t('app.compose.media.orUploadCombined')
    : t('app.compose.media.orUploadAudio'),
);

const keptLabel = computed(() =>
  props.keptMedia?.kind === 'video'
    ? t('app.compose.media.keptVideo')
    : t('app.compose.media.keptVoice'),
);

const clipLabel = computed(() => {
  if (props.file === null) return keptLabel.value;
  return selectedIsVideo.value
    ? t('app.compose.media.keptVideo')
    : t('app.compose.media.keptVoice');
});

const removeClip = () => {
  if (props.file === null) emit('remove-kept');
  else clearFile();
};

const zoneTitle = computed(() => {
  if (canRecord.value) return t('app.compose.media.record');
  return canUploadVideo.value
    ? t('app.compose.media.ctaCombined')
    : t('app.compose.media.ctaAudio');
});

const zoneHint = computed(() => {
  const audio = audioLimitLabel.value;
  if (canRecord.value) return t('app.compose.media.recordHint', { audio });
  return canUploadVideo.value
    ? t('app.compose.media.hintCombined', {
        audio,
        video: videoLimitLabel.value,
      })
    : t('app.compose.media.hintAudio', { audio });
});

const keptDetail = computed(() => {
  const status = props.keptMedia?.status;
  if (status === 'processing') return t('app.compose.media.onWordWorking');
  if (status === 'failed') return t('app.compose.media.onWordFailed');
  return t('app.compose.media.onWord');
});
</script>

<template>
  <fieldset ref="panel" class="attach" :disabled="isLocked">
    <span class="attach__live" role="status">{{ voiceStatus }}</span>

    <div v-if="isRecorderActive" class="attach__panel">
      <ComposeVoiceRecording
        :phase="voicePhase"
        :elapsed-sec="elapsedSec"
        :limit-sec="limits?.maxAudioDurationSec ?? 0"
        :levels="liveLevels"
        @stop="voice.stop"
        @give-up="voice.discard"
      />
    </div>

    <div v-else-if="isMediaFailure" class="attach__panel">
      <div class="attach__fail">
        <AlertCircle :size="17" class="attach__fail-icon" aria-hidden="true" />
        <p class="attach__fail-text">
          <b class="attach__fail-title">
            {{ failTitle }}
          </b>
          <span v-if="!localError">{{ failBody }}</span>
        </p>
      </div>
      <div class="attach__acts">
        <VButton
          v-if="isEntitlementFailure"
          variant="secondary"
          size="sm"
          @click="emit('see-premium')"
        >
          <template #left><Lock :size="15" /></template>
          {{ t('app.compose.media.seePremium') }}
        </VButton>
        <VButton v-else variant="secondary" size="sm" @click="emit('retry')">
          <template #left><RefreshCw :size="15" /></template>
          {{ t('app.compose.media.tryAgain') }}
        </VButton>
        <button type="button" class="attach__outline" @click="openPicker">
          {{ t('app.compose.media.chooseAnother') }}
        </button>
        <button type="button" class="attach__outline" @click="clearFile">
          {{ t('app.compose.media.remove') }}
        </button>
      </div>
    </div>

    <div v-else-if="file && isBusy" class="attach__panel">
      <div class="attach__head">
        <Upload v-if="isUploading" :size="15" aria-hidden="true" />
        <Loader2 v-else :size="15" class="attach__spin" aria-hidden="true" />
        <span class="attach__head-label">
          {{ busyLabel }}
        </span>
        <span v-if="isUploading" class="attach__pct">{{ progress }}%</span>
      </div>

      <div v-if="selectedIsVideo" class="attach__poster attach__poster--tall">
        <Video :size="15" aria-hidden="true" />
        <span v-if="isUploading" class="attach__prog" aria-hidden="true">
          <i :style="{ width: `${progress}%` }" />
        </span>
      </div>
      <div v-else-if="isUploading" class="attach__wave" aria-hidden="true">
        <i
          v-for="(height, index) in bars"
          :key="index"
          :class="{ 'attach__wave-lit': index < litBars }"
          :style="{ height: `${height}%` }"
        />
      </div>
    </div>

    <div v-else class="attach__panel">
      <div v-if="problem" class="attach__problem">
        <div class="attach__fail" role="alert">
          <AlertCircle
            :size="17"
            class="attach__fail-icon"
            aria-hidden="true"
          />
          <p class="attach__fail-text">
            <b class="attach__fail-title">{{ problem.title }}</b>
            <span v-if="problem.body">{{ problem.body }}</span>
          </p>
        </div>
        <div v-if="!hasClip || isRecordedFile" class="attach__acts">
          <button
            v-if="canRecord && (voiceProblem || !hasClip)"
            type="button"
            class="attach__outline"
            @click="startRecording"
          >
            {{
              voiceProblem
                ? t('app.compose.media.tryAgain')
                : t('app.compose.media.record')
            }}
          </button>
          <button type="button" class="attach__outline" @click="openPicker">
            {{
              voiceProblem
                ? t('app.compose.media.uploadClip')
                : t('app.compose.media.chooseAnother')
            }}
          </button>
        </div>
      </div>

      <ComposeRecordedClip
        v-if="isRecordedFile && recordedClip"
        ref="recordedPlayer"
        :clip="recordedClip"
        @record-again="startRecording"
        @remove="clearFile"
      />

      <template v-else-if="hasClip && !isChoosing">
        <div class="attach__kept">
          <span class="attach__tick" aria-hidden="true"
            ><Check :size="11"
          /></span>
          <span class="attach__kept-label">{{ clipLabel }}</span>
          <button type="button" class="attach__replace" @click="replaceClip">
            <Repeat :size="14" aria-hidden="true" />
            {{ t('app.compose.media.replace') }}
          </button>
        </div>
        <div class="attach__row">
          <span class="attach__name">{{ file ? file.name : keptDetail }}</span>
          <button
            type="button"
            class="attach__remove"
            :aria-label="t('app.compose.media.remove')"
            @click="removeClip"
          >
            <X :size="16" />
          </button>
        </div>
      </template>

      <template v-else-if="hasClip || !problem">
        <button
          type="button"
          class="attach__zone"
          :class="{
            'attach__zone--drag': dragging,
            'attach__zone--record': canRecord,
          }"
          @click="canRecord ? startRecording() : openPicker()"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop="onDrop"
        >
          <span class="attach__badge">
            <Mic v-if="canRecord" :size="22" />
            <Upload v-else :size="22" />
          </span>
          <span class="attach__title">{{ zoneTitle }}</span>
          <span v-if="limits" class="attach__hint">{{ zoneHint }}</span>
        </button>

        <button
          v-if="canRecord"
          type="button"
          class="attach__line"
          @click="openPicker"
        >
          <Upload :size="15" aria-hidden="true" />
          {{ uploadLabel }}
        </button>
        <button
          v-if="isChoosing"
          type="button"
          class="attach__line attach__line--back"
          @click="keepClip"
        >
          {{ t('app.compose.media.keepThisOne') }}
        </button>

        <button
          v-if="entitlements && !canUploadVideo"
          type="button"
          class="attach__note"
          @click="emit('see-premium')"
        >
          <Lock :size="13" aria-hidden="true" />
          {{ t('app.compose.media.lockedNote') }}
          <b>{{ t('app.compose.media.seePremium') }}</b>
        </button>
      </template>
    </div>

    <input
      ref="inputRef"
      type="file"
      :accept="acceptAttribute"
      class="attach__input"
      @change="onPick"
    />
  </fieldset>
</template>

<style scoped>
.attach {
  min-width: 0;
  margin: 18px 0 0;
  padding: 0;
  border: 0;
}

.attach:disabled button {
  opacity: 0.55;
  cursor: default;
}

.attach__live {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* Blue is the media accent throughout, so audio and video read as siblings. */
.attach__panel {
  display: flex;
  flex-direction: column;
  padding: 16px;
  border: 1px solid var(--blue-100);
  border-radius: var(--r-md);
  background: var(--secondary-soft);
}

.attach__zone {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 22px 16px;
  border: 1.5px dashed var(--blue-200);
  border-radius: var(--r-sm);
  background: transparent;
  cursor: pointer;
  text-align: center;
  transition:
    border-color var(--dur-fast),
    background var(--dur-fast);
}
.attach__zone--drag {
  border-color: var(--secondary);
  background: var(--secondary-soft);
}

.attach__zone--record {
  border-style: solid;
  background: var(--surface);
}

.attach__line {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: 100%;
  min-height: var(--tap-min);
  margin: 8px 0 -8px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-medium);
  color: var(--link);
}
.attach__line--back {
  color: var(--ink-2);
}

.attach__problem:not(:last-child) {
  margin-bottom: 12px;
}

.attach__badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: var(--r-pill);
  background: var(--secondary);
  color: var(--text-on-accent);
}

.attach__title {
  font-family: var(--font-sans);
  font-size: 14.5px;
  font-weight: var(--w-semibold);
  color: var(--ink);
}
.attach__hint {
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 1.4;
  color: var(--ink-3);
}

/* The locked video affordance for a free plan: legible at rest, no hover
   needed, and it is the carrot — never hidden. */
.attach__note {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: var(--tap-min);
  margin-top: 12px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-family: var(--font-sans);
  font-size: 12.5px;
  color: var(--ink-3);
  text-align: left;
}
.attach__note b {
  margin-left: auto;
  font-size: 12.5px;
  font-weight: var(--w-semibold);
  color: var(--link);
}

.attach__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-semibold);
  color: var(--ink-2);
}
.attach__head svg {
  color: var(--secondary);
  flex: 0 0 auto;
}
.attach__head-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.attach__pct {
  flex: 0 0 auto;
  font-size: 13px;
  color: var(--secondary);
  font-variant-numeric: tabular-nums;
}
.attach__spin {
  animation: vspin 0.8s linear infinite;
}

.attach__wave {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 44px;
}
.attach__wave i {
  flex: 1;
  min-width: 2px;
  border-radius: 3px;
  background: var(--blue-200);
  align-self: center;
  transition: background var(--dur-fast);
}
.attach__wave-lit {
  background: var(--secondary) !important;
}

/* Video has no waveform to show, so the strip stands in for the frame. */
.attach__poster {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  border-radius: var(--r-sm);
  border: 1px solid var(--hairline-2);
  background: var(--surface-sunk);
  color: var(--ink-2);
  overflow: hidden;
}
.attach__poster--tall {
  height: 64px;
}

.attach__prog {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: var(--blue-100);
}
.attach__prog i {
  display: block;
  height: 100%;
  background: var(--secondary);
  transition: width var(--dur-fast) linear;
}

.attach__kept {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 12px;
}
.attach__tick {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
  border-radius: var(--r-pill);
  background: var(--secondary);
  color: var(--text-on-accent);
}
.attach__kept-label {
  font-family: var(--font-sans);
  font-size: 13.5px;
  font-weight: var(--w-semibold);
  color: var(--ink-2);
}
.attach__replace {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: var(--tap-min);
  padding: 0 2px;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: var(--w-semibold);
  color: var(--ink-3);
}

.attach__row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.attach__name {
  flex: 1;
  min-width: 0;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-medium);
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.attach__remove {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: var(--r-pill);
  background: transparent;
  color: var(--ink-2);
  cursor: pointer;
}

.attach__fail {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid color-mix(in oklch, var(--danger) 26%, transparent);
  border-radius: var(--r-sm);
  background: var(--danger-bg);
}
.attach__fail-icon {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--danger);
}
.attach__fail-text {
  flex: 1;
  margin: 0;
  font-family: var(--font-sans);
  font-size: 13.5px;
  line-height: 1.35;
  color: var(--ink-2);
}
.attach__fail-title {
  display: block;
  margin-bottom: 3px;
  font-size: var(--text-sm);
  font-weight: var(--w-semibold);
  color: var(--ink);
}

.attach__acts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
.attach__outline {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--tap-min);
  padding: 0 13px;
  border: 1.5px solid var(--hairline-2);
  border-radius: var(--r-btn);
  background: var(--surface);
  cursor: pointer;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-semibold);
  color: var(--ink);
}

.attach__input {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .attach__spin {
    animation: none;
  }
  .attach__prog i,
  .attach__wave i {
    transition: none;
  }
}
</style>
