import { listSpeakers } from '~/server/domain/speakers';
import { requireUser } from '~/server/utils/auth';
import { toPersonView } from '~/server/utils/speaker-view';
import type { PeopleResponse } from '~/server/utils/speaker-view';

export default defineEventHandler(async (event): Promise<PeopleResponse> => {
  const { user } = await requireUser(event);
  const people = await listSpeakers(user.id);
  setResponseHeader(event, 'Cache-Control', 'no-store');
  return { speakers: people.map(toPersonView) };
});
