import { z } from 'zod';
import { removeSpeaker } from '~/server/domain/speakers';
import { requireUser } from '~/server/utils/auth';
import { toHttpError } from '~/server/utils/http-errors';

const Params = z.object({ id: z.guid() });

export default defineEventHandler(async (event) => {
  const { user } = await requireUser(event);
  const { id } = await getValidatedRouterParams(event, (data) =>
    Params.parse(data),
  );

  try {
    await removeSpeaker(user.id, id);
  } catch (error) {
    throw toHttpError(error);
  }

  setResponseStatus(event, 204);
  return null;
});
