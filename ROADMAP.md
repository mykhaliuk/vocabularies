# Roadmap

Smoke-test scaffold (v0). Each milestone is independently verifiable and tagged in git as `m<N>`.

| #   | Milestone                       | Status     | Tag   | Verification                                                                                          |
| --- | ------------------------------- | ---------- | ----- | ----------------------------------------------------------------------------------------------------- |
| M1  | Skeleton + tooling              | ✅ done    | `m1`  | `bun run start:local` → `/` shows "hi there"                                                          |
| M2  | Local infra + health endpoint   | ✅ done    | `m2`  | `/api/health` → `{db:ok, storage:ok, redis:skipped}`                                                  |
| M3  | Drizzle schema + migrations     | ✅ done    | `m3`  | 3 tables + unique index on `lower(email)` after `db:migrate`                                          |
| M4  | Magic-link auth E2E             | ✅ done    | `m4`  | login → `/me` → logout works locally; expired link 401                                                |
| M5  | Avatar upload                   | ✅ done    | `m5`  | upload PNG → reload `/me` → avatar renders                                                            |
| M6  | Sentry + debug error            | ✅ done    | `m6`  | dev: error in Sentry tagged `environment:dev`, no PII                                                 |
| M7  | Rate limit on magic-link        | ✅ done    | `m7`  | dev: 6 rapid POSTs → 6th = 429                                                                        |
| M8  | PWA                             | ✅ done    | `m8`  | offline page renders airplane-mode; `/me` not cached                                                  |
| M9  | Multi-env runner + DB dump      | ✅ done    | `m9`  | health passes for all 3 envs; `db:dump:dev` populates local                                           |
| M10 | i18n core (En/Fr/Uk) + switcher | ✅ done    | `m10` | device locale `fr` → app loads in French; switch to Uk in settings → persists across reload           |
| M11 | Localized landing (per-locale)  | ✅ done    | `m11` | `/`, `/fr`, `/uk` prerender to static HTML; mobile Lighthouse still 95+/100/100/100                   |
| M12 | Media pipeline spike            | ✅ done    | `m12` | 20s 4K60 iPhone .mov: presigned PUT → async ffmpeg → 720p + poster → plays; ADR on transcode location |
| M13 | Entries + media schema & API    | ✅ done    | `m13` | `db:migrate` creates `entries`+`media`; API lifecycle create → upload → processing → ready            |
| M14 | App shell (chrome)              | ✅ done    | `m14` | BottomNav/TopBar tabs render in both themes; `ds:check` green                                         |
| M15 | Feed (read path)                | ✅ done    | `m15` | seeded entries render with media playback; empty state; `processing` placeholder                      |
| M16 | Compose (write path)            | ✅ done    | `m16` | phone: compose → upload 20s video → feed shows processing → ready → plays                             |
| M17 | Word detail + entry actions     | ✅ done    | `m17` | card → detail → edit story/speaker, replace media, correct saidAt, delete; `graph:check` green        |
| M18 | Your people                     | ✅ done    | `m18` | speaker rename/remove with snapshot policy; «My people» screen, linked from the profile               |
| M19 | Collections + Saved tab         | ⏳ planned | `m19` | collections entity + backfill; compose chips; Saved tab tiles; link from the profile                  |
| M20 | Profile (retire `/me`)          | ✅ done    | `m20` | profile tab holds the settings (name, photo, language, theme, sign-out); `/me` deleted                |
| M21 | Memory loop (on-this-day)       | ⏳ planned | `m21` | on-this-day band in the feed, backed by an index on (owner, month/day of said_at)                     |
| M22 | Release readiness → v1          | ⏳ planned | `m22` | open sign-up ready: privacy, terms, account deletion; scheduled backups; PRs are back (ADR-0022)      |

## Internationalization (M10–M11)

Stack: **`@nuxtjs/i18n`** (official module — per-locale prerender, `Accept-Language`
auto-detect, lazy translation chunks, SEO tags out of the box). Locales: **En**
(default), **Fr**, **Uk**.

- **Detection**: device locale on first visit via `Accept-Language` (SSR), then a
  cookie persists the explicit choice — mirrors the existing synchronous theme-override
  pattern in `nuxt.config.js` (`app.head.script`).
