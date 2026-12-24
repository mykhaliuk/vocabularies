# landing-entry Specification

## Purpose

A person who opens the landing can get into the app in one step.

## Requirements

### Requirement: The header leads into the app

The header of the landing SHALL have a button that opens the app, in each language
of the landing. The button SHALL stay on the screen while the page scrolls, also on
a phone that is 320px wide.

#### Scenario: A signed-in person

- **WHEN** a signed-in person uses the button
- **THEN** the feed opens, and no sign-in form appears

#### Scenario: A visitor without a session

- **WHEN** a visitor without a session uses the button
- **THEN** the sign-in form opens
