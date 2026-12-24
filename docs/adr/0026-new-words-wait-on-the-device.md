# ADR-0026: new words wait on the device until the server has them

- Status: Proposed
- Date: 2026-12-24
- Refs: VKB-127, VKB-134, `openspec/changes/add-words-offline/`; follows ADR-0023
  (D4, D5, D6) and limits ADR-0024

## Context

ADR-0024 keeps a disposable copy of the words. A word that the person writes without a
network is the opposite: the device holds the only copy. The end of a session erases the
copy, and a session can end without the person: it expires, or it is revoked.

## Decision

- A new word without a recording is written to a separate database on the device first,
  with or without a network, and is then sent.
- The **device chooses the id** of the word. The server creates a word for an id once and
  returns the same word for a repeat.
- A waiting word is bound to the account that wrote it. The device shows and sends it only for
  that account, and the server refuses it for any other.
- **Besides the person's own deletion of a word, only a sign-out that they confirmed
  deletes waiting words.** A 401, an expired
  session or the sign-in of another person hides them.
- The day of the word comes from the device. The time that orders the feed comes from the
  server.

## Consequences

- A kept word is safe before any answer of the server.
- The text of a waiting word can stay on the device after its session ended, not encrypted, until its
  author signs in again. ADR-0024 accepts the same for an unlocked phone during a session; this
  extends it.
- If the author never returns, only removing the app or its site data deletes the word.
- Sign-out can ask a question.
- A deletion that the server does not know yet stays on the device after a sign-out, as an id without text.

## Alternatives rejected

- **Erase the waiting words with the session** — an expired session would delete work that
  exists nowhere else.
- **Erase them when another person signs in** — safer for privacy, but the author gets no
  warning, and family members share devices.
- **An id from the server and a separate key against repeats** — a table and its cleaning, for
  what a uuid gives already.
- **Background Sync** — Safari does not have it.
