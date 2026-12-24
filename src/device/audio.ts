// 소리를 쓰는 일은 한 번에 하나다: 읽어 주기, 녹음, 녹음 다시 듣기.
declare global {
  interface Navigator {
    /** iOS 17부터. 형 자료에 아직 없다. */
    audioSession?: { type: 'auto' | 'playback' | 'play-and-record' };
  }
}

type Session = NonNullable<Navigator['audioSession']>['type'];

let current: { stop: () => void } | null = null;
let silence: HTMLAudioElement | null = null;

function setSession(type: Session) {
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch { /* 지원하지 않는 값이면 그대로 둔다. */ }
}

function silentFile(): string {
  const size = 8000;
  const wav = new DataView(new ArrayBuffer(44 + size));
  const text = (at: number, value: string) => [...value].forEach((char, i) => wav.setUint8(at + i, char.charCodeAt(0)));
  text(0, 'RIFF'); wav.setUint32(4, 36 + size, true); text(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, 8000, true); wav.setUint32(28, 8000, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true);
  text(36, 'data'); wav.setUint32(40, size, true);
  new Uint8Array(wav.buffer, 44).fill(128);
  return URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
}

/**
 * 소리를 쓰기 시작한다. 쓰고 있던 것은 그 자리에서 멈춘다. 누른 순간에 부른다.
 * iOS는 무음 모드에서 음성 합성만 막으므로 읽어 줄 때는 재생 방식을 미디어로 바꾸고,
 * 바꿀 수 없는 옛 iOS를 위해 소리 없는 파일을 함께 튼다(silent).
 * @returns 다 쓴 후 부르는 함수. 이미 다른 것이 쓰고 있으면 아무 일도 하지 않는다.
 */
export function takeAudio(type: Session, stop: () => void, silent = false): () => void {
  current?.stop();
  const mine = { stop };
  current = mine;
  setSession(type);
  if (silent) {
    silence ??= Object.assign(new Audio(silentFile()), { loop: true });
    silence.play().catch(() => {});
  } else silence?.pause();
  return () => {
    if (current !== mine) return;
    current = null;
    silence?.pause();
    setSession('auto');
  };
}

/** ms가 지나거나 signal이 끊기면 이어진다. */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}
