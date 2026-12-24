import type { MediaKind } from '~/server/utils/entry-view';

interface PlayedMoment {
  entryId: string;
  mediaId: string;
  kind: MediaKind;
}

export const useMomentSource = ({ entryId, mediaId, kind }: PlayedMoment) => {
  const { resolvePlayback } = useEntryPlayback();

  const source = createMomentSource({
    readKept: () => readKeptMoment(mediaId),
    askNetwork: async (isFresh) => {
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
