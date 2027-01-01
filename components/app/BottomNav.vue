<script setup lang="ts">
import { Feather, Home, User } from 'lucide-vue-next';

const { t } = useI18n();
const { open } = useCompose();
</script>

<template>
  <div class="bottom-nav">
    <nav class="bottom-nav__pill" :aria-label="t('app.nav.label')">
      <NuxtLink
        to="/feed"
        class="bottom-nav__tab"
        :aria-label="t('app.nav.feed')"
      >
        <Home :size="23" />
        <span class="bottom-nav__dot" aria-hidden="true" />
      </NuxtLink>
      <div class="bottom-nav__fab-slot">
        <button
          type="button"
          class="bottom-nav__fab"
          :aria-label="t('app.nav.compose')"
          @click="open"
        >
          <Feather :size="24" />
        </button>
      </div>
      <NuxtLink
        to="/profile"
        class="bottom-nav__tab"
        :aria-label="t('app.nav.profile')"
      >
        <User :size="23" />
        <span class="bottom-nav__dot" aria-hidden="true" />
      </NuxtLink>
    </nav>
  </div>
</template>

<style scoped>
.bottom-nav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
  display: flex;
  justify-content: center;
  padding: 0 var(--gutter) calc(14px + var(--safe-bottom));
  pointer-events: none;
}

.bottom-nav__pill {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px 14px;
  border: 1px solid var(--hairline);
  border-radius: var(--r-pill);
  background: color-mix(in oklch, var(--surface) 80%, transparent);
  backdrop-filter: blur(20px) saturate(1.6);
  box-shadow: var(--shadow-lg);
}

.bottom-nav__tab {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 48px;
  color: var(--ink-3);
  text-decoration: none;

  &[aria-current='page'] {
    color: var(--primary);

    & .bottom-nav__dot {
      background: var(--primary);
    }
  }
}

.bottom-nav__dot {
  position: absolute;
  bottom: 3px;
  left: 50%;
  width: 5px;
  height: 5px;
  transform: translateX(-50%);
  border-radius: var(--r-pill);
  background: transparent;
  transition: background var(--dur-fast);
}

.bottom-nav__fab-slot {
  position: relative;
  width: 60px;
  height: 48px;
}

.bottom-nav__fab {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%) translateY(-14px);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border: 3px solid var(--paper);
  border-radius: var(--r-pill);
  background: var(--primary);
  color: var(--text-on-accent);
  cursor: pointer;
  box-shadow: var(--shadow-float);
  transition: transform var(--dur-fast) var(--ease-out);

  &:active {
    transform: translate(-50%, -50%) translateY(-14px) scale(0.94);
  }
}
</style>
