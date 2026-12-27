<script setup lang="ts">
import { Pause, Play } from 'lucide-vue-next';

const props = withDefaults(
  defineProps<{
    bars: number[];
    playedFraction: number;
    isPlaying: boolean;
    durationSec: number | undefined;
    variant?: 'inline' | 'big';
  }>(),
  { variant: 'inline' },
);

const emit = defineEmits<{ toggle: [] }>();

const { t } = useI18n();

const glyphSize = computed(() => AUDIO_METRICS[props.variant].glyphPx);
const barHeight = (amplitude: number) => `${16 + amplitude * 84}%`;
const clipInset = computed(
  () => `inset(0 ${(1 - props.playedFraction) * 100}% 0 0)`,
);
</script>

<template>
  <button
    type="button"
    class="audio__row"
    :style="audioStyleVars(variant)"
    :aria-label="isPlaying ? t('app.feed.audioPause') : t('app.feed.audioPlay')"
    @click="emit('toggle')"
  >
    <span
      class="audio__btn"
      :class="{ 'audio__btn--playing': isPlaying }"
      aria-hidden="true"
    >
      <Pause v-if="isPlaying" :size="glyphSize" :fill="'currentColor'" />
      <Play v-else :size="glyphSize" :fill="'currentColor'" />
    </span>

    <span class="audio__wave" :style="{ '--audio-bar-count': bars.length }">
      <span class="audio__bars" aria-hidden="true">
        <span
          v-for="(amplitude, index) in bars"
          :key="index"
          class="audio__bar"
          :style="{ height: barHeight(amplitude) }"
        />
      </span>
      <span
        class="audio__bars audio__bars--played"
        aria-hidden="true"
        :style="{ clipPath: clipInset }"
      >
        <span
          v-for="(amplitude, index) in bars"
          :key="index"
          class="audio__bar audio__bar--played"
          :style="{ height: barHeight(amplitude) }"
        />
      </span>
    </span>

    <span class="audio__time">{{ formatClock(durationSec) }}</span>
  </button>
</template>

<style scoped>
.audio__row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: var(--tap-min);
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  text-align: left;

  &:active .audio__btn {
    transform: scale(0.96);
  }
}

.audio__btn {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--audio-btn);
  height: var(--audio-btn);
  border: 1.5px solid var(--blue-300);
  border-radius: var(--r-btn);
  background: transparent;
  color: var(--secondary);
  transition:
    background var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.audio__btn--playing {
  background: var(--secondary-soft);
}

.audio__wave {
  position: relative;
  flex: 1;
  height: var(--audio-wave-h);
  overflow: hidden;
}

.audio__bars {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  gap: calc(55% / var(--audio-bar-count));
}

.audio__bars--played {
  transition: clip-path var(--dur-base) linear;
}

.audio__bar {
  flex: 1;
  min-width: 0;
  border-radius: 3px;
  background: var(--audio-rest, var(--blue-100));
}

.audio__bar--played {
  background: var(--secondary);
}

.audio__time {
  flex: 0 0 auto;
  font-family: var(--font-sans);
  font-size: 0.78rem;
  font-weight: 500;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  .audio__btn,
  .audio__bars--played {
    transition: none;
  }
}
</style>
