## 1. Privacy first

- [x] 1.1 Remove the values of a database query from every text of a report, and the raw arguments of console breadcrumbs

## 2. Reasons

- [x] 2.1 Pass the caught error as the cause of a domain error and of the 500 and 503 answers that replace it

## 3. Reports

- [x] 3.1 Report a failed sign-in by link and a confirmation code that was not made
- [x] 3.2 Report a queue that is down or not configured, before the server processes the recording itself

## 4. Proof

- [x] 4.1 Run a built app against a local receiver of reports: force a database failure and a storage failure, find the reason in both reports and no query value in the raw data
