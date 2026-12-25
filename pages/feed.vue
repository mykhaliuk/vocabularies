<script setup lang="ts">
import { CircleAlert, Loader2, RotateCcw } from 'lucide-vue-next';
import type { FeedEntryView, FeedResponse } from '~/server/utils/entry-view';
import type { UnsentWord } from '~/utils/outbox-store';

definePageMeta({ layout: 'app', middleware: 'auth' });

const { t } = useI18n();
useHead(() => ({ title: t('app.feed.pageTitle') }));

// While any entry is still transcoding, re-poll the first page so a
// just-composed word flips from processing to ready without a manual refresh.
// Bounded: an abandoned upload leaves its row 'processing' forever (the bytes
// were never confirmed), and that must not pin the page to an endless loop.
const POLL_INTERVAL_MS = 4000;
const POLL_MAX_ATTEMPTS = 75; // ~5 minutes, matching the worker's own ceiling

const FIRST_WORDS = 20;

const entries = useState<FeedEntryView[]>('feed-cache-entries', () => []);
// More kept words, or more on the server than this page holds.
const hasMore = useState('feed-has-more', () => false);
// Every word of the person is known, so an empty list means "no words".
const isComplete = useState('feed-is-complete', () => false);

// useRequestFetch forwards the cookies of the incoming request, so the first
// render is authenticated. In the browser the words come from the device, and
// useWordSync keeps those true.
const requestFetch = useRequestFetch();
const { data, status } = await useAsyncData(
  'feed',
  () => requestFetch<FeedResponse>('/api/entries'),
  { immediate: import.meta.server },
);
if (import.meta.server && data.value) {
  entries.value = data.value.entries;
  hasMore.value = data.value.nextCursor !== null;
  isComplete.value = data.value.nextCursor === null;
}

const { isHydrating, payload } = useNuxtApp();
const isServerRendered =
  import.meta.server || (isHydrating && payload.serverRendered === true);
const hasServerFailed = isServerRendered && status.value === 'error';
const hasServerWords = isServerRendered && !hasServerFailed;

let isLeft = false;
let latestLook = 0;
let wantedCount = FIRST_WORDS;
const hasLooked = ref(isServerRendered);

// The kept words can lack words that are on the screen, or be older: the server
// rendered the screen, or the storage lost something.
const mergeWords = (kept: FeedEntryView[]) => {
  const byId = new Map(entries.value.map((entry) => [entry.id, entry]));
  for (const entry of kept) {
    const onScreen = byId.get(entry.id);
    const isOutdated =
      onScreen !== undefined && onScreen.updatedAt > entry.updatedAt;
    if (!isOutdated) byId.set(entry.id, entry);
  }
  return [...byId.values()].sort((a, b) => (isOlderThan(a, b) ? 1 : -1));
};

const showKeptWords = async () => {
  const look = ++latestLook;
  const kept = await readKeptFeed(wantedCount, entries.value.at(-1) ?? null);
  if (isLeft || look !== latestLook) return;
  hasLooked.value = true;
  if (kept === null) return;
  const canReplace =
    kept.isComplete && (!hasServerWords || hasReadFirstWords());
  entries.value = canReplace ? kept.words : mergeWords(kept.words);
  hasMore.value = kept.hasMore;
  isComplete.value = kept.isComplete;
};

const isOpening = ref(false);
watch(wordsVersion, () => {
  isOpening.value = false;
  void showKeptWords();
});

const { removedIds } = useEntryRemoval();
const visibleEntries = computed(() =>
  entries.value.filter(
    ({ id }) =>
      !removedIds.value.includes(id) && !discardedIds.value.includes(id),
  ),
);

const hasMounted = ref(false);
onMounted(() => {
  hasMounted.value = true;
});

const pendingWords = computed(() => {
  if (!hasMounted.value) return [];
  const known = new Set(entries.value.map(({ id }) => id));
  return waitingWords.value.filter(
    ({ id }) => !known.has(id) && !removedIds.value.includes(id),
  );
});

const toCard = (word: UnsentWord): FeedEntryView => ({
  id: word.id,
  word: word.word,
  gloss: word.gloss,
  speaker: word.speaker,
  sid: word.sid,
  saidAt: word.saidAt,
  story: word.story,
  collection: null,
  createdAt: word.keptAt,
  updatedAt: word.keptAt,
  media: null,
});

const cards = computed(() => [
  ...pendingWords.value.map((word) => ({
    entry: toCard(word),
    delivery: word.state,
  })),
  ...visibleEntries.value.map((entry) => ({ entry, delivery: null })),
]);

