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
  /** 이 key를 재생한 횟수. 한 줄도 들리지 않은 것은 세지 않는다 */
  spent: number;
};

const IDLE: SoundState = { key: null, playing: false, line: null, read: 0, end: null, heard: 0, spent: 0 };

let state = IDLE;
let run: AbortController | null = null;
let startedAt = 0;
let endedAt = -Infinity;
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
  const { heard, spent } = state.key === key ? state : IDLE;
  set({ key, playing: true, line: null, read: 0, end: null, heard, spent });
  const total = typeof lines === 'string' ? 1 : lines.length;
  void speak(lines, langOf(lang)?.ttsLang ?? lang, {
    ...options,
    signal: mine.signal,
    onLine: (line) => { if (run === mine) set({ ...state, line, read: line ?? (state.line ?? -1) + 1 }); },
  }).then(({ end, played }) => {
    if (run !== mine) return;
    run = null;
    endedAt = performance.now();
    // 녹음처럼 다른 소리가 끊은 것이면 멈춘 것으로만 둔다.
    set({ ...state, playing: false, line: null, end: end === 'cancelled' ? null : end, heard: state.heard + (played >= total ? 1 : 0), spent: state.spent + (played > 0 ? 1 : 0) });
  });
}

function stop(): void {
  const old = run;
  run = null;
  old?.abort();
  if (!state.playing) return;
  endedAt = performance.now();
  set({ ...state, playing: false, line: null, spent: state.spent + (state.read > 0 ? 1 : 0) });
}

const TWICE_MS = 500;

/** 듣기와 멈춤이 같은 자리에 있는 단추. 막 시작한 소리를 멈추거나, 막 멈춘 소리를 다시 내지 않는다 */
function toggle(...what: Parameters<typeof play>): void {
  const now = performance.now();
  if (state.key !== what[0]) play(...what);
  else if (state.playing ? now - startedAt > TWICE_MS : now - endedAt > TWICE_MS) state.playing ? stop() : play(...what);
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
