import { FONT_FAMILIES, FONT_SUBSETS } from './fonts.config.js';
import { APP_SCREENS } from './shared/app-screens';
import {
  landingPrerenderRules,
  landingVercelRoutes,
  LOCALE_COOKIE,
} from './shared/landing-locales';

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-04-30',
  devtools: { enabled: true },
  // Agent worktrees live inside the repo at .claude/worktrees/*, each a full
  // Nuxt checkout with its own node_modules/.nuxt (~13k dirs total). chokidar
  // v5 has no fsevents and opens one fs.watch descriptor per directory, so the
  // dev watcher recursing into every worktree exhausts file descriptors
  // (EMFILE: too many open files, watch). Exclude .claude from every watcher:
  // Nuxt's own builder watcher (this `ignore`), plus Vite and Nitro below.
  ignore: ['**/.claude/**'],
  watchers: {
    chokidar: {
      ignored: [(path) => path.includes('/.claude/')],
    },
  },
  experimental: {
    // The data of a prerendered page stays inside its HTML. As a file of its own
    // it is requested before the app starts, and a silent network then stops a
    // launch from the precached landing.
    payloadExtraction: false,
  },
  modules: [
    '@sentry/nuxt/module',
    '@vite-pwa/nuxt',
    '@nuxt/fonts',
    '@nuxtjs/i18n',
  ],
  i18n: {
    locales: [
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' },
      { code: 'fr', language: 'fr-FR', name: 'Français', file: 'fr.json' },
      { code: 'uk', language: 'uk-UA', name: 'Українська', file: 'uk.json' },
    ],
    defaultLocale: 'en',
    // Single-domain mobile PWA: no /fr/ URL prefixes, locale is entirely
    // cookie/header driven (no_prefix skips i18n routing altogether).
    strategy: 'no_prefix',
    experimental: {
      // Editor autocomplete for message keys, generated from the default
      // locale. NOT a hard gate: vue-i18n keeps a plain-string t() overload,
      // so unknown keys still typecheck — `bun run i18n:check` is the
      // enforcement (key parity across locales + usage integrity).
      typedOptionsAndMessages: 'default',
      // With the Vercel preset the translations are a function, not files, and
      // only files can be precached.
      prerenderMessages: true,
    },
    detectBrowserLanguage: {
      // SSR reads Accept-Language on first visit; once a locale is set it's
      // written to this cookie, which then wins on every later request —
      // the same "explicit choice persists" contract as the theme override
      // cookie/localStorage read in `app.head.script` below.
      useCookie: true,
      cookieKey: LOCALE_COOKIE,
    },
  },
  fonts: {
    // Resolved from the installed fontsource packages, never the network
    // (VKB-124, ADR-0019). The module still self-hosts, preloads and injects
    // fallback metrics exactly as before — only the source of the face data
    // changed.
    //
    // Every built-in provider is switched off by name. This is not tidiness:
    // unifont initialises each one at build, and `googleicons`, `bunny` and
    // `fontshare` each open with a catalogue request to a third party we have
    // never asked for anything.
    providers: {
      vendored: './providers/fontsource.js',
      google: false,
      googleicons: false,
      bunny: false,
      fontshare: false,
      fontsource: false,
      npm: false,
      adobe: false,
    },
    // Self-host the fonts at build: no render-blocking cross-origin request,
    // woff2 served same-origin + preloaded, fallback metrics injected to keep
    // CLS at zero. Replaces the old <link> to fonts.googleapis.com.
    //
    // The request itself lives in fonts.config.js, because the provider, the
    // vendoring step and `bun run fonts:check` all have to read the same one:
    // a subset named in one place and not another is served as nothing, in
    // silence. `styles` stays explicit per family there — inheriting the
    // module default asks for an italic Caveat that has never existed.
    defaults: { subsets: FONT_SUBSETS },
    families: FONT_FAMILIES.map((family) => ({
      name: family.name,
      provider: 'vendored',
      weights: family.weights,
      styles: family.styles,
    })),
  },
  css: [
    '~/assets/css/tokens.css',
    '~/assets/css/theme-light.css',
    '~/assets/css/theme-dark.css',
    '~/assets/css/typography.css',
    '~/assets/css/animations.css',
    '~/assets/css/base.css',
  ],
  app: {
    head: {
      // <html lang>/dir are set reactively per-locale in app.vue via
      // useLocaleHead(); no static default needed here.
      link: [
        // Icon set generated from the brand mark by scripts/generate-icons.js
        // (`bun run icons:gen`). SVG listed first so modern browsers pick it
        // over the .ico; the .ico (16x16 + 32x32 frames) is the legacy
        // fallback for browsers that don't support SVG favicons.
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      meta: [
        // Per-mode browser-chrome colour (Android Chrome address bar,
        // iOS Safari status bar). Separate from the PWA manifest
        // theme_color (which is used in standalone/install contexts).
        {
          name: 'theme-color',
          content: '#FBFEFF',
          media: '(prefers-color-scheme: light)',
        },
        {
          name: 'theme-color',
          content: '#0E1417',
          media: '(prefers-color-scheme: dark)',
        },
      ],
      script: [
        // Synchronously honour an explicit theme override stored in
        // localStorage so users with a manual choice see it on first paint
        // (no FOUC). OS preference applies automatically via the
        // @media (prefers-color-scheme: dark) block in theme-dark.css.
        {
          tagPriority: 'critical',
          innerHTML: `(function(){try{var t=localStorage.getItem('vocabu-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t;}catch(e){}})();`,
        },
      ],
    },
  },
  vite: {
    server: {
      // Agent worktrees live inside the repo (.claude/worktrees/*), each a
      // full Nuxt checkout with its own node_modules/.nuxt. Left unignored,
      // the dev watcher recurses into every copy and exhausts file-watch
      // descriptors (EMFILE: too many open files, watch).
      watch: {
        ignored: ['**/.claude/**'],
      },
    },
  },
  nitro: {
    prerender: { routes: ['/offline', '/app-shell'] },
    // Keep Nitro's server-side file watcher out of the agent worktrees too;
    // same EMFILE reason as the Vite watch ignore above.
    watchOptions: {
      ignored: ['**/.claude/**'],
    },
    // Pre-generate gzip + brotli for static assets so the JS/CSS go over the
    // wire compressed (Vercel does this in prod; this makes preview/self-host
    // match and keeps transfer weight — the main mobile-perf lever — low).
    compressPublicAssets: { gzip: true, brotli: true },
    // Entry-locale redirect for the static landing, expressed as Vercel edge
    // routes because on Vercel the CDN serves prerendered HTML before any
    // Nitro code runs — a server middleware never sees `/`. Nitro merges
    // these BEFORE its own `handle: filesystem` route, so they win over the
    // static index.html. Generated from the shared roster; the edge leg is a
    // FIRST-TAG APPROXIMATION of the Nitro plugin's full q-ordering (RE2
    // `has` regexes can't parse q-values, so `fr;q=0` refusals and uppercase
    // tags deviate — accepted, see ADR-0006).
    vercel: {
      config: {
        routes: landingVercelRoutes(),
      },
      // Media transcoding (/api/media/process) needs minutes, not seconds;
      // Nitro ships one function, so the cap is global. Actual ceiling is
      // plan-dependent — the VKB-63 spike verifies it on a real deploy.
      functions: {
        maxDuration: 300,
        // Next to Neon (eu-central-1) and R2 (EEUR).
        regions: ['fra1'],
        // Nitro picks its own version and stops at Node 22.
        runtime: 'nodejs26.x',
      },
    },
  },
  routeRules: {
    // Marketing landing is fully static: one prerendered HTML page per locale
    // (/, /fr, /uk — copy baked in at build, no i18n runtime on the landing;
    // ADR-0006) for instant first paint and full SEO. The hero form / theme
    // toggle hydrate as small islands on top of the static shell.
    ...landingPrerenderRules(),
    ...Object.fromEntries(
      APP_SCREENS.map((path) => [
        path,
        { headers: { 'cache-control': 'private, no-store' } },
      ]),
    ),
    // The empty page that the service worker opens when a screen of the app gets
    // no answer (ADR-0023).
    '/app-shell': {
      ssr: false,
      prerender: true,
      headers: { 'x-robots-tag': 'noindex' },
    },
  },
  sentry: {
    // Without this nothing loads sentry.server.config, and server errors are
    // lost: a Vercel function has no `node --import` start command.
    autoInjectServerSentry: 'top-level-import',
    // Upload source maps during the deploy build only when the auth token is
    // present (set SENTRY_AUTH_TOKEN + SENTRY_ORG + SENTRY_PROJECT in the
    // Vercel env). Local / token-less builds skip upload, so dev stays fast and
    // CI doesn't need Sentry credentials.
    sourceMapsUploadOptions: { enabled: !!process.env.SENTRY_AUTH_TOKEN },
  },
  pwa: {
    // Coupled to the waiting worker in service-worker/sw.js (ADR-0015).
    registerType: 'prompt',
    // crossorigin="use-credentials" on the manifest link: manifest fetches
    // default to credentials:omit, so on protected previews (Vercel SSO)
    // they 302 to sso-api and die on CORS in an endless retry loop. With
    // credentials the SSO cookie rides along. No effect where the
    // deployment is public (production).
    useCredentials: true,
    // injectManifest: a custom service-worker/sw.js serves the friendly
    // /offline page on failed navigations (runtime caching lives there now).
    strategies: 'injectManifest',
    srcDir: 'service-worker',
    filename: 'sw.js',
    manifest: {
      name: 'Vocabu',
      short_name: 'Vocabu',
      description: 'Never lose your sweet moments.',
      theme_color: '#ED5379',
      background_color: '#FBFEFF',
      display: 'standalone',
      start_url: '/',
      scope: '/',
      // Separate "any" (rounded card) and "maskable" (full-bleed paper,
      // mark inside the 80% safe zone) variants — one shared
      // "any maskable" image cannot satisfy both contracts.
      icons: [
        {
          src: '/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icon-maskable-192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'maskable',
        },
        {
          src: '/icon-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    injectManifest: {
      globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}', '_i18n/**/*.json'],
    },
    devOptions: {
      enabled: false,
    },
  },
  typescript: {
    strict: true,
    tsConfig: {
      compilerOptions: {
        checkJs: true,
        noImplicitAny: true,
        noUncheckedIndexedAccess: true,
      },
      // Node CLI tooling (DS sync pipeline, env runner, deploy migrate) is
      // covered by oxlint; keep it out of the strict app typecheck so its
      // quick-script style doesn't gate the build. App code stays strict.
      exclude: [
        '../docs',
        '../scripts',
        '../service-worker',
        '../e2e',
        '../playwright*.config.ts',
      ],
    },
  },
  runtimeConfig: {
    // Public values only. Nitro writes this object into the server bundle at
    // build time, so a secret here ends up in the build output. Server code
    // reads secrets from process.env.
    public: {
      appEnv: process.env.APP_ENV ?? 'local',
      appUrl: process.env.APP_URL ?? 'http://localhost:3000',
      sentryDsn: process.env.SENTRY_DSN ?? '',
    },
  },
});
