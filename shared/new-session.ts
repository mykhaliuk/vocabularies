// The server sets this cookie when a magic link signs a person in. The page can
// read it, so the device learns that the session is new even if the link was
// requested on another device (ADR-0023). It holds no identity.
export const NEW_SESSION_COOKIE = 'vocabu-new-session';
export const NEW_SESSION_COOKIE_TTL_SEC = 300;
