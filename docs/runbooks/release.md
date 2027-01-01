# Runbook: release and operate production

Why a release looks like this: ADR-0022. Production is
<https://vocabu.myka.me>. The owner runs every step that changes it.

## Release

1. Put the commit on `dev` and wait for a green CI run and a deployment.

   ```sh
   git push origin main:dev
   ```

2. Run the full suite, the authed tests included.

   ```sh
   gh workflow run ci.yml --ref dev
   ```

3. Try the changed path on <https://dev.vocabu.myka.me>. For a dependency
   update that means sign-in, one audio and one video.
4. If the release has a migration, take a database snapshot first (below).
5. Release. The build checks the environment, applies the migrations, then
   builds.

   ```sh
   git push origin main
   ```

6. Check `/api/health`: `db`, `storage` and `redis` are `ok`, `env` is
   `production`. Then look at Sentry. Vercel keeps the function logs for about
   one hour.

A failed build changes nothing for people: the previous deployment stays live.

The install command in `vercel.json` removes `node_modules` first, on purpose.
Vercel restores that folder from the previous deployment, and `bun install` on
top of it left wrong nested versions after a dependency update: on 2026-12-22
both builds with the cache failed, and the same code passed without it. If a
build still fails while CI is green, open the failed deployment, choose
Redeploy, clear "Use existing Build Cache" and keep its environment: Preview
for `dev`, Production for `main`.

## Roll back

Vercel → Deployments → the previous production deployment → Instant Rollback.
The Hobby plan can only go back one deployment. After a redeploy for a changed
variable, the previous deployment has the same code: look at its commit first.

- A rollback does not undo a migration. The older deployment runs with the
  variables that it was built with, and the values in the Vercel settings stay
  as they are.
- A rollback brings back the sign-in rule of the older deployment and the list
  of invited addresses that it was built with. An address that left the list
  since then can make an account again: after the fix is released, do "Stop a
  person" again for it. If the older deployment has `*` in its list, each address
  can make an account while it is live, and such an account keeps its access
  after the fix: look for new rows in `users` and do "Stop a person" for each.
- It also stops new builds from taking the domain, so a new list of invited
  addresses is not live until a fixed deployment is promoted. After the fix is
  released, promote that deployment to turn this on again.

## Change a variable or a key

1. Create the new key at its provider. Never reuse a `dev` key in production.
2. Vercel → Settings → Environment Variables → Production.
3. Redeploy. A running deployment keeps the old values.
4. Check `/api/health`, then revoke the old key.

`APP_ENV`, `APP_URL` and `SENTRY_DSN` are also compiled into the client. A new
`JWT_SECRET` signs everybody out.

`/api/health` does not cover mail or the media queue. After a change to
`RESEND_API_KEY` request a sign-in link; after a change to `QSTASH_*` upload an
audio file. The first job on a new QStash queue can wait two minutes.

## Invite a person

Sign-in is by invitation (spec `sign-in-access`). A person without an account gets a
link only when their address is in `SIGNIN_INVITED_EMAILS`.

1. Vercel → the project → Settings → Environment Variables → `SIGNIN_INVITED_EMAILS`,
   environment Production. Add the address to the value, with a comma before it. A
   semicolon, a space or a new line between addresses also works. The case of the
   letters does not matter. Write the address only: a name, `<>` or quotes around
   it make an entry that invites nobody.
2. Deploy again: Deployments → the last production deployment → Redeploy. A changed
   variable reaches only a new deployment.
3. Tell the person to ask for a link on the landing.

A person who has an account signs in without the list, so an address can leave the list
after the first sign-in.

The production build fails when the variable is not set. The version that runs stays in
place.

## Stop a person

The list does not stop a person who has an account. Do the steps in this order: if
the account goes first, the person can open a link and make it again.

1. Vercel → the project → Settings → Environment Variables → `SIGNIN_INVITED_EMAILS`,
   environment Production. Remove the address from the value. If it is the only
   address, put your own address in its place: the build fails on an empty value.
   If the value is `*`, put a list in its place first: with `*` each address can
   make an account again.
2. Deployments → the last production deployment → Redeploy. Wait until it is live.
   During a rollback it does not go live: see "Roll back".
3. Neon → SQL Editor → branch `production`. Delete the account:

   ```sql
   delete from users where lower(email) = lower('<address>') returning id;
   ```

   It reports one row, or no row when the person has no account. The words, the people and the sessions of the
   account go with it. Keep the `id` that it reports.

The files of the account stay in R2 after this. In Cloudflare → R2:

- bucket `vocabu-media-prod`: delete the folders `media/<id>/` and
  `avatars/<id>/`;
- bucket `vocabu-originals-prod`: the folder `<id>/` is locked. To erase it, use
  the steps of "Protect the originals in R2".

## Open sign-in for everybody

Set `SIGNIN_INVITED_EMAILS` to `*` for Production and deploy again. To close sign-in
again, put the list back and deploy again.

The app still says that Vocabu is by invitation. In the release that opens sign-in,
change `login.hint` and `magicLink.errors.inviteOnly` in `i18n/locales/`, and
`hero.note` in `components/landing/copy.*.ts`.

## Give a person video

The person must sign in once, because the account does not exist before that.
Then run this in the Neon SQL editor on the `production` branch:

```sql
update users set grants = '{vip}' where lower(email) = lower('<email>');
```

It must report exactly one updated row. The person then reloads the page.

## Back up and restore the database

Neon keeps six hours of history on the Free plan, plus one manual snapshot.
Neon → Backup & restore → branch `production`.

- Take a new snapshot before a release with a migration and after people have
  added words. The Free plan holds one, so delete the old one first.
- For a mistake noticed within six hours, use the instant restore on the same
  page.
- Audio, video and avatars live in R2 and are not part of a snapshot.

## Protect the originals in R2

The bucket `vocabu-originals-prod` holds the only copy of each recording. A
lock rule prevents a delete and an overwrite (ADR-0009). There is no second
copy.

To add the rule: Cloudflare → R2 → the bucket → Settings → Bucket lock rules →
Add rule. Leave the prefix empty, choose the indefinite retention, and save.

- Do not lock `vocabu-media-prod`. The app overwrites files there.
- With the rule on, a repeated upload to the same key gets 409
  `ObjectLockedByBucketPolicy`. The app expects this.
- To erase one original, delete the rule, delete that object, then add the rule
  again immediately. While the rule is off, nothing is protected.
