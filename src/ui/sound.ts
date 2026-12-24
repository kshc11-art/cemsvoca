// 앱의 소리는 한 번에 하나. 누름 처리 안에서 앞에 await 없이 play를 부른다(iOS는 누른 순간에만 소리를 허용한다).
import { useSyncExternalStore } from 'react';
import { speak, type SpeakEnd } from '../device/index.ts';
import { langOf } from '../lang/index.ts';

export type SoundState = {
  /** 무엇의 소리인지. 부르는 화면이 정한다 */
  key: string | null;
  playing: boolean;
  /** 읽고 있는 줄 */
  line: number | null;
  /** 이번에 읽은 줄 수 */
  read: number;
  /** 마지막 재생의 결과. 취소는 남기지 않는다 */
  end: Exclude<SpeakEnd, 'cancelled'> | null;
  /** 이 key의 소리를 끝까지 들은 횟수 */
  heard: number;
};

const IDLE: SoundState = { key: null, playing: false, line: null, read: 0, end: null, heard: 0 };

let state = IDLE;
let run: AbortController | null = null;
let startedAt = 0;
const listeners = new Set<() => void>();
const set = (next: SoundState) => {
  state = next;
  listeners.forEach((tell) => tell());
};

function play(key: string, lines: string | string[], lang: string, options: { gapMs?: number } = {}): void {
  run?.abort();
  const mine = new AbortController();
  run = mine;
  startedAt = performance.now();
  set({ key, playing: true, line: null, read: 0, end: null, heard: state.key === key ? state.heard : 0 });
  const total = typeof lines === 'string' ? 1 : lines.length;
  void speak(lines, langOf(lang)?.ttsLang ?? lang, {
    ...options,
    signal: mine.signal,
    onLine: (line) => { if (run === mine) set({ ...state, line, read: line ?? (state.line ?? -1) + 1 }); },
  }).then(({ end, played }) => {
    if (run !== mine) return;
    run = null;
    // 녹음처럼 다른 소리가 끊은 것이면 멈춘 것으로만 둔다.
    set({ ...state, playing: false, line: null, end: end === 'cancelled' ? null : end, heard: state.heard + (played >= total ? 1 : 0) });
  });
}

function stop(): void {
  const old = run;
  run = null;
  old?.abort();
  if (state.playing) set({ ...state, playing: false, line: null });
}

const TWICE_MS = 500;

/** 듣기와 멈춤이 같은 자리에 있는 단추. 두 번 누름이 방금 시작한 소리를 멈추지 않는다 */
function toggle(...what: Parameters<typeof play>): void {
  if (!state.playing || state.key !== what[0]) play(...what);
  else if (performance.now() - startedAt > TWICE_MS) stop();
}

/** 다른 화면으로 옮길 때 */
function reset(): void {
  stop();
  if (state !== IDLE) set(IDLE);
}

export const sound = { play, toggle, stop, reset, now: () => state };

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
};

/** key의 소리 상태. 다른 소리가 나고 있으면 멈춘 상태 */
export function useSound(key: string): SoundState {
  const now = useSyncExternalStore(subscribe, sound.now);
  return now.key === key ? now : IDLE;
}

/** 소리를 들을 수 없는 까닭. 들을 수 있으면 null */
export function soundTrouble(state: SoundState, langLabel: string): string | null {
  if (state.end === 'no-voice') return `${langLabel} 음성 없음`;
  if (state.end === 'unsupported') return '음성 기능 없음';
  if (state.end === 'failed') return '소리 재생 안 됨';
  if (state.end === 'no-end' && state.heard === 0) return '소리 확인 안 됨';
  return null;
}
