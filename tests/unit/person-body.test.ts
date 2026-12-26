import { expect, test } from 'bun:test';
import { toSpeakerPatch } from '../../server/utils/person-body';

test.each([
  [{ name: 'Mira' }, { name: 'Mira' }],
  [{ rel: '' }, { rel: null }],
  [{ birthday: null }, { birthday: null }],
])('the body %j changes %j and nothing else', (body, patch) => {
  expect(toSpeakerPatch(body)).toEqual(patch);
});
