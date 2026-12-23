ADR-0024 holds the decision and the rejected alternatives. This file holds the
rules of the store and of the sync, and what the audit of the plan changed.

## Context

- `GET /api/entries` pages through all the words by `(createdAt, id)`, newest
  first, at most 50 for each request. IndexedDB orders the same keys in the same way.
- The route decides that there is no next page after it drops duplicate rows. A
  duplicate would then look like the end of the words, and this change deletes what is
  after the end. So the route has to count the rows before it drops any.
- The feed keeps up to 200 words in `useState` and loses them with the page. The
  worker keeps answers of the API for one hour.
- Deletions leave no trace on the server. Only a full read can show them.
- The feed and the word screen use the same fields. The word screen adds only
  `playback`: signed addresses that stop working after one hour.

## The store

IndexedDB, database `vocabu`, version 1, through `idb`.

| Store     | Key    | Content                                                         |
| --------- | ------ | --------------------------------------------------------------- |
| `entries` | `id`   | One feed record for each word. Index on `[createdAt, id]`        |
| `meta`    | a name | `copy`: `{ epoch, revision, isComplete }`. `account`: `/api/me`  |

- `playback` is never stored.
- The store of VKB-134 for work that waits to be sent will be separate: the copy
  can be thrown away, and that work cannot.
- Inside a transaction the code awaits only IndexedDB requests. Any other `await`
  closes it.
- Each operation has a limit of 2 seconds. The start of the app, the guard and
  sign-out wait for the store, so it must not hang. The limit ends the wait and not the
  operation, which can still finish.
- A plain `Map` behind the same functions takes the place of the database until the page
  closes in these cases: the database does not open; an erase is still owed; a write
  failed (the `Map` then starts with what the disk holds); a new version closed the
  connection of an old tab.
- A lost connection is opened once more. A failed read never removes words from the
  screen.
- A change that reaches only the `Map` makes the disk outdated: a deleted word would come
  back at the next start. So the app then notes that an erase is owed (see below), and the
  next start copies the words again. Without a network that start has no words.

## Late answers

`epoch` is another value after each erase. `revision` rises with each change that the server
accepted, also when its answer has no body. Both are read in the transaction that
writes, so the rules hold between tabs. A counter in the module, as in
`useKeptPhoto`, counts one tab only.

| Write                                   | Condition                                  | Otherwise                        |
| --------------------------------------- | ------------------------------------------ | -------------------------------- |
| Any                                     | `epoch` is as it was at the request        | Drop it, and stop the whole read |
| A page, or one word that was read       | `revision` is as it was at the request     | Ask again; do not show it        |
| One word that is not kept               | The copy is complete                       | Show it, do not store it         |
| A new word (POST)                       | none more                                  |                                  |
| A changed word (PATCH)                  | The word is kept, and its `updatedAt` is not newer | Drop it                  |
| The account                             | none more                                  |                                  |

- Only a page, a read word and a new word can insert. So a late answer to a change
  cannot bring back a deleted word.
- The answer to a change of the text replaces the text and keeps the stored moment:
  `updatedAt` does not move when a moment is added or removed.
- A read does not raise `revision`, or the poll and the full read would reject each
  other. Two tabs can swap two states of the server for a short time. The next read
  corrects that.
- After three rejections the read waits for the next trigger.

## The erase

One transaction changes `epoch`, sets `isComplete` to false and deletes the words and
the account. `epoch` itself is never deleted.

An erase can fail, and a page that works from the `Map` cannot see the disk. So the app
notes `vocabu-erase` in `localStorage`, with a new value, before the session changes. It
removes the note when the transaction completes, also after the limit, and only if the
value is still the same: another tab can owe a newer erase. While the note exists, the
page uses only the `Map`, and each start and each new session tries again. The erase
always tries the disk, and it clears the `Map` too. `clearPrivateMemory` clears the `Map`
of the other tabs. If `localStorage` is blocked, the page remembers the note itself, as
`utils/device-session.ts` does.

- `endSessionOnDevice`, `confirmSessionOnDevice` (only for a new sign-in),
  `startSessionOnDevice` and sign-out erase, in the place where the photo goes today.
  The erase does not depend on the Cache API.
- The erase clears the stores. It does not delete the database: another open tab can
  block that for ever.
