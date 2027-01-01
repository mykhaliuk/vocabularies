# app-navigation Specification

## Purpose

The navigation of the app offers a signed-in person only the destinations that have
something for them, so that no tap leads to an empty screen.

## Requirements

### Requirement: The navigation offers the feed, a new word and the profile

The navigation at the bottom of the feed and of the profile SHALL offer exactly three
destinations: the feed, the form for a new word and the profile. It MUST NOT offer a
destination that has no content. The screens that open from another screen, "My people" and
the screen of a word, have a way back in place of this navigation.

#### Scenario: The navigation of a signed-in person

- **WHEN** a signed-in person opens the feed
- **THEN** the navigation shows a link to the feed, a button for a new word and a link to the
  profile
- **AND** it shows no other link

#### Scenario: The current screen is marked

- **WHEN** the person opens the profile from the navigation
- **THEN** the link to the profile is marked as the current screen, and the link to the feed
  is not

### Requirement: The removed screens are not a part of the app

The addresses `/discover` and `/saved` SHALL NOT open a screen of the app. A person who
opens one of them MUST get the not-found page.

#### Scenario: A saved address of a removed screen

- **WHEN** a signed-in person opens `/saved` or `/discover`
- **THEN** the not-found page opens, with its way back to the start
