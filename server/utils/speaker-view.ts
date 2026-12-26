import type {
  SpeakerRow,
  SpeakerWithWordCount,
} from '~/server/domain/speakers';
import type { SpeakerTone } from '~/db/schema/speakers';

export interface SpeakerView {
  id: string;
  name: string;
  rel: string | null;
  birthday: string | null;
  tone: SpeakerTone;
}

export interface PersonView extends SpeakerView {
  wordCount: number;
}

export interface PeopleResponse {
  speakers: PersonView[];
}

export const toSpeakerView = (row: SpeakerRow): SpeakerView => ({
  id: row.id,
  name: row.name,
  rel: row.rel,
  birthday: row.birthday,
  tone: row.tone,
});

export const toPersonView = ({
  speaker,
  wordCount,
}: SpeakerWithWordCount): PersonView => ({
  ...toSpeakerView(speaker),
  wordCount,
});
