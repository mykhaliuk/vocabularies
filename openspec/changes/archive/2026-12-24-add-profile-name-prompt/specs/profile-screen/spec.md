# Spec Delta

## MODIFIED Requirements

### Requirement: The profile tab shows whose account this is

The profile tab SHALL show the photo, the display name and the email address of
the signed-in person. Without a photo, or when the photo does not load, it
SHALL show the first letter of the name, or of the email address without a name.
The email address SHALL NOT look like something that can be changed here.

#### Scenario: A person with a name

- **WHEN** a person with a display name and no photo opens the profile tab
- **THEN** the screen shows the first letter, the name and the email address

#### Scenario: The photo does not load

- **WHEN** the profile answers and the photo does not load
- **THEN** the first letter takes its place and nothing else changes

#### Scenario: A person without a name

- **WHEN** a person without a display name opens the profile tab
- **THEN** the email address is under the photo, without a control next to it
- **AND** the place of the name shows an invitation to add it, and a tap on it opens the
  field

#### Scenario: The name is edited

- **WHEN** the person edits the name
- **THEN** the email address stays on the screen

## ADDED Requirements

### Requirement: The profile tab speaks as the person's own page

The texts of the profile tab MUST NOT ask the person questions or call their data "your". An
invitation to fill something in SHALL use the first person, and a message SHALL be neutral.

#### Scenario: Something is missing

- **WHEN** the person has no name, in any language of the app
- **THEN** the invitation and the hint of the field are in the first person