- **App**: in-app settings switcher writes the locale cookie; `/profile`, `/login`, settings
  re-render in the chosen language. Translation messages lazy-loaded per locale.
- **Landing (perf-preserving)**: keep it fully static — prerender one HTML per locale
  (`/`, `/fr`, `/uk`) so copy is baked in with **zero client-side translation JS**; each
  page keeps its current Lighthouse. Entry locale routed by `Accept-Language` redirect.
- **Fonts caveat**: self-hosted set is currently `subsets: ['latin']`; Ukrainian needs
  Cyrillic — extend to `['latin', 'cyrillic-ext']`, scoped so it does not inflate the
  render-blocking weight of the En/Fr landing variants.

## Media core (M12–M16) — the product itself

Media (a ≤20s audio or video **moment** of the speaker) is the killer feature;
it is de-risked first (M12) and every screen builds around it. Decisions
settled 2026-07-17 (details in the M12 ADR once the spike lands):

- **Upload-first, no in-browser recording** in v1 — moments are captured
  spontaneously with the dictaphone/camera and uploaded as files (any format,
  audio or video). ADR-0029 later added the recording of a voice in the word
  form.
- **Entity is `media`** (kind `audio | video`); limits per kind: video
  ≤20s (weight + transcode cost), audio ≤3min (cheap in every dimension);
  original ≤~250MB. Client pre-checks duration via `loadedmetadata`
  (best-effort), the server is authoritative.
- **Pipeline:** presigned PUT of the original as-is to R2 `originals/`
  (direct, bypassing the server) → entry visible as `processing` → async
  ffmpeg normalization → `ready`. Originals kept forever as source of truth.
- **Derivatives:** video → 720p H.264/AAC + poster frame (720p for now —
  revisit when there's revenue); audio → one canonical format (opus vs m4a
  decided in the spike); both → duration; audio → waveform peaks.
- **Two buckets per stage** (architecture review 2026-07-17):
  `vocabu-originals-<stage>` — fully private ingest (presigned PUT only,
  lifecycle sweeps stale multiparts and orphaned uploads) and the media
  bucket — derivatives + posters + avatars, GET-only CORS, future candidate
  for an R2 custom domain / CDN. Per-bucket scoped R2 tokens. Renames while
  it's cheap: `vocabu-audio-local` → `vocabu-media-local`,
  `vocabu-medea-*` → `vocabu-media-*`.
- **Size enforcement:** presigned PUT signs `Content-Length` alongside
  `Content-Type`; confirm re-checks `head.ContentLength`; presign endpoint
  rate-limited.
- **Open questions the spike answers:** where transcoding lives — ffmpeg in
  a Vercel function (a 20s 4K60 HEVC clip must fit the 300s limit; explicit
  `maxDuration`, plan allows it, ffmpeg binary fits the bundle) vs
  Cloudflare Stream as fallback — and the async trigger. Both settled:
  ffmpeg-in-function fits with 15× headroom, and QStash is final (decided
  2026-07-21, VKB-80) with per-stage named queues (`vocabu-stage` /
  `vocabu`).

- **Entitlements as a plan table** (decided 2026-07-18 as capability→roles;
  inverted 2026-07-25, VKB-91 / ADR-0012): a table keyed by plan
  (`free | essentials | premium`, written by billing) states what that tier
  includes — capabilities as booleans, limits as numbers — and hand-granted
  `grants[]` (`vip`, `admin`) override it. `requireUser` resolves the row it
  already loads into an `entitlements` object and hands that out instead of
  the row, so no consumer can reach a raw tier; `GET /api/me` republishes it
  for the client. The detached media worker, which has no request, resolves
  the owner's rights at processing time and that outcome stands. `admin` is a
  grant whose override is typed as the full shape, so a new entitlement is a
  compile error until its answer for admin is stated. Recorded exits:
  CASL when authorization becomes per-resource (sharing/following), a
  `capability_roles` table if access must change without a deploy, Stripe as
  the eventual source of `plan`.

Linear: VKB-63 (spike) → VKB-64 (schema/API + entitlements) → VKB-65
(shell) → VKB-66 (feed) → VKB-67 (compose, incl. Plus upsell).

## Product arc (M17–M22)

