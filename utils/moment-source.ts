export type MomentFailure = 'absent' | 'broken';

export type MomentSource = { use: () => string } | { failure: MomentFailure };

export type NetworkAnswer =
  | { url: string }
  | { failure: 'no-answer' | 'refused' };

export interface MomentSourceOptions {
  readKept: () => Promise<Blob | null>;
  askNetwork: (isFresh: boolean) => Promise<NetworkAnswer>;
  isOffline: () => boolean;
  lookupLimitMs?: number;
}

const LOOKUP_LIMIT_MS = 500;

export const createMomentSource = ({
  readKept,
  askNetwork,
  isOffline,
  lookupLimitMs = LOOKUP_LIMIT_MS,
}: MomentSourceOptions) => {
  let objectUrl: string | null = null;
  let hasKeptFile = false;

  const release = () => {
    if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  };

  const fromDevice = (file: Blob): MomentSource => ({
    use: () => {
      release();
      objectUrl = URL.createObjectURL(file);
      return objectUrl;
    },
  });

  const fromNetwork = (url: string): MomentSource => ({
    use: () => {
      release();
      return url;
    },
  });

  const lookUp = async () => {
    const file = await readKept();
    hasKeptFile = file !== null;
    return file;
  };

  const open = async (isRetry: boolean): Promise<MomentSource> => {
    release();
    const lookup = lookUp();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), lookupLimitMs);
    });
    const kept = await Promise.race([lookup, limit]);
    clearTimeout(timer);
    if (kept) return fromDevice(kept);

    const answer = await askNetwork(isRetry);
    if ('url' in answer) return fromNetwork(answer.url);
    if (answer.failure === 'refused') return { failure: 'broken' };
    const lateFile = await lookup;
    return lateFile ? fromDevice(lateFile) : { failure: 'absent' };
  };

  const openAgain = async (): Promise<MomentSource> => {
    const answer = await askNetwork(true);
    if ('url' in answer) return fromNetwork(answer.url);
    const isAbsent = answer.failure === 'no-answer' && !hasKeptFile;
    return { failure: isAbsent ? 'absent' : 'broken' };
  };

  const explainFailure = (): MomentFailure =>
    isOffline() && !hasKeptFile ? 'absent' : 'broken';

  return {
    open,
    openAgain,
    explainFailure,
    release,
    isFromDevice: () => objectUrl !== null,
  };
};
