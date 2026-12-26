# profile-screen Specification

## ADDED Requirements

### Requirement: The profile tab leads to the people

The profile tab SHALL have a link to the list of the people. The link SHALL work without a
network. The way back from the list leads to the profile tab, also when the list was opened by
its address.

#### Scenario: There and back

- **WHEN** the person opens the list from the profile tab and goes back
- **THEN** the profile tab is on the screen

#### Scenario: Opened by its address

- **WHEN** the list is the first screen of the app, and the person taps the back arrow
- **THEN** the profile tab opens
