import { z } from 'zod';
import { updateSpeaker } from '~/server/domain/speakers';
import { requireUser } from '~/server/utils/auth';
import { toHttpError } from '~/server/utils/http-errors';
import { PersonPatchBody, toSpeakerPatch } from '~/server/utils/person-body';
import { toSpeakerView } from '~/server/utils/speaker-view';

const Params = z.object({ id: z.guid() });

export default defineEventHandler(async (event) => {
  const { user } = await requireUser(event);
  const { id } = await getValidatedRouterParams(event, (data) =>
    Params.parse(data),
  );
  const body = await readValidatedBody(event, (data) =>
    PersonPatchBody.parse(data),
  );

  let speaker;
  try {
    speaker = await updateSpeaker(user.id, id, toSpeakerPatch(body));
  } catch (error) {
    throw toHttpError(error);
  }

  setResponseHeader(event, 'Cache-Control', 'no-store');
  return { speaker: toSpeakerView(speaker) };
});
