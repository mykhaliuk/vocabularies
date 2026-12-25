import { z } from 'zod';
import { removeEntryMedia, removeNamedMedia } from '~/server/domain/entries';
import { requireUser } from '~/server/utils/auth';
import { requireNamedOwner } from '~/server/utils/entry-owner';
import { toHttpError } from '~/server/utils/http-errors';
import { MEDIA_ID_PATTERN } from '~/server/utils/media-key';

const Params = z.object({ id: z.guid() });

const Query = z.object({
  mediaId: z.string().regex(MEDIA_ID_PATTERN).optional(),
});

export default defineEventHandler(async (event) => {
  const { user } = await requireUser(event);
  const { id } = await getValidatedRouterParams(event, (data) =>
    Params.parse(data),
  );

  const { mediaId } = await getValidatedQuery(event, (data) =>
    Query.parse(data),
  );
  await requireNamedOwner(event, user);

  try {
    if (mediaId) await removeNamedMedia(user.id, id, mediaId);
    else await removeEntryMedia(user.id, id);
  } catch (error) {
    throw toHttpError(error);
  }

  setResponseStatus(event, 204);
  return null;
});
