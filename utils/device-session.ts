// What this device remembers about the session, so that a launch without an
// answer from the server knows where to go (ADR-0023). It holds no identity and
// it grants nothing: the server authorises every request.

const STORAGE_KEY = 'vocabu-session';
const DEVICE_SESSIONS = ['in', 'out', 'leaving'] as const;

// 'leaving': the person signed out, and the server does not know it yet.
export type DeviceSession = (typeof DEVICE_SESSIONS)[number];
export type ProbeResult = 'session' | 'none' | 'unknown';

const isDeviceSession = (value: string | null): value is DeviceSession =>
  (DEVICE_SESSIONS as readonly (string | null)[]).includes(value);

// Storage can be blocked. The page then remembers for itself, so a sign-out
// without a network still holds until the app is closed.
let isStorageBlocked = false;
let remembered: DeviceSession | null = null;

let revision = 0;

export const readDeviceSession = (): DeviceSession | null => {
  if (isStorageBlocked) return remembered;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isDeviceSession(stored) ? stored : null;
  } catch {
    // The default above answers for blocked storage.
    return remembered;
  }
};

const writeDeviceSession = (next: DeviceSession) => {
  if (readDeviceSession() === next) return;
  revision += 1;
  remembered = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // `remembered` answers from now on.
    isStorageBlocked = true;
  }
};

// Comparing values is not enough to find a late answer: one person can sign out
// and another sign in while it travels, and both read 'in'.
export const readSessionRevision = () => revision;

export const noteOutsideChange = () => {
  revision += 1;
};

// A null key means that all of the storage was cleared.
export const isDeviceSessionChange = (key: string | null) =>
  key === STORAGE_KEY || key === null;

export const isSignedOut = (session: string | null) =>
  session === 'out' || session === 'leaving';

// Only an accepted sign-out ends 'leaving'.
export const rememberSignedIn = () => {
  if (readDeviceSession() !== 'leaving') writeDeviceSession('in');
};

export const rememberSignedOut = () => {
  if (readDeviceSession() !== 'leaving') writeDeviceSession('out');
};

// A new session replaced the cookie, so the old sign-out has nothing left to end.
// Through 'out', so that a tab of the last person sees a change and closes.
export const rememberNewSession = () => {
  writeDeviceSession('out');
  writeDeviceSession('in');
};

export const rememberLeaving = () => writeDeviceSession('leaving');

export const rememberSignOutAccepted = () => {
  if (readDeviceSession() === 'leaving') writeDeviceSession('out');
};

// A screen of the app opens on a device that knows nothing, because its own
// requests ask the server. A launch from the home screen goes to sign-in.
export const canOpenApp = (
  session: DeviceSession | null,
  probe: ProbeResult,
  entry: 'launch' | 'screen',
): boolean => {
  if (session === 'leaving' || probe === 'none') return false;
  if (probe === 'session' || session === 'in') return true;
  return session === null && entry === 'screen';
};
