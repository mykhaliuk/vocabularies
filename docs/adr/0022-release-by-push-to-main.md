# ADR-0022: a release is a push to `main`, with no staging tier

- Status: Accepted
- Date: 2026-12-22
- Refs: VKB-172, VKB-169, ADR-0017, ADR-0018, `docs/runbooks/release.md`

## Context

Production went live on 2026-12-22, ahead of M18–M21, for the owner and close
people. Until then `main` held one `init` commit and nobody had written down
what a release is.

VKB-172 proposed `main` as a preview deployment that is later promoted to
production without a rebuild. Vercel does not work that way: promoting a
**preview** deployment rebuilds it with the production variables. Only a
production build that was staged, with the automatic domain assignment turned
off, is promoted as the same artifact.

A staged build also cannot prove much here. Migrations run at build time, so it
changes the live database before anyone promotes it. Magic links and QStash
callbacks use `APP_URL`, so sign-in and media started on a staged address land
on the live deployment.

## Decision

`dev` is where a change is proven, and a push to `main` is the release. Vercel
builds `main` with the production variables, applies the pending migrations and
moves the domain to the new deployment. The normal path is a fast-forward of
`main` to a commit that already ran on `dev`.

Until the first stable release the owner also pushes without pull requests, and
the authed e2e suite starts by hand before a release instead of on every push.

## Consequences

- A release is one command, and `main` always names what is live.
- Every push to `main` reaches real people at once. `dev` is the only check
  before that.
- Migrations must work with the previous version of the code, because a
  rollback restores the code and not the schema.
- The production artifact is a rebuild, not the one tested on `dev`. Pinned
  versions and vendored fonts (ADR-0019) keep that difference small.
- The missing pull requests and the manual suite are a known crutch. Exit
  condition: the first stable release. Then pull requests and the automatic
  authed suite come back.

## Alternatives rejected

- **`main` as a preview, promoted later** — the promotion is a rebuild, so it
  gives the extra step without the guarantee.
- **Staged production builds plus `vercel promote`** — the right next step once
  a bad release costs more than the extra step. The two limits above stay.
- **Deploy from a tag** — also a rebuild, and a second thing to keep in step
  with `main`. Tags stay a record.
