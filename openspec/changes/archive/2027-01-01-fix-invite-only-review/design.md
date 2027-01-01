# Design

## Context

See `proposal.md`. The findings and their sources are in the reports of the three reviews;
this page gives only the decisions that the fixes need.

- `useMagicLink.submit` stores a poll key on the device before it sends the request, so that
  an installed app can take over the session later (ADR-0008). A failed request leaves the
  key. `useSigninPoll.resume` reads it at the next launch and shows the screen for the code.
- The account is made in `createSessionForEmail`, called by the callback. The callback knows
  the address only after it consumed the token.
- The authed suite starts one server with `APP_ENV=local` and no list, so the rule never
  runs in it.

## Goals / Non-Goals

**Goals:**

- Each fix has a test that fails without it, and no test is added that repeats another.

**Non-Goals:**

- A shared helper for the three build gates. See the note for ADR-0018 below.

## Decisions

### The device forgets the prepared sign-in only for this refusal

In the `catch` of `submit`: when the refusal is the one of this rule and the sign-in used a
poll key, call `poll.clear()`. Not for each error: after a lost answer, or a 5xx, the email
can be real, and the key is what lets the installed app finish.

### The refusal is known by its message, not by its status

The server already answers with `statusMessage: 'invite only'`. The client compares that
text. Each other 403 gets `magicLink.errors.generic`. The text moves to `shared/` as one
constant, so that the server and the client cannot spell it in two ways.

### The callback repeats the rule after it consumed the token

Order in the callback: consume the token, check the date, then, before the session: if the
address has no account and is not invited, redirect to `/login?error=invite-only`. The token
is spent in both cases, as for an expired link.

The rule is one function for both routes, `canSignInWith(email)`, in `server/domain/auth.ts`:
invited, or has an account. `hasAccountFor` stays beside it and loses its export if nothing
else needs it.

Alternative: leave the callback as it is and write the rollback risk in the runbook only.
Rejected: the check is three lines, and it also covers a list that changed between the
request and the click.

### The list is split by a pattern

`/[\s,;]+/`. No address contains one of these characters. The empty pieces that the split
can leave match no address, so no filter is needed.

The build gate stays as it is: it checks that the variable is set, not its content. A gate
that reads addresses would have to print them in the build log to say which one is wrong.

### A second server for the test of the closed list

`webServer` in `playwright.authed.config.ts` becomes a list of two. The second entry starts
the same built app on its own port with `SIGNIN_INVITED_EMAILS=nobody@example.com` and the
same database. It does not build again. The first entry gets `SIGNIN_INVITED_EMAILS=*`, so
the suite no longer depends on a variable that is not set.

One spec, `e2e/authed/signin-access.spec.ts`: sign in on the open server with a new address,
which makes the account; then ask the closed server for a link for that address, for the
same address in upper case, and for another new address. Expect 200, 200, and 403 with
`Cache-Control: no-store`. A second test opens, on the closed server, a link that the open
server made for an address without an account, and expects the sign-in screen with the
message.

If the second server cannot share the log file that the fixture reads links from, it writes
its own, and the spec reads the link from the log of the open server only.

### What is removed

As the reviews list it: the test of the star in `signin-access.test.ts`; the French and
Ukrainian runs of `e2e/signin-invite.spec.ts`; two of the three cases of "not production" in
`signin-gate.test.ts`; one of `local` and `dev`, and the empty string, in
`signin-invites.test.ts`; one of the two tests of the not-found page in
`app-navigation.spec.ts`; `.filter(Boolean)`; the two tabs of the phone on the landing.

One test of the not-found page stays. It fails when somebody adds a page at `/saved` again,
and the scenario of the specification needs one test.

### Documents

- `docs/adr/0031-sign-in-by-invitation.md`: the list in a variable and not a table; the
  honest answer; the rule at the request and at the click; open outside production. Exit:
  M22, open sign-up. Accepted risks, each with its reason: a person can spend the request
  limit of an address that they know; while Upstash is down the limit lets each request
  pass, so addresses can be tested without a limit; no test holds the gate in the build
  script, because a missing list closes sign-in and does not open it.
- `docs/adr/0018-ratelimit-gate.md`: a dated note. The third gate exists and does not share
  the rule of the two others, because the list is optional outside production.
- `docs/runbooks/release.md`: "Stop a person" with its order (take the address off the list,
  deploy, delete the tokens of the address, delete the account); one sentence that accounts
  made while sign-in was open keep their access; in "Roll back", that a rollback brings
  back the list and the rule of the older deployment.
- `docs/specs/2026-03-25-tech-stack-design.md`: the banner no longer names `/discover`.

## Risks / Trade-offs

- [The second server makes the authed suite slower and needs a free port] → It starts the
  built app only, in a few seconds. The port is fixed beside 3100.
- [The callback now reads the list, so a wrong list can stop an invited person at the
  click] → The same list already decides at the request. The person sees the message and
  not an error.
- [A person who is signed in on the old version of the app sees the old texts until the
  update] → No action.

## Migration Plan

Release to `main`. No variable changes. After the release, the owner signs out and signs in
once on production: that is the check that no test on production data can give.
