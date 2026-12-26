# Tasks

## 1. The shared fields, alone

- [x] 1.1 Move the fields of a person from `SpeakerChips.vue` to `components/people/Fields.vue` without a change of behaviour; the present e2e of the form stay green without edits, and an e2e that adds a person with all three fields exists before the move and taps a suggested relation
- [x] 1.2 Commit it as a refactor of its own

## 2. Server

- [x] 2.1 Add `wordCount` with the join of design 1; API e2e: 0, 1 and 2 words, words of another person are not counted, the order by last use stays, two people with one name are two rows
- [x] 2.2 Add `updateSpeaker` and `PATCH`, with the limits in `shared/`; unit tests of the body and a case in `request-contract.test.ts`; API e2e: one field, a cleared relation and birthday, an empty name and an empty body give 400, a foreign id gives 404 and changes nothing
- [x] 2.3 Add `removeSpeaker` and `DELETE` (design 2); API e2e: a rename and then a removal give the new name, words of other people do not change, `updatedAt` of the words does not move, the second removal and a foreign id give 404. With a second `pg` client: a rename that is not committed holds the removal back, and the words get the new name; a creation during a removal fails, and the repeat gives one word with the name
- [x] 2.4 Take `speaker` in `POST /api/entries` (design 3); API e2e: a removed person gives the word with the name, a live person wins over a wrong name in the body, a missing `speaker` gives 404, a foreign `sid` with a name does not show the foreign relation or birthday, a repeat gives one word; a case in `request-contract.test.ts`
- [x] 2.5 Keep the name for `sid: null` on a word without `sid` (design 4); API e2e: the body of the old form keeps the name after a removal, and still clears a live speaker
- [x] 2.7 Take an id for a new person (design 7); API e2e: seven requests at once give one person, a foreign id gives 404
- [x] 2.6 Remove the comments about the copy "at creation" in the touched code; add "removed person" to the glossary

## 3. The device

- [x] 3.1 Add the list, `addPerson`, `changePerson` and `removePerson` to the word store (design 5); unit tests on `fake-indexeddb` and on the memory: words of the person only, the revision rises, a page and a word that were asked before are stale, a list with another epoch is not read, an erase of the earlier version hides the list and the next start deletes it, also without a session and not the new list of a second tab, the list survives the move to the memory, a storage that breaks during a change; the write of the list raises neither the revision nor `wordsVersion`
- [x] 3.2 Read the list after the words of each full read and on demand; unit tests: a stale answer is asked again, a list that fails or gives no answer does not hold the words, no request after the end of the session
- [x] 3.3 Send `speaker` with each creation; unit tests of the body, with and without a speaker
- [x] 3.4 Read the words again in the three cases of design 5; unit tests: a list on demand that disagrees with one old word starts one full read, a full read that failed is started again by the next list, a list that agrees and the list of a full read start none, a removal and a removal with a 404 start one, an answer to a creation or an edit from before a change of a person starts one, also when another tab made the change, a wish during a full read runs once more, a change between the two shells during the first full read starts no second one, a creation of the outbox does not wait for the read

## 4. The form

- [x] 4.1 Merge the chips (design 6); e2e: a new name shows in the form, a removed person is not offered, a chosen person who was removed on another device stays and the word arrives with the name, a person without words is offered without a network, somebody who was added in the form is offered without a network, a device without a list offers the speakers of its words
- [x] 4.2 Send `sid` only when it changed, and show the kept name as a chosen chip; e2e: another meaning keeps the name, another speaker replaces it, clearing a live speaker gives "You", another speaker and back shows the kept name again, an edit of the meaning works after a removal on another device, a chosen person who is gone is named, the next save works and the next opening does not offer them, a save that half succeeded and the first speaker again gives the first speaker

## 5. The screen

- [x] 5.1 Build the page, the list, the sheet and the link on the profile tab in three languages; add the page to `APP_SCREENS` and to `no-overflow.spec.ts`; e2e: each row of the requirement "One screen lists the people", add and use in the form, rename, a birthday for words of three days, clear, remove in two taps, the first tap is forgotten after closing, the order stays while the screen is open
- [x] 5.2 Give the layout its way back; unit test of the helper; e2e: from the profile tab, and by its address
- [x] 5.3 Failures; e2e: no network, a server that does not answer for 15 seconds, a 5xx, a lost answer to an addition, here and in the form of a word, to a new name and to a removal, a person who is gone, a 401, a slow first list
- [x] 5.4 Without a network; e2e: the list opens in a new launch without an earlier visit, a missing list shows "try again", a rename and a removal are in the feed and on the word screen after a launch without a network, a read and a creation that travel during a rename do not leave the old name, a rename on another device before the start and while the app is open reaches a word after the first 50, a name that the server rendered stays when the words fail, nothing of the list after a sign-out and for another person
- [x] 5.5 A waiting word **with a recording** whose speaker is removed on another device: exactly one word and one recording arrive, with the name

## 6. Whole

- [x] 6.1 Break each new rule once and see its test fail: the lock and the copy of the name, the condition on `sid`, the owner in both routes, the epoch of the list, the revision, the counter of changes
- [x] 6.2 Look at the list, the sheet and the form with a removed person in both themes and three languages, at 390 px and 320 px, with long names, with screenshots
- [x] 6.3 Run all the checks of `ci.yml`, both e2e suites and the unit tests in the bun version of CI
- [x] 6.4 Regenerate the capability graph; set ADR-0028 to accepted; mark M18 in `ROADMAP.md` as in delivery