- Kept data is read only when `vocabu-session` is `in`. That record still holds no
  identity, and the launch does not read `account`.

## The account

`account` comes from each answer of `/api/me` and, on a screen that the server
rendered, from the data in the page: no request leaves the browser then. It is written
before the first read of the words. The answers to a new name and a new photo are
merged into it, or an offline launch would look for a photo that is already gone.

`/api/me` names the account by its email address. If the kept account is another one,
it is erased like at the end of a session, with the note, and the new account is written
after that. A page that cannot read the disk does not know whose words it holds, so it
notes an erase too.

## The sync

A page answers for a window: from its cursor to its last word, or to the end when
there is no next page. One transaction removes the kept words in the window and
writes the new ones. So a deletion disappears, an interrupted copy leaves only words
that the server sent, and "load more" is the same operation.

| Trigger                                                              | Reads          |
| -------------------------------------------------------------------- | -------------- |
| The app starts with a session; the store was erased during a session | All the pages  |
| `online`; the page becomes visible 5 minutes after the last full read | All the pages |
| The feed opens; the poll while a moment is processed                 | The first page |

- A read that began at the top and reached the end makes the copy complete. So does a
  first page without a next page.
- A first page with a next page makes the copy incomplete when its last word was not kept
  before: words can be missing after it. If it was not a part of a full read, it asks for
  all the pages.
- One read at a time in a tab. A first page that is asked for during a full read is
  skipped. A change that the person makes reaches the store by its own answer, so it needs
  no read.
- A page has 10 seconds, its body included. A failed page ends the read until the next
  trigger. The poll reads only the first page, also when the copy is incomplete.
- A device without a session record asks `/api/me` first. After a refusal the next read
  closes the private screen.
- The sync lives in a composable that both layouts of the app start. It runs only when
  `vocabu-session` is `in`, and after the page is mounted.

An installed worker of the previous version still answers `/api/` from its cache until
the person accepts the update. An old answer must not look new, so each read that feeds
the store carries a query parameter with a new value, and the cache never has a match.
The routes ignore it. The new worker deletes `vocabu-api` when it starts, and the end
of a session still deletes it too.

## The screens

**Feed.** The page keeps how many words it shows. It reads that many from the store
when it opens, and again after each write. "Load more" reads the next words from the
store when the copy is complete. When it is not, it asks the server first and uses the
store only if that fails, because the kept words can have a hole. While the copy is
incomplete, or older than a screen that the server rendered, the kept words are merged
into the words on the screen. The limit of 200 goes away.

| Store                      | Screen                       |
| -------------------------- | ---------------------------- |
| Has words                  | The words                    |
| Empty and complete         | The empty state              |
| Empty, a read is running   | Loading                      |
| Empty, the read failed     | The message with "try again" |

Words that the server rendered stay during hydration. If the server rendered none
because of an error, the page reads the store after it is mounted.

**Word.** The screen shows its own record and not `data`, because a failed refresh
empties `data`. The record starts from the page or the store, and each answer replaces
it. A 404 removes the word from the store and says that the word is gone. A 401 goes to
sign-in. Another failure changes nothing on the screen. A moment without its file shows
the failure that the player already has.

**Profile.** The profile tab and `useEntitlements` start from `account`. The kept photo
then has its `avatarId` after a launch without a network.

**Changes.** Each place that adds, changes or deletes a word tells the store when the
server accepts it: the date, the compose sheet, the upload, the removal of a moment, the
deletion, and the word that a cancelled upload throws away. The removal of a moment has
no body, so the store sets the moment to null. After an upload to a word that exists, the
app reads that word again.

## Risks

- **The browser removes the data.** Safari can do this under pressure. The copy comes
  back with the next sync.
- **Safari loses the connection after a long time in the background.** The rules of the
  store cover it, and only a real phone can prove it.
- **Many words.** 1000 words are 20 requests for each full read. VKB-136 replaces them
  with the changes only.
- **A new shape of the record** raises the version of the database. The upgrade empties
  `entries` and copies again.
- **Accepted loss:** the one-hour cache also kept the list of speakers. The compose sheet
  without a network has no speakers until VKB-134.

## Rollback

The previous version ignores the database, and its sign-out does not erase it. A
rollback that stays needs one release that erases it.
