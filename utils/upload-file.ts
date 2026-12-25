export interface UploadSlot {
  uploadUrl: string;
  key: string;
  mediaId: string;
  maxBytes: number;
}

export class UploadAbort extends Error {
  constructor() {
    super('upload aborted');
    this.name = 'UploadAbort';
  }
}

export class UploadError extends Error {
  status: number;
  code: string | undefined;

  constructor(status: number, code: string | undefined) {
    super(`upload failed (${status})`);
    this.name = 'UploadError';
    this.status = status;
    this.code = code;
  }
}

const S3_ERROR_CODE_RE = /<Code>([^<]+)<\/Code>/;

const parseUploadErrorCode = (body: string): string | undefined =>
  S3_ERROR_CODE_RE.exec(body)?.[1];

const SIGNATURE_REFUSALS: ReadonlySet<string> = new Set([
  'AccessDenied',
  'ExpiredToken',
  'RequestTimeTooSkewed',
  'SignatureDoesNotMatch',
]);

export const isDeadSlot = (error: unknown): boolean =>
  error instanceof UploadError &&
  error.code !== undefined &&
  SIGNATURE_REFUSALS.has(error.code);

const TEMPORARY_STATUSES = [408, 429];

export const isTemporaryRefusal = (error: UploadError): boolean =>
  error.code === 'RequestTimeout' || TEMPORARY_STATUSES.includes(error.status);

export const isAlreadyStored = (error: unknown): boolean =>
  error instanceof UploadError && error.code === 'ObjectLockedByBucketPolicy';

export const putWithProgress = (
  slot: Pick<UploadSlot, 'uploadUrl'>,
  file: Blob,
  onProgress: (pct: number) => void,
  onStart: (xhr: XMLHttpRequest) => void,
) =>
  new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', slot.uploadUrl);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    });
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        reject(
          new UploadError(xhr.status, parseUploadErrorCode(xhr.responseText)),
        );
      }
    });
    xhr.addEventListener('error', () =>
      reject(new Error('upload network error')),
    );
    xhr.addEventListener('abort', () => reject(new UploadAbort()));
    onStart(xhr);
    xhr.send(file);
  });

const SILENCE_LIMIT_MS = 60_000;

interface UploadOptions {
  onProgress: (pct: number) => void;
  signal: AbortSignal;
  silenceLimitMs?: number;
}

export const uploadWhileItMoves = async (
  slot: Pick<UploadSlot, 'uploadUrl'>,
  file: Blob,
  { onProgress, signal, silenceLimitMs = SILENCE_LIMIT_MS }: UploadOptions,
) => {
  let abort = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expectMovement = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort(), silenceLimitMs);
  };
  const stop = () => abort();
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    await putWithProgress(
      slot,
      file,
      (pct) => {
        expectMovement();
        onProgress(pct);
      },
      (xhr) => {
        abort = () => xhr.abort();
        expectMovement();
      },
    );
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
};
