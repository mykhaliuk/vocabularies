<script setup lang="ts">
import { Loader2, Square } from 'lucide-vue-next';
import {
  LIVE_LEVEL_COUNT,
  type VoicePhase,
} from '~/composables/useVoiceRecorder';

const props = defineProps<{
  phase: VoicePhase;
  elapsedSec: number;
  limitSec: number;
  levels: number[];
}>();
const emit = defineEmits<{ stop: []; 'give-up': [] }>();

const { t } = useI18n();

const COUNTDOWN_SEC = 10;

const bars = computed(() => [
  ...Array.from({ length: LIVE_LEVEL_COUNT - props.levels.length }, () => 0),
  ...props.levels,
]);
const barHeight = (level: number) => `${8 + Math.sqrt(level) * 92}%`;

const leftSec = computed(() =>
  Math.max(0, Math.ceil(props.limitSec - props.elapsedSec)),
);
const isEnding = computed(() => leftSec.value <= COUNTDOWN_SEC);
const timeLabel = computed(() =>
  isEnding.value
    ? t('app.compose.media.secondsLeft', { n: leftSec.value })
    : `${formatClock(props.elapsedSec)} / ${formatClock(props.limitSec)}`,
);
</script>

<template>
  <div v-if="phase === 'asking'" class="voice__asking">
    <span class="voice__badge" aria-hidden="true">
      <Loader2 :size="22" class="voice__spin" />
    </span>
    <span class="voice__title">{{ t('app.compose.media.asking') }}</span>
    <span class="voice__hint">{{ t('app.compose.media.askingHint') }}</span>
    <button type="button" class="voice__give-up" @click="emit('give-up')">
      {{ t('app.compose.media.notNow') }}
    </button>
  </div>

  <div v-else class="voice">
    <div class="voice__head">
      <span class="voice__dot" aria-hidden="true" />
      <span class="voice__label">
        {{ t('app.compose.media.recording') }}
      </span>
      <span class="voice__time" :class="{ 'voice__time--ending': isEnding }">
        {{ timeLabel }}
      </span>
    </div>
    <div class="voice__wave" aria-hidden="true">
      <i
        v-for="(level, index) in bars"
        :key="index"
        :style="{ height: barHeight(level) }"
      />
    </div>
    <VButton variant="blue" size="lg" full @click="emit('stop')">
      <template #left><Square :size="16" fill="currentColor" /></template>
      {{ t('app.compose.media.stop') }}
    </VButton>
  </div>
</template>

<style scoped>
.voice,
.voice__asking {
  font-family: var(--font-sans);
}

.voice__asking {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 22px 16px;
  border: 1.5px solid var(--blue-200);
  border-radius: var(--r-sm);
  background: var(--surface);
  text-align: center;
}

.voice__badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: var(--r-pill);
  background: var(--secondary);
  color: var(--text-on-accent);
}

.voice__spin {
  animation: vspin 0.8s linear infinite;
}

.voice__title {
  font-size: 14.5px;
  font-weight: var(--w-semibold);
  color: var(--ink);
}

.voice__hint {
  font-size: 13px;
  line-height: 1.4;
  color: var(--ink-3);
}

.voice__give-up {
  min-height: var(--tap-min);
  margin-bottom: -12px;
  padding: 0 16px;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-medium);
  color: var(--ink-2);
}

.voice__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.voice__dot {
  width: 10px;
  height: 10px;
  border-radius: var(--r-pill);
  background: var(--primary);
  animation: voice-pulse 1.4s var(--ease-in-out) infinite;
}

@keyframes voice-pulse {
  50% {
    opacity: 0.3;
  }
}

.voice__label {
  flex: 1;
  font-size: var(--text-sm);
  font-weight: var(--w-semibold);
  color: var(--ink-2);
}

.voice__time {
  font-size: var(--text-sm);
  font-weight: var(--w-medium);
  font-variant-numeric: tabular-nums;
  color: var(--ink-2);
}

.voice__time--ending {
  font-weight: var(--w-semibold);
  color: var(--on-primary-soft);
}

.voice__wave {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 44px;
  margin-bottom: 16px;

  & i {
    flex: 1;
    min-width: 2px;
    border-radius: 3px;
    background: var(--secondary);
  }
}

@media (prefers-reduced-motion: reduce) {
  .voice__spin,
  .voice__dot {
    animation: none;
  }
}
</style>
