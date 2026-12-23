import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  canOpenApp,
  isDeviceSessionChange,
  noteOutsideChange,
  readDeviceSession,
  readSessionRevision,
  rememberLeaving,
  rememberNewSession,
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
    expect(readDeviceSession()).toBe('leaving');

    rememberSignOutAccepted();
    expect(readDeviceSession()).toBe('out');
  });

  test('a new session wins over a waiting sign-out', () => {
    rememberLeaving();
    rememberNewSession();
    expect(readDeviceSession()).toBe('in');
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
    expect(readSessionRevision()).toBe(atStart);
  });

  test('changes when another tab changes the value', () => {
    const atStart = readSessionRevision();
    noteOutsideChange();
    expect(readSessionRevision()).not.toBe(atStart);
  });
});

test('only its own key, or a full clear, is a change of the session', () => {
  expect(isDeviceSessionChange('vocabu-session')).toBe(true);
  expect(isDeviceSessionChange(null)).toBe(true);
  expect(isDeviceSessionChange('vocabu-theme')).toBe(false);
});

describe('who goes where', () => {
  test.each([
    ['in', 'unknown', true, true],
    ['in', 'none', false, false],
    ['out', 'unknown', false, false],
    ['out', 'session', true, true],
    [null, 'unknown', false, true],
    ['leaving', 'unknown', false, false],
  ] as const)(
    'remembered %p and answer %p: launch %p, screen %p',
    (session, probe, launch, screen) => {
      expect(canOpenApp(session, probe, 'launch')).toBe(launch);
      expect(canOpenApp(session, probe, 'screen')).toBe(screen);
    },
  );
});

const refuse = () => {
  throw new Error('blocked');
};

// Last: storage that refuses a write switches the module to its own memory.
test('a sign-out holds in the page when storage is full', () => {
  useStorage({ getItem: () => 'in', setItem: refuse });

  rememberLeaving();
  rememberSignedIn();

  expect(readDeviceSession()).toBe('leaving');
});
