// 앱의 소리는 한 번에 하나. 누름 처리 안에서 앞에 await 없이 play를 부른다(iOS는 누른 순간에만 소리를 허용한다).
import { useSyncExternalStore } from 'react';
import { speak, type SoundWay, type SpeakEnd } from '../device/index.ts';
import { langOf } from '../lang/index.ts';

export type SoundState = {
  /** 무엇의 소리인지. 부르는 화면이 정한다 */
  key: string | null;
  /** 누른 때부터 끝날 때까지. 소리가 실제로 시작된 것은 line으로 안다 */
  playing: boolean;
  /** 읽고 있는 줄. 시작 신호가 온 때부터 */
  line: number | null;
  /** 이번에 읽은 줄 수 */
  read: number;
  /** 눌렀는데 2초가 지나도 시작 신호가 없음 */
  isLate: boolean;
  /** 마지막 재생의 결과. 취소는 남기지 않는다 */
  end: Exclude<SpeakEnd, 'cancelled'> | null;
  /** 이 key의 소리를 끝까지 들은 횟수 */
  heard: number;
  /** 이 key를 재생한 횟수. 한 줄도 들리지 않은 것은 세지 않는다 */
  spent: number;
  /** 이번 재생의 빠르기와 번호. 막대가 처음부터 다시 차게 한다 */
  rate: number;
  turn: number;
};

const IDLE: SoundState = { key: null, playing: false, line: null, read: 0, isLate: false, end: null, heard: 0, spent: 0, rate: 1, turn: 0 };

/** 설정의 빠르기와, 기본이 아닌 지역. 기본이면 비어 있어 0.10.0까지와 같은 길로 같은 음성을 쓴다. 없는 음성은 다른 것으로 읽지 않고 '음성 없음'이다 */
let liked: { rate: number; voices: Record<string, string> } = { rate: 1, voices: {} };

/** [느리게]의 빠르기. 설정의 빠르기에 곱한다 */
export const SLOW = 0.75;
/** 한 글자를 읽는 시간(초): 중국어는 한 글자가 한 소리, 영어는 1분에 150단어쯤 */
const SECS_PER_CHAR = { zh: 0.27, latin: 0.068 };
/** 읽는 데 걸리는 시간의 어림(초). 막대의 길이와 채워지는 빠르기로만 쓴다 */
export const readSecs = (text: string, lang: string, rate = 1): number => Math.max(1, [...text].length * SECS_PER_CHAR[lang.startsWith('zh') ? 'zh' : 'latin']) / rate;

let state = IDLE;
let run: AbortController | null = null;
let startedAt = 0;
let endedAt = -Infinity;
const listeners = new Set<() => void>();
const set = (next: SoundState) => {
  state = next;
  listeners.forEach((tell) => tell());
};

function play(key: string, lines: string | string[], lang: string, options: { gapMs?: number; rate?: number } = {}): void {
  run?.abort();
  const mine = new AbortController();
  run = mine;
  startedAt = performance.now();
  const old = state.key === key ? state : IDLE;
  const rate = (options.rate ?? 1) * liked.rate;
  // 듣던 중에 처음부터 다시 낸 것도 한 번 들은 것이다.
  set({ key, playing: true, line: null, read: 0, isLate: false, end: null, heard: old.heard, spent: old.spent + (old.playing && old.read > 0 ? 1 : 0), rate, turn: state.turn + 1 });
  const total = typeof lines === 'string' ? 1 : lines.length;
  void speak(lines, liked.voices[lang] ?? langOf(lang)?.ttsLang ?? lang, {
    ...options, ...(rate !== 1 && { rate }),
    signal: mine.signal,
    onLine: (line) => { if (run === mine) set({ ...state, line, read: line ?? (state.line ?? -1) + 1, isLate: false }); },
    onLate: () => { if (run === mine) set({ ...state, isLate: true }); },
  }).then(({ end, played }) => {
    if (run !== mine) return;
    run = null;
    endedAt = performance.now();
    // 녹음처럼 다른 소리가 끊은 것이면 멈춘 것으로만 둔다.
    set({ ...state, playing: false, line: null, isLate: false, end: end === 'cancelled' ? null : end, heard: state.heard + (played >= total ? 1 : 0), spent: state.spent + (played > 0 ? 1 : 0) });
  });
}

function stop(): void {
  const old = run;
  run = null;
  old?.abort();
  if (!state.playing) return;
  endedAt = performance.now();
  set({ ...state, playing: false, line: null, isLate: false, spent: state.spent + (state.read > 0 ? 1 : 0) });
}

const TWICE_MS = 500;