const wordToDelete = ref<FeedEntryView | null>(null);
const isDeleting = ref(false);
const hasDeleteFailed = ref(false);

const closeQuestion = () => {
  wordToDelete.value = null;
  hasDeleteFailed.value = false;
};

const deleteWaiting = async () => {
  if (wordToDelete.value === null || isDeleting.value) return;
  const { id } = wordToDelete.value;
  isDeleting.value = true;
  hasDeleteFailed.value = false;
  const outcome = await requestDeletion(id);
  isDeleting.value = false;
  if (outcome === 'failed') {
    hasDeleteFailed.value = true;
    return;
  }
  closeQuestion();
  await leaveAfterRefusal();
};

const hasReachedEnd = ref(false);
const canLoadMore = computed(
  () => hasMore.value || (!isComplete.value && !hasReachedEnd.value),
);
const isEmpty = computed(() => cards.value.length === 0 && !canLoadMore.value);
const hasLoadError = computed(
  () =>
    cards.value.length === 0 &&
    canLoadMore.value &&
    (wordsReading.value === 'failed' ||
      (hasServerFailed && wordsReading.value === 'idle')),
);

const isRefreshing = computed(
  () => isOpening.value && entries.value.length > 0,
);

const loadingMore = ref(false);
const loadMoreFailed = ref(false);

const loadMore = async () => {
  const last = entries.value.at(-1);
  if (loadingMore.value) return;
  if (!last) {
    await readAllWords();
    return;
  }
  loadingMore.value = true;
  loadMoreFailed.value = false;
  const shownCount = entries.value.length;
  let hasFailed = false;
  try {
    if (!isComplete.value) {
      const { isEnd } = await readWordsAfter(last);
      hasReachedEnd.value = isEnd;
    }
  } catch (error) {
    console.error('feed loadMore failed', error);
    hasFailed = true;
  }
  wantedCount = shownCount + FIRST_WORDS;
  await showKeptWords();
  loadMoreFailed.value = hasFailed && entries.value.length === shownCount;
  loadingMore.value = false;
};

// Keyed by WHICH entries are processing, not merely whether any are. The
// attempt budget below is per batch, and a plain boolean is edge-triggered:
// once a stuck row spent the budget, a later upload joining that same `true`
// state would never restart the timer, and would sit on 'processing' until a
// manual refresh. A changed set is evidence of new work, so it earns a fresh
// budget; a set that never changes still exhausts one and stops.
const processingKey = computed(() =>
  visibleEntries.value
    .filter(
      ({ id, media }) =>
        media?.status === 'processing' && !isHeldFromPolls(id, media.mediaId),
    )
    .map((entry) => entry.id)
    .join(','),
);

onMounted(async () => {
  // Older kept words must not replace the words that the server rendered.
  if (hasServerWords) return;
  isOpening.value = true;
  await showKeptWords();
  await readFirstWords();
  isOpening.value = false;
});

let pollTimer: ReturnType<typeof setInterval> | null = null;
let pollAttempts = 0;

const stopPolling = () => {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
};

const startPolling = () => {
  if (!import.meta.client || pollTimer !== null) return;
  pollAttempts = 0;
  pollTimer = setInterval(() => {
    pollAttempts += 1;
    if (pollAttempts > POLL_MAX_ATTEMPTS) {
      stopPolling();
      return;
    }
    void pollFirstWords();
  }, POLL_INTERVAL_MS);
};

watch(
  processingKey,
  (key) => {
    stopPolling();
    if (key !== '') startPolling();
  },
  { immediate: true },
);

// An upload can outlast the attempts of the poll, and its word is processed only
// after it.
const { postedVersion, savedVersion } = useCompose();
watch([postedVersion, savedVersion], () => {
  stopPolling();
  if (processingKey.value !== '') startPolling();
});

onUnmounted(() => {
  stopPolling();
  isLeft = true;
});
</script>

