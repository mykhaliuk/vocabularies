## ADDED Requirements

### Requirement: A production error names its place in the source

An error event from production, from the server or from the browser, SHALL be
readable in Sentry as a source file and a line. The site MUST NOT serve the
source maps that make this possible.

#### Scenario: An error in the browser

- **WHEN** the app fails in the browser on production
- **THEN** the event shows the source file, the line and the code around it

#### Scenario: A person asks the site for a source map

- **WHEN** a request asks for the map of a browser file on production
- **THEN** the answer is 404
