# words-waiting-to-send Specification

## MODIFIED Requirements

### Requirement: The form works without a network

Without a network, the form SHALL offer the kept people, also those without words. The form
SHALL refuse a text that is longer than the server accepts before it keeps the word.

#### Scenario: A known speaker

- **WHEN** the person opens the form without a network, and the device keeps the people
- **THEN** each of them can be chosen, and the word keeps them when it is sent

#### Scenario: A text that is too long

- **WHEN** a field is longer than the server accepts
- **THEN** the person cannot exceed the limit in the form

## ADDED Requirements

### Requirement: A removed speaker does not hold a word back

A waiting word whose speaker was removed before it arrived SHALL reach the server once, with the
name that it was written with. This MUST also hold for its recording, and when the removal
happened on another device.

#### Scenario: Removed on another device

- **WHEN** a word with a recording waits, its speaker is removed on another device, and the
  network returns
- **THEN** the word and its recording arrive once, with the name of the speaker

#### Scenario: An old version of the app

- **WHEN** an old version sends such a word without the name
- **THEN** the server refuses it, and it MUST NOT create the word as the person's own
