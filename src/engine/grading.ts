import type { Card, Clock, DayState, Dir, Grade, LogEntry, PlannedScreen } from './types.ts';
import { APP, PARAMS, SUSPEND_MISSES } from './constants.ts';
import { ymd } from './day.ts';
import { grade, retrievability } from './memory.ts';
import { cardKey, keyOf, must } from './util.ts';

type LogExtra = Pick<LogEntry, 'screen' | 'targets' | 'hinted' | 'sentenceRef' | 'sentenceShown' | 'revealMs' | 'totalMs' | 'plays'>;

export function putCard(d: DayState, card: Card): void {
  d.cards[cardKey(card)] = card;
  d.changes.cards.push(card);
}

function log(d: DayState, c: Clock, before: Card, after: Card, src: LogEntry['src'], g: Grade | undefined, changed: boolean, extra: LogExtra = {}): void {
  const item = d.items[before.itemId];
  const hadState = before.s !== undefined;
  d.changes.log.push({
    id: `${d.day}:${d.logBase}:${++d.logN}`,
    ts: c.ms, day: d.day, ymd: ymd(d.day), tz: c.tz,
    itemId: before.itemId, dir: before.dir, kind: item?.kind ?? 'word',
    src, grade: g, changed,
    first: !hadState,
    elapsedDays: before.lastDay === undefined ? undefined : Math.max(0, d.day - before.lastDay),
    elapsedMs: before.lastMs === undefined ? undefined : c.ms - before.lastMs,
    sinceEvidenceDays: before.evidenceAt.length ? d.day - Math.min(...before.evidenceAt) : undefined,
    sBefore: before.s, dBefore: before.d, rBefore: hadState ? retrievability(before, d.day) : undefined,
    sAfter: after.s, dAfter: after.d, dueDayAfter: after.dueDay,
    ...extra,
    app: APP, params: PARAMS,
  });
}

function blank(itemId: string, dir: Dir): Card {
  return { itemId, dir, status: 'candidate', evidenceAt: [], reps: 0, lapses: 0, shown: {} };
}

/** 복습 화면의 판정 하나(5.4, 5.5) */
export function reviewGrade(d: DayState, c: Clock, key: string, g: Grade, screen: PlannedScreen, screenNo: number, extra: LogExtra): void {
  const before = must(d.cards[key]);
  const res = grade(before, g, d.day);
  const ref = screen.sentence.ref;
  const n = (before.shown[ref]?.n ?? 0) + 1;
  const card: Card = { ...res.card, shown: { ...before.shown, [ref]: { day: d.day, n } }, lastRef: ref };
  if (res.changed) {
    card.lastMs = c.ms;
    delete card.hinted;
    if (before.status === 'candidate') d.record.newCards++;
  }
  if (g === 1) {
    card.lapses = before.lapses + 1;
    if (card.lapses >= SUSPEND_MISSES) card.status = 'suspended';
    d.tally.missed++;
  } else d.tally.known++;
  d.record.reviewed++;
  putCard(d, card);
  log(d, c, before, card, 'review', g, res.changed, {
    ...extra, screen: screenNo, targets: screen.targets.length, hinted: screen.hinted || undefined,
    sentenceRef: ref, sentenceShown: n,
  });
}

/** '다른 말로 함': 상태는 그대로, 카드는 다음 날 뜻과 함께 다시 나온다(5.5) */
export function saidOtherwise(d: DayState, c: Clock, key: string, screen: PlannedScreen, screenNo: number, extra: LogExtra): void {
  const before = must(d.cards[key]);
  const ref = screen.sentence.ref;
  const n = (before.shown[ref]?.n ?? 0) + 1;
  const card: Card = { ...before, hinted: true, shown: { ...before.shown, [ref]: { day: d.day, n } }, lastRef: ref };
  if (card.status === 'active') card.dueDay = d.day + 1;
  putCard(d, card);
  log(d, c, before, card, 'other', undefined, false, { ...extra, screen: screenNo, targets: 1, sentenceRef: ref, sentenceShown: n });
}

/**
 * 막혔다는 증거 하나(5.9): 카드가 없으면 후보, 후보면 증거 추가, 카드면 '몰랐음',
 * 보류된 카드는 뜻을 열어 봤을 때만 풀고 다음 날 예정으로 둔다.
 */
export function evidence(d: DayState, c: Clock, itemId: string, dir: Dir, priority: 1 | 3, srcRef: string | undefined, src: 'lookup' | 'tryout'): void {
  const key = keyOf(itemId, dir);
  const before = d.cards[key];
  if (!before) {
    putCard(d, { ...blank(itemId, dir), priority, evidenceAt: [d.day], srcRef });
    d.tally.added++;
    return;
  }
  if (before.status === 'candidate') {
    const days = before.evidenceAt.includes(d.day) ? before.evidenceAt : [...before.evidenceAt, d.day];
    const seen = days.length >= 2 ? 2 : 3;
    const next = Math.min(before.priority ?? 3, priority, seen) as 1 | 2 | 3;
    if (days !== before.evidenceAt || next !== before.priority) putCard(d, { ...before, evidenceAt: days, priority: next, srcRef: before.srcRef ?? srcRef });
    return;
  }
  if (before.status === 'suspended') {
    if (src !== 'lookup') return;
    const card: Card = { ...before, status: before.s === undefined ? 'candidate' : 'active', lapses: 0 };
    if (card.status === 'active') card.dueDay = d.day + 1;
    else card.evidenceAt = [d.day];
    putCard(d, card);
    return;
  }
  graded(d, c, before, 1, src);
}

/** 써 보기 '됐음': 꺼내 쓰기 카드가 있을 때만 '알았음' */
export function tryoutOk(d: DayState, c: Clock, itemId: string): void {
  const card = d.cards[keyOf(itemId, 'produce')];
  if (card?.status === 'active') graded(d, c, card, 3, 'tryout');
}

/** 써 보기 '다른 말로 됨': 기록만 */
export function tryoutOther(d: DayState, c: Clock, itemId: string): void {
  const card = d.cards[keyOf(itemId, 'produce')];
  if (card) log(d, c, card, card, 'other', undefined, false);
}

function graded(d: DayState, c: Clock, before: Card, g: Grade, src: 'lookup' | 'tryout'): void {
  const res = grade(before, g, d.day);
  const card = res.changed ? { ...res.card, lastMs: c.ms } : res.card;
  if (card !== before) putCard(d, card);
  log(d, c, before, card, src, g, res.changed);
}
