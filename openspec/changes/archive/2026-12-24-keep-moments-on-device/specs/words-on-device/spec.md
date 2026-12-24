## MODIFIED Requirements

### Requirement: The device keeps all the words of the person

After a sign-in, the app SHALL copy all the words of the person to the device
without an action of the person. The copy SHALL hold everything that the feed and
the word screen show. The files of the moments have their own rules, in
`moments-on-device`.

#### Scenario: A word that was never opened

- **WHEN** a person with more words than one page of the feed used the app with a
  network, closes it, and opens it without a network
- **THEN** each word is in the feed, in the same order
- **AND** the screen of a word that was never opened shows its text, meaning,
  story, date and speaker

#### Scenario: The copy was interrupted

- **WHEN** the network is lost before all the words are on the device
- **THEN** the feed shows the words that are there, and it does not say that these
  are all the words
- **AND** the app continues the copy when the network returns

#### Scenario: Nothing was copied yet

- **WHEN** a signed-in person opens the feed without a network, and the device
  holds no copy
- **THEN** the feed says that the words could not be loaded and offers to try
  again, and it does not say that the person has no words
