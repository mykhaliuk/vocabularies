# ADR-0008: installed PWAs sign in via poll/claim + a click-revealed code

- Status: Accepted
- Date: 2026-07-19
- Refs: VKB-70, VKB-55, ADR-0002, ADR-0005,
  `server/api/auth/callback.get.ts`, `server/api/auth/poll.post.ts`,
  `server/api/auth/confirm.post.ts`, `db/schema/signin-claims.ts`

## Context

An installed standalone PWA has its own cookie/storage jar, isolated from
Safari. Mail opens the magic link in Safari, so the session cookie that
`/api/auth/callback` sets lands in Safari's jar — never the PWA's. The
one-tap link therefore _structurally_ cannot authenticate the standalone PWA,
and a pure PWA cannot register the iOS universal links that would let the app
intercept the click. The magic link is the only way in (GLOSSARY), and it must
stay one-tap for desktop and browser, so the fix has to add a path for the PWA
without changing the existing link flow.

**The naive handoff opens a session-fixation / login-CSRF hole.** If the PWA
just mints a poll key, the server arms the claim on any click, and the PWA's
poll then mints the session, then whoever holds the poll key collects the
session of whoever clicks. An attacker can pick a poll key, get a victim to
open an attacker-initiated magic link (or open the attacker's own link and
hand the key to the victim's session), and the attacker's PWA — polling that
key — receives the **victim's** authenticated session. The click authorizes a
sign-in, but nothing binds _who clicked_ to _who receives the session_.

## Decision

Keep the link one-tap and add a **poll/claim** handoff **gated by a
confirmation code shown only on the click page**. The PWA mints a 256-bit
**poll key**, persists it in its own localStorage, and sends its hash with the
magic-link request; the server binds the hash to a pending **claim**
(`signin_claims`). The Safari click signs the clicker into Safari as today
_and_ **arms** the claim: it sets `user_id` plus a hashed **confirmation code**
with its own short window, and renders that code — in plaintext, in the page
body only — to the clicker. The PWA polls `POST /api/auth/poll`, which now only
_reports_ state (`pending` / `confirm`, never the code). Once armed, the PWA
shows a code input; the user types the code they see on the click page and
`POST /api/auth/confirm` verifies it, claims the row exactly once, and mints
the session cookie into the PWA's own jar. The poll key is generated only for
an installed standalone PWA on `/login`, so every other client's flow is
byte-identical to before — no poll key, no claim row, no code.

### Why the code closes the hole

The code is revealed **only on the click page** — the victim's Safari — and the
poller must present it. An attacker who holds the poll key never sees the
victim's click page, so cannot confirm. Security does **not** depend on user
vigilance (unlike "tap the matching number", where a rushed victim can approve
the attacker's prompt): the attacker simply lacks the secret. Brute force is
bounded to at most **3 / 10000** within the window by a **4-digit** code, a
**3-attempt** cap per claim, a **5-minute** confirm window, and a per-IP rate
limit — negligible.

## Consequences

- **The attempt cap is an atomic gate, not a stale read.** Consuming an attempt
  IS the gate: `confirm.post` first runs one conditional UPDATE —
  `SET confirm_attempts = confirm_attempts + 1 WHERE poll_key_hash = $1 AND
  claimed_at IS NULL AND confirm_code_hash IS NOT NULL AND
  confirm_expires_at > now() AND confirm_attempts < 3 RETURNING confirm_code_hash,
  confirm_attempts` — and only then constant-time compares (`safeEqualHashes`) the
  returned hash. The row lock this UPDATE takes means at most 3 requests can ever
  obtain a hash to compare, even under N-way concurrency. A prior
  read-then-compare-then-increment (three pooled statements, no lock held across
  them) let N parallel requests all read `confirm_attempts = 0` and test a code
  before any increment committed — a TOCTOU that made the 4-digit code
  brute-forceable; the single conditional UPDATE closes it.
- **The mint is single-issue.** On a match, `confirm.post` claims + mints in one
  transaction: `UPDATE signin_claims SET claimed_at = now() WHERE
  poll_key_hash = $1 AND confirm_code_hash = $2 AND claimed_at IS NULL AND
  confirm_expires_at > now() RETURNING user_id`. Postgres row-locks the row, so a
  double-confirm race issues exactly one session; signing rides inside the
  transaction so a failure rolls the claim back for retry. The mint UPDATE does
  NOT re-check the cap — the request already legitimately consumed an in-cap
  attempt and matched, so concurrent wrong guesses filling the cap must not
  retroactively deny it.
- **No enumeration signal.** Poll returns `pending` / `confirm`; confirm returns
  `ready` / `invalid` / `expired`. None reads email or user existence, so none
  leaks who is registered. A random-key prober only ever gets `pending` /
  `expired`; `invalid` (wrong code, retry) is reachable only by a holder of a
  genuinely-armed claim, and reveals nothing beyond what its own poll already
  told it.
- **Two bearer secrets, both hashed at rest.** The poll key (256-bit, in the
  PWA's storage) and the code (shown once on the click page) are stored only as
  SHA-256 hashes. The code never appears in a URL, a log, or any poll/confirm
  response — only in the click-page body. Both endpoints are POST + `no-store`;
  the issued cookie is HTTPS-only off `local`; localStorage is cleared on
  success or expiry.
- **New sessions-growth site inherits the ADR-0005 sweep.** `confirm.post` is a
  second place sessions are created, so it carries the same lazy
  `DELETE WHERE expires_at < now()` sweep, fail-open, at the moment it mints.
  `signin_claims` gets the same lazy sweep as tokens (ADR-0002), on the
  magic-link write that creates claims.
- **Arm extends `expires_at` to cover the confirm window.** A late click makes
  `confirm_expires_at` (click + 5 min) outlive the outer `expires_at`
  (send + 15 min). Because the claim sweep is global (`DELETE WHERE
  expires_at < now()`, not scoped to one key), it would delete a still-confirmable
  claim and strand the user with the correct code. The arm sets
  `expires_at = greatest(expires_at, confirm_expires_at)` (never shortening it),
  so the outer bound can never precede the confirm window and the sweep can only
  fire once the confirm window has also closed.
- **Same recorded exit as ADR-0002/0005:** when auth state moves to a store
  with native TTL (Redis), the claim table and all three lazy sweeps go
  together.
- **The PWA session reflects the PWA.** Confirm mints a fresh session with the
  PWA's own user-agent/IP rather than sharing Safari's callback session, so each
  jar's session carries its own audit trail and neither dangles on logout.
- **UX cost.** One code entry on the initiating device. The email link stays one
  tap; desktop/browser sign-in is unchanged; only the installed PWA sees the
  extra step, which is the only client that needs the cross-jar handoff.

## Follow-up: routing the installed PWA into the flow (VKB-70 QA)

The first cut scoped the whole poll/claim flow to `/login` and left the landing
hero on the plain magic-link path. On-device QA then found the gap: an installed
PWA opens at the manifest `start_url` `/`, which renders the marketing landing —
so the PWA signed in from the codeless hero (no poll key), `callback.get` saw no
`poll_key_hash`, and it redirected to `/me` while the code screen never appeared.
The root cause is an **entry-point mismatch**, not iOS and not caching.

Two client-only changes close it, with **no change to the server claim/confirm
logic and no manifest change** (`start_url` stays `/`):

- **Resolve the standalone entry, session-aware.** The landing detects an
  installed standalone launch on mount and resolves where that launch belongs:
  it probes `/api/me` and goes to `/me` when a session already exists, else to
  `/login` (the flow's home). So an installed PWA never signs in from the
  codeless hero — and, just as importantly, a **returning** user (the primary
  case) is never shown the sign-in form on a cold launch while holding a valid
  cookie. Without the session check that user would have no way back into the
  app but a full redundant magic-link round-trip, burning a rate-limit slot per
  launch, because standalone has no address bar to navigate out of `/login`
  with. `/login` carries the same guard for every other route in (bookmark,
  back button, shared link): an authenticated visitor goes to `/me`. The two
  guards cannot loop — `/me` bounces only _unauthenticated_ visitors back to
  `/login`, so the conditions are complementary. The probe is advisory only
  (the server remains the sole authority) and resolves "no session" on 401,
  offline, timeout or error, so a dead probe degrades to the sign-in screen
  rather than stranding the launch. **The probe answers three ways, not two**:
  `session`, `none` (a 401 — the server saying no) and `unknown` (timeout,
  offline, DNS, 5xx — no answer at all). Collapsing the last two cost a
  signed-in user their session: the landing reported "signed out", the `/login`
  guard suppressed its own probe on that supposed certainty, and a valid cookie
  ended up staring at the sign-in form with no address bar to escape. Only a
  definite `none` may suppress the second probe; an `unknown` still falls back
  to `/login` but leaves the hint unset, so the guard re-probes on a possibly
  warmer radio. One extra bounded probe is far cheaper than re-authenticating
  someone who was never signed out. It is issued **only** in the standalone
  branch, so the public landing makes no extra request and stays byte-identical
  for web visitors. Client-only + `onMounted` keeps the prerendered landing
  untouched during SSR/prerender, and `/login` resolves locale via
  cookie/Accept-Language (no_prefix), so `/`, `/fr`, `/uk` all hand off cleanly.
  The probe is bounded by ofetch's own `timeout` (plus `retry: false`, since
  ofetch retries a GET once and does not treat a `TimeoutError` as an abort) —
  not `AbortSignal.timeout`, which iOS ≤ 15 lacks and which ofetch would let
  override the bound entirely. Two screens must never pay that bound twice, so
  the landing hands its "no session" result to the `/login` guard as a
  single-use, negative-only hint, and concurrent probes share one in-flight
  promise (cleared on settle — never a cached value, which could go stale
  across a real session change).
- **Resolving the entry must gate the landing, not race it.** The hero form is
  bound to the plain magic-link flow with no poll key, and it is painted and
  interactive from first hydration — it is not a reveal-on-scroll element. An
  `await` before the redirect therefore left a window (a slow probe ≈ seconds)
  in which a tap on that hero sends a link with **no** poll key: no claim bound,
  a rate-limit slot burned, and a link that can never sign the PWA in — exactly
  the defect this ADR exists to remove. The standalone branch therefore sets its
  gating flag **synchronously, before any await**, and the landing renders an
  inert surface until the entry resolves. The guarantee is structural, not
  timing-dependent: on a standalone launch the codeless hero is never
  interactive, however slow the probe. `resolvingEntry` stays false for web
  visitors, so their render is unchanged. The resolver's failure path always
  releases that gate (log + `resolvingEntry = false`): `navigateTo` rejects if
  the target route's chunk will not load — a stale service-worker precache after
  a deploy is the realistic case — and a gate that is only ever set would then
  trap the PWA on a blank inert screen it cannot navigate out of, force-quit
  included. A recoverable surface beats a permanent dead end.
- **The client's key deadline mirrors the server's, which is not the link TTL.**
  The confirm window opens at the CLICK (`click + CONFIRM_TTL_MS`) and the arm
  extends the claim with `greatest(expires_at, confirm_expires_at)`, so the last
  instant the server will still confirm is `send + MAGIC_LINK_TTL_MS +
  CONFIRM_TTL_MS`. Anchoring the client to the link TTL alone silently destroyed
  the key for any link clicked in its final five minutes: the code screen stayed
  up (clearing the key does not reset `sent`), the user typed the code Safari
  had just shown them, and `submitCode` rejected it locally without issuing a
  request — the impossible-instruction failure mode again, and worse after a
  cold start, where `resume()` dropped the stored poll and offered an empty
  email form instead. `prepareKey` therefore sets the deadline to the extended
  bound. The cost is that an abandoned sign-in polls for five minutes longer;
  the poll is rate-limited, self-terminates once the claim is armed, and this is
  the only way the two clocks can agree.
- **Show the code field immediately for standalone.** On `/login`, an installed
  PWA renders the confirmation-code input together with the "open the link"
  message the moment the link is sent, instead of waiting for the poll to
  observe the click. The old late reveal (gated on the observed-armed flag) was
  jank: after clicking the link in Safari and returning, the user stared at
  "check your inbox" for seconds before the field appeared. The poll still runs;
  only the field's _visibility_ is decoupled from it. A code typed **before** the
  link is clicked hits an unarmed claim — the guarded UPDATE matches no row and
  returns `expired` with **no attempt consumed** — so the client shows a gentle
  "open the link in your email first" hint and keeps the field and poll alive,
  reserving the request-a-new-link message for a genuine post-arm expiry/lock.
  A correct code always mints regardless of the observed-armed flag, because
  `confirm.post` checks the DB directly.
- **The client does not infer arming state — it stopped trying.** The server
  answers `expired` both for "not armed yet" and for "armed, then dead" (window
  closed / attempt cap / claimed) and deliberately refuses to distinguish them
  (that non-disclosure is the no-enumeration property above). Two rounds were
  spent trying to recover the distinction client-side, and each discriminator
  produced a real bug: keying on "the poll observed the arm" mislabels the
  normal iOS path, where the PWA is suspended in the background during the Mail
  → Safari detour and the poll never sees the arm — telling the user to open a
  link whose token was already consumed, an impossible instruction repeated on
  every retry; adding an elapsed-time signal then destroyed the poll key while
  the magic link was still valid (minutes 5–15 of its 15-minute life), so the
  user's later click could no longer complete; and the elapsed anchor was itself
  rewound by every send attempt, including failed ones. The inference is
  **deleted**. On any non-`ready` response the client now changes nothing about
  the pending sign-in — it never clears the key, never stops the poll, never
  tears the screen down — and shows one message that is true in both states
  ("that code didn't work; make sure you've opened the link in your email and
  entered the code it shows"), with the resend action always on screen. The key
  expires on its own deadline instead, so a link opened after a failed confirm
  still completes the sign-in. **Invariant: the user is never stranded, never
  told to do something impossible, and always has a path forward.**

`isStandalone()` — the single detector both the poll client (`useSigninPoll`)
and the landing redirect use — lives in `composables/usePwa.ts`, so the two can
never disagree about what "standalone" means.

## Duplicated-logic parity (PR-CHECKLIST)

The claim lifecycle spans four handlers; this is the reference:

| Step    | Handler           | Effect                                                              |
| ------- | ----------------- | ------------------------------------------------------------------- |
| bind    | `magic-link.post` | upsert `signin_claims` by `poll_key_hash`, unarmed                  |
| arm     | `callback.get`    | set `user_id` + hashed code + 5-min window; render code (fail-open) |
| report  | `poll.post`       | `confirm` if armed+valid, else `pending` — never the code           |
| confirm | `confirm.post`    | verify code, claim once, mint session; cap wrong attempts           |

Accepted deviations: a resend reuses the same poll key, so several tokens can
share one `poll_key_hash` (`magic_link_tokens.poll_key_hash` is non-unique);
the claim is upserted and the callback **re-arms** (overwrites the code, resets
the window) on `WHERE claimed_at IS NULL`, so clicking the latest of several
resent links shows a fresh, usable code. Arming is fail-open — if it throws,
the clicker is still signed into Safari and only the PWA handoff is lost.

**Verification — what runs where.** The flow needs a live Postgres and the
console email driver, which the CI e2e suite deliberately does not provision
(`e2e/*.spec.ts` cover only DB-free routes — landing, login form, offline, 404
— so CI needs no infra). The poll/claim/confirm tests are **local-only** and
are **not** part of the `bun run test:e2e` CI gate:

- **CI (`bun run test:e2e`, no infra):** the login/inbox screen renders and the
  send-button gating — the only poll/claim-adjacent surface that runs without a
  DB.
- **Local-only (`bun run test:poll-claim`, needs `infra:up` + local Postgres):**
  `e2e/local/` drives the full flow against a spawned dev server — the HTTP
  invariants (happy path: send → click reveals code → poll `confirm` → confirm
  → session in the PWA jar; **the regression that proves the fix:** an attacker
  holding the poll key but not the code gets `confirm` from poll, `invalid` then
  a lock from confirm, mints **no** session even with the correct code
  post-lock; **12 parallel wrong guesses cap `confirm_attempts` at 3, not 12,
  and mint nothing** — the atomic-gate regression, which fails on a
  read-then-increment; **a late click's confirm window survives the global
  sweep** and still confirms; confirm-window expiry → rejected;
  unknown/malformed → expired/400; desktop path unchanged), the Playwright
  cross-jar UX (code page → code input → `/me`, wrong-code retry, cold-start
  resume into the confirm step), and the entry-routing + code-field UX
  (`poll-entry.client.mjs`: a signed-OUT forced-standalone context redirects `/`
  and `/fr` to `/login`, while a signed-IN one resolves `/` to `/me` and is
  never shown the email form, and an authenticated visitor on `/login` is sent
  to `/me`; `/login` shows the code field immediately on send; and the
  never-strand invariant from both ends — a confirm submitted before the link is
  opened, and a claim deliberately locked by burning the 3-attempt cap, each
  keep the code screen, show the one honest message, keep "ask for a new link"
  reachable, and **keep the poll key** — after which the real code still signs
  the PWA in. That pair is the regression guard: re-introducing a `clear()` on a
  failed confirm strands the user on the sign-in screen and fails the suite. It
  also pins the two clocks and the tri-state probe: the stored key must outlive
  the link TTL by a confirm window and a code entered past the old anchor still
  signs in, and a signed-in launch whose first probe TIMES OUT must still reach
  the app rather than being treated as signed out. A non-standalone `/login` and
  the landing still show the plain message with no code field and no redirect).
- **Needs a real iPhone (not automatable):** the actual iOS standalone-jar
  isolation and the on-device `navigator.standalone` launch that triggers the
  landing → `/login` redirect — confirmed only with the app added to the Home
  Screen.

The local suite is committed under `e2e/local/` and excluded from the Playwright
CI collection (`testIgnore`), so it never runs where there is no database.

## Alternatives rejected

- **Auto-arm + poll mint (no code)** — the naive handoff above; a
  session-fixation / login-CSRF hole (attacker-chosen key armed by a victim's
  click). Rejected outright.
- **"Tap the matching number" on the click page** — security would depend on the
  victim not approving an attacker-initiated prompt; code-on-click removes the
  human from the trust decision (the attacker lacks the secret regardless).
- **Universal links / app-intercepted click** — a pure PWA (no native app)
  cannot register them on iOS; the whole reason the link lands in Safari.
- **BroadcastChannel / storage events between Safari and the PWA** — the two
  jars are isolated by design; no shared channel exists.
- **Confirmation state on `magic_link_tokens`** — the callback deletes the token
  row (deletion _is_ consumption, ADR-0002), so the claim could not survive the
  click; a sibling table that outlives token consumption is required.
- **`GET` poll/confirm with the key in the query** — puts the bearer secret in
  the URL (logs, history) and lets the SW's `/api/*` NetworkFirst cache it; POST
  keeps it in the body and bypasses SW GET caching.
- **Attach the PWA to the callback's session** (claim stores `session_id`) —
  simpler, but the PWA session would carry Safari's user-agent/IP and dangle if
  that session were deleted; minting a fresh session per jar is cleaner.
- **Code input on the landing hero too** — the landing ships no i18n runtime
  (ADR-0006) and its own baked copy; scoping the whole poll/claim flow to
  `/login` (the landing hero sends a plain link) avoids a second copy system and
  never strands a PWA on a screen with no code input.
