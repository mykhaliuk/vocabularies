<script setup lang="ts">
const { public: publicConfig } = useRuntimeConfig();
if (publicConfig.appEnv === 'production') {
  throw createError({ statusCode: 404, statusMessage: 'Page not found' });
}

useHead({
  title: 'Recorder test',
  link: [
    {
      rel: 'manifest',
      href: '/recorder-spike.webmanifest',
      crossorigin: 'use-credentials',
      tagPriority: 'high',
    },
  ],
});

type Phase = 'idle' | 'asking' | 'recording' | 'stopping';

type Recording = {
  url: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  recordedSec: number;
  endReason: EndReason;
  loudest: number | null;
};

type EndReason =
  | 'stop tapped'
  | 'time limit'
  | 'page hidden'
  | 'microphone muted'
  | 'microphone ended'
  | 'recorder stopped by itself'
  | 'recorder error';

type Meter = {
  context: AudioContext;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
};

const MAX_RECORDING_SEC = 180;
const CHUNK_MS = 1000;
const TICK_MS = 100;
const STOP_WAIT_SEC = 3;
const METER_WINDOW = 2048;
const WAVE_BARS = 40;
const PREFERRED_TYPES = ['audio/mp4', 'audio/webm'];

const phase = ref<Phase>('idle');
const elapsedSec = ref(0);
const keepsScreenOn = ref(true);
const showsLevel = ref(true);
const levels = ref<number[]>([]);
const errorText = ref('');
const recording = ref<Recording | null>(null);
const playbackSec = ref<number | null>(null);
const environment = ref<string[]>([]);
const events = ref<string[]>([]);

let recorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let wakeLock: WakeLockSentinel | null = null;
let ticker: ReturnType<typeof setInterval> | undefined;
let meter: Meter | null = null;
let stopWait: ReturnType<typeof setInterval> | undefined;
let finishRecording: (() => void) | null = null;
let endReason: EndReason = 'stop tapped';
let endedAt: number | null = null;
let isUnmounted = false;

const bars = computed(() => {
  const latest = levels.value.slice(-WAVE_BARS);
  const silence = Array.from({ length: WAVE_BARS - latest.length }, () => 0);
  return [...silence, ...latest];
});

const log = (text: string) => {
  const time = new Date().toLocaleTimeString('en-GB');
  events.value.push(`${time} ${text}`);
};

const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

const formatTime = (seconds: number): string => {
  const whole = Math.floor(seconds);
  const rest = String(whole % 60).padStart(2, '0');
  return `${Math.floor(whole / 60)}:${rest}`;
};

const holdScreen = async () => {
  if (!keepsScreenOn.value) return;
  if (!('wakeLock' in navigator)) {
    log('screen lock control is not supported');
    return;
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (phase.value !== 'asking' && phase.value !== 'recording') {
      await sentinel.release();
      return;
    }
    wakeLock = sentinel;
    sentinel.addEventListener('release', () => log('screen hold released'));
    log('screen is held on');
  } catch (error) {
    log(`screen hold failed: ${describeError(error)}`);
  }
};

const openMeter = async (source: MediaStream) => {
  if (!showsLevel.value) return;
  try {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = METER_WINDOW;
    context.createMediaStreamSource(source).connect(analyser);
    meter = { context, analyser, samples: new Float32Array(METER_WINDOW) };
    context.addEventListener('statechange', () =>
      log(`level meter ${context.state}`),
    );
    log(`level meter opened, ${context.state}, ${context.sampleRate} Hz`);
    await context.resume();
  } catch (error) {
    log(`level meter failed: ${describeError(error)}`);
  }
};

const readLevel = ({ analyser, samples }: Meter): number => {
  analyser.getFloatTimeDomainData(samples);
  let loudest = 0;
  for (const sample of samples) loudest = Math.max(loudest, Math.abs(sample));
  return Math.min(1, loudest);
};

const barHeight = (level: number) => `${8 + Math.sqrt(level) * 92}%`;

const releaseDevices = () => {
  clearInterval(ticker);
  clearInterval(stopWait);
  finishRecording = null;
  void meter?.context.close();
  meter = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  recorder = null;
  void wakeLock?.release();
  wakeLock = null;
};

