# Design

## Context

- `speakers` holds name, relation, birthday and tone. A word points at it with `sid` and has a
  copy of name and tone. While `sid` resolves, the read joins the live row, so a correction
  reaches every word without a write to `entries`. The foreign key sets `sid` to null on a
  removal.
- The server can list and create people only. Nothing can remove one today, so the state "a
  word with a name and without `sid`" exists in the schema but has never been used by the
  offline code.
- The device keeps words with the speaker inside each word (ADR-0024). `applyChange` raises the
  revision of the copy, and a read that was asked before it is refused as stale.
- A waiting word (ADR-0026) holds `sid` and the speaker as shown on the card. It sends `sid`
  only.
- The owner decided on 2026-07-30: a removal refreshes the copy of name and tone in the words
  first; a new name is not written into the words.

## Goals / Non-Goals

**Goals:**

- No word loses the name of its speaker, whatever the order of removal, edit and sending.
- The words, the list and the form agree on the device at once, also without a network later.
- Versions of the app that are already on phones do no harm.

**Non-Goals:** as in the proposal. In particular no queue for changes of people.

## Decisions

### 1. API

- `GET /api/speakers` adds `wordCount` to each person. `listSpeakers` gets one left join of `entries` by
  `sid` **and** `owner_id`, grouped by the person, for the count and for the order. A subquery inside the
  select loses the table names in Drizzle and would count 0, and without the owner it would scan the
  words of all accounts. Old clients ignore the field. No second route.
- `PATCH /api/speakers/:id` takes `name`, `rel`, `birthday`, each optional, at least one. `rel`
  and `birthday` accept null, and an empty `rel` means null. `updatedAt` is set. The answer is
  the person in the shape of `POST`.
- `DELETE /api/speakers/:id` answers 204.
- Both take a guid and find the row by id **and** owner. Not found and not yours give the same
  404 with `SPEAKER_NOT_FOUND`.
- The limits of the fields move to `shared/`, so that both routes and the form use the same ones.

### 2. A removal is one transaction (ADR-0028)

All three statements run through `tx`; `getOwnSpeaker` takes its own connection and would lock nothing.

1. `SELECT … FOR UPDATE` on the person by id and owner; without a row, 404.
2. `UPDATE entries SET speaker, tone, sid = null` for the words of this owner with this `sid`,
   from the locked row.
3. `DELETE` the person.

The lock makes a parallel change of the person wait, so the words get the latest name. A
parallel creation of a word for this person either commits first and is covered by step 2, or
fails on the foreign key with a 500. The outbox sends it again and then takes the way of
decision 3.

`entries.updatedAt` stays. It says when the text of the word moved, and the merge of the feed and
the postponed S6 depend on that meaning.

### 3. A waiting word brings the name of its speaker

`POST /api/entries` takes an optional `speaker: { name, tone }`, next to `sid`: the name with the limit of
the people, the tone one of the three, nothing else. The client sends it
with every `sid`. The server looks at it only when `sid` does not resolve for this owner: then the
word gets the name and the tone, and no `sid`. While `sid` resolves, the live row wins, so a client
cannot write a wrong name.

Without `speaker` the answer stays 404, as today. A word of an old version is then "not sent", and
the new version sends it with the name at its first start, because each start retries refused words
once. The word never becomes the person's own silently.

The name is the one that the device knew at the moment of writing. If the person was renamed and removed on
another device before the word arrives, the word has the earlier name. Accepted.

Until it is sent, a waiting word shows the name from the moment of writing, also after a new name. This
is short with a network. A refused word, or one that gets a 5xx each time, keeps the old name on its
card for longer. Accepted.

### 4. An edit does not erase the name of a removed person

Today the form always sends `sid`, and null clears the name. That is right for a word whose
speaker is in the list, and wrong when the speaker was removed.

- **Server:** for `sid: null`, the update keeps `speaker` and `tone` when the row has no `sid`, and
  clears them when it has one. It is one expression in the `UPDATE`, so no read comes between.
  This covers the versions that are on phones.
- **Client:** the form sends `sid` only when the choice differs from the `sid` that the server confirmed
  last: the one of the opening, or of the last accepted write of this form. A save has two writes, and the
  first can be accepted while the second fails. An edit of the meaning
  then also works when the speaker was removed on another device after the word was read.
- The form shows the kept name as a chosen chip. Another chip replaces it, and when that one is cleared
  the kept name is chosen again. A tap on it does nothing: a word of a removed person cannot be turned
  into "You".
- A save can answer `SPEAKER_NOT_FOUND`: the newly chosen person was removed on another device. Then the
  choice returns to the one that the word had, the form says so and reads the list again, and the person
  leaves the chips. The next save works.

### 5. The copy on the device

Three operations of the word store, all through `applyChange`, so each raises the revision and makes the
reads that are on their way stale:

- `addPerson`: puts the person into the list. The form of a word uses it too.
- `changePerson`: replaces the speaker in each kept word with this `sid`, and the person in the list.
- `removePerson`: sets `sid` to null, keeps name and tone, clears relation and birthday, and takes the
  person off the list.

The person of a new word moves to the front of the kept list, because the order is by last use.

When the storage breaks during such a change, the screen shows the answer of the server.

**Where the list lives.** In the `meta` store under its own key, with the epoch of the copy. It is read only
when the epochs are equal. A tab with an earlier version does not know the key and does not delete it
at a sign-out, but it writes a new epoch, so the list is dead at that moment. Each start of the new version
deletes a list with another epoch, also without a session (but not on a device that never had one), and reads and deletes in one transaction,
because a second tab can have written a new one. There is no new version of the database: an upgrade would wait for the
old tabs. The memory that replaces a broken storage holds the list too.

