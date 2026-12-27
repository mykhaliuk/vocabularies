<script setup lang="ts">
import { Check, Mic, X } from 'lucide-vue-next';
import type { VoiceClip } from '~/composables/useVoiceRecorder';

const props = defineProps<{ clip: VoiceClip }>();
const emit = defineEmits<{ 'record-again': []; remove: [] }>();

const { t } = useI18n();

const isPlaying = ref(false);
const playedFraction = ref(0);
const hasFailed = ref(false);
const bars = computed(() => waveformBars(props.clip.levels));

let audio: HTMLAudioElement | null = null;

const openAudio = () => {
  const element = new Audio(URL.createObjectURL(props.clip.file));
  element.addEventListener('timeupdate', () => {
    playedFraction.value = Math.min(
      1,
      element.currentTime / props.clip.durationSec,
    );
  });
  element.addEventListener('pause', () => {
    isPlaying.value = false;
  });
  element.addEventListener('ended', () => {
    isPlaying.value = false;
    playedFraction.value = 0;
  });
  return element;
};

const pause = () => audio?.pause();

const togglePlayback = async () => {
  if (isPlaying.value) return pause();
  audio ??= openAudio();
  hasFailed.value = false;
  try {
    await audio.play();
    isPlaying.value = true;
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
    console.error('[ComposeRecordedClip] playback failed', error);
    hasFailed.value = true;
  }
};

const closeAudio = () => {
  if (audio === null) return;
  audio.pause();
  URL.revokeObjectURL(audio.src);
  audio = null;
};

onBeforeUnmount(closeAudio);

defineExpose({ pause });
</script>

<template>
  <div class="recorded">
    <p v-if="clip.isCutShort" class="recorded__note">
      <b>{{ t('app.compose.media.stoppedEarlyTitle') }}</b>
      {{ t('app.compose.media.stoppedEarlyBody') }}
    </p>
    <div class="recorded__head">
      <span class="recorded__tick" aria-hidden="true"
        ><Check :size="11"
      /></span>
      <span class="recorded__label">{{
        t('app.compose.media.keptVoice')
      }}</span>
      <button
        type="button"
        class="recorded__again"
        @click="emit('record-again')"
      >
        <Mic :size="14" aria-hidden="true" />
        {{ t('app.compose.media.recordAgain') }}
      </button>
    </div>
    <div class="recorded__row">
      <FeedAudioRow
        class="recorded__player"
        :bars="bars"
        :played-fraction="playedFraction"
        :is-playing="isPlaying"
        :duration-sec="clip.durationSec"
        @toggle="togglePlayback"
      />
      <button
        type="button"
        class="recorded__remove"
        :aria-label="t('app.compose.media.remove')"
        @click="emit('remove')"
      >
        <X :size="16" />
      </button>
    </div>
    <p v-if="hasFailed" class="recorded__note" role="alert">
      {{ t('app.feed.playbackUnavailable') }}
    </p>
  </div>
</template>

<style scoped>
.recorded {
  font-family: var(--font-sans);
}

.recorded__note {
  margin: 0 0 12px;
  font-size: var(--text-sm);
  line-height: 1.4;
  color: var(--ink-2);

  & b {
    display: block;
    font-weight: var(--w-semibold);
    color: var(--ink);
  }
}

.recorded__head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 8px;
}

.recorded__tick {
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

.recorded__label {
  font-size: 13.5px;
  font-weight: var(--w-semibold);
  color: var(--ink-2);
}

.recorded__again {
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
  color: var(--ink-2);
}

.recorded__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.recorded__player {
  flex: 1;
  min-width: 0;
  --audio-rest: color-mix(in srgb, var(--secondary) 38%, transparent);
}

.recorded__remove {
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
</style>
