import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  canOpenApp,
  forgetDeviceSession,
  noteStorageChange,
  readDeviceSession,
  readSessionRevision,
  rememberLeaving,
  rememberSignedIn,
  rememberSignedOut,
  rememberSignOutAccepted,
} from '../../utils/device-session';

const originalStorage = globalThis.localStorage;

const useStorage = (storage: object) => {
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
};

beforeEach(() => {
  const values = new Map<string, string>();
  useStorage({
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});

afterEach(() => useStorage(originalStorage));

describe('the remembered session', () => {
  test('is unknown at first, and for a value the app never writes', () => {
    expect(readDeviceSession()).toBeNull();
    localStorage.setItem('vocabu-session', 'maybe');
    expect(readDeviceSession()).toBeNull();
  });

  test('a waiting sign-out ends only when the server accepts it', () => {
    rememberLeaving();
    rememberSignedIn();
    rememberSignedOut();
    forgetDeviceSession();
    expect(readDeviceSession()).toBe('leaving');

    rememberSignOutAccepted();
    expect(readDeviceSession()).toBe('out');
  });

  test('an accepted sign-out does not end a newer session', () => {
    rememberSignedIn();
    rememberSignOutAccepted();
    expect(readDeviceSession()).toBe('in');
  });
});

describe('the revision', () => {
  test('changes although the value ends where it started', () => {
    rememberSignedIn();
    const atStart = readSessionRevision();
    rememberSignedOut();
    rememberSignedIn();
    expect(readDeviceSession()).toBe('in');
    expect(readSessionRevision()).not.toBe(atStart);
  });

  test('does not change when nothing new is learned', () => {
    rememberSignedIn();
    const atStart = readSessionRevision();
    rememberSignedIn();
    noteStorageChange('vocabu-theme');
    expect(readSessionRevision()).toBe(atStart);
  });

  test('changes when another tab changes the value', () => {
    const atStart = readSessionRevision();
    noteStorageChange('vocabu-session');
    expect(readSessionRevision()).not.toBe(atStart);
  });
});

describe('who goes where', () => {
  test.each([
    ['in', 'unknown', true, true],
    ['in', 'session', true, true],
    ['in', 'none', false, false],
    ['out', 'unknown', false, false],
    ['out', 'session', true, true],
    ['out', 'none', false, false],
    [null, 'unknown', false, true],
    [null, 'session', true, true],
    [null, 'none', false, false],
    ['leaving', 'unknown', false, false],
    ['leaving', 'session', false, false],
  ] as const)(
    'remembered %p and answer %p: launch %p, screen %p',
    (session, probe, launch, screen) => {
      expect(canOpenApp(session, probe, 'launch')).toBe(launch);
      expect(canOpenApp(session, probe, 'screen')).toBe(screen);
    },
  );
});

// Last: blocked storage switches the module to its own memory for good.
test('a sign-out holds in the page when storage is blocked', () => {
  const refuse = () => {
    throw new Error('blocked');
  };
  useStorage({ getItem: refuse, setItem: refuse, removeItem: refuse });

  rememberLeaving();
  rememberSignedIn();

  expect(readDeviceSession()).toBe('leaving');
});
