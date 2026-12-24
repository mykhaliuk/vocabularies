const LIMIT_MS = 2 * 60_000;

export const downloadFile = (
  url: string,
  acceptsSize: (sizeBytes: number) => boolean,
): Promise<Blob | null> =>
  withTimeLimit(LIMIT_MS, async (signal) => {
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok) throw new Error(`download: ${response.status}`);
    const sizeBytes = Number(response.headers.get('content-length'));
    if (!acceptsSize(sizeBytes)) {
      await response.body?.cancel();
      return null;
    }
    const file = await response.blob();
    if (file.size !== sizeBytes) throw new Error('download: incomplete');
    return file;
  });
