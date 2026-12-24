import { afterEach, expect, test } from 'bun:test';
import { toLocalDay } from '~/utils/local-day';

const realZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

afterEach(() => {
  process.env.TZ = realZone;
});

test.each([
  ['Pacific/Kiritimati', '2026-01-03'],
  ['Pacific/Pago_Pago', '2026-01-01'],
])('in %s the day is the one on the wall', (zone, day) => {
  process.env.TZ = zone;

  expect(toLocalDay(new Date('2026-01-02T10:30:00Z'))).toBe(day);
});
