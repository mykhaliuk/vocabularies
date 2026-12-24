# Tasks

## 1. Server

- [x] 1.1 Move the limits 200, 500 and 5000 and the rule for `saidAt` to `shared/`, for POST and PATCH; the unit tests of the PATCH body stay green
- [x] 1.2 Add optional `id` and `saidAt` to the POST body, and refuse `id` with `media`; cases in `tests/unit/request-contract.test.ts`, with the body of the old client
- [x] 1.3 Make creation idempotent (design 3); API e2e: the same id twice gives one word, two parallel requests give one word, a repeat after an edit or a new recording returns the present word, a foreign id gives 409 without data, a day of three days ago is kept
- [x] 1.4 Compare the owner header on POST and DELETE; API e2e: a wrong owner creates and deletes nothing, and a request without the header works as before
- [x] 1.5 Regenerate the capability graph; `graph:check` and `layering:check` pass

## 2. The outbox

- [x] 2.1 Write the store with the conditional transactions of design 1; share code with `utils/word-store.ts` only if it is identical, and then in a commit of its own first; unit tests on `fake-indexeddb`: a restart, two owners, a failed write does not answer "kept", a late commit after a cancel, a send does not bring back a deleted item, a success does not end a deletion, a removed item is not written again, a late commit after a changed text
- [x] 2.2 Write the sender; unit tests: one per row of the table of design 5, the trimmed body, a 404 for a deletion before and after one minute, the order, one round at a time
- [x] 2.3 Give the owner its signal in `keepAccount`, do nothing without an owner, and ask once for an owner that was lost; unit tests, also for an erase that ends late
- [x] 2.4 Let `readPage` and `fetchWord` wait for the round, and let `addWord` keep a newer word; unit tests for the limit of the wait and for the newer word

## 3. Keeping and showing

- [x] 3.1 Branch in `submit` (design 2), with one id per opening, the owner and the revision from the opening, and the direct way; change the three unit tests of `media-upload.test.ts` that submit without a file, and add a second tap, a changed text, a removed file after a failed upload, a disk that fails, an owner that changed or was unknown at the opening
- [x] 3.2 Give the three fields their limits and offer the speakers of the kept words without a network; e2e for both
- [x] 3.3 Show the waiting words in the feed (design 6) in three languages, and ask for persistent storage with the first one; e2e: kept without a network, a restart, the first word of a person, a tap opens nothing, no mark and one card on a good network, blocked storage with and without a network
- [x] 3.4 Start the sender at the moments of design 5; e2e: the network returns, a server that fails and recovers, a lost answer gives one word, an HTML page with 200 changes nothing, two tabs give one word, a word of three days ago keeps its day and the age of the speaker, a day in the future is shown as not sent, five words at `online` with a complete copy after them
- [x] 3.5 Move the two tests of "cancelling while the word is being created" to a word with a recording, with the storage condition of the other media specs; both fail when the deletion after a cancel is removed

## 4. Deleting and refusal

- [x] 4.1 Delete a waiting word with a question; e2e: without a network and then with it, after a lost answer, and in one tab while another one sends; the card does not come back in a feed whose copy is incomplete
- [x] 4.2 Accept a deletion on the screen of the word through the item, without a request of its own; e2e: a lost answer, the word arrives with a read, the person deletes it there, and it does not come back
- [x] 4.3 Show a refused word with "try again" and "delete"; e2e: the second word goes out, the first one stays

## 5. Sessions

- [x] 5.1 Keep the outbox through a 401 and show the line on the sign-in screen; e2e: a 401 that comes from the send, then the same person with five waiting words sees all words; another person, without a load of the page, sees nothing and gets nothing; the first person returns and the word goes out; "Keep" after a 401 on opening the form; a 401 of the sender while the form is open keeps its text
- [x] 5.2 Sign-out in the order of design 8; e2e: with a network no question, without a network stay, without a network delete and nothing is sent later, a deleted word stays deleted after the next sign-in; a refused word is counted; an expired session and blocked storage do not hold the person; unit test for a removal that fails
- [x] 5.3 Set ADR-0026 to accepted, and add "waiting word" and "outbox" to the glossary

## 6. Whole

- [x] 6.1 Look at the feed, the two questions and the sign-in line in both themes and three languages, at 390 px and 320 px, with screenshots
- [x] 6.2 Run every check of `ci.yml`, with the whole authed suite, and `e2e/local/compose.client.mjs` once
- [x] 6.3 Review with the part "What to remove" and a separate review of the tests; repeat after each round of corrections

## Workflow follow-up

- Archive the change in the same branch.
- The owner pushes to `dev` first, checks on the phone, and then to `main`.
