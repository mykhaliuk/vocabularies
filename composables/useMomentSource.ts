import type { MediaKind } from '~/server/utils/entry-view';

interface PlayedMoment {
  entryId: string;
  mediaId: string;
  kind: MediaKind;
  isReady: () => boolean;
}

export const useMomentSource = ({
  entryId,
  mediaId,
  kind,
  isReady,
}: PlayedMoment) => {
  const { resolvePlayback } = useEntryPlayback();

  const source = createMomentSource({
    readKept: async () =>
      (await readOwnFile(entryId, mediaId)) ?? readKeptMoment(mediaId),
    askNetwork: async (isFresh) => {
      if (!isReady()) return { failure: 'no-answer' };
      const answer = await resolvePlayback(entryId, mediaId, isFresh);
      if ('failure' in answer) return answer;
      const url = kind === 'video' ? answer.videoUrl : answer.audioUrl;
      return url ? { url } : { failure: 'refused' };
    },
    isOffline: () => !navigator.onLine,
  });

  onUnmounted(source.release);

  return source;
};
