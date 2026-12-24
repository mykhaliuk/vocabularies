# Spec Delta

## MODIFIED Requirements

### Requirement: Kept data belongs to one session

The app SHALL show kept data only while this device has a session. The end of the
session SHALL remove all kept data from the device, with or without a network. The
app MUST NOT show the kept data of one person to another person. Words that the
server does not have yet have their own rules, in `words-waiting-to-send`.

#### Scenario: Sign-out while words are copied

- **WHEN** the person signs out while the app still copies words, in this tab or in
  another one
- **THEN** no word is on the device after the sign-out

#### Scenario: The data could not be removed

- **WHEN** the removal of the kept data fails at the end of a session
- **THEN** the app shows none of it to anybody, and it tries the removal again at the
  next start
- **AND** the next person can use the app with a network

#### Scenario: Another person signs in

- **WHEN** another person signs in on the same browser, and the network fails
- **THEN** no word, name or photo of the first person appears

#### Scenario: The server names another account

- **WHEN** the server answers with an account that is not the kept account
- **THEN** the app removes the kept data and copies the words of the new account
