# Design

## Context

See `proposal.md` for the reason. Facts of the code that shape the approach:

- An account is made in `createSessionForEmail`, when the link is opened. The one place where
  an address enters the system is `POST /api/auth/magic-link`.
- The landing form and the sign-in screen share `useMagicLink`, which turns a failed request
  into a sentence from `magicLink.errors.*`. The landing reads those texts from the i18n
  runtime; only its static copy is in `components/landing/copy.*.ts` (ADR-0006).
- Transport does not read the database (ADR-0010).
- A missing setting that fails at start is a 500 on each request on Vercel. A build that
  fails keeps the version that runs (ADR-0018).

## Goals / Non-Goals

**Goals:**

- One check, in one place, that the owner changes without a release of code.
- A wrong configuration closes sign-in for new people. It never opens it.

**Non-Goals:**

- A second check when the link is opened. A token exists only for an address that passed.

## Decisions

### The list is an environment variable, `SIGNIN_INVITED_EMAILS`

Addresses, with commas between them. `*` alone means open sign-in.

Alternative: a table of invitations. Rejected for now: it needs a migration and a way to
write to the production database, and the agent has only read access there. For ten people
an edit of one setting in Vercel is less work. The cost: a new address needs a new
deployment, because Vercel gives a changed variable only to a new build. The runbook says so.

### The check runs after the rate limit and before the token

Order in the route: read the body, apply the rate limits, check the address, then make the
token and send the email. A refused request is counted by the rate limit, so the answer
cannot be used to test many addresses quickly.

The route asks the domain if the address has an account (`hasAccountFor`, one read with the
index on `lower(email)`), and a helper in `server/utils` reads the list. The route joins the
two answers. The refusal is a 403 with the message `invite only`.

### The answer is honest, and it shows if an address is known

A refused address gets a 403, and a known address gets the usual answer. So a person can
learn if an address has an account or an invitation. The owner chose this on 2026-12-27: a
silent "check your inbox" leaves a person to wait for an email that does not come. The rate
limit per address and per IP limits how many addresses one person can test. When sign-in
opens for everybody, the difference goes away.

### Without the setting: open off production, closed on production

- Not set, and the stage is not production: each address passes. The local stage, the tests
  and the dev stage stay as they are.
- Not set on production: `scripts/signin-gate.js` stops the build, in the same way as
  `scripts/ratelimit-gate.js`, with `VERCEL_ENV=production` as the signal.
- If production runs without the setting in spite of the gate, the helper treats the list as
  empty. People with an account sign in, and nobody new does.

The helper reads the stage from `APP_ENV`, as the other server code does.

### The texts

- `magicLink.errors.inviteOnly` in the three languages, for both screens.
- The note under the landing form in `components/landing/copy.*.ts` loses "free to start"
  and says that Vocabu is by invitation for now. A person reads it before they type.

## Risks / Trade-offs

- [The owner releases before the setting is in Vercel] → The production build fails and the
  old version stays. The runbook and the report to the owner name the step.
- [A typing error in an address of the list] → That person gets the refusal. The owner
  corrects the setting and deploys again.
- [A person changes the address of their email provider and has an account under the old
  one] → No change from today: an account belongs to one address.

## Migration Plan

1. The owner sets `SIGNIN_INVITED_EMAILS` in Vercel for Production. His own address has an
   account, so the list can start with the invited people only.
2. Release to `main`.
3. Check on production: an unknown address gets the refusal, the owner signs in.

Rollback: set the value to `*` and deploy again, or go back one deployment.
