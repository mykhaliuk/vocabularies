import { OWNER_HEADER, OWNER_MISMATCH, hashOwner } from '~/shared/entry-owner';
import type { H3Event } from 'h3';
import type { AuthUser } from './auth';

export const requireNamedOwner = async (event: H3Event, user: AuthUser) => {
  const named = getRequestHeader(event, OWNER_HEADER);
  if (named === undefined || named === (await hashOwner(user.email))) return;
  throw createError({
    statusCode: 409,
    statusMessage: 'the request names another account',
    data: { code: OWNER_MISMATCH },
  });
};
