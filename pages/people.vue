<script setup lang="ts">
import { ChevronRight, Plus, RotateCcw, Users } from 'lucide-vue-next';
import type { PersonView } from '~/server/utils/speaker-view';

definePageMeta({ layout: false, middleware: 'auth' });

const { t } = useI18n();
useHead(() => ({ title: t('app.people.pageTitle') }));

const { formatAgeLabel } = useSpeakerLine();
const { people, hasFailed, ready, load, showSaved, drop } = usePeopleList();
await ready;

const today = new Date().toISOString().slice(0, 10);

const describePerson = (person: PersonView) =>
  [person.rel, formatAgeLabel(person, today)].filter(Boolean).join(' · ') ||
  t('app.people.noRelation');

const isSheetOpen = ref(false);
const chosen = shallowRef<PersonView | null>(null);
let opener: HTMLElement | null = null;
const addButton = useTemplateRef<{ $el: HTMLElement }>('addButton');

const openSheet = (event: MouseEvent, person: PersonView | null) => {
  opener = event.currentTarget as HTMLElement;
  chosen.value = person;
  isSheetOpen.value = true;
};

const closeSheet = async () => {
  isSheetOpen.value = false;
  await nextTick();
  if (opener?.isConnected) opener.focus();
  else addButton.value?.$el.focus();
};
</script>

<template>
  <NuxtLayout
    name="app-detail"
    :title="t('app.people.title')"
    back-to="/profile"
  >
    <div class="people">
      <h1 class="people__heading">{{ t('app.people.title') }}</h1>
      <p class="people__lede">{{ t('app.people.lede') }}</p>

      <div v-if="people === null" class="people__state">
        <template v-if="hasFailed">
          <p class="people__message" role="alert">
            {{ t('app.people.loadError') }}
          </p>
          <VButton variant="secondary" size="sm" @click="load">
            <template #left><RotateCcw :size="16" /></template>
            {{ t('offline.tryAgain') }}
          </VButton>
        </template>
        <p v-else class="people__message" role="status">
          {{ t('app.people.loading') }}
        </p>
      </div>

      <div v-else-if="people.length === 0" class="people__state">
        <span class="people__disc" aria-hidden="true">
          <Users :size="28" />
        </span>
        <p class="people__message">{{ t('app.people.empty') }}</p>
      </div>

      <ul v-else class="people__list">
        <li v-for="person in people" :key="person.id" class="people__item">
          <button
            type="button"
            class="people__row"
            @click="openSheet($event, person)"
          >
            <VAvatar :name="person.name" :tone="person.tone" :size="36" />
            <span class="people__who">
              <span class="people__name">{{ person.name }}</span>
              <span class="people__about">{{ describePerson(person) }}</span>
            </span>
            <span class="people__count">
              {{ t('app.people.count', person.wordCount) }}
            </span>
            <ChevronRight
              class="people__chevron"
              :size="17"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>

      <VButton
        ref="addButton"
        variant="ghost"
        size="lg"
        full
        @click="openSheet($event, null)"
      >
        <template #left><Plus :size="18" /></template>
        {{ t('app.people.addSomeone') }}
      </VButton>
    </div>

    <PeopleSheet
      :open="isSheetOpen"
      :person="chosen"
      @close="closeSheet"
      @saved="showSaved"
      @removed="drop"
    />
  </NuxtLayout>
</template>

<style scoped>
.people {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: 100%;
  max-width: var(--app-column);
  margin-inline: auto;
  padding-top: var(--space-2);
}

.people__heading {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.people__lede,
.people__message {
  margin: 0;
  max-width: 36ch;
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
  color: var(--ink-2);
}

.people__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-12) 0 var(--space-6);
  text-align: center;
}

.people__message {
  font-size: var(--text-base);
}

.people__disc {
  display: flex;
  padding: 18px;
  border-radius: var(--r-pill);
  background: var(--primary-soft);
  color: var(--primary);
}

.people__list {
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--hairline);
  border-radius: var(--r-lg);
  background: var(--surface);
  list-style: none;
}

.people__item + .people__item .people__row::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 62px;
  height: 1px;
  background: var(--hairline);
}

.people__row {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: 62px;
  padding: var(--space-3) 14px;
  border: 0;
  background: transparent;
  font-family: var(--font-sans);
  text-align: left;
  cursor: pointer;
}

.people__row:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
  border-radius: var(--r-lg);
}

.people__who {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.people__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-base);
  font-weight: var(--w-semibold);
  color: var(--ink);
}

.people__about,
.people__count {
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.people__about {
  display: -webkit-box;
  overflow: hidden;
  line-height: var(--leading-snug);
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.people__count {
  flex: 0 0 auto;
}

.people__chevron {
  flex: 0 0 auto;
  color: var(--ink-3);
}
</style>
