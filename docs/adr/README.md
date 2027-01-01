# Architecture Decision Records

One-page records of decisions that are **hard to reverse, surprising, or the
result of a real trade-off**. Not every choice needs one — routine picks live
in code comments and PR descriptions. The test: would a cold agent session
(worktree, CI `@claude`) plausibly re-litigate this? If yes, record it.

Rules:

- Before proposing to change or reverse an architectural decision, read the
  ADRs. Disagreeing is fine — but the argument must engage the recorded
  reasoning, not rediscover the question.
- A new hard-to-reverse decision lands as an ADR **in the same PR** that
  implements it.
- Superseding: never edit a decision retroactively. Add a new ADR, mark the
  old one `Superseded by ADR-NNNN`.
- Keep it one page. Context → Decision → Consequences → Alternatives rejected.

Format: `NNNN-short-slug.md`, template in [0000-template.md](0000-template.md).

## Index

- [ADR-0001](0001-ds-manifest-triad.md) — design system authored in the
  browser; the exported manifest is the contract, CI checks are the coupling
- [ADR-0002](0002-lazy-token-cleanup.md) — expired magic-link tokens swept
  lazily on write, not by cron
- [ADR-0003](0003-offline-sw-injectmanifest.md) — PWA offline via
  `injectManifest` custom service worker, not `generateSW`
- [ADR-0004](0004-i18n-no-prefix-cookie-locale.md) — i18n `no_prefix`
  strategy: locale is cookie/header state, not part of the URL
- [ADR-0005](0005-lazy-session-cleanup.md) — expired sessions swept lazily
  on sign-in, mirroring the token sweep
- [ADR-0006](0006-per-locale-static-landing.md) — per-locale prerendered
  landings (/, /fr, /uk) with baked copy and an Accept-Language entry
  redirect
- [ADR-0007](0007-transactional-email-rendering.md) — transactional emails are
  hand-rolled inline-styled HTML, localized server-side (magic-link first)
- [ADR-0008](0008-pwa-poll-claim-signin.md) — installed PWAs sign in via a
  poll/claim handoff gated by a click-revealed confirmation code (closes a
  session-fixation hole), not the Safari link cookie
- [ADR-0009](0009-media-pipeline-upload-first.md) — upload-first media
  pipeline: originals stored as-is in a private bucket, async ffmpeg to
  720p derivatives (renumbered from a 0007 collision)
- [ADR-0010](0010-server-layering-domain-operations.md) — server layering:
  transport never touches the db; every db access is a domain operation,
  enforced by `layering:check`
- [ADR-0011](0011-entitlements-capability-roles-in-code.md) — entitlements:
  capability→roles map in code behind a single `can()` door; enforcement at
  the upload-slot mint (**superseded by ADR-0012**)
- [ADR-0012](0012-entitlements-plan-table.md) — entitlements are a plan table
  resolved once into rights: enum-backed plan/grants, `requireUser` hands back
  entitlements instead of the row, `admin` a full-shape grant override so its
  rights cannot drift unnoticed
- [ADR-0013](0013-capability-graph-derived-not-declared.md) — the UI ↔ API ↔
  domain ↔ entity map is derived from the source tree and committed, with
  `graph:check` failing CI when it drifts; never hand-maintained
- [ADR-0014](0014-authed-e2e-via-real-magic-link.md) — authed e2e mints its
  session through the real magic-link flow, read from a mirrored server log,
  in a second Playwright config; never a forged cookie or a test-only endpoint
- [ADR-0015](0015-pwa-update-prompt.md) — PWA updates are offered, not
  applied: the worker waits for a `SKIP_WAITING` message and a dismissible
  prompt does the asking, instead of `autoUpdate` reloading mid-session
- [ADR-0016](0016-edit-cancel-leaves-the-word-untouched.md) — an abandoned
  edit leaves the word untouched: the save uploads first and commits the row
  last, cancel closes only for that commit, and the discard copy switches
  once a clip is past the point of recall
- [ADR-0017](0017-migration-gate.md) — the deploy-time migration gate reads
  the shape of the environment rather than a branch name or a flag: a
  production build with no database, or a half-set URL pair, fails instead of
  shipping un-migrated code on a green build
- [ADR-0018](0018-ratelimit-gate.md) — a rate limiter that was never built is
  a build failure, not a fail-open: a configured stage without Upstash refuses
  to build, and at runtime the construction error is classified apart from an
  outage so VKB-78's alert keeps its meaning
- [ADR-0019](0019-fonts-from-node-modules.md) — fonts resolve from the
  installed fontsource packages through a provider we own, with every built-in
  provider disabled by name; `build:offline` proves the build needs no network
  instead of inferring it from a build that happened to have one
- [ADR-0020](0020-spec-driven-changes.md) — change-level planning lives in
  committed OpenSpec artifacts, and `openspec/specs/` answers the one question
  no existing artifact does — what the system must do; specs accrete as changes
  touch capabilities rather than being backfilled in a documentation sprint
- [ADR-0021](0021-self-built-minio-images.md) — the MinIO and mc images the
  local stack and CI run are built by us from the pinned upstream source and
  hosted on GHCR, because upstream stopped publishing community builds
- [ADR-0022](0022-release-by-push-to-main.md) — a push to `main` is the release
  and there is no staging tier: Vercel rebuilds a promoted preview, and a staged
  build would migrate the live database anyway
- [ADR-0023](0023-offline-first-app-shell.md) — the product is offline-first:
  the installed app opens from a cached empty shell with cached translations; the
  answers to the product decisions D1–D6 are here. Amends ADR-0003 and ADR-0008
- [ADR-0024](0024-words-on-the-device.md) — the device keeps a full, disposable
  copy of the words for as long as the session lives; the worker stores no answers
  of the API any more
- [ADR-0025](0025-moments-on-the-device.md) — the device keeps the files of the 25
  newest moments, at most 50 MB, for as long as it keeps the words; the page plays
  them, not the worker
- [ADR-0026](0026-new-words-wait-on-the-device.md) — a new word waits in a database of
  its own until the server has it; the device chooses its id, and only a confirmed
  sign-out deletes it
- [ADR-0027](0027-new-recordings-wait-on-the-device.md) — the original file of a new
  recording waits on the device with its word, at most 500 MB in total; once the server
  has it, the file is a copy that goes with the session
- [ADR-0028](0028-a-removed-person-leaves-their-name.md) — the row of a person is the
  source of the name until a removal writes it into the words; after that only another
  speaker replaces it
- [ADR-0029](0029-voice-recorded-in-the-form.md) — the word form records a voice
  and gives a normal file; a locked screen or a call ends the recording and keeps
  its first part
- [ADR-0031](0031-sign-in-by-invitation.md) — an address signs in when it has an
  account or is invited; the list is a variable; the rule runs at the request and
  at the opened link; ends with M22