**When the list is read.** After each full read has ended, so that nobody who waits for the words waits for the
list; on opening the screen, and on opening the form.
It has the limit of 10 seconds of a page. The write of an answer checks epoch and revision, and a stale
answer is asked again. It raises neither the revision nor `wordsVersion`: it would make its own pages stale,
and on a feed from the server it would put old kept names over the new ones, because a new name does not
move `updatedAt`. The screens follow the list by a signal of its own. A failure of the list does not fail
the read of the words.

**When the words are read again.** A person can change without a change of `updatedAt`, so three cases start
a full read. Nobody waits for it: the outbox waits for a creation, and each page waits for the outbox.

- A list that was read on demand does not agree with the kept words: some kept word with a `sid` has another
  name, relation, birthday or tone than the list, or its person is not in the list. The comparison is with each
  word and not with the kept list, because the list is replaced by the answer and would hide a full read that
  failed. The list that comes with a full read starts none.
- A person was removed, also when the answer was a 404. A kept word can have an older name than the one that
  the server wrote.
- The answer to a creation or an edit of a word arrives after a change of a person that was accepted meanwhile.
  It carries the old speaker. The copy counts the accepted changes of people in a field of `Copy`, in the same
  transaction as the change, so the count is right for two tabs too. It is read before each such request and
  compared after the answer is kept.

During a running full read these three ask for one more after it, because its first pages can be older than
the change. The other callers of `startRead` keep the present behaviour, or a normal start would read all the words
twice.

`wordCount` is the number from the last answer of the server. Without a network it can lack words
that were added or deleted since. Counting the kept words instead gives a wrong number while the copy is
incomplete.

### 6. The form offers what the server says

`addSpeakers` only adds. It becomes a merge: people that are already shown keep their place and get the
new values, new ones go to the end, and the ones that the answer does not have go away. A person whom
the form chose stays in any case, because the word being written must not lose its speaker. The speaker that a
saved word already had is different: when the list does not have them, the chip with the kept name takes their
place (decision 4). A person who was added while the
answer travelled is safe by the revision. The kept list replaces the speakers of the kept words as the first
source. Until a device has a list, right after the update, those speakers stay the source.

### 7. The screen

- `/people`, behind sign-in, in the detail layout with the back arrow. It joins `APP_SCREENS`, so it
  opens without a network and its HTML is not stored.
- The detail layout gets the address for a back arrow without history. The default stays the feed;
  the people give the profile tab.
- The first render comes from the server. In the app the kept list shows first, then the answer
  replaces it in place, in the order that is on the screen.
- The data of the screen joins `clearPrivateMemory`.
- Adding opens the same sheet as a correction, and not a panel below the list as in the prototype: with many
  people that panel is far below the thumb. The owner chose this on 2026-12-26 from mockups. The rose panel in
  the form of a word stays.
- The sheet has the fields of the form of a word. `SpeakerChips.vue` gives its fields to
  `components/people/Fields.vue` first, in a commit of its own with the same behaviour.
- Without a kept list and before the answer the screen says that it loads.
- "Remove" is the second state of the same button, as in the design, with the consequence below it.
  Closing the sheet resets it. While a request runs, the sheet cannot be closed or sent twice.
- A change has a limit of 15 seconds, like the form of a word. After no answer or a 5xx nobody knows whether
  the server took the change. The sheet then says that it **could not confirm** it, keeps the text, and the
  list is read again. The button waits for that list, so after a lost answer to an addition the new person
  is visible before a second tap. The panel in the form of a word gets the same limit and the same rule.
- **The device chooses the id of a new person**, as for a word. The first draft of this plan did without it. The
  e2e of a lost answer then showed that the browser itself repeats a `POST` when a connection that it used
  before breaks: one tap made seven people. With the id the server makes one person and answers a repeat with
  the same one. A change of the typed text gives a new id, so a repeat never hides a correction. A new
  opening of the sheet has a new id too: somebody who cancels after a lost answer and types the same name again
  before the list is there makes two people. Accepted, one of them can be removed.
- **Only the changed fields go out.** The sheet can open from a kept list that is older than the server. All
  three fields would then delete a birthday that was added on another device. A field that an unconfirmed try of
  this opening sent goes out again, also when the text is back at the first value.
- A 404 on a removal is a success, and `removePerson` runs for it too. A 404 on a change shows a message and
  reads the list again. A 401 leads to sign-in.

### 8. The words on the screen

The design says "your people". The accepted rule of the profile tab says that its texts do not call the
data "your". The link and the title are therefore **"My people" / "Mes proches" / "Мої люди"**. The button
is "Remove from my people" / "Retirer de mes proches" / "Прибрати з моїх людей", then "Yes, remove" /
"Oui, retirer" / "Так, прибрати". Ukrainian
has no plural rules in the project, so the count reads "слів: 12", as the question at sign-out does.

## Risks / Trade-offs

- [A removal cannot be undone; relation and birthday are lost, and a person who is added again does
  not get the words back] → the sentence before the second tap says so.
- [A bug in the removal could damage many words] → one transaction, bound by owner and `sid`; tests with a
  second person and a second account; `dev` before `prod`.
- [An edit chooses a person in the moment of their removal] → the foreign key ends it with a 500, and the
  next save takes the way of `SPEAKER_NOT_FOUND`.
- [Any other write to the copy before the first page of words is read can put old names over the ones that
  the server rendered, as today for other fields] → the first page corrects it. The list does not add to
  this.
- [`entries.sid` has no index, so the foreign key reads the words of all accounts at a removal, while the row of
  the person is locked] → harmless at the present size; add the index with the next migration.
- [Rollback] → an older server ignores `speaker` in the body and refuses a word of a removed person again.
  With an older **form**, it also erases the name of a removed person at the next edit. So a defect after
  the release is repaired forward, as for S4.
