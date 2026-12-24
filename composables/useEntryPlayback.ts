import type {
  EntryDetailResponse,
  MediaPlaybackUrls,
} from '~/server/utils/entry-view';

const CACHE_LIMIT = 100;
const RESOLVE_TIMEOUT_MS = 10_000;
const urlsByMoment = new Map<string, MediaPlaybackUrls>();

export type ResolvedPlayback =
  | MediaPlaybackUrls
  | { failure: 'no-answer' | 'refused' };

const rememberAsNewest = ({ media, playback }: EntryDetailResponse) => {
  if (!media || !playback) return;
  urlsByMoment.delete(media.mediaId);
  urlsByMoment.set(media.mediaId, playback);
  if (urlsByMoment.size > CACHE_LIMIT) {
    const oldest = urlsByMoment.keys().next();
    if (!oldest.done) urlsByMoment.delete(oldest.value);
  }
};

export const useEntryPlayback = () => {
  const primePlayback = (answer: EntryDetailResponse) => {
    if (import.meta.client) rememberAsNewest(answer);
  };

  const resolvePlayback = async (
    entryId: string,
    mediaId: string,
    isFresh: boolean,
  ): Promise<ResolvedPlayback> => {
    const remembered = isFresh ? undefined : urlsByMoment.get(mediaId);
    if (remembered) return remembered;
    try {
      const answer = await withTimeLimit(RESOLVE_TIMEOUT_MS, (signal) =>
        $fetch<EntryDetailResponse>(
          '/api/entries/' + encodeURIComponent(entryId),
          { credentials: 'include', signal, retry: 0 },
        ),
      );
      rememberAsNewest(answer);
      return answer.playback ?? { failure: 'refused' };
    } catch (error) {
      console.error('[entry-playback] resolve failed', error);
      const hasAnswer = (error as { status?: number }).status !== undefined;
      return { failure: hasAnswer ? 'refused' : 'no-answer' };
    }
  };

  return { primePlayback, resolvePlayback };
};
