import { beforeEach, describe, expect, test } from 'bun:test';
import { uploadWhileItMoves } from '~/utils/upload-file';

type Listener = (event: { lengthComputable: boolean } & object) => void;

class FakeXhr {
  status = 200;
  responseText = '';
  isAborted = false;
  private listeners = new Map<string, Listener>();
  upload = {
    addEventListener: (_: string, listener: Listener) => {
      this.listeners.set('progress', listener);
    },
  };
  open() {}
  setRequestHeader() {}
  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, listener);
  }
  send() {}
  emit(name: string, event: object = {}) {
    this.listeners.get(name)?.({ lengthComputable: true, ...event });
  }
  abort() {
    this.isAborted = true;
    this.emit('abort');
  }
}

let current: FakeXhr;

const LIMIT_MS = 200;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const start = (signal = new AbortController().signal) => {
  const shares: number[] = [];
  const upload = uploadWhileItMoves({ uploadUrl: 'x' }, new Blob(['voice']), {
    onProgress: (pct) => shares.push(pct),
    signal,
    silenceLimitMs: LIMIT_MS,
  });
  upload.catch(() => {});
  return { upload, shares };
};

beforeEach(() => {
  current = new FakeXhr();
  Object.assign(globalThis, {
    XMLHttpRequest: function XMLHttpRequest() {
      return current;
    },
  });
});

describe('an upload', () => {
  test('goes on for as long as it moves', async () => {
    const { upload, shares } = start();
    for (const loaded of [1, 2, 3, 4]) {
      await wait(LIMIT_MS / 3);
      current.emit('progress', { loaded, total: 4 });
    }
    current.emit('load');

    await upload;

    expect(shares).toEqual([25, 50, 75, 100]);
    expect(current.isAborted).toBe(false);
  });

  test('is given up after silence, also after the last byte', async () => {
    const { upload } = start();
    current.emit('progress', { loaded: 4, total: 4 });

    await expect(upload).rejects.toThrow('aborted');
  });

  test('does not start when it was given up before', async () => {
    const { upload } = start(AbortSignal.abort());

    await expect(upload).rejects.toThrow();
    expect(current.isAborted).toBe(false);
  });

  test('stops when the person gives it up', async () => {
    const controller = new AbortController();
    const { upload } = start(controller.signal);

    controller.abort();

    await expect(upload).rejects.toThrow('aborted');
    expect(current.isAborted).toBe(true);
  });
});
