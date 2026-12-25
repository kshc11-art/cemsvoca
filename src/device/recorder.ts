// 내 소리 녹음과 다시 듣기. 마이크는 어떤 경우에도 녹음이 끝나면 끈다(열려 있으면 음성이 작게 들린다).
import { hush, pause, setSession, takeAudio } from './audio.ts';

const MAX_MS = 30_000;
const STOP_WAIT_MS = 3000;

/** denied: 사용자나 설정이 마이크를 막음. cancelled: 화면을 떠났거나 다른 소리가 시작됨 */
export type RecordError = 'denied' | 'unsupported' | 'failed' | 'cancelled';
export type RecordResult = { ok: true; clip: Clip } | { ok: false; error: RecordError };

export type Clip = {
  blob: Blob;
  ms: number;
  /** 누름 처리 안에서 부른다. 재생 중에 다시 부르면 처음부터 */
  play(signal?: AbortSignal): Promise<'done' | 'cancelled' | 'failed'>;
  /** 다 쓴 소리를 메모리에서 지운다 */
  dispose(): void;
};

export type Recording = {
  /** 멈추고 done으로 소리를 돌려준다 */
  stop(): void;
  done: Promise<RecordResult>;
};

export type RecordOptions = {
  maxMs?: number;
  /** 허용을 받아 실제로 녹음이 시작된 순간 */
  onStart?: () => void;
  /** 화면을 떠날 때 끊는다. 녹음은 버린다 */
  signal?: AbortSignal;
};

const aborted = (signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) resolve();
  else signal.addEventListener('abort', () => resolve(), { once: true });
});

export function record(options: RecordOptions = {}): Recording {
  const stop = new AbortController();
  return {
    stop: () => stop.abort(),
    done: run(options, stop).catch((error: unknown): RecordResult => ({
      ok: false,
      error: error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name) ? 'denied' : 'failed',
    })),
  };
}

async function run({ maxMs = MAX_MS, onStart, signal }: RecordOptions, stop: AbortController): Promise<RecordResult> {
  const media = navigator.mediaDevices as MediaDevices | undefined;
  if (!media?.getUserMedia || typeof MediaRecorder === 'undefined') return { ok: false, error: 'unsupported' };
  const cancelled: RecordResult = { ok: false, error: 'cancelled' };
  if (signal?.aborted) return cancelled;

  const cancel = new AbortController();
  const cut = () => stop.abort();
  const onHide = () => { if (document.visibilityState === 'hidden') cut(); };
  const left = Promise.race([aborted(cancel.signal), aborted(stop.signal)]);
  let over = false;
  let stream: MediaStream | null = null;
  const closeMic = () => stream?.getTracks().forEach((track) => track.stop());
  const rest = () => { closeMic(); setSession('auto'); }; // 이어서 시작하는 소리보다 먼저 끄고 되돌린다.
  const drop = () => { rest(); cancel.abort(); };
  const release = takeAudio(drop, rest);
  hush();
  setSession('play-and-record');
  signal?.addEventListener('abort', drop);
  try {
    const opening = media.getUserMedia({ audio: true }).then((opened) => {
      stream = opened;
      if (over) closeMic(); // 허용 창이 떠 있는 동안 떠났다.
      return opened;
    });
    const opened = await Promise.race([opening, left]);
    if (!opened || cancel.signal.aborted) return cancelled;

    const mimeType = ['audio/mp4', 'audio/webm;codecs=opus'].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(opened, mimeType ? { mimeType } : {});
    const chunks: Blob[] = [];
    recorder.addEventListener('dataavailable', (event) => chunks.push(event.data));
    const stopped = new Promise<void>((resolve, reject) => {
      recorder.addEventListener('stop', () => resolve());
      recorder.addEventListener('error', () => reject(new Error('녹음 오류')));
    });
    // 전화가 오거나 앱이 뒤로 가면 거기까지의 소리를 남긴다.
    opened.getTracks().forEach((track) => track.addEventListener('ended', cut));
    document.addEventListener('visibilitychange', onHide);
    recorder.start();
    const from = Date.now();
    onStart?.();
    await Promise.race([pause(maxMs, stop.signal), left, stopped]);
    const ms = Date.now() - from;
    if (recorder.state !== 'inactive') recorder.stop();
    if (cancel.signal.aborted) {
      stopped.catch(() => {});
      return cancelled;
    }
    await Promise.race([stopped, pause(STOP_WAIT_MS)]);
    const blob = new Blob(chunks, { type: recorder.mimeType });
    if (cancel.signal.aborted) return cancelled;
    return blob.size ? { ok: true, clip: makeClip(blob, ms) } : { ok: false, error: 'failed' };
  } finally {
    over = true;
    closeMic();
    document.removeEventListener('visibilitychange', onHide);
    signal?.removeEventListener('abort', drop);
    release();
  }
}

function makeClip(blob: Blob, ms: number): Clip {
  let url: string | null = URL.createObjectURL(blob);
  let audio: HTMLAudioElement | null = null;
  let stopNow = () => {};
  return {
    blob,
    ms,
    async play(signal) {
      if (!url) return 'failed';
      if (signal?.aborted) return 'cancelled';
      const run = new AbortController();
      const stop = () => { audio?.pause(); run.abort(); };
      const release = takeAudio(stop);
      hush();
      stopNow = stop;
      signal?.addEventListener('abort', stop);
      try {
        audio ??= new Audio(url);
        const mine = audio;
        const ended = new Promise<void>((resolve) => {
          for (const type of ['ended', 'error']) mine.addEventListener(type, () => resolve(), { once: true, signal: run.signal });
        });
        mine.currentTime = 0;
        await mine.play();
        await Promise.race([ended, pause(ms + STOP_WAIT_MS, run.signal)]); // 종료 신호가 없어도 멈춰 있지 않는다.
        return run.signal.aborted ? 'cancelled' : mine.error ? 'failed' : 'done';
      } catch {
        return run.signal.aborted ? 'cancelled' : 'failed';
      } finally {
        signal?.removeEventListener('abort', stop);
        run.abort();
        release();
      }
    },
    dispose() {
      stopNow();
      if (url) URL.revokeObjectURL(url);
      url = audio = null;
    },
  };
}
