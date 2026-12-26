import { expect, test } from 'bun:test';
import { mergePeople } from '../../utils/merge-people';

const person = (id: string, name = id) => ({ id, name });

test('people keep their place, get new values, leave and come last', () => {
  const shown = [person('mira'), person('dad'), person('theo')];
  const present = [person('nico'), person('theo'), person('mira', 'Mirabelle')];

  expect(mergePeople(shown, present)).toEqual([
    person('mira', 'Mirabelle'),
    person('theo'),
    person('nico'),
  ]);
});

test('the chosen person stays, although the list does not have them', () => {
  const shown = [person('mira'), person('dad')];

  expect(mergePeople(shown, [], 'dad')).toEqual([person('dad')]);
});
