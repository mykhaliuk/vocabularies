import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { effectScope } from 'vue';
import {
  LIVE_LEVEL_COUNT,
  canRecordVoice,
  useVoiceRecorder,
  type VoiceClip,
} from '../../composables/useVoiceRecorder';

const LIMIT_SEC = 180;
const SECOND_MS = 1000;
const SOUND = new Uint8Array(2048);
const HEADER_ONLY = new Uint8Array(641);

class FakeTrack extends EventTarget {
  muted = false;
  isStopped = false;
  stop() {
    this.isStopped = true;
  }
}

const createStream = (track: FakeTrack) => ({
  getTracks: () => [track],
  getAudioTracks: () => [track],
});

class FakeRecorder extends EventTarget {
  static latest: FakeRecorder;
  static supported = ['audio/mp4'];
  static isTypeSupported(type: string) {
    return FakeRecorder.supported.includes(type);
  }
  state = 'inactive';
  mimeType: string;
  reportsStop = true;
  private parts: ReturnType<typeof setInterval> | undefined;
  constructor(_stream: unknown, { mimeType }: { mimeType: string }) {
    super();
    this.mimeType = `${mimeType}; codecs=mp4a.40.2`;
    FakeRecorder.latest = this;
  }
  start(partMs: number) {
    this.state = 'recording';
    this.parts = setInterval(() => this.deliver(), partMs);
  }
  halt() {
    clearInterval(this.parts);
    this.state = 'inactive';
  }
  stop() {
    if (this.state === 'inactive') throw new Error('InvalidStateError');
    this.halt();
    if (this.reportsStop) this.report('stop');
  }
  report(name: string) {
    this.dispatchEvent(new Event(name));
  }
  deliver(bytes = SOUND) {
    const event = Object.assign(new Event('dataavailable'), {
      data: new Blob([bytes]),
    });
    this.dispatchEvent(event);
  }
}

const createScreenLock = () => {
  const lock = { isHeld: true, release: async () => {} };
  lock.release = async () => {
    lock.isHeld = false;
  };
  return lock;
};

class FakeAudioContext {
  static openCount = 0;
  constructor() {
    FakeAudioContext.openCount += 1;
  }
  createAnalyser() {
    return {
      fftSize: 0,
      getFloatTimeDomainData: (samples: Float32Array) => samples.fill(-0.5),
    };
  }
  createMediaStreamSource() {
    return { connect: () => {} };
  }
  resume() {
    return Promise.resolve();
  }
  close() {
    FakeAudioContext.openCount -= 1;
    return Promise.resolve();
  }
}

const GLOBAL_NAMES = [
  'navigator',
  'document',
  'MediaRecorder',
  'AudioContext',
] as const;
const originals = GLOBAL_NAMES.map((name) => ({
  name,
  descriptor: Object.getOwnPropertyDescriptor(globalThis, name),
}));

const install = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });

let page: EventTarget & { visibilityState: string };
let track: FakeTrack;
let askMicrophone: () => Promise<unknown>;
let requestScreen: () => Promise<ReturnType<typeof createScreenLock>>;
let clips: VoiceClip[];

const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};

const createRecorder = () =>
  useVoiceRecorder({
    readLimitSec: () => LIMIT_SEC,
    onClip: (clip) => clips.push(clip),
  });

const startFakeRecording = async () => {
  const voice = createRecorder();
  await voice.start();
  return voice;
};

const recordFor = (seconds: number) => {
  jest.advanceTimersByTime(seconds * SECOND_MS);
};

const hidePage = () => {
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
};

const onlyClip = () => {
  expect(clips).toHaveLength(1);
  return clips[0] as VoiceClip;
};

beforeEach(() => {
  jest.useFakeTimers();
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  track = new FakeTrack();
  askMicrophone = async () => createStream(track);
  requestScreen = async () => createScreenLock();
  clips = [];
  FakeRecorder.supported = ['audio/mp4'];
  FakeAudioContext.openCount = 0;
  install('document', page);
  install('MediaRecorder', FakeRecorder);
  install('AudioContext', FakeAudioContext);
  install('navigator', {
    mediaDevices: { getUserMedia: () => askMicrophone() },
    wakeLock: { request: () => requestScreen() },
  });
});

