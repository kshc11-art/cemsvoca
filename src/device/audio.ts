// 소리를 쓰는 일은 한 번에 하나다: 읽어 주기, 녹음, 녹음 다시 듣기.
declare global {
  interface Navigator {
    /** iOS 17부터. 형 자료에 아직 없다. */
    audioSession?: { type: 'auto' | 'playback' | 'play-and-record' };
  }
}

type Session = NonNullable<Navigator['audioSession']>['type'];

let current: { stop: () => void } | null = null;
/** 앱이 정해 둔 재생 방식. 같으면 건드리지 않는다 */
let session: Session = 'auto';

/** 마이크를 쓸 때와, 기본이 아닌 방식으로 읽을 때만 부른다 */
export function setSession(type: Session): void {
  if (type === session) return;
  session = type;
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch { /* 지원하지 않는 값이면 그대로 둔다. */ }
}

/**
 * 소리를 쓰기 시작한다. 쓰고 있던 것은 그 자리에서 멈춘다. 누른 순간에 부른다.
 * @param end 다 쓴 후 되돌리는 일
 * @returns 다 쓴 후 부르는 함수. 이미 다른 것이 쓰고 있으면 아무 일도 하지 않는다.
 */
export function takeAudio(stop: () => void, end: () => void = () => {}): () => void {
  current?.stop();
  const mine = { stop };
  current = mine;
  return () => {
    if (current !== mine) return;
    current = null;
    end();
  };
}

/**
 * 읽어 주는 방식. 기본(plain)은 speechSynthesis.speak()뿐이고, 대상 아이폰에서 사람이 들은 것은 이것 하나다(check 0.1.1).
 * 나머지는 기본이 들리지 않을 때 소리 확인에서 하나씩 해 보는 것이다. iOS 27.2에서 읽는 소리는 앱의 프로세스가, <audio>와
 * navigator.audioSession은 다른 프로세스가 맡아 서로를 끊을 수 있다(DESIGN 11장).
 * - session: 재생 방식을 playback으로 바꾸어 두고 되돌리지 않는다
 * - clip: 거기에 소리 없는 0.05초를 누를 때마다 한 번
 * - loop: 소리 없는 파일을 읽는 동안 되풀이하고, 마치면 멈추고 되돌린다. 0.5.0까지의 방식이며 대상 아이폰에서 들리지 않았다
 */
export const WAYS = ['plain', 'session', 'clip', 'loop'] as const;
export type SoundWay = typeof WAYS[number];

const CLIP_SECS = 0.05;
const silent: { clip?: HTMLAudioElement; loop?: HTMLAudioElement } = {};

function silentFile(secs: number): string {
  const size = Math.round(8000 * secs);
  const wav = new DataView(new ArrayBuffer(44 + size));
  const text = (at: number, value: string) => [...value].forEach((char, i) => wav.setUint8(at + i, char.charCodeAt(0)));
  text(0, 'RIFF'); wav.setUint32(4, 36 + size, true); text(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, 8000, true); wav.setUint32(28, 8000, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true);
  text(36, 'data'); wav.setUint32(40, size, true);
  new Uint8Array(wav.buffer, 44).fill(128);
  return URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
}

/** 읽기 전에 그 방식을 갖춘다. 누른 순간에 speak()보다 먼저 부른다. 함께 트는 소리 없는 파일을 돌려준다 */
export function openWay(way: SoundWay): HTMLAudioElement | null {
  if (way !== 'loop') hush();
  setSession(way === 'plain' ? 'auto' : 'playback');
  if (way !== 'clip' && way !== 'loop') return null;
  const file = silent[way] ??= Object.assign(new Audio(silentFile(way === 'loop' ? 1 : CLIP_SECS)), { loop: way === 'loop' });
  file.play().catch(() => {});
  return file;
}
/** 다 읽은 후. 되돌릴 것은 loop에만 있다 */
export function closeWay(way: SoundWay): void {
  if (way !== 'loop') return;
  hush();
  setSession('auto');
}
/** 되풀이하던 소리 없는 파일을 멈춘다 */
export function hush(): void {
  if (silent.loop && !silent.loop.paused) silent.loop.pause();
}

/** 소리 확인의 결과: 이 기기에서 들린 방식. 다른 기기의 것이 따라오지 않게 백업에 넣지 않고 localStorage에 둔다 */
export type SoundCheck = { way: SoundWay; isHeard: boolean; at: number };
const KEPT = 'cems.sound';
/** 적을 수 없는 기기에서 앱이 열려 있는 동안만 */
let held: SoundCheck | null = null;

export function soundCheck(): SoundCheck | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as SoundCheck | null;
    return kept && WAYS.includes(kept.way) ? kept : null;
  } catch { return held; }
}
export const soundWay = (): SoundWay => soundCheck()?.way ?? 'plain';
export function keepSoundCheck(check: SoundCheck): void {
  try {
    localStorage.setItem(KEPT, JSON.stringify(check));
    held = null;
  } catch { held = check; }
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
