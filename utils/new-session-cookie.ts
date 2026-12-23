import { NEW_SESSION_COOKIE } from '~/shared/new-session';

// Not useCookie: it writes nothing when it saw no cookie at setup, and the
// cookie can arrive later, from a link in another tab.
export const takeNewSessionCookie = (): boolean => {
  const isPresent = document.cookie
    .split('; ')
    .some((pair) => pair.startsWith(`${NEW_SESSION_COOKIE}=`));
  if (isPresent) {
    // oxlint-disable-next-line no-document-cookie
    document.cookie = `${NEW_SESSION_COOKIE}=; path=/; max-age=0`;
  }
  return isPresent;
};
