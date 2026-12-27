import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { EXTENSION_BY_TYPE } from '../shared/media-types';

export type VoicePhase = 'idle' | 'asking' | 'recording' | 'stopping';
export type VoiceFailure = 'refused' | 'empty';

export interface VoiceClip {
  file: File;
  durationSec: number;
  levels: number[];
  isCutShort: boolean;
}

interface Meter {
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
}

interface Attempt {
  listeners: AbortController;
  stream: MediaStream | null;
  recorder: MediaRecorder | null;
  type: RecordedType;
  audioContext: AudioContext | null;
  meter: Meter | null;
  screenLock: WakeLockSentinel | null;
  ticker: ReturnType<typeof setInterval> | undefined;
  stopWait: ReturnType<typeof setInterval> | undefined;
  chunks: Blob[];
  levels: number[];
  startedAt: number;
  endedAt: number | null;
  isCutShort: boolean;
  isSilenced: boolean;
}

interface VoiceRecorderOptions {
  readLimitSec: () => number;
  onClip: (clip: VoiceClip) => void;
}

const RECORDED_TYPES = ['audio/mp4', 'audio/webm'] as const;
type RecordedType = (typeof RECORDED_TYPES)[number];

export const LIVE_LEVEL_COUNT = 40;
const CHUNK_MS = 1000;
const TICK_MS = 100;
const STOP_WAIT_TICK_MS = 1000;
const STOP_WAIT_SEC = 3;
const MIN_DURATION_SEC = 0.5;
const MIN_SIZE_BYTES = 1024;
const METER_WINDOW = 2048;

const findRecordedType = (): RecordedType | undefined => {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return RECORDED_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
};

export const canRecordVoice = (): boolean =>
  typeof navigator !== 'undefined' &&
  navigator.mediaDevices !== undefined &&
  findRecordedType() !== undefined;

const createAttempt = (type: RecordedType): Attempt => ({
  type,
  audioContext: null,
  listeners: new AbortController(),
  stream: null,
  recorder: null,
  meter: null,
  screenLock: null,
  ticker: undefined,
  stopWait: undefined,
  chunks: [],
  levels: [],
  startedAt: 0,
  endedAt: null,
  isCutShort: false,
  isSilenced: false,
});

const stopTracks = (stream: MediaStream | null) => {
  for (const track of stream?.getTracks() ?? []) track.stop();
};

const isReleased = (attempt: Attempt) => attempt.listeners.signal.aborted;

const releaseDevices = (attempt: Attempt) => {
  attempt.listeners.abort();
  clearInterval(attempt.ticker);
  clearInterval(attempt.stopWait);
  stopTracks(attempt.stream);
  void attempt.audioContext?.close();
  void attempt.screenLock?.release();
};

const holdScreen = async (attempt: Attempt) => {
  if (!('wakeLock' in navigator)) return;
  try {
    const screenLock = await navigator.wakeLock.request('screen');
    if (isReleased(attempt)) await screenLock.release();
    else attempt.screenLock = screenLock;
  } catch (error) {
    console.warn('[useVoiceRecorder] the screen can turn off', error);
  }
};

const openMeter = async (attempt: Attempt, stream: MediaStream) => {
  try {
    const context = new AudioContext();
    attempt.audioContext = context;
    const analyser = context.createAnalyser();
    analyser.fftSize = METER_WINDOW;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(METER_WINDOW);
    attempt.meter = { analyser, samples };
    await context.resume();
  } catch (error) {
    console.warn('[useVoiceRecorder] the level is not shown', error);
  }
};

const readLevel = ({ analyser, samples }: Meter): number => {
  analyser.getFloatTimeDomainData(samples);
  let loudest = 0;
  for (const sample of samples) loudest = Math.max(loudest, Math.abs(sample));
  return Math.min(1, loudest);
};

const isPageHidden = () => document.visibilityState === 'hidden';

