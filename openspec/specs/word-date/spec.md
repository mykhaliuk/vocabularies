# word-date Specification

## Purpose

The person can correct the day on which a word was said, and learns when the server did not
confirm the correction.

## Requirements

### Requirement: A day that was not confirmed is reported

When a picked day is refused, or the server gives no answer in 15 seconds, the app SHALL show an error. The screen
SHALL keep the day that the server confirmed last, and the next pick SHALL be sent.

#### Scenario: Refused

- **WHEN** the server refuses the picked day
- **THEN** the editor shows an error, also when the person closed it meanwhile

#### Scenario: No answer

- **WHEN** the person picks a day, and the server gives no answer
- **THEN** the editor shows an error after 15 seconds

#### Scenario: Another pick after no answer

- **WHEN** a save ended without an answer, and the person picks another day
- **THEN** that day is sent, and the word has it
