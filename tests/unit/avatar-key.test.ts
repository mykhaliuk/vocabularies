import { describe, expect, test } from 'bun:test';
import { avatarIdFromKey, mintAvatarKey } from '../../server/utils/avatar-key';

describe('avatarIdFromKey', () => {
  test('gives the part that names one upload', () => {
    expect(avatarIdFromKey('avatars/user-1/a_B-9.png')).toBe('a_B-9');
  });

  test('differs between two uploads of one person', () => {
    const first = avatarIdFromKey(mintAvatarKey('user-1', 'image/png'));
    const second = avatarIdFromKey(mintAvatarKey('user-1', 'image/png'));
    expect(first).not.toBe(second);
  });
});
