import { z } from 'zod';
import { speakerTone } from '../../db/schema/speakers';
import { PERSON_NAME_MAX, PERSON_REL_MAX } from '../../shared/person-limits';
import { isValidIsoDate } from '../../shared/speaker-age';
import type { SpeakerPatch } from '../domain/speakers';

export const PersonName = z.string().trim().min(1).max(PERSON_NAME_MAX);
export const PersonRel = z.string().trim().max(PERSON_REL_MAX);
export const PersonBirthday = z.string().refine(isValidIsoDate);

export const WrittenSpeaker = z.object({
  name: PersonName,
  tone: z.enum(speakerTone.enumValues),
});

export const PersonPatchBody = z
  .object({
    name: PersonName.optional(),
    rel: PersonRel.nullable().optional(),
    birthday: PersonBirthday.nullable().optional(),
  })
  .strict()
  .refine(
    (patch) => Object.keys(patch).length > 0,
    'at least one field is required',
  );

export const toSpeakerPatch = (
  body: z.infer<typeof PersonPatchBody>,
): SpeakerPatch => {
  const patch: SpeakerPatch = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.rel !== undefined) patch.rel = body.rel || null;
  if (body.birthday !== undefined) patch.birthday = body.birthday;
  return patch;
};
