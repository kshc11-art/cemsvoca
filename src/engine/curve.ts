import type { Card, Clock, Dir, Grade, LogEntry, Sentence, Snapshot, Status } from './types.ts';
import { grade, recall } from './memory.ts';
import { cardsOn, startedPacks, todayOf } from './plan.ts';
import { idsOf } from './decks.ts';
import { buildIndex, hasSentence } from './sentences.ts';
import { statusOf } from './notebook.ts';
import { nextDay } from './memory.ts';
import { must } from './util.ts';

export type CurvePoint = { day: number; r: number; seg: 'past' | 'now' | 'next' };

export type Memory = {
  dir: Dir;
  status: Card['status'];
  dueDay: number | null;
  /** 지금의 기억 확률 */
  r: number | null;
  s: number | null;
  /** 복습 사이의 간격(일): 지난 간격들, 이어서 지금 간격 */
  intervals: number[];
  curve: CurvePoint[];
  reviews: { day: number; grade: Grade }[];
  /** 방향별 상태와 다음에 묻는 날 */
  dirs: { dir: Dir; status: Status; dueDay?: number }[];
  /** 쓰인 문장: 시작한 묶음의 줄과 교체 문장 */
  sentences: Sentence[];
  heldBy?: Card['heldBy'];
};

const POINTS = 24;

function segment(from: number, to: number, s: number, seg: CurvePoint['seg']): CurvePoint[] {
  const out: CurvePoint[] = [];
  const stepBy = Math.max(1, Math.ceil((to - from) / POINTS));
  for (let day = from; day < to; day += stepBy) out.push({ day, r: recall(s, day - from), seg });
  out.push({ day: to, r: recall(s, to - from), seg });
  return out;
}

/**
 * '표현 자세히'의 기억 곡선: 기록에서 지난 구간들, 마지막 복습부터 기한까지의 지금 구간,
 * 기한에 '알았음'일 때의 다음 구간. dir을 주지 않으면 귀, 눈, 꺼내 쓰기 순으로 있는 카드를 쓴다.
 */
export function memoryOf(itemId: string, s: Snapshot, log: LogEntry[], c: Clock, dir?: Dir): Memory | null {
  const order: Dir[] = dir ? [dir] : ['listen', 'read', 'produce'];
  const today = todayOf(s, c);
  const cards = cardsOn(s, today);
  // 합쳐진 항목은 가리키는 항목의 카드를 보고, 기록은 옛 ID의 것까지 읽는다
  const ids = idsOf(s, itemId);
  const card = order.map((x) => cards.find((k) => k.itemId === ids[0] && k.dir === x)).find((k) => k);
  if (!card) return null;
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  // 되돌린 판정(undo 줄이 가리키는 줄)은 없던 것이다
  const undone = new Set(log.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : [])));
  // 기록을 지우고 새로 시작했으면(reset 줄, 0.11.0) 그 뒤의 줄만 지금의 카드를 말한다
  const since = Math.max(-Infinity, ...log.filter((e) => e.src === 'reset' && ids.includes(e.itemId) && e.dir === card.dir).map((e) => e.ts));
  const done = log
    .filter((e) => ids.includes(e.itemId) && e.dir === card.dir && e.changed && e.grade !== undefined && e.sAfter !== undefined && !undone.has(e.id) && e.ts > since)
    .sort((a, b) => a.day - b.day || a.ts - b.ts);
  const reviews = done.map((e) => ({ day: e.day, grade: e.grade! }));
  const curve: CurvePoint[] = [];
  const intervals: number[] = [];
  done.slice(1).forEach((next, i) => {
    const prev = must(done[i]);
    intervals.push(next.day - prev.day);
    curve.push(...segment(prev.day, next.day, prev.sAfter!, 'past'));
  });
  const live = card.s !== undefined && card.lastDay !== undefined && card.dueDay !== undefined;
  if (live) {
    const end = Math.max(card.dueDay!, today);
    intervals.push(card.dueDay! - card.lastDay!);
    curve.push(...segment(card.lastDay!, end, card.s!, 'now'));
    if (card.status === 'active') {
      const next = grade(card, 3, end).card;
      if (next.dueDay !== undefined && next.s !== undefined && next !== card) curve.push(...segment(end, next.dueDay, next.s, 'next'));
    }
  }
  return {
    dir: card.dir, status: card.status, dueDay: card.dueDay ?? null,
    r: live ? recall(card.s!, today - card.lastDay!) : null, s: card.s ?? null,
    intervals, curve, reviews,
    dirs: cards.filter((k) => k.itemId === itemId).map((k) => {
      const usable = hasSentence(k, index);
      return { dir: k.dir, status: statusOf(k, today, usable), dueDay: k.status === 'active' && usable ? nextDay(k) : undefined };
    }),
    sentences: index.byItem[itemId] ?? [],
    heldBy: card.heldBy,
  };
}
