<script setup>
// Keeps <html lang>/dir in sync with the active i18n locale. SEO alternate
// links are skipped: routing is `no_prefix` (single URL per page), so there
// are no per-locale URLs to link between.
const localeHead = useLocaleHead({ dir: true, lang: true, seo: false });
useHead(() => ({ htmlAttrs: localeHead.value.htmlAttrs }));
</script>

<template>
  <!-- Injects <link rel="manifest"> into head; without it the PWA manifest
       (and its install icons) is never referenced by the page. -->
  <VitePwaManifest />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <UpdatePrompt />
</template>
