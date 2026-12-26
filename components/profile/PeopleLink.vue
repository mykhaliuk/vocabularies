<script setup lang="ts">
import { ChevronRight, Users } from 'lucide-vue-next';
</script>

<template>
  <NuxtLink to="/people" class="people-link">
    <Users :size="20" aria-hidden="true" />
    <span class="people-link__label">{{ $t('app.people.title') }}</span>
    <ChevronRight class="people-link__chevron" :size="18" aria-hidden="true" />
  </NuxtLink>
</template>

<style scoped>
.people-link {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 56px;
  padding: 0 var(--space-4);
  border: 1px solid var(--hairline);
  border-radius: var(--r-card);
  background: var(--surface);
  color: var(--ink-2);
  text-decoration: none;
}

.people-link:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}

.people-link__label {
  flex: 1;
  font-size: var(--text-base);
  font-weight: var(--w-semibold);
  color: var(--ink);
}

.people-link__chevron {
  color: var(--ink-3);
}
</style>