/** 듣기와 멈춤이 같은 자리에 있는 단추. 막 시작한 소리를 멈추거나, 막 멈춘 소리를 다시 내지 않는다 */
function toggle(...what: Parameters<typeof play>): void {
  const now = performance.now();
  if (state.key !== what[0]) play(...what);
  else if (state.playing ? now - startedAt > TWICE_MS : now - endedAt > TWICE_MS) state.playing ? stop() : play(...what);
}

/** [느리게]: 멈추어 있든 듣던 중이든 처음부터 느리게. 막 누른 것을 또 누르면 그대로 둔다 */
function slow(key: string, lines: string | string[], lang: string, options: { gapMs?: number } = {}): void {
  if (state.key === key && state.playing && state.rate === SLOW * liked.rate && performance.now() - startedAt < TWICE_MS) return;
  play(key, lines, lang, { ...options, rate: SLOW });
}

/** 다른 화면으로 옮길 때 */
function reset(): void {
  stop();
  if (state !== IDLE) set(IDLE);
}

export const sound = { play, toggle, slow, stop, reset, now: () => state, like: (next: typeof liked) => { liked = next; } };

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
  if (state.end === 'no-end' || state.isLate) return '소리 확인 안 됨';
  return null;
}

/** 소리가 실제로 나고 있는지(시작 신호가 온 뒤) */
export const isOn = (state: SoundState): boolean => state.playing && state.line !== null;

// ── 소리 확인: 앱은 들렸는지 알 수 없어 사람에게 묻는다 ──

/** tone: 신호음. again: 무음 모드를 끄고 기본으로 한 번 더. record: 녹음한 뒤의 기본 */
export type SoundAsk = SoundWay | 'tone' | 'again' | 'record';
export type SoundTry = { ask: SoundAsk; isHeard: boolean; /** 온 신호와 그때(초) */ signals: string };
export type CheckStep = { is: 'ask'; ask: SoundAsk } | { is: 'over'; /** 들린 방식 */ way: SoundWay | null; /** 못 들은 까닭: 소리가 나가는 곳인지 음성인지 */ stuck: 'output' | 'voice' | null };

export const wayOf = (ask: SoundAsk): SoundWay => (ask === 'session' || ask === 'clip' ? ask : 'plain');

/**
 * 다음에 물을 것. 기본 → (안 들리면) 신호음 → 무음 모드를 끄고 기본 한 번 더 → 재생 방식 → 짧은 무음. 들리면 그 자리에서 마친다.
 * 신호음도 안 들리면 음량이나 블루투스의 일이라 더 묻지 않는다. 도중에 끊긴 것도 안 들린 것이다.
 */
export function checkStep(tries: SoundTry[]): CheckStep {
  const order: SoundAsk[] = ['plain', 'tone', 'again', 'session', 'clip'];
  for (const [i, ask] of order.entries()) {
    const one = tries[i];
    if (!one) return { is: 'ask', ask };
    if (ask === 'tone' ? !one.isHeard : one.isHeard) return { is: 'over', way: ask === 'tone' ? null : wayOf(ask), stuck: ask === 'tone' ? 'output' : null };
  }
  return { is: 'over', way: null, stuck: 'voice' };
}

const ASK_NAME: Record<SoundAsk, string> = { plain: '기본', tone: '신호음', again: '기본 다시', session: '재생 방식', clip: '짧은 무음', record: '녹음 후 기본' };
export const wayName = (way: SoundWay): string => ASK_NAME[way];
/** 만드는 쪽에 붙여 넣을 글: 방식, 음성, 온 신호, iOS 버전뿐이다 */
export function checkText(tries: SoundTry[], { version, ios, isHomeApp, voices }: { version: string; ios: string | null; isHomeApp: boolean; voices: (string | null)[] }): string {
  const step = checkStep(tries);
  const way = step.is === 'over' ? step.way : null;
  return [
    `소리 확인 ${version}, iOS ${ios ?? '미확인'}, ${isHomeApp ? '홈 화면 앱' : 'Safari'}`,
    `음성: 중국어 ${voices[0] ?? '없음'}, 영어 ${voices[1] ?? '없음'}`,
    `결과: ${way ? wayName(way) : '들린 방식 없음'}`,
    ...tries.map((t) => `${ASK_NAME[t.ask]}: ${t.isHeard ? '들림' : '안 들림'}${t.signals ? ` (${t.signals})` : ''}`),
  ].join('\n');
}

/** iOS 26부터 Safari는 OS 자리를 18_x로 고정한다. 홈 화면 앱에는 Version/이 없어 26에서 생긴 기능으로만 가른다(check/logic.js와 같다) */
export function iosVersion(userAgent: string, hasIos26Feature: boolean): string | null {
  const os = userAgent.match(/iPhone OS (\d+)_(\d+)/);
  if (!os) return null;
  return userAgent.match(/Version\/(\d+\.\d+)/)?.[1] ?? (os[1] === '18' && hasIos26Feature ? '26 이상' : `${os[1]}.${os[2]}`);
}
