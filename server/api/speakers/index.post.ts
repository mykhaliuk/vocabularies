import { z } from 'zod';
import { createSpeaker } from '~/server/domain/speakers';
import { requireUser } from '~/server/utils/auth';
import { toHttpError } from '~/server/utils/http-errors';
import {
  PersonBirthday,
  PersonName,
  PersonRel,
} from '~/server/utils/person-body';
import { toSpeakerView } from '~/server/utils/speaker-view';

const Body = z.object({
  id: z.guid().optional(),
  name: PersonName,
  rel: PersonRel.optional(),
  birthday: PersonBirthday.optional(),
});

export default defineEventHandler(async (event) => {
  const { user } = await requireUser(event);
  const body = await readValidatedBody(event, (data) => Body.parse(data));

  let speaker;
  try {
    speaker = await createSpeaker(user.id, {
      id: body.id ?? null,
      name: body.name,
      rel: body.rel || null,
      birthday: body.birthday || null,
    });
  } catch (error) {
    throw toHttpError(error);
  }

  setResponseStatus(event, 201);
  setResponseHeader(event, 'Cache-Control', 'no-store');
  return { speaker: toSpeakerView(speaker) };
});
