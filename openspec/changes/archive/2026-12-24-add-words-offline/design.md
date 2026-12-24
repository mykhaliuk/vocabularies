# Design

## Context

See `proposal.md` for the reason. What shapes the approach, read in the code at `4f4e089`:

- `utils/word-store.ts` is disposable (ADR-0024). `writePage` deletes every kept word in
  the window of an answer that the answer does not hold, so a word that the server does not
  know cannot live there.
- `purgePrivateData` runs on sign-out, and also on a 401, on a new sign-in, and when the
  server names another account.
- `submit` in `composables/useMediaUpload.ts` creates the entry. After a failed upload its
  `resumeFrom` holds an entry that exists already, also when the person then removes the
  file.
- `createEntry` on the server inserts with a generated id. `said_at` is the UTC day of the
  insert.
- `plugins/session.client.ts` holds every private request while a sign-out waits
  ('leaving').
- Each accepted change raises the revision of the kept words. A page that was asked before is
  then 'stale' and is read again, at most 3 times.
- The service worker does not handle requests that are not GET.

## Goals / Non-Goals

**Goals:** one way for a word without a recording, with and without a network; no loss of a
kept word without a word to the person; no word in the wrong account.

**Non-Goals:** a general queue of operations. Only creation waits here, and the removal of a
word whose creation is uncertain. VKB-136 decides about changes.

## Decisions

### 1. A database of its own, `vocabu-outbox`

One object store, key `id`:

    { id, owner, word, gloss, story, sid, speaker, saidAt, keptAt, lastCreationAt,
      state: 'waiting' | 'refused' | 'discarded' }

`speaker` is what the card needs to show the name. A discarded item keeps only `id`, `owner`, `state` and
`lastCreationAt`: its text goes at once. Only a creation changes `lastCreationAt`.

The erase of the kept words cannot reach another database, so no code path deletes a word by
accident. *Rejected:* a third store in `vocabu`, because it needs a version upgrade while an
older tab is open and puts durable and disposable data in one transaction scope.

**Every change is one readwrite transaction that reads the item and checks its state.** Two tabs can work on one
item, so a value that was read before is never written back:

- before a send: only an item that exists and is 'waiting' (or 'discarded', for its deletion);
- after a success: remove it if it is still 'waiting'; if it became 'discarded', delete the word on the server;
- 'refused' replaces only 'waiting'.

There is **no fallback to memory**, unlike the kept words: "kept" must mean "on the disk" (`durability: 'strict'`). If
the disk fails or passes its limit, the write is aborted, the word goes to the server directly with the same id, and if
that fails too the form stays open. If the write commits all the same after a cancel or a changed text, the item is removed.

**The owner** is the e-mail of the kept account. It can be unknown: after a 401 with the form open, after a sign-in by
code until `/api/me` answers, and while an erase is owed. The form takes the owner and the session revision when it **opens**. At "Keep", another owner means: write nothing, send
nothing, the form stays open. An owner that was unknown at the opening is asked for once with `/api/me`, and is accepted only if the revision
did not change; without an answer the direct way is used. Both requests have a time limit. An item without an owner is never written. While the owner is unknown, or the device session is not 'in', nothing is listed and
nothing is sent. `keepAccount` signals each account that it stored, without waiting for the
round, and the list and the sender start again. A round that finds items while the session is 'in' and the owner is unknown asks `/api/me`
once, because an erase that ends late can remove the account.

### 2. Disk first, for every word without a recording

The branch is inside `submit`, where a new entry would be created: no target, no file and no
`resumeFrom`. After the write commits, the form closes and the app starts to send. The card
is the only place that reports the result. Two ways, one for "online" and one for "offline", would need a guess
about the network, and `navigator.onLine` is often wrong.

"Discard while the word is being created" remains only for words with a recording, for the direct way and for the
moment of the write. A cancel there also removes the item.

The id is made once per opening of the form and stays the same for a second tap. On the direct way,
a changed text after a failure gets a new id: a duplicate that the person sees is better than
an old text returned in silence.

### 3. The device chooses the id; the server ignores a repeat

`POST /api/entries` takes optional `id` and `saidAt`. The domain operation:

1. finds a word with this id. If it belongs to the caller, returns it as it is **now**, with its speaker and moment. This comes before
   the check of the speaker, because that can have changed since;
2. inserts with `ON CONFLICT (id) DO NOTHING`;
3. when nothing was inserted, reads again: own word, return it; somebody else's, 409; gone in between, 503.

An id together with `media` is refused with 400: that way belongs to VKB-135. `saidAt` uses the rule of PATCH (a
real day, at most tomorrow in UTC). A word with a recording does not send it yet: a phone with a fast clock could then add no recording at all.
`created_at` stays the time of the server: the feed is ordered and paged by it, and a clock of a phone can be wrong.

*Rejected:* a separate table of idempotency keys (needs a migration and cleaning), and
comparing texts (the same word can be kept twice on purpose).

### 4. The server compares the owner

The cookie can change between the check on the device and the request. The creation and the deletion that come from the
outbox name the owner in a header, as a SHA-256 of the normalised e-mail, so no address enters a log. The server answers
409 `owner_mismatch` when the session belongs to somebody else. Without the header nothing changes. For the deletion this matters as well: a 404
for a word of another account would end the item too early.

### 5. Sending

