import { fsrs, generatorParameters, createEmptyCard, State, type Card as FCard, type Grade as FGrade } from 'ts-fsrs';
import type { Card, Grade } from './types.ts';
import { EARLY_SHARE, MAX_INTERVAL, RETENTION, W } from './constants.ts';
import { noon } from './day.ts';

const scheduler = fsrs(
  generatorParameters({ w: W, request_retention: RETENTION, maximum_interval: MAX_INTERVAL, enable_fuzz: false, enable_short_term: false }),
);

const DECAY = -W[20]!;
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1;

type Mem = Pick<Card, 's' | 'd' | 'lastDay'>;

/** 기억 확률. 상태가 없으면 0 */
export function recall(s: number, elapsedDays: number): number {
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / s, DECAY);
}

export function retrievability(card: Mem, today: number): number {
  if (card.s === undefined || card.lastDay === undefined) return 0;
  return recall(card.s, today - card.lastDay);
}

/** ts-fsrs의 계산 결과. 상태가 비어 있으면 새 카드(8장) */
export function nextMemory(card: Mem, g: Grade, today: number): { s: number; d: number; interval: number } {
  const now = noon(today);
  const from: FCard =
    card.s === undefined || card.d === undefined || card.lastDay === undefined
      ? createEmptyCard(now)
      : { ...createEmptyCard(now), stability: card.s, difficulty: card.d, state: State.Review, reps: 1, last_review: noon(card.lastDay) };
  const out = scheduler.next(from, now, g as unknown as FGrade).card;
  return { s: out.stability, d: out.difficulty, interval: out.scheduled_days };
}

/** 첫 등급의 난도(FSRS가 새 카드에 주는 값). 낱말 확인이 안정도를 스스로 정해 카드를 만들 때 쓴다(0.13.0) */
export const firstD = (g: Grade): number => nextMemory({} as Mem, g, 0).d;

/** 다음에 묻는 날: 예정일과 확인일 가운데 이른 날 */
export function nextDay(card: Pick<Card, 'dueDay' | 'checkDay'>): number | undefined {
  if (card.checkDay === undefined) return card.dueDay;
  return card.dueDay === undefined ? card.checkDay : Math.min(card.dueDay, card.checkDay);
}

export function isDue(card: Card, today: number): boolean {
  return card.status === 'active' && (nextDay(card) ?? Infinity) <= today;
}

/**
 * 판정 하나를 카드에 반영한다(8장).
 * - 같은 학습일의 두 번째 판정은 상태를 바꾸지 않는다. '몰랐음'이면 예정일은 두고 확인일을 다음 날로 둔다.
 * - early 'ignore'(문장 화면에서 누르지 않은 말): 기한 전의 성공은 상태를 바꾸지 않고 확인일만 지운다. 'count'(써 보기)는 이른 판정도 계산한다.
 * - early 'half'(0.10.0, 사용자가 스스로 답한 것: 플래시카드, 단추, 쳐 넣기): 간격의 절반이 지난 뒤의 성공만 계산한다(ripe).
 *   FSRS는 이른 복습을 적게 늘리지만 0은 아니어서, 날마다 답하면 30일에 안정도가 제때 복습의 두 배가 된다(112일 대 57일). 절반 뒤만 세면 그렇게 부풀지 않는다.
 * - 그날 표현장에서 뜻을 본 카드의 '알았음'과 '쉬움'은 2로 계산한다.
 */
export type Early = 'count' | 'ignore' | 'half';

/** 기한 전이어도 맞힘을 계산할 만큼 지났는가: 간격의 절반(EARLY_SHARE) */
export function ripe(card: Pick<Card, 'dueDay' | 'lastDay'>, today: number): boolean {
  if (card.dueDay === undefined || card.lastDay === undefined) return true;
  return today - card.lastDay >= Math.ceil((card.dueDay - card.lastDay) * EARLY_SHARE);
}

export function grade(card: Card, g0: Grade, today: number, early: Early = 'count'): { card: Card; changed: boolean; peeked: boolean } {
  if (card.lastDay !== undefined && today <= card.lastDay) {
    if (g0 !== 1) return { card, changed: false, peeked: false };
    return { card: { ...card, checkDay: card.lastDay + 1 }, changed: false, peeked: false };
  }
  if (early !== 'count' && g0 !== 1 && card.dueDay !== undefined && card.dueDay > today && (early === 'ignore' || !ripe(card, today))) {
    if (card.checkDay === undefined) return { card, changed: false, peeked: false };
    const { checkDay: _, ...rest } = card;
    return { card: rest, changed: false, peeked: false };
  }
  const peeked = card.peekDay === today && g0 >= 3;
  const g: Grade = peeked ? 2 : g0;
  const m = nextMemory(card, g, today);
  // 8장의 라이브러리 간격과 5.4의 "'몰랐음' 카드는 다음 날"이 다르다. 틀린 것을 다음 날 다시 보는 쪽을 따른다
  const dueDay = today + (g === 1 ? 1 : m.interval);
  const { checkDay: _c, peekDay: _p, ...rest } = card;
  return {
    card: { ...rest, status: 'active', s: m.s, d: m.d, dueDay, lastDay: today, lastGrade: g, reps: card.reps + 1 },
    changed: true,
    peeked,
  };
}

/** 지금 이 판정을 하면 다음에 묻게 될 날 */
export function dueAfter(card: Card, g: Grade, today: number, early: Early = 'count'): number {
  return nextDay(grade(card, g, today, early).card)!;
}