afterEach(() => {
  jest.useRealTimers();
  for (const { name, descriptor } of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

describe('a recording that the person stops', () => {
  test('gives a file whose type the server accepts, without the codec', async () => {
    const voice = await startFakeRecording();
    recordFor(3);
    voice.stop();

    const { file } = onlyClip();
    expect(file.type).toBe('audio/mp4');
    expect(file.name).toBe('recording.m4a');
    expect(file.size).toBe(3 * SOUND.length);
  });

  test('is a whole one, and leaves nothing running', async () => {
    const voice = await startFakeRecording();
    recordFor(3);
    voice.stop();

    const { durationSec, isCutShort } = onlyClip();
    expect(durationSec).toBeCloseTo(3, 1);
    expect(isCutShort).toBe(false);
    expect(voice.isActive.value).toBe(false);
    expect(track.isStopped).toBe(true);
    expect(FakeAudioContext.openCount).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('has the name of its type in a browser that knows WebM only', async () => {
    FakeRecorder.supported = ['audio/webm'];
    const voice = await startFakeRecording();
    recordFor(2);
    voice.stop();

    expect(onlyClip().file.name).toBe('recording.weba');
  });

  test('is not over until the recorder gave its last part', async () => {
    const voice = await startFakeRecording();
    recordFor(2);
    FakeRecorder.latest.reportsStop = false;
    voice.stop();

    expect(voice.isActive.value).toBe(true);
    expect(clips).toHaveLength(0);

    FakeRecorder.latest.deliver();
    FakeRecorder.latest.report('stop');
    expect(onlyClip().file.size).toBe(3 * SOUND.length);
  });

  test('is made from its parts when the recorder never reports its end', async () => {
    const voice = await startFakeRecording();
    recordFor(2);
    FakeRecorder.latest.reportsStop = false;
    voice.stop();
    jest.advanceTimersByTime(3 * SECOND_MS);

    expect(onlyClip().durationSec).toBeCloseTo(2, 1);
  });

  test('is not mixed with the next one when its end comes late', async () => {
    const voice = await startFakeRecording();
    recordFor(2);
    const silent = FakeRecorder.latest;
    silent.reportsStop = false;
    voice.stop();
    jest.advanceTimersByTime(3 * SECOND_MS);
    await voice.start();
    silent.report('stop');
    expect(voice.phase.value).toBe('recording');
    expect(clips).toHaveLength(1);
  });

  test('does not count the time while the page is hidden as waiting', async () => {
    await startFakeRecording();
    recordFor(2);
    FakeRecorder.latest.reportsStop = false;
    hidePage();
    jest.advanceTimersByTime(10 * SECOND_MS);

    expect(clips).toHaveLength(0);
  });

  test('is empty when only the header of the file exists', async () => {
    const voice = await startFakeRecording();
    jest.advanceTimersByTime(0.9 * SECOND_MS);
    FakeRecorder.latest.deliver(HEADER_ONLY);
    voice.stop();

    expect(voice.failure.value).toBe('empty');
    expect(clips).toHaveLength(0);
  });
});

describe('a tap by mistake', () => {
  test('gives no recording', async () => {
    const voice = await startFakeRecording();
    jest.advanceTimersByTime(300);
    FakeRecorder.latest.deliver();
    voice.stop();

    expect(voice.failure.value).toBe('empty');
    expect(clips).toHaveLength(0);
  });
});

describe('the limit', () => {
  test('ends the recording as a whole one', async () => {
    await startFakeRecording();
    recordFor(LIMIT_SEC + 5);

    const { durationSec, isCutShort } = onlyClip();
    expect(durationSec).toBeCloseTo(LIMIT_SEC, 1);
    expect(isCutShort).toBe(false);
  });
});

describe('an interruption', () => {
  test.each([
    ['the page is hidden', hidePage],
    ['the microphone is muted', () => track.dispatchEvent(new Event('mute'))],
    ['the microphone ends', () => track.dispatchEvent(new Event('ended'))],
    ['the recorder fails', () => FakeRecorder.latest.report('error')],
    ['the recorder stops by itself', () => FakeRecorder.latest.report('stop')],
  ])('keeps what was said: %s', async (_name, interrupt) => {
    await startFakeRecording();
    recordFor(2);
    interrupt();

    const { file, isCutShort } = onlyClip();
    expect(file.size).toBe(2 * SOUND.length);
    expect(isCutShort).toBe(true);
  });

  test('keeps what was said when the recorder fails and never stops', async () => {
    await startFakeRecording();
    recordFor(2);
    FakeRecorder.latest.halt();
    FakeRecorder.latest.report('error');
    jest.advanceTimersByTime(3 * SECOND_MS);

    expect(onlyClip().file.size).toBe(2 * SOUND.length);
  });

  test('before the first part is not taken for a refusal', async () => {
    await startFakeRecording();
    jest.advanceTimersByTime(0.8 * SECOND_MS);
    FakeRecorder.latest.reportsStop = false;
    hidePage();
    track.muted = true;
    FakeRecorder.latest.deliver();
    FakeRecorder.latest.report('stop');

    expect(onlyClip().isCutShort).toBe(true);
  });

  test('a mute that passes before the first part changes nothing', async () => {
    const voice = await startFakeRecording();
    track.dispatchEvent(new Event('mute'));
    recordFor(1);

    expect(voice.phase.value).toBe('recording');
  });

  test('a microphone that is silent from the start counts as refused', async () => {
    track.muted = true;
    const voice = await startFakeRecording();
    recordFor(1);

    expect(voice.failure.value).toBe('refused');
    expect(clips).toHaveLength(0);
    expect(track.isStopped).toBe(true);
  });
});

describe('the microphone', () => {
  test('a refusal leaves the way open for another try', async () => {
    askMicrophone = async () => {
      throw new DOMException('no', 'NotAllowedError');
    };
    const voice = await startFakeRecording();
    expect(voice.failure.value).toBe('refused');

    askMicrophone = async () => createStream(track);
    await voice.start();
    expect(voice.phase.value).toBe('recording');
    expect(voice.failure.value).toBeNull();
  });

  test('a refusal of a question that was given up says nothing', async () => {
    let refuse: (error: Error) => void = () => {};
    askMicrophone = () =>
      new Promise((_resolve, reject) => {
        refuse = reject;
      });
    const voice = createRecorder();
    const asked = voice.start();
    voice.discard();
    refuse(new DOMException('no', 'NotAllowedError'));
    await asked;

    expect(voice.failure.value).toBeNull();
  });

  test('is turned off when the form leaves the page', async () => {
    const scope = effectScope();
    const voice = scope.run(createRecorder);
    await voice?.start();
    scope.stop();

    expect(track.isStopped).toBe(true);
  });

  test('a page that is hidden while the phone asks records nothing', async () => {
    const voice = createRecorder();
    page.visibilityState = 'hidden';
    await voice.start();

    expect(voice.failure.value).toBe('refused');
    expect(track.isStopped).toBe(true);
  });

  test('an answer to a question that was given up is turned off at once', async () => {
    let allow: (stream: unknown) => void = () => {};
    askMicrophone = () =>
      new Promise((resolve) => {
        allow = resolve;
      });
    const late = new FakeTrack();
    const voice = createRecorder();
    const first = voice.start();
    const allowFirst = allow;
    voice.discard();
    const second = voice.start();
    allowFirst(createStream(late));
    await first;

    expect(late.isStopped).toBe(true);
    expect(voice.phase.value).toBe('asking');

    allow(createStream(track));
    await second;
    expect(voice.phase.value).toBe('recording');
    expect(track.isStopped).toBe(false);
  });

  test('a discarded recording gives no file and turns the microphone off', async () => {
    const voice = await startFakeRecording();
    recordFor(3);
    voice.discard();

    expect(clips).toHaveLength(0);
    expect(track.isStopped).toBe(true);
    expect(FakeRecorder.latest.state).toBe('inactive');
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('the lock that keeps the screen on', () => {
  test('is released with the recording', async () => {
    const lock = createScreenLock();
    requestScreen = async () => lock;
    const voice = await startFakeRecording();
    await settle();
    recordFor(2);
    voice.stop();

    expect(lock.isHeld).toBe(false);
  });

  test('is released when the answer comes after the end', async () => {
    const lock = createScreenLock();
    let give: (value: typeof lock) => void = () => {};
    requestScreen = () =>
      new Promise((resolve) => {
        give = resolve;
      });
    const voice = await startFakeRecording();
    voice.discard();
    give(lock);
    await settle();

    expect(lock.isHeld).toBe(false);
  });
});

describe('the level of the voice', () => {
  test('follows the microphone, during the recording and after it', async () => {
    const voice = await startFakeRecording();
    recordFor(5);
    expect(voice.liveLevels.value).toEqual(
      Array.from({ length: LIVE_LEVEL_COUNT }, () => 0.5),
    );
    voice.stop();

    expect(new Set(onlyClip().levels)).toEqual(new Set([0.5]));
  });

  test('is flat when the browser cannot measure it', async () => {
    install(
      'AudioContext',
      class {
        constructor() {
          throw new Error('no audio');
        }
      },
    );
    const voice = await startFakeRecording();
    recordFor(1);
    voice.stop();

    const { levels } = onlyClip();
    expect(levels.length).toBeGreaterThan(0);
    expect(new Set(levels)).toEqual(new Set([0]));
  });
});

describe('what the browser refuses besides the microphone', () => {
  test('a level that never starts does not hold the recording', async () => {
    install(
      'AudioContext',
      class extends FakeAudioContext {
        override resume() {
          return new Promise<void>(() => {});
        }
      },
    );
    const voice = await startFakeRecording();

    expect(voice.phase.value).toBe('recording');
  });

  test('a screen that cannot be kept on does not hold it either', async () => {
    requestScreen = async () => {
      throw new DOMException('no', 'NotAllowedError');
    };
    const voice = await startFakeRecording();
    await settle();

    expect(voice.phase.value).toBe('recording');
  });
});

describe('a browser that cannot record', () => {
  test('is one without a recorder, or without a type that the server knows', () => {
    expect(canRecordVoice()).toBe(true);
    FakeRecorder.supported = ['audio/ogg'];
    expect(canRecordVoice()).toBe(false);
    install('MediaRecorder', undefined);
    expect(canRecordVoice()).toBe(false);
  });
});