One sender per page, not per shell, because the shell mounts again on each hop. Oldest first, one word at a time, with a limit
of 10 seconds for the whole answer. Each step reads its item again. No lock between tabs: a double creation is harmless by
decision 3, and the rest by the transactions of decision 1.

| Answer to a creation | What happens |
| --- | --- |
| A well-formed `entry` | keep it in the copy, remove the item. Also with another id: an older server ignores the id and has created the word |
| A success without an `entry` | wait: a proxy answered. The body is checked before the store of the words sees it |
| No answer, 408, 429 | stop this round, wait |
| 5xx | wait, go on with the next word: one bad word must not hold the others |
| 401 | stop, and leave the private screen as a refused read does (`leaveWhenRefused`). While the form is open, leave only after it closes: its text would be lost |
| 409 `owner_mismatch` | stop this round, wait for the right person |
| 400, or a 4xx with a code of the app | 'refused', go on |
| Any other 4xx | wait, go on: a proxy or a firewall can answer it |

A 'discarded' item sends the deletion. Success ends it. A 404 ends it only when the last creation was tried more than one minute
ago, because that request can still arrive. A time in the future counts as old. Before the item ends, the sender removes the word from the copy and calls
`notifyRemoved`, as every deletion does: the feed can still hold it.

It starts when the page starts, when an account was stored, on `online`, when the app becomes visible, after
"Keep", and every 30 seconds while something waits and the app is visible. At these moments the list is also read again, because
another tab can have changed it. A refused word is tried again once per start of the page and on "try again".

**A read of the words waits for the round.** Each accepted word raises the revision, and a page that was asked before is stale;
after 3 of them the read fails. The feed starts its read before the shell mounts, so the order of the starts cannot solve this.
`readPage` and `fetchWord` wait, before they look at the session and the copy, for a round that runs in this tab, for 10 seconds at most. If a read failed during a round,
the full read starts after the round has ended.

`addWord` does not replace a kept word that is newer. A word leaves the outbox also when the copy was erased meanwhile: the
server has it.

### 6. The feed lays the waiting words on top

They are read after mount and shown above the words of the server, newest first, in one list with one key per id. They never
enter `feed-cache-entries`, whose last item is the cursor of the next page. After a success in this tab the waiting card stays until the id of the
answer is in the feed, so nothing flashes. An item that went in another way, for example in another tab, takes its card with it, and the copy
is read again. Words of the server whose id is 'discarded' are hidden. The empty state and the load error count the waiting words.

Only items of the present account are shown. `clearPrivateMemory` clears the list: a change of person does not
always load the page again.

The mark appears through a CSS delay of about 1.5 seconds, so a good network shows none. The card has no
link, because the screen of the word asks the server for an id that it does not know.

### 7. Deletion

Deletion always goes through 'discarded', then the sender. There is no short way for "never sent": a try starts
milliseconds after "Keep", so this state almost never exists. The word goes from the copy as well. When the screen of a word deletes a word that still has an outbox
item, it marks the item and makes no request of its own: the deletion is accepted, and the sender finishes it. Without an item, the
server is asked. The feed and the form use the same operation, because another tab can have sent the word meanwhile.

### 8. The end of a session

`purgePrivateData` does not touch the outbox. A sign-out runs in this order: read the owner; send, for 10 seconds at
most; count the waiting and refused items; ask if some remain; remove them; then the present sign-out from `oweErase()` on. The attempt
comes first because requests are held after `rememberLeaving()`, and the owner is gone after the purge.

If the outbox cannot be read or the owner is unknown, there is no question and the sign-out goes on. If the removal fails, the app signs out
all the same and says that the words could not be removed: a person must always be able to leave a shared phone. A 401 in the attempt ends the
sign-out there, because the session is over, and the words stay hidden. A request that is on its way when the 10 seconds end can still create its
word. 'discarded' items stay: they hold no text, and without them a deleted word would come back. The line on the sign-in screen does not count them. ADR-0026 has the reasons and the two product decisions.

### 9. Speakers without a network

The form derives them from the kept words (`sid` and `speaker`), newest word first, which is
the order of the server. When the answer of the server arrives, new people are added at the end, so
nothing moves under the thumb. A person without any word is absent.

### 10. Lengths

The three limits (200, 500, 5000) move to `shared/`, for the two routes and the `maxlength` of
the fields.

## Risks / Trade-offs

- [Safari can delete the data of a site that is not used] → the installed app is exempt from the
  7-day rule, and the app asks for persistent storage when the first word waits. A deleted app deletes its waiting words.
- [The text of an expired session stays on the device, not encrypted] → it is hidden, bound to its
  author, and accepted in ADR-0026.
- [A word that was deleted on another device between a lost answer and the repeat comes back] →
  accepted; only records of deletions (VKB-136) can prevent it.
- [A phone with a wrong clock gives a wrong day] → a day after tomorrow is refused with 400 and visible as "not sent".
- [A repeat after a lost answer to a word WITH a recording can make a second word] → as today, until VKB-135.
- [A full disk] → the direct way. Without a network the form stays open with the text.

## Migration Plan

No migration of the database. `dev` first: keep words with and without a network from the phone, then
count duplicate ids and texts for the account. Then `main`.

The server part is compatible with the old client. **After the release, correct the server forward, not back.** With the server of
`4f4e089`, a new client still ends each item after one creation, but a lost answer can make a duplicate and the owner is
not compared. If a rollback is needed all the same, words that wait stay on the device and nothing deletes them.