M17 closed the entry lifecycle: a word can now be read, edited, corrected and
deleted, and the profile can be renamed. What follows widens the dictionary
around that entry — the people it quotes (M18), the collections it sits in
(M19), the profile that holds its settings (M20) and the memory loop that brings it
back (M21). Production went live on 2026-12-22 with M17, for the owner and
close people, ahead of this order (ADR-0022); M22 now means ready for open
sign-up. Milestone tickets are created
just-in-time as the previous milestone nears completion; the audited ticket
tables live in the Linear project document «Roadmap M17–M22».

## Order of work after M20

Decided on 2027-01-01, after a review of the concept. It replaces the order of
M19, M21 and M22 above; the milestone rows stay as the record of the first plan.

The reason for the order: a family archive with one writer measures the
discipline of one person, not the value for the family. People outside are
invited only after two people can write to one place.

| Stage | What                                  | Status         | Done when                                                                                        |
| ----- | ------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| A1    | Remove the empty tabs                 | ✅ done        | the navigation has the feed, a new word and the profile (2026-12-27)                             |
| A2    | Record a voice in the app             | ✅ done        | the word form records sound (ADR-0029)                                                           |
| A3    | The minimum for the data of others    | 🚧 in progress | sign-in by invitation ✅ (ADR-0031); account deletion, privacy page, backup, "could not process" |
| B1    | A shared dictionary, the smallest one | ⏳ planned     | two people write to one dictionary and see whose word each one is                                |
| A5    | Invite families                       | ⏳ planned     | the owner's family first, then other families; the measure is set before the invitations         |
| C     | The memory loop (M21, wider)          | ⏳ planned     | on this day, a monthly letter, search                                                            |
| D     | Open sign-up (M22)                    | ⏳ planned     | terms, export, payments, the landing says what the app does, PRs are back (ADR-0022)             |

What each stage holds:

- **A3** costs no money. The rest of it: a person can delete the account; one
  page says what is kept, where, who can see it and how to delete it; a
  scheduled `pg_dump` goes to a private bucket; a file that cannot be processed
  gets a final state; a check tells the owner when production is down.
- **B1** is a dictionary with an owner and members. A member with the right to
  write links one of their people, and their words about that person enter the
  dictionary. One feed shows the words of all members and says whose each word
  is. An invitation to a dictionary must also let the person sign in, so the rule
  of ADR-0031 gets a third condition.
- **A5** invites a family, not a person. The first test is the owner's own
  family: does a second person start to add words.
- The order of **C** and the rest of **B** depends on what A5 shows.

Not built until somebody asks: a private mark on a word, a word left out of one
dictionary, public dictionaries and follows, hearts and comments from other
members, a native iOS shell, edits and deletions without a network.

Collections (M19) are not built: a dictionary is the one way to group words.

## Out of scope for v0

Follows, friends-only visibility. The words on the device left this list with
ADR-0023 and ADR-0024, and in-browser recording of a voice with ADR-0029.

## Closed before M10 (hardening pass)

- ✅ GitHub Actions CI (lint + fmt:check + typecheck + ds:check + proto:check).
- ✅ Sentry source-map upload, gated on `SENTRY_AUTH_TOKEN` (deploy build only).
- ✅ Migration runner on deploy (`vercel-build` → guarded `drizzle-kit migrate`).
- ✅ Cleanup of expired `magic-link-tokens` — lazy delete-on-write in
  `magic-link.post` (replaced the original nightly Vercel cron, VKB-53;
  an admitted crutch until tokens live in a store with native TTL).
- ✅ IP-based rate limit on `/api/auth/callback` (dedicated bucket, fail-open).
- ✅ Friendly `/offline` restored via `injectManifest`: custom service worker
  routes navigations through Workbox and `setCatchHandler` returns an inline,
  self-contained offline page on a failed navigation (never while online).
- ✅ E2E Playwright smoke tests (landing / login / offline).

## Still deferred (need external action)

All three closed on 2026-07-07:

- ✅ Vercel env vars populated: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`,
  `SENTRY_PROJECT` in Production + Preview (VKB-22). `CRON_SECRET` was set
  too, then retired with the cron itself (VKB-53).
- ✅ Resend domain verified on `words.myka.me` (VKB-23) — migrated to
  `vocabu.myka.me` in VKB-54.
- ✅ R2 admin-scoped API token created; `r2:cors:*` applied CORS to both
  buckets (VKB-24).
