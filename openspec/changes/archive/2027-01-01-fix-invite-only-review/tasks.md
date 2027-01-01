# Tasks

## 1. The rule on the server

- [x] 1.1 Add the second server and `SIGNIN_INVITED_EMAILS=*` for the first one in
      `playwright.authed.config.ts`. Add `e2e/authed/signin-access.spec.ts` with the test of
      the request (account passes, upper case passes, new address gets 403 with `no-store`).
      Verify that the test passes and that it fails when `hasAccountFor` returns the
      opposite.
- [x] 1.2 Add `canSignInWith` to `server/domain/auth.ts`, use it in
      `server/api/auth/magic-link.post.ts`, and remove the comment that the new function
      split. Verify with the spec of 1.1 and `bun run layering:check`.
- [x] 1.3 Repeat the rule in `server/api/auth/callback.get.ts` and add the message for
      `/login?error=invite-only` in the three languages. Add the second test of the spec: a
      link for an address without an account, opened on the closed server. Verify that it
      fails without the check.
- [x] 1.4 Split the list by the pattern in `server/utils/signin-invites.ts` and remove the
      filter. Verify with one unit test for a list with a new line and a semicolon.
- [x] 1.5 Add the unit test in which the rate limit refuses: expect 429 and no read of the
      account. Verify that it fails when the rule moves above the limit.

## 2. What the person sees

- [x] 2.1 Move the text of the refusal to `shared/`, compare it in
      `composables/useMagicLink.ts`, and give each other 403 the general message. Verify
      with a unit test or a smoke test for a 403 with another text.
- [x] 2.2 Forget the poll key after this refusal. Verify with a test that runs the page as an
      installed app, gets the refusal, loads the page again and sees the form and no field
      for a code.
- [x] 2.3 Change `login.hint` in `en`, `fr` and `uk`. Verify with `bun run i18n:check` and
      the screenshots of 4.2.
- [x] 2.4 Remove the two tabs from `components/landing/PhoneMock.vue` and add the blank line
      in `components/app/BottomNav.vue`. Verify with the screenshots of 4.2.

## 3. Tests to remove

- [x] 3.1 Remove the tests that the reviews list (see `design.md`, "What is removed").
      Verify that `bun run test:unit` and the smoke suite pass, and that for each branch of
      `signin-invites.ts` and `signin-gate.js` one test still fails when the branch changes.

## 4. Documents and the whole change

- [x] 4.1 Write `docs/adr/0031-sign-in-by-invitation.md`, the note in ADR-0018, the three
      additions to `docs/runbooks/release.md` and the correction of the banner of the old
      specification. Verify that each step of the runbook names what to click or what to
      run.
- [x] 4.2 Look at the landing and at `/login` on a phone-size screen, in the light and the
      dark theme. Verify with screenshots.
- [x] 4.3 Run the full set of checks of `.github/workflows/ci.yml` and report each one that
      this machine cannot run.
- [x] 4.4 Run the three reviews of `review-rules` on the diff of this branch, give each
      finding to the owner, and apply what the owner decides. Verify that the reports exist
      before the push command is given.

## Workflow follow-up

- Archive the change in the same branch.
- After the release, the owner signs out and signs in once on production.
