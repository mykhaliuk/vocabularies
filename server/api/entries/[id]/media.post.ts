import { z } from 'zod';
import { attachEntryMedia, attachWaitingMedia } from '~/server/domain/entries';
import { requireUser } from '~/server/utils/auth';
import { requireNamedOwner } from '~/server/utils/entry-owner';
import { toMediaView } from '~/server/utils/entry-view';
import { toHttpError } from '~/server/utils/http-errors';
import {
  ALLOWED_MEDIA_CONTENT_TYPES,
  MAX_ORIGINAL_BYTES,
  MEDIA_ID_PATTERN,
} from '~/server/utils/media-key';
import { checkMediaUploadRateLimit } from '~/server/utils/ratelimit';

const Params = z.object({ id: z.guid() });

const Body = z.object({
  contentType: z.enum([...ALLOWED_MEDIA_CONTENT_TYPES] as [
    string,
    ...string[],
  ]),
  sizeBytes: z.number().int().positive().max(MAX_ORIGINAL_BYTES),
  mediaId: z.string().regex(MEDIA_ID_PATTERN).optional(),
});

export default defineEventHandler(async (event) => {
  const { user } = await requireUser(event);
  const { id } = await getValidatedRouterParams(event, (data) =>
    Params.parse(data),
  );

  const body = await readValidatedBody(event, (data) => Body.parse(data));

  await requireNamedOwner(event, user);

  const allowed = await checkMediaUploadRateLimit(user.id);
  if (!allowed) {
    throw createError({ statusCode: 429, statusMessage: 'too many uploads' });
  }

  const { mediaId, ...input } = body;
  let attached;
  try {
    attached = mediaId
      ? await attachWaitingMedia(user, id, input, mediaId)
      : await attachEntryMedia(user, id, input);
  } catch (error) {
    throw toHttpError(error);
  }

  setResponseStatus(event, 201);
  setResponseHeader(event, 'Cache-Control', 'no-store');
  return { media: toMediaView(attached.media), upload: attached.upload };
});
