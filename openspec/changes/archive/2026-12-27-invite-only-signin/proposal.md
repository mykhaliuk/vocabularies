# Proposal: sign-in by invitation

No ticket yet, and none is planned: the owner runs the small steps of the launch from
`tmp/launch-checklist.md`, without Linear issues.

## Why

The landing and the sign-in screen are open on production. Anybody who finds the address can
make an account and send recordings of their family. The product is not ready for that: there
is no way to delete an account, no page that says what is kept, and no backup on a schedule.
The owner wants to show the app to five to ten people that he knows, and to nobody else for
now (decision of 2026-12-27).

## What Changes

- A sign-in link goes only to an address that has an account or that is on the list of
  invited addresses.
- Each other address gets an honest answer on the landing and on the sign-in screen: Vocabu
  is by invitation for now. No email goes out.
- The list of invited addresses is a setting of the stage. One value opens sign-in for
  everybody, for the day of the open launch.
- Production does not build without the setting.
- The note under the form on the landing no longer says "free to start".

## Non-goals

- No waiting list and no stored address of a person who was refused.
- No invitation codes, no invitation emails and no screen to manage the list.
- No change for a person who has an account: the 14 words of the owner stay where they are.
- No hiding of the answer. The owner chose an honest message, so the answer shows if an
  address is known. See `design.md`.
- Account deletion, the privacy page and the backups are separate changes.

## Capabilities

### New Capabilities

- `sign-in-access`: who can get a sign-in link, and what a person sees when they cannot.

### Modified Capabilities

None. `landing-entry` covers the button in the header, and that does not change.

## Impact

- `server/api/auth/magic-link.post.ts`: the check, after the rate limit and before the token.
- `server/domain/auth.ts`: one new operation that says if an address has an account.
- `server/utils/`: the reading of the list.
- `scripts/` and the `vercel-build` script: a gate for the setting, beside the gates of
  ADR-0017 and ADR-0018.
- `composables/useMagicLink.ts`: the refusal becomes a sentence.
- `i18n/locales/{en,fr,uk}.json` and `components/landing/copy.{en,fr,uk}.ts`: texts.
- `.env.example`, `docs/runbooks/release.md`: the setting and how to invite a person.
- The owner sets the value in Vercel for Production before the release.
