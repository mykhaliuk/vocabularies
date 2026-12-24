import type { MediaKind } from '~/server/utils/entry-view';

interface PlayedMoment {
  entryId: string;
  mediaId: string;
  kind: MediaKind;
}

const SILENCE_LIMIT_MS = 3000;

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

  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const watchSilence = (element: HTMLMediaElement, onSilent: () => void) => {
    clearTimeout(silenceTimer);
    if (!source.isFromDevice()) return;
    silenceTimer = setTimeout(() => {
      if (element.paused || element.error) return;
      if (element.readyState === HTMLMediaElement.HAVE_NOTHING) onSilent();
    }, SILENCE_LIMIT_MS);
  };

  onUnmounted(() => {
    clearTimeout(silenceTimer);
    source.release();
  });

  return { ...source, watchSilence };
};
