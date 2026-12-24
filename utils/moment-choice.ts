export interface MomentState {
  newestFirst: string[];
  isComplete: boolean;
  keptSizes: ReadonlyMap<string, number>;
  knownSizes: ReadonlyMap<string, number>;
  failed: ReadonlySet<string>;
  limitBytes: number;
}

export const chooseMoments = ({
  newestFirst,
  isComplete,
  keptSizes,
  knownSizes,
  failed,
  limitBytes,
}: MomentState) => {
  const toDownload: string[] = [];
  const toRemove: string[] = [];
  let totalBytes = 0;
  let isFull = false;

  for (const id of newestFirst) {
    const isKept = keptSizes.has(id);
    if (!isKept && failed.has(id)) continue;
    const sizeBytes = keptSizes.get(id) ?? knownSizes.get(id) ?? 0;
    isFull ||= totalBytes + sizeBytes > limitBytes;
    if (isFull) {
      if (isKept) toRemove.push(id);
      continue;
    }
    totalBytes += sizeBytes;
    if (!isKept) toDownload.push(id);
  }

  if (isComplete) {
    const present = new Set(newestFirst);
    for (const id of keptSizes.keys()) if (!present.has(id)) toRemove.push(id);
  }
  return { toDownload, toRemove };
};
