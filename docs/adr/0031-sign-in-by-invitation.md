# ADR-0031: sign-in is by invitation, and the list is a variable

- Status: Accepted
- Date: 2027-01-01
- Refs: ADR-0002, ADR-0008, ADR-0018, ADR-0022, spec `sign-in-access`,
  `docs/runbooks/release.md`

## Context

Production is open to the owner and to a small number of people that the owner
asks. Until 2026-12-27 each address that asked for a link got one, and the first
opened link made an account. The product has no account deletion, no privacy page
and no scheduled backup yet, so an account of a person that nobody asked is data
that the owner cannot care for.

The rule went to production on 2026-12-27 (`e8317b1`) without an ADR. Its review
on 2027-01-01 added the check at the opened link. This page records both.

## Decision

### Who can sign in

An address can sign in when it has an account or when it is invited. One function
in the domain, `canSignInWith`, gives the answer, and two routes ask it:

- `POST /api/auth/magic-link`, after the rate limit and before a token is made;
- `GET /api/auth/callback`, after the token is consumed and before the session is
  made.

The second check is for a link that the rule of this deployment did not see: a
link from before a change of the list, or a link that an older deployment sent
and that is opened after this deployment is live again. Without it such a link
makes an account. It does not help while an older deployment serves the domain:
see "Accepted risks".

### The list is an environment variable

`SIGNIN_INVITED_EMAILS` holds the invited addresses. Commas, semicolons, spaces
and new lines can stand between them. The value `*`, alone, invites each address.
A `*` between addresses invites nobody: a pasted list with bullets must not open
sign-in.

A table was rejected. It needs a migration and a write to the production
database for each invitation, and agents have read-only access to production.
The cost of the variable: a new address needs a new deployment, because a changed
variable reaches only a new deployment.

### The answer is honest

A refused request gets status 403 with the message `invite only`, and the person
reads that Vocabu is by invitation. The other option was to show "check your
inbox" and send nothing. It was rejected: the person waits for an email that
does not come.

The client knows this refusal by its message and not by its status. Another 403
gets the general message.

### A missing list closes production and opens the other stages

Without the variable, a stage that is not production invites each address, so
the local stage and the tests need no list. Production without the variable
invites nobody, and the production build fails (`scripts/signin-gate.js`), so the
version that runs stays in place.

## Consequences

- The answer tells a person if an address is known: a known address gets "check
  your inbox" and an unknown one gets the refusal. The rate limit bounds how many
  addresses a person can test.
- An account that was made while sign-in was open keeps its access. The list does
  not stop a person who has an account. The runbook gives the steps.

## Accepted risks

- **A person can spend the request limit of an address that they know.** Each
  request counts against the address before the rule runs. This was true before
  the rule. To count after the rule lets a person test addresses without a limit,
  which is worse.
- **While Upstash is down, addresses can be tested without a limit.** The limit
  lets each request pass when its store fails (ADR-0018), because to
  stop each sign-in is the worse result.
- **No test holds the gate in the build script.** If the gate leaves
  `vercel-build`, production without the variable still invites nobody. The
  failure closes sign-in and does not open it.
- **A rollback brings back the older rule and the older list.** While an older
  deployment serves the domain, its own code decides, with the list that it was
  built with. An address that left the list since then can make an account
  again, and a deployment with `*` in its list opens sign-in to each address.
  The first version of the rule (`e8317b1`, 2026-12-27) does not check an opened
  link. The runbook says to stop such a person again after the fix is released.
- **An older deployment at its own address is not checked.** Its callback reads
  the same database. Vercel Deployment Protection can close those addresses; the
  repository does not record that setting, and it was not verified on 2027-01-01.
- **A link that is refused when it is opened tells the installed app nothing.**
  The app that asked for the link keeps the screen for the code while it stays
  open. It asks the server, and shows that screen again at a launch, until 20
  minutes after the request. The row in `signin_claims` that
  stays cannot be confirmed and is removed with the other expired rows.
- **A refused person who then reaches the request limit keeps a sign-in key on
  the device.** The device drops the key only for the refusal of this rule, so
  the installed app shows the screen for the code at its next launch, for up to
  20 minutes.

## When this ends

M22, open sign-up. The variable gets the value `*` on the day of the release, and
the texts that say "by invitation" change in that release (runbook, "Open sign-in
for everybody"). A later change removes the rule, the gate and this variable.

## Alternatives rejected

- **A gate that reads the addresses.** The gate checks only that a decision
  exists. A check of each address would repeat the rules of an email address in a
  build script, and the list accepts the usual separators instead.
