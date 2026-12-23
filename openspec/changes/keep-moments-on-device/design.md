## Context

See proposal.md for the motivation. What the code does today:

- A player gets `entryId` and asks `GET /api/entries/:id` for a signed URL on the first
  play. Without a network it gets no URL at all.
- The kept words hold the description of each moment, with `mediaId`, `kind` and `status`.
  A replacement gets a new `mediaId`, so the bytes behind one id do not change.
- The word store has an `epoch`: a new value after each erase, checked in the same
  transaction as each write (ADR-0024).
- `useKeptPhoto.ts` keeps one file in the Cache API and shows it through an object URL.

Checked for this plan on 2026-12-23, in Playwright WebKit and in Safari of the iOS 26.5
Simulator, with the server stopped: an audio and a video file read from the Cache API play
through an object URL and seek. **Not checked:** a real iPhone, and the installed app.

## Goals / Non-Goals

**Goals:** a kept file plays with no request; one owner for the files; no way for a file
to outlive its session as something that plays.

**Non-Goals:** any work in the service worker; resumable downloads.

## Decisions

### The page keeps the files, not the service worker

VKB-129 proposed a range-aware route in the worker, keyed by the path of the signed URL.
But the player has no signed URL without a network, so the worker would never see a
request. The page reads the file and gives the player an object URL. The browser answers
ranges for it by itself.

Fallback, only if a real iPhone refuses object URLs: a same-origin address
`/kept-moment/<mediaId>` that the worker answers with synthesized 206 responses. The store
below stays the same.

### Where the files are

One cache for each epoch, `vocabu-moments-<epoch>`, with one response for each
`/kept-moment/<mediaId>`. The stored response is a new one: the body, its `Content-Type`,
and its size in a header, so that a sum needs no read of the bodies.

A reader opens the cache of the present epoch only, and only while the session is `in` and
no erase is owed. So files of an earlier session cannot play even if their removal failed.
Rejected: IndexedDB, because large files would share transactions and the 2-second limit
with the words.

### Whether the epoch can be trusted

The word store can move to the memory at any moment: after one answer that takes more than
2 seconds it has an empty memory with a random epoch. So it must answer `{ epoch,
isOnDisk }` from **one** call. `isOnDisk` is false while an erase is owed. While the
session is `in` and no erase is owed, only an epoch from the disk may cause a removal.

### Which files

A pure function gets the kept words, newest first, and the kept sizes. It answers what to
keep, what to download, and what to remove. Limits: `MOMENTS_LIMIT = 25` and
`MOMENTS_LIMIT_BYTES = 50 MB`. Audio at the limit of 3 minutes is about 3 MB, so for most
people the number decides; the bytes protect against many videos, whose size has no bound.

- A file has room when it fits next to the **newer** files. Older files that then no longer
  fit are removed before the write. So a new moment never yields to an old one.
- The first moment that does not fit ends the list: "the newest" has no holes.
- A file that no kept word shows is removed only when the kept words are complete. Until
  then it counts in the total, and it is the first to go when space is needed.

### The download

1. A run starts after a read of the words ends, after a change of the kept words, and when
   the person comes back to the app, but only when the session is `in` and `isOnDisk` is true.
   The feed polls every 4 seconds while a moment is processed, and each poll counts as a
   change. So a run first makes its choice from the kept words, the names of the kept files
   and what this page learned about failed files. It ends without a request when there is
   nothing to download **and** nothing to remove.
2. One run per browser: a queued `navigator.locks.request`, and one "run again" flag per
   tab. The run reads the words after it has the lock. Without that API it runs anyway; two
   tabs then do double work and nothing worse.
3. For each missing file, in order: `GET /api/media/status?mediaId=`, then a full CORS
   `fetch` of the URL with `cache: 'no-store'`. The players fetch without CORS, so an HTTP
   entry of theirs may not be usable for it.
4. `Content-Length` decides about the limit before the body is read. The page remembers this
   size, so a file that does not fit ends the list next time without a request. A file stops
   after 30 seconds **without new bytes**; a limit for the whole file would restart a large
   video from zero for ever on a slow network. The body is complete before the `put`.
5. What a failure means:

| Failure                                                          | Action                                               |
| ---------------------------------------------------------------- | ---------------------------------------------------- |
| The status call: no answer, 401, 5xx. The bucket: 5xx            | end the run                                          |
| The status call or the bucket: another 4xx, or a moment that is not ready | not again until the app starts                |
| The bucket: no answer, a broken body, 30 seconds without bytes   | the next file; not again in a run that only a change of the words started |

A start, a return to the app and a returned network ignore the mark of the last row. So a
file that a lost network cut arrives later, and a poll does not ask for it every 4 seconds.

`/api/media/status` and not `/api/entries/:id`: the entry can already hold another moment,
whose bytes would be stored under the old id. The players keep their own route.

### The end of a session

After each `put` the download asks for the session, the note and the epoch:

| Answer                                                      | Action                        |
| ----------------------------------------------------------- | ----------------------------- |
| Session `in`, the same epoch, on the disk                   | keep                          |
| No session, an owed erase, or another epoch **on the disk** | delete the cache it wrote to  |
| The disk cannot say                                         | delete this file, end the run |

`oweErase()` runs before the session changes, so either the epoch differs or the note is
there, whatever the order of "put" and "erase".

