import { z } from 'zod';
import { confirmMediaUpload, getOwnMedia } from '~/server/domain/media';
import { requireUser } from '~/server/utils/auth';
import { requireNamedOwner } from '~/server/utils/entry-owner';
import { toHttpError } from '~/server/utils/http-errors';
import {
  MAX_ORIGINAL_BYTES,
  contentTypeMatchesKey,
  parseOriginalKey,
} from '~/server/utils/media-key';
import { headObject, isNotFoundError } from '~/server/utils/storage';

const Body = z.object({
  key: z.string(),
});

export default defineEventHandler(async (event) => {
  const { user } = await requireUser(event);
  const body = await readValidatedBody(event, (data) => Body.parse(data));

  await requireNamedOwner(event, user);

  let parsed;
  try {
    parsed = parseOriginalKey(body.key, user.id);
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'invalid media key' });
  }

  try {
    await getOwnMedia(user.id, parsed.mediaId);
  } catch (error) {
    throw toHttpError(error);
  }

  let head;
  try {
    head = await headObject(parsed.key, 'originals');
  } catch (error) {
    if (isNotFoundError(error)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'original not found',
      });
    }
    console.error('[media.confirm] HeadObject failed', {
      key: parsed.key,
      error,
    });
    throw createError({
      statusCode: 503,
      statusMessage: 'storage unavailable',
      cause: error,
    });
  }

  // The presigned signature already pins Content-Type and Content-Length;
  // re-checking here guards against presign-flow drift, not the client.
  // Match by extension family, not exact MIME — .m4a legitimately arrives
  // as audio/mp4 OR audio/x-m4a depending on the uploader.
  if (!contentTypeMatchesKey(parsed.key, head.ContentType)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'content type mismatch',
    });
  }
  const sizeBytes = Number(head.ContentLength ?? 0);
  if (sizeBytes === 0 || sizeBytes > MAX_ORIGINAL_BYTES) {
    throw createError({ statusCode: 400, statusMessage: 'size out of range' });
  }

  let confirmed;
  try {
    confirmed = await confirmMediaUpload(user.id, parsed.mediaId, parsed.key);
  } catch (error) {
    throw toHttpError(error);
  }

  setResponseHeader(event, 'Cache-Control', 'no-store');
  return {
    mediaId: parsed.mediaId,
    status: confirmed.status,
    transport: confirmed.transport,
  };
});
