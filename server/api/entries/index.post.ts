import { z } from 'zod';
import { createEntry } from '~/server/domain/entries';
import { requireUser } from '~/server/utils/auth';
import { requireNamedOwner } from '~/server/utils/entry-owner';
import { SaidAt } from '~/server/utils/entry-patch';
import { toEntryView, toMediaView } from '~/server/utils/entry-view';
import { toHttpError } from '~/server/utils/http-errors';
import { WrittenSpeaker } from '~/server/utils/person-body';
import {
  ALLOWED_MEDIA_CONTENT_TYPES,
  MAX_ORIGINAL_BYTES,
} from '~/server/utils/media-key';
import { checkMediaUploadRateLimit } from '~/server/utils/ratelimit';
import { GLOSS_MAX, STORY_MAX, WORD_MAX } from '~/shared/entry-limits';

const MediaDecl = z.object({
  contentType: z.enum([...ALLOWED_MEDIA_CONTENT_TYPES] as [
    string,
    ...string[],
  ]),
  sizeBytes: z.number().int().positive().max(MAX_ORIGINAL_BYTES),
});

const Body = z
  .object({
    id: z.guid().optional(),
    word: z.string().trim().min(1).max(WORD_MAX),
    gloss: z.string().trim().max(GLOSS_MAX).optional(),
    sid: z.guid().optional(),
    speaker: WrittenSpeaker.optional(),
    story: z.string().trim().max(STORY_MAX).optional(),
    saidAt: SaidAt.optional(),
    collection: z.string().trim().max(200).optional(),
    media: MediaDecl.optional(),
  })
  .refine(
    ({ id, media }) => id === undefined || media === undefined,
    'a word with media cannot bring its own id',
  );

export default defineEventHandler(async (event) => {
  const { user } = await requireUser(event);
  const body = await readValidatedBody(event, (data) => Body.parse(data));

  await requireNamedOwner(event, user);

  if (body.media) {
    const allowed = await checkMediaUploadRateLimit(user.id);
    if (!allowed) {
      throw createError({ statusCode: 429, statusMessage: 'too many uploads' });
    }
  }

  const input = {
    id: body.id ?? null,
    word: body.word,
    gloss: body.gloss || null,
    sid: body.sid || null,
    writtenSpeaker: body.speaker ?? null,
    story: body.story || null,
    saidAt: body.saidAt ?? null,
    collection: body.collection || null,
  };

  let created;
  try {
    created = await createEntry(user, input, body.media ?? null);
  } catch (error) {
    throw toHttpError(error);
  }

  setResponseStatus(event, 201);
  setResponseHeader(event, 'Cache-Control', 'no-store');
  return {
    entry: toEntryView(created.entry, created.speaker),
    media: created.media ? toMediaView(created.media) : null,
    upload: created.upload,
  };
});