<template>
  <div class="feed">
    <div
      v-if="isRefreshing"
      class="feed__refresh"
      role="progressbar"
      :aria-label="$t('app.feed.refreshing')"
    >
      <span class="feed__refresh-bar" aria-hidden="true" />
    </div>

    <div v-if="hasLoadError" class="feed__state">
      <span class="feed__state-icon" aria-hidden="true">
        <CircleAlert :size="30" />
      </span>
      <p class="feed__state-msg">{{ $t('app.feed.loadError') }}</p>
      <VButton variant="secondary" size="sm" @click="readAllWords">
        <template #left><RotateCcw :size="16" /></template>
        {{ $t('offline.tryAgain') }}
      </VButton>
    </div>

    <FeedEmptyState v-else-if="isEmpty" />

    <div
      v-else-if="cards.length === 0 && hasLooked"
      class="feed__state"
      role="status"
    >
      <span
        class="feed__state-icon feed__state-icon--loading"
        aria-hidden="true"
      >
        <Loader2 :size="30" />
      </span>
      <p class="feed__state-msg">{{ $t('app.feed.loading') }}</p>
    </div>

    <div v-else-if="cards.length > 0" class="feed__list">
      <template v-for="(card, index) in cards" :key="card.entry.id">
        <div v-if="index > 0" class="feed__divider" aria-hidden="true" />
        <FeedEntryCard
          :entry="card.entry"
          :delivery="card.delivery"
          @retry="retryWaitingWord(card.entry.id)"
          @remove="wordToDelete = card.entry"
        />
      </template>

      <div class="feed__divider" aria-hidden="true" />
      <div class="feed__footer">
        <button
          v-if="canLoadMore"
          type="button"
          class="feed__more"
          :disabled="loadingMore"
          @click="loadMore"
        >
          {{
            loadMoreFailed
              ? $t('app.feed.loadMoreRetry')
              : $t('app.feed.loadMore')
          }}
        </button>
        <p v-else class="feed__end">
          {{ $t('app.feed.end') }}
        </p>
      </div>
    </div>

    <EntryDeleteSheet
      :open="wordToDelete !== null"
      :word="wordToDelete?.word ?? ''"
      :has-story="Boolean(wordToDelete?.story)"
      :busy="isDeleting"
      :failed="hasDeleteFailed"
      @confirm="deleteWaiting"
      @cancel="closeQuestion"
    />
  </div>
</template>

<style scoped>
.feed {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  width: 100%;
  max-width: var(--app-column);
  margin-inline: auto;
}

/* Overlaid, not in flow: appearing and disappearing must never shift the
   list under the reader. */
.feed__refresh {
  position: absolute;
  inset: 0 0 auto;
  height: 2px;
  overflow: hidden;
  border-radius: var(--r-pill);
}

.feed__refresh-bar {
  display: block;
  height: 100%;
  width: 40%;
  border-radius: var(--r-pill);
  background: var(--primary);
  animation: feed-sweep 1100ms ease-in-out infinite;
}

/* The bar is 40% of the track: -100% of itself starts fully off-screen left,
   350% of itself (= 140% of the track) ends fully off-screen right. */
@keyframes feed-sweep {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(350%);
  }
}

.feed__list {
  display: flex;
  flex-direction: column;
}

/* Hairline between consecutive entries and closing the column — the
   edge-to-edge dividers that define the feed rhythm. */
.feed__divider {
  height: 1px;
  background: var(--hairline);
}

.feed__footer {
  display: flex;
  justify-content: center;
  padding: var(--space-6) var(--space-5) var(--space-2);
}

/* Quiet text-button: "show more" pulls the next page in place. */
.feed__more {
  appearance: none;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-semibold);
  color: var(--link);
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-4);
  border-radius: var(--r-btn);
  transition:
    color var(--dur-fast),
    background var(--dur-fast);
}

.feed__more:hover {
  background: var(--secondary-soft);
}

.feed__more:disabled {
  color: var(--ink-3);
  background: transparent;
  cursor: default;
}

.feed__end {
  margin: 0;
  text-align: center;
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  color: var(--ink-3);
}

/* Centered load-failure fallback with a retry. */
.feed__state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  text-align: center;
  padding: var(--space-16) var(--space-6);
}

.feed__state-icon {
  display: inline-flex;
  color: var(--danger);
}

/* After the base rule: same specificity, so source order is what lets the
   loading variant drop the error red. */
.feed__state-icon--loading {
  color: var(--ink-3);
  animation: feed-spin 700ms linear infinite;
}

@keyframes feed-spin {
  to {
    transform: rotate(360deg);
  }
}

.feed__state-msg {
  margin: 0;
  max-width: 300px;
  font-family: var(--font-sans);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
  color: var(--ink-2);
}

@media (prefers-reduced-motion: reduce) {
  .feed__more {
    transition: none;
  }

  /* Still perceivable, no longer travelling: the bar breathes in place. */
  .feed__refresh-bar {
    width: 100%;
    animation: feed-pulse 1600ms ease-in-out infinite;
  }

  @keyframes feed-pulse {
    0%,
    100% {
      opacity: 0.25;
    }

    50% {
      opacity: 0.6;
    }
  }
}
</style>
