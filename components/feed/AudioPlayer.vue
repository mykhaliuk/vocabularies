<script setup lang="ts">
// `big` is the word-detail variant (word-detail-spec.html §Anatomy step 4):
// the same player, given the room a page has and a feed card does not.
// Colour is identical in both — blue is "media" (media-spec.html §236).
const props = withDefaults(
  defineProps<{
    entryId: string;
    mediaId: string;
    peaks: number[] | null;
    durationSec: number | null;
    isReady: boolean;
    variant?: 'inline' | 'big';
  }>(),
  { variant: 'inline' },
);

const { t } = useI18n();
const source = useMomentSource({
  entryId: props.entryId,
  mediaId: props.mediaId,
  kind: 'audio',
  isReady: () => props.isReady,
});

// Both variants' numbers live in utils/media-metrics.ts, where a unit test
// pins the table and e2e/authed/media-ready.spec.ts pins that this component
// consumes it — against the MinIO the e2e-authed job starts.
const styleVars = computed(() => audioStyleVars(props.variant));

// Number of bars synthesized when the entry has no analysed peaks, so the
// row still reads as an audio waveform rather than an empty strip.
const SYNTH_BAR_COUNT = 40;

// Without peaks, a stable pseudo-wave derived from the entry id, so the same
// entry always renders the same shape.
const bars = computed<number[]>(() => {
  const { peaks } = props;
  if (peaks && peaks.length > 0) return waveformBars(peaks);
  let seed = 0;
  for (let index = 0; index < props.entryId.length; index++) {
    seed += props.entryId.charCodeAt(index);
  }
  const result: number[] = [];
  for (let index = 0; index < SYNTH_BAR_COUNT; index++) {
    result.push((Math.sin(seed + index * 0.6) + 1) / 2);
  }
  return result;
});

// Lazily-created element: audio is only fetched + built on the first play,
// kept as a plain (non-reactive) ref so timeupdate churn does not trigger
// component re-renders beyond the reactive refs below.
let audioEl: HTMLAudioElement | null = null;
// Guards the async gap between "resolve the signed URL" and "assign audioEl":
// without it a second tap during that round-trip builds a second element and
// orphans the first (which keeps playing, unreachable, past unmount).
let starting = false;
let isLeft = false;
// The element a refresh is in flight for, not a bare flag: an attempt that
// has been discarded must not gag the error of the element that replaced it,
// and must not clear a newer attempt's guard when it finally returns.
let retryingFor: HTMLAudioElement | null = null;
const refreshes = createRefreshAllowance();

const playing = ref(false);
const playedFraction = ref(0);
const elementDurationSec = ref<number | undefined>();
const failure = ref<MomentFailure | null>(null);
const failureText = computed(() => {
  if (!props.isReady) return t('app.feed.recording.playsLater');
  return failure.value === 'absent'
    ? t('app.feed.momentNotHere')
    : t('app.feed.playbackUnavailable');
});
watch(
  () => props.isReady,
  () => {
    failure.value = null;
  },
);

const shownDurationSec = computed(
  () => props.durationSec ?? elementDurationSec.value,
);

const onLoadedMetadata = () => {
  if (audioEl && Number.isFinite(audioEl.duration)) {
    elementDurationSec.value = audioEl.duration;
  }
};

const onTimeUpdate = () => {
  if (!audioEl) return;
  const { currentTime, duration } = audioEl;
  playedFraction.value =
    Number.isFinite(duration) && duration > 0 ? currentTime / duration : 0;
};

const onEnded = () => {
  playing.value = false;
  playedFraction.value = 0;
};

const admitFailure = (reason: MomentFailure) => {
  audioEl?.pause();
  playing.value = false;
  playedFraction.value = 0;
  failure.value = reason;
};

// Signed playback URLs expire (~1h), which surfaces as an 'error' event on the
// element. The two guards are not interchangeable: `retryingFor` keeps a
// second error from starting a second refresh while one is in the air, and
// the allowance caps how many an attempt may start at all — without it an
// object that can never load refreshes forever (VKB-182). Only a tap gives
// the allowance back, never playback itself: a clip that plays and then
// fails would otherwise refill it on every cycle and loop just as hard.
const onError = async () => {
  // Captured, never re-read after the await: a tap during the round-trip
  // discards this element and builds another, and writing the refreshed URL
  // into that one would restart a load the newer attempt already owns.
  const element = audioEl;
  if (!element || retryingFor === element) {
    playing.value = false;
    return;
  }
  if (!refreshes.spend()) {
    admitFailure(source.explainFailure());
    return;
  }
  retryingFor = element;
  try {
    const next = await source.openAgain();
    if (audioEl !== element) return;
    if ('failure' in next) {
      admitFailure(next.failure);
      return;
    }
    element.src = next.use();
    await element.play();
    playing.value = true;
    failure.value = null;
  } catch (error) {
    console.error('[FeedAudioPlayer] retry playback failed', error);
    if (audioEl !== element) return;
    playing.value = false;
    if (isTapNeeded(error)) return;
    admitFailure(source.explainFailure());
  } finally {
    if (retryingFor === element) retryingFor = null;
  }
};

const discardElement = () => {
  if (!audioEl) return;
  audioEl.pause();
  audioEl.removeEventListener('loadedmetadata', onLoadedMetadata);
  audioEl.removeEventListener('timeupdate', onTimeUpdate);
  audioEl.removeEventListener('ended', onEnded);
  audioEl.removeEventListener('error', onError);
  // NOT src = '': the empty string resolves against the document base URL, so
  // the element would fetch this page as if it were media. Removing the
  // attribute and reloading is what actually detaches the source.
  audioEl.removeAttribute('src');
  audioEl.load();
  audioEl = null;
  playedFraction.value = 0;
  source.release();
};

const startPlayback = async () => {
  if (starting) return;
  starting = true;
  try {
    const recovering = failure.value !== null || Boolean(audioEl?.error);
    if (recovering) discardElement();
    refreshes.restore();
    if (!audioEl) {
      const next = await source.open(recovering);
      if (isLeft) return;
      if ('failure' in next) {
        admitFailure(next.failure);
        return;
      }
      const element = new Audio(next.use());
      element.addEventListener('loadedmetadata', onLoadedMetadata);
      element.addEventListener('timeupdate', onTimeUpdate);
      element.addEventListener('ended', onEnded);
      element.addEventListener('error', onError);
      audioEl = element;
      failure.value = null;
    }
    await audioEl.play();
    playing.value = true;
  } catch (error) {
    console.error('[FeedAudioPlayer] playback failed', error);
    if (audioEl?.error || retryingFor === audioEl) return;
    if (isTapNeeded(error)) return;
    admitFailure('broken');
  } finally {
    starting = false;
  }
};

const toggle = async () => {
  if (playing.value) {
    audioEl?.pause();
    playing.value = false;
    return;
  }
  await startPlayback();
};

onBeforeUnmount(() => {
  isLeft = true;
  discardElement();
});
</script>

<template>
  <div class="audio" :style="styleVars">
    <FeedAudioRow
      :bars="bars"
      :played-fraction="playedFraction"
      :is-playing="playing"
      :duration-sec="shownDurationSec"
      :variant="variant"
      @toggle="toggle"
    />

    <p v-if="failure" class="audio__failed" role="status">
      {{ failureText }}
    </p>
  </div>
</template>

<style scoped>
.audio {
  width: 100%;
  max-width: var(--audio-max-w);
  margin: 0 auto;
}

.audio__failed {
  margin: 8px 0 0;
  text-align: center;
  font-family: var(--font-sans);
  font-size: 13px;
  color: var(--ink-3);
}
</style>
