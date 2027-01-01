import { afterEach, describe, expect, test } from 'bun:test';
import { isInvitedAddress } from '../../server/utils/signin-invites';

const savedList = process.env.SIGNIN_INVITED_EMAILS;
const savedStage = process.env.APP_ENV;

const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

const configure = (stage: string, list: string | undefined) => {
  process.env.APP_ENV = stage;
  restore('SIGNIN_INVITED_EMAILS', list);
};

afterEach(() => {
  restore('SIGNIN_INVITED_EMAILS', savedList);
  restore('APP_ENV', savedStage);
});

describe('the list of invited addresses', () => {
  test('an address on the list is invited', () => {
    configure('production', 'mira@example.com,theo@example.com');

    expect(isInvitedAddress('theo@example.com')).toBe(true);
  });

  test('an address that is not on the list is not invited', () => {
    configure('production', 'mira@example.com');

    expect(isInvitedAddress('dad@example.com')).toBe(false);
  });

  test('the list ignores the case of its addresses', () => {
    configure('production', 'Mira@Example.com,theo@example.com');

    expect(isInvitedAddress('mira@example.com')).toBe(true);
  });

  test('the star alone, with spaces around it, invites each address', () => {
    configure('production', ' * ');

    expect(isInvitedAddress('anybody@example.com')).toBe(true);
  });

  test('the list takes a semicolon and a new line between addresses', () => {
    configure(
      'production',
      'mira@example.com;theo@example.com\nnana@example.com',
    );

    expect(isInvitedAddress('theo@example.com')).toBe(true);
  });

  test('a star in a list of addresses invites nobody else', () => {
    configure('production', '* mira@example.com');

    expect(isInvitedAddress('anybody@example.com')).toBe(false);
  });

  test('a stage that is not production invites each address with an empty setting', () => {
    configure('local', '');

    expect(isInvitedAddress('anybody@example.com')).toBe(true);
  });

  test('production without the setting invites nobody', () => {
    configure('production', undefined);

    expect(isInvitedAddress('anybody@example.com')).toBe(false);
  });
});
