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
  code: string | undefined;

  constructor(status: number, code: string | undefined) {
    super(`upload failed (${status})`);
    this.name = 'UploadError';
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

export const isAlreadyStored = (error: unknown): boolean =>
  error instanceof UploadError && error.code === 'ObjectLockedByBucketPolicy';

export const putWithProgress = (
  slot: UploadSlot,
  file: File,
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
