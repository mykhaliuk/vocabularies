<script setup lang="ts">
import { CircleAlert, Clock, Upload } from 'lucide-vue-next';
import { CONFLICT, LOST_FILE } from '~/utils/recording-sender';
import type { WordWithRecording } from '~/utils/outbox-store';

const props = defineProps<{ item: WordWithRecording }>();

const { t } = useI18n();

const REASON_TEXTS: Record<string, string> = {
  VIDEO_UPLOAD_FORBIDDEN: 'app.feed.recording.videoNotAllowed',
  [CONFLICT]: 'app.feed.recording.placeTaken',
  [LOST_FILE]: 'app.feed.recording.lost',
};

const isWaiting = computed(() => props.item.state === 'recording-waiting');
const isRefused = computed(() => props.item.state === 'recording-refused');

const pct = computed(() =>
  uploadShare.value?.id === props.item.id ? uploadShare.value.pct : null,
);

const reason = computed(() => {
  const key = REASON_TEXTS[props.item.recording.reason ?? ''];
  return key ? t(key) : null;
});

const canRetry = computed(() => props.item.recording.reason !== LOST_FILE);
</script>

<template>
  <div
    v-if="isWaiting || isRefused"
    class="mark"
    :class="{ 'mark--refused': isRefused }"
  >
    <span class="mark__text">
      <CircleAlert v-if="isRefused" :size="14" aria-hidden="true" />
      <Upload v-else-if="pct !== null" :size="14" aria-hidden="true" />
      <Clock v-else :size="14" aria-hidden="true" />
      <template v-if="isRefused">{{
        t('app.feed.recording.refused')
      }}</template>
      <template v-else-if="pct !== null">
        {{ t('app.feed.recording.sending', { pct }) }}
      </template>
      <template v-else>{{ t('app.feed.recording.waiting') }}</template>
    </span>
    <span v-if="isRefused && reason" class="mark__reason">{{ reason }}</span>
    <button
      v-if="isRefused && canRetry"
      type="button"
      class="mark__action"
      @click="retryRecording(item.id)"
    >
      {{ t('app.feed.recording.retry') }}
    </button>
    <button
      v-if="isRefused"
      type="button"
      class="mark__action"
      @click="removeOwnRecording(item.id)"
    >
      {{ t('app.feed.recording.remove') }}
    </button>
  </div>
</template>

<style scoped>
.mark {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  column-gap: var(--space-3);
  margin-top: var(--space-2);
  font-family: var(--font-sans);
  font-size: 13.5px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
  animation: mark-appears 0.2s ease-out 1.5s backwards;
}

.mark--refused .mark__text {
  color: var(--danger);
}

.mark__text {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}

.mark__reason {
  flex-basis: 100%;
  color: var(--ink-2);
}

.mark__action {
  min-height: var(--tap-min);
  padding: 0 var(--space-1);
  border: 0;
  border-radius: var(--r-xs);
  background: transparent;
  color: var(--ink-2);
  font: inherit;
  font-weight: var(--w-semibold);
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--primary);
  }
}

@keyframes mark-appears {
  from {
    opacity: 0;
  }
}
</style>
