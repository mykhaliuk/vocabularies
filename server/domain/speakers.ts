import { and, desc, eq, sql } from 'drizzle-orm';
import { entries } from '~/db/schema/entries';
import { speakers, speakerTone } from '~/db/schema/speakers';
import { useDb } from '~/server/utils/db';
import { DOMAIN_ERROR_CODES, DomainError } from './errors';
import type { InferSelectModel } from 'drizzle-orm';

export type SpeakerRow = InferSelectModel<typeof speakers>;

export interface SpeakerInput {
  name: string;
  rel: string | null;
  birthday: string | null;
}

export type SpeakerPatch = Partial<SpeakerInput>;

export interface NewSpeaker extends SpeakerInput {
  id: string | null;
}

export interface SpeakerWithWordCount {
  speaker: SpeakerRow;
  wordCount: number;
}

const TONE_CYCLE = speakerTone.enumValues;

const createNotFoundError = () =>
  new DomainError(DOMAIN_ERROR_CODES.speakerNotFound, 'speaker not found');

const isOwnSpeaker = (ownerId: string, speakerId: string) =>
  and(eq(speakers.id, speakerId), eq(speakers.ownerId, ownerId));

export const listSpeakers = async (
  ownerId: string,
): Promise<SpeakerWithWordCount[]> =>
  useDb()
    .select({
      speaker: speakers,
      wordCount: sql<number>`count(${entries.id})::int`,
    })
    .from(speakers)
    .leftJoin(
      entries,
      and(eq(entries.sid, speakers.id), eq(entries.ownerId, speakers.ownerId)),
    )
    .where(eq(speakers.ownerId, ownerId))
    .groupBy(speakers.id)
    .orderBy(
      sql`max(${entries.createdAt}) DESC NULLS LAST`,
      desc(speakers.createdAt),
    );

export const createSpeaker = async (
  ownerId: string,
  { id, name, rel, birthday }: NewSpeaker,
): Promise<SpeakerRow> => {
  const db = useDb();
  const [counted] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(speakers)
    .where(eq(speakers.ownerId, ownerId));
  const tone = TONE_CYCLE[(counted?.count ?? 0) % TONE_CYCLE.length] ?? 'rose';

  const [row] = await db
    .insert(speakers)
    .values({
      id: id ?? undefined,
      ownerId,
      name,
      rel,
      birthday,
      tone,
    })
    .onConflictDoNothing({ target: speakers.id })
    .returning();
  if (row) return row;
  if (id) return getOwnSpeaker(ownerId, id);
  throw new Error('[domain.speakers] insert returned no row');
};

export const updateSpeaker = async (
  ownerId: string,
  speakerId: string,
  patch: SpeakerPatch,
): Promise<SpeakerRow> => {
  const [row] = await useDb()
    .update(speakers)
    .set({ ...patch, updatedAt: new Date() })
    .where(isOwnSpeaker(ownerId, speakerId))
    .returning();
  if (!row) throw createNotFoundError();
  return row;
};

export const removeSpeaker = async (
  ownerId: string,
  speakerId: string,
): Promise<void> => {
  await useDb().transaction(async (tx) => {
    const [speaker] = await tx
      .select({ name: speakers.name, tone: speakers.tone })
      .from(speakers)
      .where(isOwnSpeaker(ownerId, speakerId))
      .for('update');
    if (!speaker) throw createNotFoundError();
    await tx
      .update(entries)
      .set({ sid: null, speaker: speaker.name, tone: speaker.tone })
      .where(and(eq(entries.ownerId, ownerId), eq(entries.sid, speakerId)));
    await tx.delete(speakers).where(isOwnSpeaker(ownerId, speakerId));
  });
};

export const findOwnSpeaker = async (
  ownerId: string,
  speakerId: string,
): Promise<SpeakerRow | null> => {
  const [row] = await useDb()
    .select()
    .from(speakers)
    .where(isOwnSpeaker(ownerId, speakerId))
    .limit(1);
  return row ?? null;
};

export const getOwnSpeaker = async (
  ownerId: string,
  speakerId: string,
): Promise<SpeakerRow> => {
  const row = await findOwnSpeaker(ownerId, speakerId);
  if (!row) throw createNotFoundError();
  return row;
};