const forgetRecording = () => {
  if (recording.value) URL.revokeObjectURL(recording.value.url);
  recording.value = null;
  playbackSec.value = null;
};

const waitForStop = () => {
  let visibleSec = 0;
  stopWait = setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    visibleSec += 1;
    if (visibleSec < STOP_WAIT_SEC) return;
    log('recorder stop did not arrive');
    finishRecording?.();
  }, 1000);
};

const end = (reason: EndReason) => {
  if (phase.value !== 'recording') return;
  phase.value = 'stopping';
  endReason = reason;
  endedAt = Date.now();
  clearInterval(ticker);
  log(`end: ${reason}`);
  waitForStop();
  if (recorder !== null && recorder.state !== 'inactive') recorder.stop();
};

const watchTrack = (track: MediaStreamTrack) => {
  log(`microphone: ${track.label || 'no name'}`);
  for (const name of ['mute', 'unmute', 'ended']) {
    track.addEventListener(name, () => log(`microphone ${name}`));
  }
};

const beginRecording = (source: MediaStream) => {
  const mimeType = PREFERRED_TYPES.find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
  const active = new MediaRecorder(source, mimeType ? { mimeType } : {});
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  const [track] = source.getAudioTracks();
  let hasChunk = false;
  endedAt = null;

  track?.addEventListener('mute', () => {
    if (hasChunk) end('microphone muted');
  });
  track?.addEventListener('ended', () => end('microphone ended'));
  active.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data);
    if (!hasChunk && track?.muted) end('microphone muted');
    hasChunk = true;
  });
  active.addEventListener('pause', () => log('recorder pause'));
  active.addEventListener('resume', () => log('recorder resume'));
  active.addEventListener('error', (event) => {
    const { error } = event as Event & { error?: unknown };
    errorText.value = describeError(error ?? 'recorder error');
    log(errorText.value);
    end('recorder error');
    finish();
  });
  active.addEventListener('start', () =>
    log(`recorder start, ${active.mimeType || 'type not given'}`),
  );
  let isFinished = false;
  const finish = () => {
    if (isFinished) return;
    isFinished = true;
    const recordedSec = ((endedAt ?? Date.now()) - startedAt) / 1000;
    const hadMeter = meter !== null;
    releaseDevices();
    if (isUnmounted) return;
    const blob = new Blob(chunks, { type: active.mimeType });
    log(`recorder stop, ${chunks.length} chunks, ${blob.size} bytes`);
    phase.value = 'idle';
    if (blob.size === 0) {
      errorText.value = 'The recording is empty';
      return;
    }
    recording.value = {
      url: URL.createObjectURL(blob),
      mimeType: active.mimeType,
      sizeBytes: blob.size,
      chunkCount: chunks.length,
      recordedSec,
      endReason,
      loudest: hadMeter ? Math.max(0, ...levels.value) : null,
    };
  };
  active.addEventListener('stop', () => {
    if (isFinished) return;
    end('recorder stopped by itself');
    finish();
  });

  active.start(CHUNK_MS);
  recorder = active;
  finishRecording = finish;
  phase.value = 'recording';
  ticker = setInterval(() => {
    elapsedSec.value = (Date.now() - startedAt) / 1000;
    if (meter) levels.value.push(readLevel(meter));
    if (elapsedSec.value >= MAX_RECORDING_SEC) end('time limit');
  }, TICK_MS);
};

const start = async () => {
  errorText.value = '';
  elapsedSec.value = 0;
  levels.value = [];
  forgetRecording();
  phase.value = 'asking';
  void holdScreen();
  const askedAt = Date.now();
  try {
    if (!navigator.mediaDevices || !('MediaRecorder' in window)) {
      throw new Error('Recording is not available here (HTTPS is required)');
    }
    const granted = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream = granted;
    if (isUnmounted) {
      releaseDevices();
      return;
    }
    log(`microphone granted after ${Date.now() - askedAt} ms`);
    granted.getAudioTracks().forEach(watchTrack);
    if (document.visibilityState === 'hidden') {
      throw new Error('The page was hidden before the recording started');
    }
    void openMeter(granted);
    beginRecording(granted);
  } catch (error) {
    releaseDevices();
    phase.value = 'idle';
    errorText.value = describeError(error);
    log(errorText.value);
  }
};