export const useVoiceRecorder = ({
  readLimitSec,
  onClip,
}: VoiceRecorderOptions) => {
  const phase = ref<VoicePhase>('idle');
  const failure = ref<VoiceFailure | null>(null);
  const elapsedSec = ref(0);
  const liveLevels = shallowRef<number[]>([]);
  const isActive = computed(() => phase.value !== 'idle');

  let current: Attempt | null = null;

  const returnToIdle = (attempt: Attempt, reason: VoiceFailure | null) => {
    releaseDevices(attempt);
    if (attempt !== current) return;
    current = null;
    phase.value = 'idle';
    failure.value = reason;
  };

  const deliverClip = (attempt: Attempt) => {
    if (isReleased(attempt)) return;
    const { type, chunks, levels, startedAt } = attempt;
    const durationSec = ((attempt.endedAt ?? Date.now()) - startedAt) / 1000;
    const file = new File(chunks, `recording.${EXTENSION_BY_TYPE[type]}`, {
      type,
    });
    const isEmpty =
      durationSec < MIN_DURATION_SEC || file.size < MIN_SIZE_BYTES;
    if (attempt.isSilenced) return returnToIdle(attempt, 'refused');
    if (isEmpty) return returnToIdle(attempt, 'empty');
    returnToIdle(attempt, null);
    onClip({
      file,
      durationSec,
      levels,
      isCutShort: attempt.isCutShort,
    });
  };

  const waitForStop = (attempt: Attempt) => {
    let visibleSec = 0;
    attempt.stopWait = setInterval(() => {
      if (isPageHidden()) return;
      visibleSec += 1;
      if (visibleSec < STOP_WAIT_SEC) return;
      console.warn('[useVoiceRecorder] the recorder did not report its end');
      deliverClip(attempt);
    }, STOP_WAIT_TICK_MS);
  };

  const requestEnd = (attempt: Attempt, isCutShort: boolean) => {
    if (attempt !== current || phase.value !== 'recording') return;
    phase.value = 'stopping';
    attempt.endedAt = Date.now();
    attempt.isCutShort = isCutShort;
    clearInterval(attempt.ticker);
    waitForStop(attempt);
    if (attempt.recorder?.state !== 'inactive') attempt.recorder?.stop();
  };

  const watchInterruptions = (attempt: Attempt, stream: MediaStream) => {
    const { signal } = attempt.listeners;
    document.addEventListener(
      'visibilitychange',
      () => {
        if (isPageHidden()) requestEnd(attempt, true);
      },
      { signal },
    );
    for (const track of stream.getAudioTracks()) {
      track.addEventListener(
        'mute',
        () => {
          if (attempt.chunks.length > 0) requestEnd(attempt, true);
        },
        { signal },
      );
      track.addEventListener('ended', () => requestEnd(attempt, true), {
        signal,
      });
    }
  };

  const keepChunk = (attempt: Attempt, chunk: Blob) => {
    const isFirst = attempt.chunks.length === 0;
    attempt.chunks.push(chunk);
    const tracks = attempt.stream?.getAudioTracks() ?? [];
    const isRunning = phase.value === 'recording';
    if (isFirst && isRunning && tracks.some(({ muted }) => muted)) {
      attempt.isSilenced = true;
      requestEnd(attempt, true);
    }
  };

  const tick = (attempt: Attempt) => {
    elapsedSec.value = (Date.now() - attempt.startedAt) / 1000;
    attempt.levels.push(attempt.meter ? readLevel(attempt.meter) : 0);
    liveLevels.value = attempt.levels.slice(-LIVE_LEVEL_COUNT);
    if (elapsedSec.value >= readLimitSec()) requestEnd(attempt, false);
  };

  const startRecorder = (attempt: Attempt, stream: MediaStream) => {
    const { signal } = attempt.listeners;
    const recorder = new MediaRecorder(stream, { mimeType: attempt.type });
    attempt.recorder = recorder;
    recorder.addEventListener(
      'dataavailable',
      ({ data }) => keepChunk(attempt, data),
      { signal },
    );
    recorder.addEventListener(
      'error',
      (event) => {
        console.error('[useVoiceRecorder] the recorder failed', event);
        requestEnd(attempt, true);
      },
      { signal },
    );
    recorder.addEventListener(
      'stop',
      () => {
        requestEnd(attempt, true);
        deliverClip(attempt);
      },
      { signal },
    );
    watchInterruptions(attempt, stream);
    recorder.start(CHUNK_MS);
    attempt.startedAt = Date.now();
    phase.value = 'recording';
    attempt.ticker = setInterval(() => tick(attempt), TICK_MS);
  };

  const start = async () => {
    const type = findRecordedType();
    if (current !== null || type === undefined) return;
    const attempt = createAttempt(type);
    current = attempt;
    phase.value = 'asking';
    failure.value = null;
    elapsedSec.value = 0;
    liveLevels.value = [];
    void holdScreen(attempt);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      attempt.stream = stream;
      if (isReleased(attempt)) return stopTracks(stream);
      if (isPageHidden()) throw new Error('the page is hidden');
      void openMeter(attempt, stream);
      startRecorder(attempt, stream);
    } catch (error) {
      console.warn('[useVoiceRecorder] the microphone is not available', error);
      returnToIdle(attempt, 'refused');
    }
  };

  const stop = () => {
    if (current !== null) requestEnd(current, false);
  };

  const discard = () => {
    const attempt = current;
    if (attempt === null) return;
    returnToIdle(attempt, null);
    if (attempt.recorder?.state === 'recording') attempt.recorder.stop();
  };

  onScopeDispose(discard, true);

  return {
    phase,
    isActive,
    failure,
    elapsedSec,
    liveLevels,
    start,
    stop,
    discard,
  };
};
