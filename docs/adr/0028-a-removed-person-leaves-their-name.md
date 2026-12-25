# ADR-0028: a removed person leaves their name on the words

- Status: Proposed
- Date: 2026-12-25
- Refs: VKB-98, `openspec/changes/add-people-screen/`, speaker-spec

## Context

A word points at its speaker and has a copy of the name and the tone. The copy was made when the word
was written, so it can be older than the present name. Until now nobody could rename or remove a
person, and the difference did not show. The form of the app cleared the copy whenever it sent an
empty speaker, and a word that waited on a device could not arrive after its speaker was gone.

## Decision

- While the person exists, their row is the only source. A new name is **not** written into the words.
- A removal writes the present name and tone into the words and deletes the person, in one transaction.
- From then on the copy in the word is the only source, and only the choice of another speaker replaces
  it. An empty speaker in a request does not.
- A word that waits on a device brings the name along, for the case that the person is gone when it arrives.

## Consequences

- A rename costs one write, whatever the number of words.
- A removal is final. The relation and the birthday are lost, and with them the ages.
- A word of a removed person cannot be turned into the person's own word.
- A client can store a name of its choice for a person that does not exist. It is the person's own word,
  so this gives nobody new rights.

## Alternatives rejected

- **Write the name into the words at each rename** — many writes for a value that nobody reads.
- **Mark the person as removed and keep the row** — an undo would be possible, but the birthday of
  somebody whom the owner removed would stay on the server.
- **Refuse a removal while words exist** — then a person who was added by mistake to one word stays.
- **Rewrite the waiting words on the device at a removal** — it does not cover a removal on another device.
