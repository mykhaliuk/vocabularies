// Client-side session probe (VKB-70 follow-up). The session cookie is
// httpOnly, so the client cannot read it — ask the server instead. This is used
// ONLY to choose a destination (app vs sign-in screen), never to gate access or
// to authorize anything: the server remains the sole authority on every
// request.
//
// The result is deliberately THREE-valued. "Signed out" and "could not tell"
// are different answers: a 401 is the server saying no, while a timeout,
// offline radio, DNS failure or 5xx says nothing at all. Collapsing them cost a
// signed-in user their session — the caller suppressed a later retry on what it
// took to be a definite negative. For `unknown`, the last answer that this
// device remembers decides (utils/device-session.ts, ADR-0023).
import { PWA_API_CACHE } from '~/shared/pwa-caches';
import type { ProbeResult } from '~/utils/device-session';

const PROBE_TIMEOUT_MS = 3000;
const SIGN_OUT_TIMEOUT_MS = 10_000;

// The worker of the previous version still fills this cache.
const deleteSavedAnswers = async () => {
  if (typeof caches !== 'undefined') await caches.delete(PWA_API_CACHE);
};

const eraseWordsThenMoments = async (eraseNote: string) => {
  await eraseKeptWords(eraseNote);
  await sweepMoments();
};

// `eraseNote` comes from oweErase(), which must run before the session changes.
export const purgePrivateData = async (eraseNote: string) => {
  const results = await Promise.allSettled([
    eraseWordsThenMoments(eraseNote),
    deleteSavedAnswers(),
    forgetKeptPhoto(),
    forgetSentRecordings(),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('[session] removal of private data failed', result.reason);
    }
  }
};

export const endSessionOnDevice = async () => {
  const eraseNote = oweErase();
  rememberSignedOut();
  await purgePrivateData(eraseNote);
};

// The purge is for a new sign-in: an answer that was still travelling when the
// last person signed out can enter the cache after their own purge.
export const confirmSessionOnDevice = async () => {
  if (readDeviceSession() === 'in') return;
  const eraseNote = oweErase();
  rememberSignedIn();
  await purgePrivateData(eraseNote);
};

export const startSessionOnDevice = async () => {
  const eraseNote = oweErase();
  rememberNewSession();
  await purgePrivateData(eraseNote);
};

const sendSignOut = async (): Promise<boolean> => {
  try {
    await $fetch('/api/auth/logout', {
      method: 'POST',
      timeout: SIGN_OUT_TIMEOUT_MS,
    });
    rememberSignOutAccepted();
    return true;
  } catch (error) {
    console.error('[session] sign-out not delivered', error);
    return false;
  }
};

let signOutDelivery: Promise<boolean> | null = null;

// True when no sign-out waits for the server.
export const deliverSignOut = (): Promise<boolean> => {
  if (readDeviceSession() !== 'leaving') return Promise.resolve(true);
  if (!signOutDelivery) {
    signOutDelivery = sendSignOut().finally(() => {
      signOutDelivery = null;
    });
  }
  return signOutDelivery;
};

// Exactly one probe may be in flight; concurrent callers share it. Cleared on
// settle, so this collapses overlapping probes without ever caching a resolved
// value — a cached value could go stale across a real session change.
let inFlight: Promise<ProbeResult> | null = null;

// Single-use hint from the standalone landing to the /login guard, set ONLY on
// a definite `none`, so /login does not re-probe an endpoint that just answered
// 401. An `unknown` must never set it: suppressing that retry is exactly what
// strands a signed-in user on the sign-in form.
let signedOutHandoff = false;

// The bound must hold on every engine. ofetch implements `timeout` with its own
// AbortController + setTimeout, so it works where AbortSignal.timeout does not
// exist (iOS <= 15) — but it applies the timeout ONLY when no `signal` is given,
// so passing a signal here would silently disable it. `retry: false` matters
// just as much: ofetch retries a GET once by default and does not classify a
// TimeoutError as an abort, so leaving retry on would make the worst case two
// full timeouts instead of one.
//
// plugins/session.client.ts records each answer before it arrives here, and it
// ignores a late one. An answer that the record does not agree with is late.
const runProbe = async (): Promise<ProbeResult> => {
  try {
    await $fetch('/api/me', {
      credentials: 'include',
      timeout: PROBE_TIMEOUT_MS,
      retry: false,
    });
    return readDeviceSession() === 'in' ? 'session' : 'unknown';
  } catch (error) {
    // ofetch reads `status` off the response; a transport failure (timeout,
    // offline, DNS) has no response at all, so it is undefined — unknown, not a
    // rejection.
    const status = (error as { status?: number })?.status;
    const isRefused = status === 401 && readDeviceSession() === 'out';
    return isRefused ? 'none' : 'unknown';
  }
};

export const probeSession = (): Promise<ProbeResult> => {
  if (!import.meta.client) return Promise.resolve('unknown');
  if (!inFlight) {
    inFlight = runProbe();
    void inFlight.finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
};

export const markSignedOutHandoff = (): void => {
  signedOutHandoff = true;
};

export const takeSignedOutHandoff = (): boolean => {
  const handed = signedOutHandoff;
  signedOutHandoff = false;
  return handed;
};
