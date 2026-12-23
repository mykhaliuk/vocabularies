import { endSession } from '~/server/domain/auth';
import { clearSessionCookie, getSessionCookieName } from '~/server/utils/auth';
import { verifySession } from '~/server/utils/session-jwt';

const readSessionId = async (jwt: string): Promise<string | null> => {
  try {
    return await verifySession(jwt);
  } catch {
    // An invalid or expired JWT has no session to end.
    return null;
  }
};

export default defineEventHandler(async (event) => {
  const jwt = getCookie(event, getSessionCookieName());

  if (jwt) {
    // A failed delete must not answer ok: the client then stops sending the
    // sign-out, and the session stays valid.
    const sessionId = await readSessionId(jwt);
    if (sessionId !== null) await endSession(sessionId);
  }

  clearSessionCookie(event);
  setResponseHeader(event, 'Cache-Control', 'no-store');
  return { ok: true };
});
