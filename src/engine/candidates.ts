import type { Card, DayRecord, Item, Range, Sentence } from './types.ts';
import { CANDIDATE_DAYS } from './constants.ts';
import { cardKey } from './util.ts';
import { retrievability } from './memory.ts';

const overlaps = (a: Range, b: Range) => a[0] < b[1] && b[0] < a[1];
const same = (a: Range, b: Range) => a[0] === b[0] && a[1] === b[1];

/**
 * 조각을 눌렀을 때 보여 줄 것(5.7)과 후보가 될 것(5.9).
 * 표현·문형이 먼저, 조각의 낱말이 그 아래. 조각이 고정 부분 하나와 정확히 같으면 낱말은 후보가 아니다.
 */
export function gloss(sentence: Sentence, itemId: string, pos: number | undefined, items: Record<string, Item>): { item: Item; candidate: boolean }[] {
  const hits = sentence.spans.filter((sp) => sp.item === itemId);
  const span = hits.find((sp) => sp.r[0]?.[0] === pos) ?? hits[0];
  const item = items[itemId];
  if (!span || !item) return [];
  if (item.name) return [{ item, candidate: false }];
  if (item.kind !== 'word') return [{ item, candidate: true }];
  const piece = span.r[0];
  if (!piece) return [{ item, candidate: true }];
  const out: { item: Item; candidate: boolean }[] = [];
  let exact = false;
  for (const sp of sentence.spans) {
    const it = items[sp.item];
    if (!it || it.kind === 'word' || !sp.r.some((r) => overlaps(r, piece))) continue;
    if (sp.r.some((r) => same(r, piece))) exact = true;
    if (!out.some((o) => o.item.id === it.id)) out.push({ item: it, candidate: true });
  }
  out.push({ item, candidate: !exact });
  return out;
}

/** 14일 동안 카드가 되지 못한 후보(5.9) */
export function expired(card: Card, today: number, days: DayRecord[]): boolean {
  if (card.status !== 'candidate') return false;
  const from = Math.max(...card.evidenceAt, -Infinity);
  // 쉬는 날에는 아무것도 쌓이지 않으므로(5.10) 학습한 날만 센다. 달력으로 세면 2주를 쉰 날 후보가 모두 사라진다
  return days.filter((r) => r.day > from && r.day < today).length >= CANDIDATE_DAYS;
}

const kindRank = (items: Record<string, Item>, c: Card) => (items[c.itemId]?.kind === 'word' ? 1 : 0);
const byKey = (a: Card, b: Card) => (cardKey(a) < cardKey(b) ? -1 : 1);

/** 5.4의 대상 목록: 예정 카드(기억 확률이 낮은 순), 이어서 후보(5.9의 순서) */
export function reviewQueue(cards: Card[], items: Record<string, Item>, today: number): Card[] {
  const due = cards
    .filter((c) => c.status === 'active' && c.dueDay !== undefined && c.dueDay <= today && items[c.itemId])
    .sort((a, b) => retrievability(a, today) - retrievability(b, today) || byKey(a, b));
  const fresh = cards
    // 후보는 다음 학습일부터 대상이다
    .filter((c) => c.status === 'candidate' && items[c.itemId] && Math.min(...c.evidenceAt) < today)
    .sort(
      (a, b) =>
        (a.priority ?? 3) - (b.priority ?? 3) ||
        kindRank(items, a) - kindRank(items, b) ||
        Math.min(...a.evidenceAt) - Math.min(...b.evidenceAt) ||
        byKey(a, b),
    );
  return [...due, ...fresh];
}
