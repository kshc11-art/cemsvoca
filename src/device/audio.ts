// 소리를 쓰는 일은 한 번에 하나다: 읽어 주기, 녹음, 녹음 다시 듣기.
declare global {
  interface Navigator {
    /** iOS 17부터. 형 자료에 아직 없다. */
    audioSession?: { type: string };
  }
}

let current: { stop: () => void } | null = null;
/** 앱이 정해 둔 재생 방식. 같으면 건드리지 않는다 */
let session: 'auto' | 'playback' = 'auto';

/** 기본이 아닌 방식으로 읽을 때와, 그 뒤에 되돌릴 때만 쓴다. 기본 방식과 녹음은 부르지 않은 것과 같다 */
export function setSession(type: typeof session): void {
  if (type === session) return;
  session = type;
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch { /* 지원하지 않는 값이면 그대로 둔다. */ }
}

/**
 * 소리를 쓰기 시작한다. 쓰고 있던 것은 그 자리에서 멈춘다. 누른 순간에 부른다.
 * @returns 다 쓴 후 부르는 함수. 이미 다른 것이 쓰고 있으면 아무 일도 하지 않는다.
 */
export function takeAudio(stop: () => void): () => void {
  current?.stop();
  const mine = { stop };
  current = mine;
  return () => { if (current === mine) current = null; };
}

/**
 * 읽어 주는 방식. 기본(plain)은 speechSynthesis.speak()뿐이고, 대상 아이폰에서 사람이 들은 것은 이것 하나다(check 0.1.1).
 * 나머지는 기본이 들리지 않는 기기에서 소리 확인이 하나씩 해 보는 것이다. iOS 27.2에서 읽는 소리는 앱의 프로세스가, <audio>와
 * navigator.audioSession은 다른 프로세스가 맡아 서로를 끊을 수 있다(DESIGN 11장).
 * - session: 재생 방식을 playback으로 바꾸어 두고 되돌리지 않는다
 * - clip: 거기에 소리 없는 0.05초를 누를 때마다 한 번. 되풀이하지 않는다
 * 소리 없는 파일을 되풀이하던 0.2.0~0.5.0의 방식은 그 아이폰에서 들리지 않아 없앴다. 다시 넣지 않는다
 */
export const WAYS = ['plain', 'session', 'clip'] as const;
export type SoundWay = typeof WAYS[number];

const RATE = 8000;
function wavUrl(secs: number, at: (i: number) => number): string {
  const size = Math.round(RATE * secs);
  const wav = new DataView(new ArrayBuffer(44 + size));
  const text = (to: number, value: string) => [...value].forEach((char, i) => wav.setUint8(to + i, char.charCodeAt(0)));
  text(0, 'RIFF'); wav.setUint32(4, 36 + size, true); text(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, RATE, true); wav.setUint32(28, RATE, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true);
  text(36, 'data'); wav.setUint32(40, size, true);
  for (let i = 0; i < size; i += 1) wav.setUint8(44 + i, Math.round(128 + 127 * at(i)));
  return URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
}

let clip: HTMLAudioElement | null = null;
/** 읽기 전에 그 방식을 갖춘다. 누른 순간에 speak()보다 먼저 부른다 */
export function openWay(way: SoundWay, onClip: () => void): void {
  setSession(way === 'plain' ? 'auto' : 'playback');
  if (way !== 'clip') return;
  clip ??= new Audio(wavUrl(0.05, () => 0));
  clip.addEventListener('playing', onClip, { once: true });
  clip.play().catch(() => {});
}

const TONE_WAIT_MS = 2000;
/** 신호음(440Hz, 0.6초): 음량과 나가는 곳을 가리는 대조. 읽는 소리와 달리 무음 모드에서도 난다. 온 신호를 돌려준다. 누름 안에서 부른다 */
export async function playTone(): Promise<string[]> {
  const events: string[] = [];
  const run = new AbortController();
  const url = wavUrl(0.6, (i) => 0.6 * Math.min(1, i / 200) * Math.sin((2 * Math.PI * 440 * i) / RATE));
  const tone = new Audio(url);
  const stop = () => { run.abort(); };
  const release = takeAudio(stop);
  try {
    for (const type of ['playing', 'ended', 'error']) tone.addEventListener(type, () => { events.push(type); if (type !== 'playing') stop(); }, { signal: run.signal });
    await tone.play();
    await pause(TONE_WAIT_MS, run.signal);
  } catch (error) { events.push(`error ${error instanceof Error ? error.name : ''}`); }
  run.abort();
  release();
  tone.pause();
  tone.removeAttribute('src');
  tone.load();
  URL.revokeObjectURL(url);
  return events;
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
