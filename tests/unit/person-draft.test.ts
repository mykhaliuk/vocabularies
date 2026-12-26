import { beforeEach, expect, test } from 'bun:test';
import { computed, ref, watch } from 'vue';

Object.assign(globalThis, { computed, ref, watch });
const { usePersonDraft } = await import('../../composables/usePersonDraft');

let draft: ReturnType<typeof usePersonDraft>;

beforeEach(() => {
  draft = usePersonDraft();
  draft.name.value = 'Nico';
});

test('the same text keeps its id, and another text gets another one', () => {
  const id = draft.readId();
  expect(draft.readId()).toBe(id);

  draft.name.value = 'Theo';

  expect(draft.readId()).not.toBe(id);
});

test.each([
  ['', true],
  ['2020-02-29', true],
  ['202020-02-29', false],
])('a birthday %j can be sent: %j', (birthday, canSend) => {
  draft.birthday.value = birthday;
  expect(draft.canSend.value).toBe(canSend);
});
