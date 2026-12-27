# Tasks

## 1. The rule on the server

- [x] 1.1 Add the helper that reads `SIGNIN_INVITED_EMAILS` and answers if an address is
      invited (list, `*`, not set off production, not set on production). Verify with unit
      tests for each case of the spec, also the case and the spaces of an address.
- [x] 1.2 Add `hasAccountFor` to `server/domain/auth.ts`. Verify with `bun run
      layering:check` and with the test of 1.3.
- [x] 1.3 Refuse an address that is not known and not invited in
      `server/api/auth/magic-link.post.ts`, after the rate limit and before the token.
      Verify with a test that shows: 403, no email, no token row; and that an address with
      an account passes with an empty list.
- [x] 1.4 Add `SIGNIN_INVITED_EMAILS` to `.env.example` with one line of explanation, and
      regenerate `docs/capability-graph.md`. Verify with `bun run graph:check`.

## 2. The gate for production

- [x] 2.1 Add `scripts/signin-gate.js` and call it from the `vercel-build` script beside the
      other gates. Verify with unit tests: production without the setting fails with the
      name of the setting; production with it passes; a stage that is not production
      passes without it.

## 3. What the person sees

- [x] 3.1 Map the 403 in `composables/useMagicLink.ts` to `magicLink.errors.inviteOnly`, and
      add the text in `en`, `fr` and `uk`. Verify with `bun run i18n:check` and a smoke spec
      that answers the request with 403 and reads the message on `/login` in each language.
- [x] 3.2 Change the note under the landing form in `components/landing/copy.{en,fr,uk}.ts`.
      Verify with a smoke spec that answers the request with 403 on the landing and reads
      the message, and that the "check your inbox" state does not appear.
- [x] 3.3 Look at the landing and at `/login` with the message, on a phone-size screen, in
      the light and the dark theme. Verify with screenshots.

## 4. Documents and the whole change

- [x] 4.1 Add "invite a person" and "open sign-in for everybody" to
      `docs/runbooks/release.md`. Verify that each step names the setting and the need for a
      new deployment.
- [x] 4.2 Run the full set of checks of `.github/workflows/ci.yml` and report each one that
      this machine cannot run.

## Workflow follow-up

- Archive the change in the same branch.
- The owner sets `SIGNIN_INVITED_EMAILS` in Vercel for Production before the push to `main`.
- After the release: check on production that an unknown address is refused.