One function sweeps. It lists the caches first, then reads the epoch, then deletes the
listed ones that are not of that epoch; without a session or with an owed erase it deletes
all that it listed. In this order it cannot delete the cache of a session that starts
meanwhile. It runs in `purgePrivateData` after the words are erased, and at each start from
`session.client.ts`, without a wait. `purgePrivateData` waits for it 2 seconds at most, so it
cannot hold a sign-out or a new sign-in; the next start finishes the work.

### Space

One number in `localStorage`, `vocabu-moments-limit`, lowers the limit in bytes on this
device. Without it, 50 MB apply.

- A `put` that fails with `QuotaExceededError`: the oldest kept files go until 5 MB are
  freed, or the size of the new file if that is more. The number becomes what is left. The
  next word then has room.
- The word store leaves the disk because of the quota: all moments go, and the number becomes
  0. While the session is `in` and no erase is owed, this is the only removal without an epoch
  from the disk.

The number is written only when the table of checks says "keep", and with its time: after 7
days it no longer counts, because a phone that was full once must not stop the feature for
ever. `purgePrivateData` removes it, and the sweep does not: the sweep also runs for an erase
inside a session.

Without the number, each start would download again what the last one removed.
`navigator.storage.estimate()` does not help: it tells the quota of the site, not the free
space of the phone.

### The players

First, as its own commit, two repairs of shipped code:

- `MediaBlock` keys both players by `mediaId`, and the memory cache of URLs is keyed by the
  `media.mediaId` **of the answer**, which can already be the new moment. `forgetPlayback`
  then has no purpose. Today it is keyed by the word, and the word screen puts the old URL back
  right after a replacement.
- After a save with a new **file**, one poll outside the screens asks for that word with
  `fetchWord`, with the present interval and bound. It ends at another `mediaId`, a 404 or the
  end of the session. `fetchWord` stores the word and raises `wordsVersion`, so the feed and
  the download follow, also when the person left the word screen or the word is old. The word
  screen takes the new moment from there. Today the screens poll only while the shown moment is
  `processing`, and the old one stays `ready`. A failed or abandoned replacement ends the poll
  at its bound, and the old recording stays, as it should.

Then a shared composable answers with the next source of an attempt, so the rule cannot
differ between audio and video:

| Situation                                       | Source                                     |
| ----------------------------------------------- | ------------------------------------------ |
| First try, the file is kept                     | device                                     |
| First try, no file                              | signed URL, from the memory cache as today |
| First try after a failure, no file              | fresh signed URL, as today                 |
| The source failed, whichever it was             | fresh signed URL                           |
| No URL could be had, or the second source failed | give up                                   |

The answer is a source or a reason: `no-answer` or `refused`. The request for a URL stops
after 10 seconds; today a silent network makes every later tap do nothing. The lookup on the
device gets 500 ms, so that the tap still counts as a gesture for `play()`. "Not kept" and "no
answer in time" are different: when the URL request then gets no answer either, the player waits
for the lookup before it says anything.

A device source that has no `loadedmetadata` after 3 seconds counts as failed. A phone that
neither plays an object URL nor reports an error then still gets to the network.

A kept file is replaced only after the network copy with the **same** `mediaId` played, and
once per id until the app starts again. Without a network, a failure can be a passing fault,
and the file is all that the person has. If an iPhone refuses object URLs, this rule makes the
moment play from the network as today, without a loop of downloads.

`play()` rejects before the retry ends, and the audio player then shows the failure for a
moment. It must not admit a failure while a retry of that element runs.

An object URL is revoked after the next source is in the page, when the player gives up, and
when it is unmounted. Not when the video collapses, because it opens again with the same one.

"No connection" is shown when no file is kept and the reason is `no-answer`, or when the
network source failed while `navigator.onLine` is false. Any other failure keeps today's
message. Text: "this one isn't on your phone. it needs a connection." and the same in French
and Ukrainian. In the video player it is a line below the row, as in the audio player; it is
too long for the place of the duration.

### The tests need a bucket that can disappear

MinIO allows only `http://localhost:3000`, and signed URLs lead to it directly, around the
unreliable server. So today every copy would fail, and `goDown()` does not stop a stream. The
unreliable server therefore also stands before the bucket: it rewrites the origin of the URLs
in the answers of the API and in the pages, because the word screen gets its URL with the
HTML. It forwards with the original `Host` that the signature covers, and adds the CORS header. Its faults then work for the bucket too.

## Risks / Trade-offs

- [A real iPhone does not play an object URL in the installed app] → the owner checks it after
  the release. An earlier check on the dev stage was considered: with a network the moment
  still plays, so the release cannot make things worse than one failed first try.
- [A phone that was full keeps fewer moments for up to 7 days] → accepted; the player says that
  the moment is not on the phone.
- [Downloads use mobile data] → about 0.25 MB for an audio clip and 2 to 4 MB for a video. The
  first start after the release downloads what exists, today less than 10 MB.
- [The epoch also changes without a sign-out: a store that stalled and then missed a change
  erases itself at the next start] → the moments are then downloaded again. Accepted while the
  total is small; a second key for the files would weaken the rule about sessions.
- [A sign-out and a new sign-in download everything again] → accepted.
- [iOS stops a download in the background] → the next return to the app continues.
- [The present tests of the players count requests or break the URL] → a kept file would hide
  what they check. They block the copy, and say so.

## Migration Plan

No migration, so the release goes straight to production. After a rollback below this
change, the kept files stay on the device: the old version neither plays nor removes them.
A rollback then needs a small release that deletes the caches with the prefix.
