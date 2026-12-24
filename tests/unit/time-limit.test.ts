import { expect, test } from 'bun:test';
import { waitAtMost } from '~/utils/time-limit';

test('the wait ends without the work', async () => {
  const never = new Promise(() => {});

  expect(await waitAtMost(never, 10)).toBeUndefined();
}, 1000);