const onPlayerDuration = (event: Event) => {
  const { duration } = event.target as HTMLAudioElement;
  playbackSec.value = Number.isFinite(duration) ? duration : null;
};

const onPlayerError = (event: Event) => {
  const { error } = event.target as HTMLAudioElement;
  errorText.value = `Playback failed: code ${error?.code} ${error?.message}`;
  log(errorText.value);
};

const onVisibility = () => {
  log(`page ${document.visibilityState}`);
  if (document.visibilityState === 'hidden') end('page hidden');
};

onMounted(() => {
  log('page opened');
  environment.value = [
    isStandalone() ? 'Opened from the Home Screen' : 'Opened in the browser',
    navigator.userAgent,
  ];
  document.addEventListener('visibilitychange', onVisibility);
});

onBeforeUnmount(() => {
  isUnmounted = true;
  document.removeEventListener('visibilitychange', onVisibility);
  if (recorder !== null && recorder.state !== 'inactive') recorder.stop();
  releaseDevices();
  forgetRecording();
});
</script>

<template>
  <main class="spike">
    <h1>Recorder test</h1>
    <p>Nothing is uploaded. The recording is gone when you leave the page.</p>

    <p class="time" role="timer">
      {{ formatTime(elapsedSec) }} / {{ formatTime(MAX_RECORDING_SEC) }}
    </p>

    <div class="wave" aria-hidden="true">
      <i
        v-for="(level, index) in bars"
        :key="index"
        :style="{ height: barHeight(level) }"
      />
    </div>

    <VButton
      v-if="phase === 'recording'"
      full
      size="lg"
      @click="end('stop tapped')"
    >
      Stop
    </VButton>
    <VButton v-else full size="lg" :loading="phase !== 'idle'" @click="start">
      {{ recording ? 'Record again' : 'Record' }}
    </VButton>

    <label class="option">
      <input
        v-model="keepsScreenOn"
        type="checkbox"
        :disabled="phase !== 'idle'"
      />
      Keep the screen on while recording
    </label>
    <label class="option">
      <input
        v-model="showsLevel"
        type="checkbox"
        :disabled="phase !== 'idle'"
      />
      Show how loud the voice is
    </label>

    <p v-if="errorText" class="error" role="alert">{{ errorText }}</p>

    <section v-if="recording">
      <audio
        :src="recording.url"
        controls
        class="player"
        @durationchange="onPlayerDuration"
        @error="onPlayerError"
      />
      <ul>
        <li>Ended by: {{ recording.endReason }}</li>
        <li>From start to stop: {{ recording.recordedSec.toFixed(1) }} s</li>
        <li>
          In the file:
          {{
            playbackSec === null ? 'not stated' : `${playbackSec.toFixed(1)} s`
          }}
        </li>
        <li>Type: {{ recording.mimeType }}</li>
        <li>
          Size: {{ (recording.sizeBytes / 1024).toFixed(0) }} KB in
          {{ recording.chunkCount }} chunks
        </li>
        <li>
          Loudest level:
          {{
            recording.loudest === null
              ? 'not measured'
              : recording.loudest.toFixed(2)
          }}
        </li>
      </ul>
    </section>

    <section class="details">
      <h2>Events</h2>
      <ul>
        <li v-for="line in environment" :key="line">{{ line }}</li>
        <li v-for="(line, index) in events" :key="index">{{ line }}</li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.spike {
  max-width: 640px;
  margin: 0 auto;
  padding: calc(24px + env(safe-area-inset-top)) 16px
    calc(24px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.time {
  font-size: 32px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.wave {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 44px;
}

.wave i {
  flex: 1;
  border-radius: 3px;
  background: var(--secondary);
}

.option {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--tap-min);
}

.error {
  color: var(--rose-600);
}

.player {
  width: 100%;
}

.details {
  font-size: 13px;
  color: var(--ink-3);
  overflow-wrap: anywhere;
}
</style>
