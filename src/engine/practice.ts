import type {
  Card, Clock, Filter, Grade, Item, LogEntry, PlannedScreen, PracticeEvent, PracticeState, PracticeStep, ReviewScreen, Snapshot, Status, Round } from './types.ts';
import { isDue, nextDay, retrievability } from './memory.ts';
import { prefsOf, seedOf } from './prefs.ts';
import { ordered } from './sorts.ts';
import { blankRecord, cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { buildIndex, hasSentence } from './sentences.ts';
import { buildReview } from './review.ts';
import { daysOf, gradeOf, log, reviewGrade, saidOtherwise } from './grading.ts';
import { koByLemma, usesOf } from './uses.ts';
import { selection, statusOf } from './notebook.ts';
import { naturalDir } from './decks.ts';
import { cardKey, keyOf, lastByKey, must } from './util.ts';
import { REVIEW_STEP_MAX_SECS } from './constants.ts';

export const PRACTICE_SCREENS = 10;
const PLAN_MAX = 200;
// 기한이 된 것 다음에는 약한 것부터
const ORDER: Status[] = ['due', 'weak', 'learning', 'waiting', 'none', 'stable'];

type Plan = { items: number; screens: PlannedScreen[]; cards: Record<string, Card>; outside: string[]; itemMap: Record<string, Item>; blocked: boolean };

function plan(s: Snapshot, recent: LogEntry[], f: Filter, c: Clock): Plan {
  const today = todayOf(s, c);
  const rec = s.days.find((r) => r.day === today);
  const { rows, packOf } = selection(s, recent, f, today);
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const cards = cardsOn(s, today);
  const queue: Card[] = [];
  const outside: string[] = [];
  const itemMap: Record<string, Item> = {};
  for (const row of rows) {
    itemMap[row.item.id] = row.item;
    const own = cards.filter((k) => k.itemId === row.item.id && k.status !== 'suspended' && hasSentence(k, index));
    // 상태나 방향으로 걸렀으면 그 카드만 묻는다
    const picked = own.filter((k) => (!f.dir?.length || f.dir.includes(k.dir)) && (!f.status?.length || f.status.includes(statusOf(k, today))));
    // 보류되었거나 쓸 문장이 없는 카드는 묻지 않는다
    queue.push(...picked);
    if (s.cards.some((k) => k.itemId === row.item.id)) continue;
    const pack = packOf.get(row.item.id);
    const dir = pack ? (pack.kind === 'reading' ? 'read' : 'listen') : row.item.lang ? naturalDir(row.item.lang) : 'listen';
    if (f.dir?.length && !f.dir.includes(dir)) continue;
    const ghost: Card = { itemId: row.item.id, dir, status: 'candidate', evidenceAt: [], reps: 0, lapses: 0, shown: {} };
    queue.push(ghost);
    outside.push(cardKey(ghost));
  }
  const rank = (k: Card) => ORDER.indexOf(outside.includes(cardKey(k)) ? 'none' : statusOf(k, today));
  queue.sort((a, b) => rank(a) - rank(b) || retrievability(a, today) - retrievability(b, today) || (cardKey(a) < cardKey(b) ? -1 : 1));
  // 한 판의 차례(0.11.0): 설정의 순서. 씨앗은 그날과 오늘 한 연습의 수라 미리 보기와 시작이 같은 차례이고, 판마다 다르다
  const pr = prefsOf(s.settings);
  const seed = seedOf(`practice:${today}:${rec?.extra?.screens ?? 0}`);
  const metDay = new Map(rows.map((r) => [r.item.id, r.metDay]));
  const lately = new Set(recent.filter((e) => e.src !== 'lookup' && e.src !== 'undo').map((e) => e.itemId));
  const inOrder = ordered(queue, pr.order.practice, seed, {
    weak: (k) => Number(statusOf(k, today) === 'weak') + (k.lastGrade === 1 ? 1 : 0), added: (k) => metDay.get(k.itemId) ?? 0, recent: (k) => lately.has(k.itemId),
    ...(pr.recentFirst ? { first: (k: Card) => today - (metDay.get(k.itemId) ?? -Infinity) < 30 } : {}),
  });
  const screens = buildReview({
    cards: [], queue: inOrder, items: itemMap, index, today, order: { mixed: false, sentence: pr.order.sentence === 'random', seed },
    cap: Infinity, scale: 1, newLeft: Infinity, idPrefix: `p${today}-${c.ms}-`, usedRefs: rec?.usedRefs, maxScreens: PLAN_MAX,
  });
  return { items: rows.length, screens, cards: Object.fromEntries(queue.map((k) => [cardKey(k), k])), outside, itemMap, blocked: false };
}

const dueIn = (screens: PlannedScreen[], cards: Record<string, Card>, today: number) =>
  screens.flatMap((sc) => sc.targets).filter((k) => cards[k] && isDue(cards[k], today)).length;

export function practicePreview(s: Snapshot, recent: LogEntry[], f: Filter, c: Clock): { items: number; screens: number; dueIncluded: number; blocked: 'dayInProgress' | null } {
  const p = plan(s, recent, f, c);
  const first = p.screens.slice(0, PRACTICE_SCREENS);
  return { items: p.items, screens: first.length, dueIncluded: dueIn(first, p.cards, todayOf(s, c)), blocked: p.blocked ? 'dayInProgress' : null };
}

/** 표현장의 현재 필터 결과로 하는 연습(5.16). 대상이 없으면 null. 0.9.0부터 하루가 열려 있어도 시작한다(변경은 서로 접는다: applyToDay, applyToPractice). 한 판의 양은 o.size */
export function startPractice(s: Snapshot, recent: LogEntry[], f: Filter, c: Clock, o: { size?: Round } = {}): PracticeState | null {
  const p = plan(s, recent, f, c);
  if (p.blocked || !p.screens.length) return null;
  const day = todayOf(s, c);
  const used = new Set(p.screens.flatMap((sc) => sc.targets));
  const limit = Math.min(o.size ?? PRACTICE_SCREENS, p.screens.length);
  return {
    v: 1, day, seq: 0, lastMs: c.ms, logBase: c.ms, logN: 0, kind: 'recall',
    screens: p.screens, at: 0, limit, stopped: false,
    dueIncluded: dueIn(p.screens.slice(0, limit), p.cards, day),
    tally: { known: 0, missed: 0, counted: 0 }, missedNoCard: [], tomorrow: [],
    cards: Object.fromEntries(Object.entries(p.cards).filter(([k]) => used.has(k))),
    outside: p.outside.filter((k) => used.has(k)), items: p.itemMap,
    record: structuredClone(s.days.find((r) => r.day === day) ?? blankRecord(day)),
    changes: emptyChanges(),
  };
}

/** 도중에 보류되거나 지워진 카드는 판정하지 않는다 */
const live = (p: PracticeState, s: PlannedScreen) => s.targets.filter((k) => p.cards[k] !== undefined && p.cards[k].status !== 'suspended');

const over = (p: PracticeState) => p.stopped || p.at >= p.limit;

export function practiceStep(p: PracticeState): PracticeStep {
  if (over(p)) {
    return {
      kind: 'done',
      summary: {
        known: p.tally.known, missed: p.tally.missed, counted: p.tally.counted, tomorrow: p.tomorrow.length,
        held: (p.heldNow ?? []).flatMap((id) => (p.items[id] ? [p.items[id]] : [])),
        missedNoCard: p.missedNoCard.map((id) => must(p.items[id])), canMore: p.at < p.screens.length,
      },
    };
  }
  const s = must(p.screens[p.at]);
  const screen: ReviewScreen = {
    id: s.id, dir: s.dir, sentence: s.sentence, cue: s.cue, hinted: s.hinted,
    targets: live(p, s).map((key, _i, all) => {
      const card = must(p.cards[key]);
      const item = must(p.items[card.itemId]);
      // 후보와 복습 밖 항목은 연습으로 카드가 되지 않는다
      if (card.status !== 'active') return { item, card, ifKnown: null, ifPartly: null, ifMissed: null, heldIfMissed: false, ifEasy: null, uses: usesOf(item, item.lang ?? s.sentence.lang, koByLemma(Object.values(p.items))) };
      return { item, card, ...daysOf(card, s, all.length === 1, p.day, isDue(card, p.day), true), uses: usesOf(item, item.lang ?? s.sentence.lang, koByLemma(Object.values(p.items))) };
    }),
  };
  return { kind: 'review', screen, index: p.at, total: p.limit };
}

/** 연습의 사건 하나. 지금 화면의 것이 아니면 넘겨받은 상태를 그대로 돌려준다 */
export function practiceDispatch(p0: PracticeState, e: PracticeEvent, c: Clock): PracticeState {
  if (e.at !== p0.seq) return p0;
  const p = structuredClone(p0);
  p.changes = emptyChanges();
  const stay = Math.max(0, c.ms - p.lastMs);
  p.lastMs = c.ms;
  const extra = (p.record.extra ??= { secs: 0, screens: 0 });
  if (e.type === 'more') {
    if (!over(p)) return p0;
    // 도중에 멈췄으면 그 자리부터, 다 했으면 다음 10화면
    if (p.at >= p.limit) p.limit = Math.min(p.screens.length, p.limit + PRACTICE_SCREENS);
    if (p.at >= p.limit) return p0;
    p.stopped = false;
  } else if (over(p)) return p0;
  else if (e.type === 'stop') p.stopped = true;
  else {
    const screen = must(p.screens[p.at]);
    if (e.type !== 'flag' && (e.type === 'produce') !== (screen.dir === 'produce')) return p0;
    extra.secs += Math.min(REVIEW_STEP_MAX_SECS, stay / 1000);
    extra.screens++;
    p.record.usedRefs = [...new Set([...(p.record.usedRefs ?? []), screen.sentence.ref])];
    if (e.type === 'flag') p.changes.flags.push({ ...screen.sentence.own, sentenceRef: screen.sentence.ref, at: c.ms, kind: e.why ?? 'odd', resolved: false });
    else for (const key of live(p, screen)) judge(p, e, c, key, screen, stay);
    p.at++;
  }
  p.seq++;
  p.changes.cards = lastByKey(p.changes.cards, cardKey);
  p.changes.day = p.record;
  return p;
}

/**
 * 8장의 연습 규칙: 기한이 된 카드의 판정은 그날의 복습, 기한 전의 성공은 기록만,
 * 기한 전의 '몰랐음'은 반영('몰랐음' 횟수에는 넣지 않음), 후보와 복습 밖 항목은 반영하지 않음.
 */
function judge(p: PracticeState, e: Extract<PracticeEvent, { type: 'review' | 'produce' }>, c: Clock, key: string, screen: PlannedScreen, stay: number): void {
  const before = must(p.cards[key]);
  const said = e.type === 'produce' && e.result === 'other';
  const a = gradeOf(e, before.itemId, screen, live(p, screen).length);
  const g: Grade = a.g;
  const due = isDue(before, p.day);
  const extra = { revealMs: e.revealMs, plays: e.plays, totalMs: stay, due };
  const no = (p.record.extra?.screens ?? 0);
  if (!said) p.tally[g === 1 ? 'missed' : 'known']++;
  if (before.status !== 'active') {
    if (g === 1 && !said && p.outside.includes(key) && !p.missedNoCard.includes(before.itemId)) p.missedNoCard.push(before.itemId);
    log(p, c, before, before, 'practice', said ? undefined : g, false, { ...extra, screen: no, targets: screen.targets.length, sentenceRef: screen.sentence.ref });
    return;
  }
  if (said) {
    if (due) saidOtherwise(p, c, key, screen, no, extra, 'practice');
    else log(p, c, before, before, 'practice', undefined, false, { ...extra, screen: no, targets: 1, sentenceRef: screen.sentence.ref });
    return;
  }
  // 스스로 답한 것(단추, 두 번 누름)은 기한 전이어도 간격의 절반이 지났으면 계산한다. 누르지 않은 말은 전처럼 기록만
  const r = reviewGrade(p, c, key, g, screen, no, extra, { src: 'practice', countMiss: due, show: due, early: a.explicit ? 'half' : 'ignore', how: a.how });
  if (r.held) p.heldNow = [...new Set([...(p.heldNow ?? []), before.itemId])];
  if (due) {
    p.tally.counted++;
    p.record.reviewed++;
  }
  const after = must(p.cards[keyOf(before.itemId, before.dir)]);
  if (after.status === 'active' && nextDay(after) === p.day + 1 && !p.tomorrow.includes(key)) p.tomorrow.push(key);
}
