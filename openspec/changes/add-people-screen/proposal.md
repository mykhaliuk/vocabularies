# Proposal: a screen for the people whose words are kept

VKB-98 (M18). The rules come from `docs/design/prototype/project/Vocabu/speaker-spec.html`
and from the owner's decisions in the Linear document «Roadmap M17–M22».

## Why

A person can be added in the form of a word, and after that nothing about them can be
corrected. A wrong name, a missing birthday or a person added by mistake stays for ever. A
birthday that was not known at first is the whole point of the entity: each word shows how old
the speaker was.

## What Changes

- A new screen, "My people", linked from the profile tab. It shows each person with relation,
  age today and number of words.
- The person can add somebody there, and correct the name, the relation and the birthday.
- The person can remove somebody in two taps. The words stay with the name; the relation and
  the age go.
- The list and the words follow each change at once, also in the copy on the device.
- The list opens without a network. Changes need a network, as the changes of saved words do.
- Two defects that a removal would expose are closed:
  - an edit of a word whose speaker was removed would erase the kept name;
  - a waiting word whose speaker was removed would be refused for ever.
- The chips in the form follow the server: a new name replaces the old one, and a removed
  person is no longer offered.

## Capabilities

### New Capabilities

- `people`: the list of the people whose words are kept, and what happens to their words when
  a person is corrected or removed

### Modified Capabilities

- `profile-screen`: the profile tab leads to the people
- `words-on-device`: the copy follows a change of a person, and holds the list of the people
- `words-waiting-to-send`: a word waits and arrives with its speaker's name also when the
  speaker was removed meanwhile; the form offers the kept people, not only the speakers of
  kept words

## Non-goals

- Changes of people without a network, and a new person without a network. S6 (VKB-136) is
  postponed, and its rules for repeated changes would be needed here too.
- Joining two people into one, photos of people, a page with all the words of one person.
- The row of avatars on the profile tab. It belongs to the rest of that design.
- Bringing back a removed person together with their words.
- Changing a word of a removed speaker to "You". Another speaker can be chosen.

## Impact

- API: `PATCH` and `DELETE /api/speakers/:id`; a word count in `GET /api/speakers`; an optional
  `speaker` in the body of `POST /api/entries`. No migration of the database.
- Server: `server/domain/speakers.ts`, `server/domain/entries.ts`.
- Client: `pages/people.vue`, `components/people/`, `components/compose/`,
  `composables/useWords.ts`, `utils/word-store.ts`, `shared/app-screens.ts`.
- Release: on `dev` first. A removal rewrites many words, and it cannot be undone.
