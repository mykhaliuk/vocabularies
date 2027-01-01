# Proposal: correct the sign-in by invitation after its review

No ticket yet, and none is planned: the owner runs the small steps of the launch from
`tmp/launch-checklist.md`, without Linear issues.

## Why

Two changes went to production on 2026-12-27 without the reviews that the project asks for
before each push to `main`: the removal of the empty tabs (`86a4052`) and the sign-in by
invitation (`e8317b1`). The reviews ran on 2027-01-01 and found no blocker, five major
findings and fifteen minor ones, almost all in the sign-in by invitation. The owner chose to
apply each recommendation.

## What Changes

- An installed app that gets a refusal forgets the sign-in that it prepared. Today it asks
  for a code from an email that was never sent, at its next launch.
- An opened link makes an account only for an address that is invited at that moment. Today
  the rule is checked only when the link is asked for, so a link from an older deployment, or
  from before a change of the list, still makes an account.
- The list of invited addresses accepts commas, semicolons, spaces and new lines between the
  addresses. Today a list without commas invites nobody and gives no sign of it.
- Only the refusal of this rule is shown as "by invitation". Another 403 gets the general
  message.
- The hint on the sign-in screen says that Vocabu is by invitation, as the note on the
  landing does.
- The phone on the landing shows the navigation that the app has.
- Tests: the read of the database that lets a person with an account sign in runs in a test,
  and the order "rate limit, then the rule" is held by a test. Tests that repeat another
  test, or that check only the text of a translation, are removed.
- Documents: the runbook says how to stop a person and what a rollback does to the rule; the
  access policy gets an ADR; two sentences of the specifications that were not true are
  corrected.

## Non-goals

- No change to the decisions of the owner: the honest answer, the list in an environment
  variable, no redirect for the removed addresses.
- No check of the list on the `dev` stage. It stays open there.
- No new protection against a person who spends the rate limit of an address that they
  know. It is recorded as an accepted risk.
- No test that reads `package.json` to hold the build gate in the build.
- The findings of the author's audit about ADR-0030 and the plan `delete-account` are not
  in this change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sign-in-access`: the rule also holds when a link is opened; a refusal leaves nothing
  prepared on the device; the format of the list; and the sentence "keeps no record" is
  replaced by what the server does.
- `app-navigation`: the navigation is on the screens that have one, not on "each screen".

## Impact

- `composables/useMagicLink.ts`, `pages/login.vue`: the refusal, its message, the hint.
- `server/api/auth/callback.get.ts`, `server/api/auth/magic-link.post.ts`,
  `server/utils/signin-invites.ts`, `server/domain/auth.ts`.
- `components/landing/PhoneMock.vue`, `components/app/BottomNav.vue`.
- `i18n/locales/{en,fr,uk}.json`.
- `playwright.authed.config.ts`, `e2e/authed/`, `e2e/signin-invite.spec.ts`,
  `tests/unit/signin-*.test.ts`.
- `docs/runbooks/release.md`, `docs/adr/0018-ratelimit-gate.md`, a new ADR,
  `docs/specs/2026-03-25-tech-stack-design.md`.
- No table, no migration, no new route.
