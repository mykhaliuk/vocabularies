# people Specification

## Purpose

The people whose words are kept can be seen and corrected in one place. The words follow a
correction of the person, and they stay when the person leaves the list.

## ADDED Requirements

### Requirement: One screen lists the people

The app SHALL list each person with the first letter, the name, the relation, the age today and
the number of words on the server. The most recently used person comes first, and the order MUST
NOT change while the screen is open. Two people MAY have the same name.

#### Scenario: A person with everything

- **WHEN** Mira has a relation, a birthday and 12 words
- **THEN** her row shows the relation, her age today and 12 words

#### Scenario: Only a name

- **WHEN** a person has no relation and no birthday
- **THEN** the row says that there is no relation yet

#### Scenario: A birthday without a relation

- **WHEN** a person has a birthday and no relation
- **THEN** the row shows the age, and not that the relation is missing

#### Scenario: Nobody yet

- **WHEN** a person has kept words of nobody else
- **THEN** the screen says what it is for and offers to add somebody

### Requirement: The list opens without a network

After the device received the list once, the screen SHALL open without a network and show it.
Without a kept list it SHALL say that the list loads, and after a failure offer to try again. It
MUST NOT say that there is nobody.

#### Scenario: Airplane mode

- **WHEN** a person who used the app with a network opens the screen without one, and never
  opened it before
- **THEN** all the people are there, also those without words

#### Scenario: A slow server

- **WHEN** the device holds no list and the server has not answered yet
- **THEN** the screen says that the list loads

#### Scenario: No kept list

- **WHEN** the device holds no list and the server gives no answer
- **THEN** a message and "try again" are on the screen

### Requirement: The person corrects somebody

The person SHALL be able to change the name, the relation and the birthday, and to clear the
relation and the birthday. The name MUST NOT be empty. Each word of that person SHALL show the
change, and its age SHALL still be the age on the day of the word.

#### Scenario: Another name

- **WHEN** the person renames Mira to Mirabelle
- **THEN** the list, the feed, the word screen and the form say Mirabelle

#### Scenario: Another field changed on another device

- **WHEN** a birthday was added on another device after the list was read here, and the person changes the name here
- **THEN** the new name and the birthday are both there

#### Scenario: A birthday is added later

- **WHEN** a birthday is added to a person with words of three different days
- **THEN** each word shows the age on its own day

#### Scenario: A field is cleared

- **WHEN** the person clears the birthday and saves
- **THEN** no word of that speaker shows an age, also after a reload

### Requirement: The person adds somebody

The screen SHALL offer the same fields as the form of a word: a name, and optionally a relation
and a birthday. One act of adding SHALL make one person, whatever number of times it is sent.

#### Scenario: The connection breaks

- **WHEN** the person adds Nico once, and the request reaches the server several times
- **THEN** there is one Nico

#### Scenario: Added here, used there

- **WHEN** the person adds Nico on this screen and opens the form of a word
- **THEN** Nico can be chosen

#### Scenario: Added in the form, then no network

- **WHEN** the person adds Nico in the form of a word, and the network is lost
- **THEN** Nico can be chosen for the next word, and he is in the list

### Requirement: A removed person leaves their words

A removal SHALL take two taps and SHALL say before the second one what stays and what goes. The
words MUST stay, with the latest name of the person and without relation and age. The removed
person MUST NOT be offered in the form.

#### Scenario: Removed after a new name

- **WHEN** Mira is renamed to Mirabelle and then removed
- **THEN** her words say Mirabelle, without relation and age

#### Scenario: The first tap only

- **WHEN** the person taps "remove" once and closes the sheet
- **THEN** nothing is removed, and the next opening starts with the first tap again

#### Scenario: The answer was lost

- **WHEN** the server removed the person, its answer did not arrive, and the person taps again
- **THEN** the person is gone from the list without an error

### Requirement: The name of a removed person survives a later edit

An edit of a word whose speaker was removed SHALL keep the name, unless the person chooses
another speaker. This MUST also hold for a version of the app from before this change.

#### Scenario: Another meaning

- **WHEN** Mira was removed and the person changes the meaning of one of her words
- **THEN** the word still says Mira

#### Scenario: An old version of the app

- **WHEN** an old version sends the edit with an empty speaker for a word of a removed person
- **THEN** the word still says Mira

#### Scenario: Another speaker

- **WHEN** the person chooses Dad for a word of a removed person
- **THEN** the word says Dad

#### Scenario: Back to the person's own word

- **WHEN** the person clears the speaker of a word whose speaker is still in the list
- **THEN** the word is the person's own

#### Scenario: A save that half succeeded

- **WHEN** the person chooses Dad for a word of Mira and removes the recording, only the removal of the
  recording fails, and the person chooses Mira again and saves
- **THEN** the word says Mira

#### Scenario: The chosen person is gone

- **WHEN** the person chooses somebody for a saved word who was removed on another device, and saves
- **THEN** the form says that they are no longer in the list and shows the earlier speaker
- **AND** the next save keeps the other changes

### Requirement: A change without a confirmation says so

When a change gets an error or no answer in 15 seconds, the sheet SHALL stay open with the typed
text and say that the change is not confirmed. The app SHALL then ask for the list again. The list MUST
show only what the server accepted.

#### Scenario: Airplane mode

- **WHEN** the person saves a new name without a network
- **THEN** the sheet shows the message and the typed name, and the list shows the old name

#### Scenario: The answer to an addition was lost

- **WHEN** the server added Nico and its answer did not arrive
- **THEN** the sheet says that this is not confirmed, and Nico appears in the list

#### Scenario: The answer was lost in the form of a word

- **WHEN** the person adds Nico in the form of a word, the server adds him, and its answer does not arrive
- **THEN** the form says that this is not confirmed, and Nico appears among the people to choose

#### Scenario: The answer to a new name was lost

- **WHEN** the server took the new name and its answer did not arrive
- **THEN** the list and the words get the new name without another change of the person

#### Scenario: The person is already gone

- **WHEN** the person saves a change of somebody who was removed on another device
- **THEN** the sheet says that they are no longer in the list, and the list follows the server

### Requirement: People are private

A request SHALL reach only the people of the signed-in person. For somebody else's person the
answer MUST be the same as for one that does not exist.

#### Scenario: A foreign id

- **WHEN** a request changes or removes a person of another account
- **THEN** the answer is 404 and nothing changes
