<script setup lang="ts">
import { AlertCircle, Loader2, Mic, Video } from 'lucide-vue-next';
import type { MediaView } from '~/server/utils/entry-view';

const props = withDefaults(
  defineProps<{
    media: MediaView | null;
    entryId: string;
    variant?: 'inline' | 'big';
  }>(),
  { variant: 'inline' },
);

const own = computed(() => recordingOf(props.entryId));
const shown = computed(() => layRecording(props.entryId, props.media));
const isVideo = computed(() => shown.value?.kind === 'video');
const isReady = computed(() => shown.value?.status === 'ready');
const isPlayable = computed(
  () =>
    isReady.value ||
    (shown.value?.status === 'processing' &&
      shown.value.mediaId === own.value?.recording.mediaId),
);
</script>

<template>
  <div v-if="shown || own" class="media-block">
    <template v-if="shown">
      <FeedAudioPlayer
        v-if="isPlayable && !isVideo"
        :key="shown.mediaId"
        :entry-id="entryId"
        :media-id="shown.mediaId"
        :peaks="shown.peaks"
        :duration-sec="shown.durationSec"
        :is-ready="isReady"
        :variant="variant"
      />

      <FeedVideoPlayer
        v-else-if="isPlayable"
        :key="shown.mediaId"
        :entry-id="entryId"
        :media-id="shown.mediaId"
        :duration-sec="shown.durationSec"
        :width="shown.width"
        :height="shown.height"
        :is-ready="isReady"
        :variant="variant"
      />

      <div v-else-if="shown.status === 'processing'" class="media-block__row">
        <span class="media-block__slot">
          <Loader2 :size="14" class="media-block__spin" aria-hidden="true" />
        </span>
        <span class="media-block__strip">
          <Video v-if="isVideo" :size="15" aria-hidden="true" />
          <Mic v-else :size="15" aria-hidden="true" />
        </span>
        <span class="media-block__dur">{{ $t('app.feed.normalizing') }}</span>
      </div>

      <div v-else class="media-block__failed">
        <AlertCircle :size="17" aria-hidden="true" />
        <p class="media-block__failed-text">
          {{ isVideo ? $t('app.feed.videoFailed') : $t('app.feed.failed') }}
        </p>
      </div>
    </template>

    <FeedRecordingMark v-if="own" :item="own" />
  </div>
</template>

<style scoped>
.media-block {
  display: flex;
  flex-direction: column;
}

.media-block__row {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: var(--tap-min);
  padding: 4px 0;
}

.media-block__slot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex: 0 0 auto;
  border: 1.5px solid var(--hairline-2);
  border-radius: var(--r-sm);
  color: var(--ink-3);
}

.media-block__spin {
  animation: vspin 0.8s linear infinite;
}

.media-block__strip {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  height: 36px;
  border: 1px solid var(--hairline-2);
  border-radius: var(--r-sm);
  background: var(--surface-sunk);
  color: var(--ink-2);
  overflow: hidden;
}

.media-block__dur {
  flex: 0 0 auto;
  font-family: var(--font-sans);
  font-size: 12.5px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

.media-block__failed {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid color-mix(in oklch, var(--danger) 26%, transparent);
  border-radius: var(--r-sm);
  background: var(--danger-bg);
  color: var(--danger);
}

.media-block__failed-text {
  flex: 1;
  margin: 0;
  font-family: var(--font-sans);
  font-size: 13.5px;
  line-height: 1.35;
  color: var(--ink-2);
}

@media (prefers-reduced-motion: reduce) {
  .media-block__spin {
    animation: none;
  }
}
</style>
