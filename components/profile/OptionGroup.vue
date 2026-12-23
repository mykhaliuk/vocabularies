<script setup lang="ts" generic="Value extends string">
defineProps<{
  title: string;
  options: { value: Value; label: string }[];
  selected: Value;
  error?: string;
}>();

const emit = defineEmits<{ select: [value: Value] }>();
const titleId = useId();
</script>

<template>
  <section class="option-group">
    <h2 :id="titleId" class="option-group__title">{{ title }}</h2>
    <div class="option-group__track" role="group" :aria-labelledby="titleId">
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        class="option-group__option"
        :class="{ 'is-active': option.value === selected }"
        :aria-pressed="option.value === selected"
        @click="emit('select', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
    <p v-if="error" class="option-group__error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.option-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--hairline);
  border-radius: var(--r-card);
  background: var(--surface);
}

.option-group__title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: var(--w-semibold);
  color: var(--ink);
}

.option-group__track {
  display: flex;
  gap: 3px;
  padding: 3px;
  border-radius: var(--r-btn);
  background: var(--surface-sunk);
}

.option-group__option {
  flex: 1 1 0;
  min-width: 0;
  min-height: var(--tap-min);
  padding: var(--space-2) var(--space-1);
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--ink-2);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  font-weight: var(--w-semibold);
  cursor: pointer;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}

.option-group__option.is-active {
  background: var(--primary-soft);
  color: var(--on-primary-soft);
}

.option-group__option:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}

.option-group__error {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--danger);
}

@media (prefers-reduced-motion: reduce) {
  .option-group__option {
    transition: none;
  }
}
</style>
