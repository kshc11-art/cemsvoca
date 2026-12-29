import type { Act, Card, Clock, DayState, Dir, Grade, How, LogEntry, PlannedScreen } from './types.ts';
import { APP, PARAMS, RETENTION, RULE, SUSPEND_MISSES } from './constants.ts';
import { ymd } from './day.ts';
import { dueAfter, grade, retrievability, type Early } from './memory.ts';
import { cardKey, keyOf, must } from './util.ts';

type LogExtra = Pick<LogEntry, 'probe' | 'screen' | 'targets' | 'hinted' | 'sentenceRef' | 'sentenceShown' | 'revealMs' | 'totalMs' | 'plays' | 'due' | 'peeked' | 'undoes' | 'how'>;

/** 판정을 받아 적는 곳: 하루(DayState)와 연습(PracticeState)이 함께 쓴다 */
export type Board = Pick<DayState, 'day' | 'cards' | 'items' | 'changes' | 'logBase' | 'logN' | 'record'> & Pick<Partial<DayState>, 'elsewhere'>;

/** 하루가 싣지 않은 카드의 열쇠에 쓰려 함. dispatch가 받아 그 사건을 없던 것으로 한다 */
export class OutsideCard extends Error {}

/**
 * 카드를 쓰는 곳은 여기 하나다. 하루는 기록의 일부(오늘의 묶음과 화면의 항목)만 싣는다: 싣지 않았지만 저장되어 있는 열쇠(elsewhere)에는
 * 쓰지 않는다. 그 카드를 모르는 채 쓰면 빈 후보가 복습한 카드를 덮는다. 그런 열쇠를 건드리는 사건은 카드를 가져와야 한다(readday의 pick)
 */
export function putCard(d: Board, card: Card): void {
  if (!d.cards[cardKey(card)] && d.elsewhere?.includes(cardKey(card))) throw new OutsideCard(cardKey(card));
  d.cards[cardKey(card)] = card;
  d.changes.cards.push(card);
}

export function log(d: Board, c: Clock, before: Card, after: Card, src: LogEntry['src'], g: Grade | undefined, changed: boolean, extra: LogExtra = {}): void {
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
    // 등급이 있는 줄에는 채점 규칙의 이름과 그때의 목표 기억률을 적는다(0.10.0). 이름이 없는 줄은 0.9.0까지의 규칙이다
    ...(g !== undefined ? { rule: RULE, want: RETENTION } : {}),
    app: APP, params: PARAMS,
  });
}

function blank(itemId: string, dir: Dir): Card {
  return { itemId, dir, status: 'candidate', evidenceAt: [], reps: 0, lapses: 0, shown: {} };
}

export type GradeHow = {
  src: 'review' | 'practice';
  /** 복습에서의 '몰랐음'으로 세어 4회에 보류할지(5.9) */
  countMiss: boolean;
  /** 낸 문장으로 기록할지(5.6) */
  show: boolean;
  /** 기한 전의 맞힘: 누르지 않은 말은 'ignore'(없으면 이것), 사용자가 스스로 답한 것은 'half' */
  early?: Early;
  how?: How;
};

type Answer = { type: 'review'; missed: string[]; hard?: string[]; easy?: boolean; button?: true; replayed: boolean } | { type: 'produce'; result: 'missed' | 'partly' | 'known' | 'easy' | 'other' };

/**
 * 문장 화면과 말하기의 답을 등급으로(0.10.0, 하루와 연습이 함께 쓴다). 틀린 것은 언제나 1이다.
 * 문장 화면: 한 번 누름 1, 두 번 누름 2, 답 전에 다시 들은 듣기 화면의 누르지 않은 말 2, 누르지 않음 3. 쉬움(4)은 말 하나만 묻는 화면에서만 받는다.
 * 말하기: 단추 넷. 앞면에 뜻을 함께 보인 화면(hinted)의 알았음과 쉬움은 2다.
 * 말 하나만 묻는 화면이 단추 넷으로 답했으면(button) 네 등급 모두 단추로 답한 것이다. 답 전에 다시 들은 듣기 화면의 알았음은 그때도 2다.
 * explicit: 사용자가 그 말에 스스로 답했다(단추, 두 번 누름). 누르지 않은 것은 답한 것이 아니다
 */
export function gradeOf(e: Answer, itemId: string, screen: Pick<PlannedScreen, 'dir' | 'hinted' | 'targets'>, live = screen.targets.length): { g: Grade; how: How; explicit: boolean } {
  if (e.type === 'produce') {
    const g: Grade = e.result === 'missed' ? 1 : e.result === 'partly' || screen.hinted ? 2 : e.result === 'easy' ? 4 : 3;
    return { g, how: 'button', explicit: true };
  }
  const button = e.button === true && live === 1;
  if (e.missed.includes(itemId)) return { g: 1, how: button ? 'button' : 'tap', explicit: true };
  if (e.hard?.includes(itemId)) return { g: 2, how: button ? 'button' : 'twice', explicit: true };
  if (e.easy && live === 1 && !screen.hinted) return { g: 4, how: 'button', explicit: true };
  return { g: e.replayed && screen.dir === 'listen' ? 2 : 3, how: button ? 'button' : 'untouched', explicit: button };
}

/**
 * 화면이 답마다 보일 다음 날. 하루의 복습은 기한인 카드를 묻는다(확인일로 나온 기한 전 카드의 맞힘은 전처럼 확인일만 지운다).
 * 연습(practice)에서 스스로 답한 것은 간격의 절반이 지났으면 계산한다. 말 하나만 묻는 화면(alone)은 단추 넷으로 답하므로 알았음도 그렇다.
 * 쉬움은 말 하나만 묻고 뜻을 함께 보이지 않은 화면에만 있다
 */
export function daysOf(card: Card, s: Pick<PlannedScreen, 'dir' | 'hinted'>, alone: boolean, day: number, countMiss: boolean, practice: boolean): { ifKnown: number; ifPartly: number; ifMissed: number | null; heldIfMissed: boolean; ifEasy: number | null } {
  const said: Early = practice ? 'half' : 'ignore';
  const partly = dueAfter(card, 2, day, said);
  const holds = holdsOnMiss(card, countMiss);
  return {
    ifKnown: s.hinted ? partly : dueAfter(card, 3, day, s.dir === 'produce' || alone ? said : 'ignore'), ifPartly: partly,
    ifMissed: holds ? null : dueAfter(card, 1, day, said), heldIfMissed: holds,
    ifEasy: alone && !s.hinted ? dueAfter(card, 4, day, said) : null,
  };
}

/** 지금 '몰랐음'이면 쉬어 가게 되는 카드인지(5.9) */
export function holdsOnMiss(card: Card, counts: boolean): boolean {
  return counts && card.lapses + 1 >= SUSPEND_MISSES;
}

/** 문장 화면의 판정 하나(5.4, 5.5). 기한 전의 성공은 상태를 바꾸지 않는다 */
export function reviewGrade(d: Board, c: Clock, key: string, g: Grade, screen: PlannedScreen, screenNo: number, extra: LogExtra, how: GradeHow): { changed: boolean; wasNew: boolean; held: boolean } {
  const before = must(d.cards[key]);
  const res = grade(before, g, d.day, how.early ?? 'ignore');
  const ref = screen.sentence.ref;
  const n = (before.shown[ref]?.n ?? 0) + (how.show ? 1 : 0);
  let card: Card = how.show ? { ...res.card, shown: { ...before.shown, [ref]: { day: d.day, n } }, lastRef: ref } : res.card;
  if (res.changed) card.lastMs = c.ms;
  // 뜻 표시는 그다음 답 한 번에만 쓴다. 상태가 바뀌지 않은 답이어도 지운다
  if (card.hinted) {
    if (card === before) card = { ...before };
    delete card.hinted;
  }
  if (how.countMiss) {
    // 이어진 '몰랐음'만 센다. 전체로 세면 오래 본 표현이 모두 언젠가 쉬어 가게 된다
    if (g === 1) card.lapses = before.lapses + 1;
    else if (g >= 3 && res.changed && before.lapses > 0) card.lapses = 0;
    if (holdsOnMiss(before, how.countMiss) && g === 1) {
      card.status = 'suspended';
      card.heldBy = 'misses';
      card.heldDay = d.day;
    }
  }
  // 아는 말 확인(0.13.0): 맞히면 카드를 없앤다(다시 묻지 않는다). 틀리면 알던 말이 아니었으므로 첫 등급 몰랐음의 새 카드로 다시 시작하고 잊음으로 세지 않는다
  const probe = before.probe !== undefined && res.changed;
  if (probe && g === 1) {
    const { s: _s, d: _d, lastDay: _l, dueDay: _u, probe: _p, lastGrade: _g, ...blank } = before;
    card = { ...grade({ ...blank, status: 'candidate' }, 1, d.day).card, shown: card.shown, ...(card.lastRef ? { lastRef: card.lastRef } : {}), lastMs: c.ms, lapses: 0 };
  }
  if (probe && g > 1) {
    delete d.cards[key];
    d.changes.removedCards.push({ itemId: before.itemId, dir: before.dir });
  } else if (how.show || card !== before) putCard(d, card);
  // 뜻을 본 날의 '알았음'은 계산한 대로 2로 적는다
  log(d, c, before, card, how.src, res.peeked ? 2 : g, res.changed, {
    ...extra, ...(probe ? { probe: true as const } : {}), screen: screenNo, targets: screen.targets.length, hinted: screen.hinted || undefined,
    sentenceRef: ref, sentenceShown: n, peeked: res.peeked || undefined, ...(how.how ? { how: how.how } : {}),
  });
  return { changed: res.changed, wasNew: res.changed && before.status === 'candidate', held: card.status === 'suspended' };
}

/** '다른 말로 함': 상태는 그대로, 카드는 다음 날 뜻과 함께 다시 나온다(5.5) */
export function saidOtherwise(d: Board, c: Clock, key: string, screen: PlannedScreen, screenNo: number, extra: LogExtra, src: 'other' | 'practice' = 'other'): void {
  const before = must(d.cards[key]);
  const ref = screen.sentence.ref;
  const n = (before.shown[ref]?.n ?? 0) + 1;
  const card: Card = { ...before, hinted: true, shown: { ...before.shown, [ref]: { day: d.day, n } }, lastRef: ref };
  // 기한이 된 카드는 그대로 두면 다음 날에도 기한이다. 확인일로 나온 카드만 확인일을 다음 날로 옮긴다
  if (card.status === 'active' && (card.dueDay ?? 0) > d.day) card.checkDay = d.day + 1;
  putCard(d, card);
  log(d, c, before, card, src, undefined, false, { ...extra, screen: screenNo, targets: 1, sentenceRef: ref, sentenceShown: n });
}

/**
 * 막혔다는 증거 하나(5.9): 카드가 없으면 후보, 후보면 증거 추가, 카드면 '몰랐음',
 * 보류된 카드는 풀고 다음 날 예정으로 둔다.
 */
export function evidence(d: Board & Pick<DayState, 'tally'>, c: Clock, itemId: string, dir: Dir, priority: 1 | 3, srcRef: string | undefined, src: 'lookup' | 'tryout'): void {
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
    // 뜻을 열어 보거나 써 보기에서 막힌 것은 다시 필요하다는 증거다. 풀어서 다음 날 예정으로 둔다
    const { heldBy: _, heldDay: _d, checkDay: _c, ...rest } = before;
    const card: Card = { ...rest, status: before.s === undefined ? 'candidate' : 'active', lapses: 0 };
    if (card.status === 'active') card.dueDay = d.day + 1;
    else card.evidenceAt = [d.day];
    putCard(d, card);
    return;
  }
  graded(d, c, before, 1, src);
}

type Undoing = Board & Pick<DayState, 'tally' | 'looked'> & Pick<Partial<DayState>, 'undo' | 'acts' | 'noted' | 'kept'>;

/**
 * 뜻을 열거나 선택해 카드를 바꾸는 일(evidence)을 하고, 그날 되돌릴 수 있게 전의 모습을 적어 둔다.
 * made: 이 일로 저장소에 새로 생긴 항목과 문장(되돌릴 때 함께 없앤다)
 */
function evidenceWithUndo(d: Undoing, c: Clock, itemId: string, dir: Dir, priority: 1 | 3, srcRef: string | undefined, made?: { items?: string[]; variants?: string[] }): void {
  const key = keyOf(itemId, dir);
  const before = d.cards[key];
  const n = d.logN;
  evidence(d, c, itemId, dir, priority, srcRef, 'lookup');
  const after = d.cards[key];
  if (!after || after === before || d.undo?.[key]) return;
  (d.undo ??= {})[key] = { before: before ?? null, after, ...(d.logN > n ? { log: `${d.day}:${d.logBase}:${d.logN}` } : {}), ...made };
}

const sameBut = (a: Card, b: Card): boolean => {
  // 낸 문장의 기록(shown)이 달라졌으면 그 카드의 화면에 답한 것이다: 다른 판정이 있었다
  const bare = ({ lastRef: _l, srcRef: _r, ...rest }: Card) => JSON.stringify(Object.entries(rest).sort(([x], [y]) => (x < y ? -1 : 1)));
  return bare(a) === bare(b);
};

/**
 * 그날 그 카드에 한 일을 되돌린다(5.4). 카드가 그때 바뀐 모습 그대로일 때만이다: 그 뒤에 다른 판정이 있었으면(확인일이나 이어진 몰랐음의 수만 바뀌어도) 되돌리지 않는다.
 * 없던 카드였으면 그 후보와 그때 생긴 항목·문장을 지우고, 있던 카드였으면 전의 모습으로 되돌린다(그 사이에 낸 문장의 기록과 옮겨진 처음 문장은 남긴다).
 * 그때 기록이 적혔으면 되돌림 한 줄을 더한다. 기록은 지우지 않는다
 */
function undoEvidence(d: Undoing, c: Clock, key: string): boolean {
  const u = d.undo?.[key];
  const cur = d.cards[key];
  if (!u || !cur) return false;
  delete d.undo![key];
  if (!sameBut(cur, u.after)) return false;
  if (u.before === null) {
    if (cur.status !== 'candidate') return false;
    delete d.cards[key];
    d.changes.cards = d.changes.cards.filter((x) => cardKey(x) !== key);
    d.changes.removedCards.push({ itemId: cur.itemId, dir: cur.dir });
    d.tally.added = Math.max(0, d.tally.added - 1);
    // 북마크나 메모를 남긴 말은 항목을 남긴다
    if (!d.noted?.includes(cur.itemId)) {
      // 오늘 넣은 다른 글이 가리키는 항목(kept)은 지우지 않는다
      const items = (u.items ?? []).filter((id) => !d.kept?.includes(id));
      if (items.length) (d.changes.removedItems ??= []).push(...items);
      if (u.variants?.length) (d.changes.removedVariants ??= []).push(...u.variants);
      for (const id of items) delete d.items[id];
    }
    return true;
  }
  const restored: Card = { ...u.before, shown: cur.shown, ...(cur.lastRef !== undefined ? { lastRef: cur.lastRef } : {}), ...(cur.srcRef !== u.after.srcRef ? { srcRef: cur.srcRef } : {}) };
  putCard(d, restored);
  if (u.log) log(d, c, cur, restored, 'undo', undefined, restored.s !== cur.s || restored.reps !== cur.reps, { undoes: u.log });
  return true;
}

export const actsOf = (d: Pick<Partial<DayState>, 'acts'>, key: string): Act[] => (d.acts ?? []).filter((a) => a.key === key);

/**
 * 뜻을 열거나 선택하는 일 하나를 적는다. 그 카드에 오늘 서 있는 선택이 없을 때만 카드를 바꾼다(그날의 첫 선택이 카드에 한 일을 한다).
 * 같은 자리의 같은 선택이 이미 서 있으면 아무 일도 없다(false)
 */
export function act(d: Undoing, c: Clock, itemId: string, dir: Dir, srcRef: string | undefined, at: Pick<Act, 'ref' | 'r' | 'hung'>, o: { judge?: boolean; made?: { items?: string[]; variants?: string[] } } = {}): boolean {
  const key = keyOf(itemId, dir);
  if (actsOf(d, key).some((a) => a.ref === at.ref && a.r === at.r)) return false;
  // 그날의 첫 선택이 카드에 한 일을 한다. 그 뒤에 쉬게 한 카드는 다시 선택하면 푼다(5.4: 쉬어 가던 것은 풀려 다음 날)
  if (o.judge !== false && (!actsOf(d, key).length || d.cards[key]?.status === 'suspended')) evidenceWithUndo(d, c, itemId, dir, 3, srcRef, o.made);
  (d.acts ??= []).push({ key, ...at });
  if (!d.looked.includes(itemId)) d.looked.push(itemId);
  return true;
}

/**
 * 선택을 거둔다. which에 맞는 그 카드의 선택을 없애고, 서 있는 선택이 하나도 남지 않으면 그날 그 카드에 한 일을 되돌린다.
 * 거둔 선택이 없으면 null. left는 남은 선택의 수
 */
export function unact(d: Undoing, c: Clock, key: string, which: (a: Act) => boolean, strict = false): { removed: Act[]; left: number } | null {
  const removed = actsOf(d, key).filter(which);
  if (!removed.length) return null;
  // strict: 마지막 선택인데 그 뒤에 다른 판정이 있어 카드를 되돌릴 수 없으면 거두지 않는다(되돌릴 것이 없다고 답한다)
  const u = d.undo?.[key];
  const cur = d.cards[key];
  if (strict && removed.length === actsOf(d, key).length && u && cur && !sameBut(cur, u.after)) return null;
  d.acts = (d.acts ?? []).filter((a) => !removed.includes(a));
  const left = actsOf(d, key).length;
  if (!left) {
    undoEvidence(d, c, key);
    // 오늘 열지 않은 것으로 돌아간다: 다시 열면 다시 적힌다
    const itemId = key.slice(0, key.lastIndexOf('|'));
    d.looked = d.looked.filter((x) => x !== itemId && x !== `tap:${itemId}`);
  }
  return { removed, left };
}

/** 써 보기 '됐음': 꺼내 쓰기 카드가 있을 때만 '알았음' */
export function tryoutOk(d: Board, c: Clock, itemId: string): void {
  const card = d.cards[keyOf(itemId, 'produce')];
  if (card?.status === 'active') graded(d, c, card, 3, 'tryout');
}

/** 써 보기 '다른 말로 됨': 기록만 */
export function tryoutOther(d: Board, c: Clock, itemId: string): void {
  const card = d.cards[keyOf(itemId, 'produce')];
  if (card) log(d, c, card, card, 'other', undefined, false);
}

function graded(d: Board, c: Clock, before: Card, g: Grade, src: 'lookup' | 'tryout'): void {
  const res = grade(before, g, d.day);
  const card = res.changed ? { ...res.card, lastMs: c.ms } : res.card;
  if (card !== before) putCard(d, card);
  log(d, c, before, card, src, g, res.changed);
}

// ── 쳐 넣은 답(빈칸, 0.10.0) ─────────────────────────────

/**
 * 한두 글자만 다른 답인가(영어). 낱말 수가 같고, 낱말마다 같거나 '네 글자 이상이고 첫 글자가 같고 한 글자(아홉 글자부터는 두 글자)만 다르다'.
 * 세 글자 이하의 낱말(up, in, on)과 첫 글자는 같아야 한다: give up과 give in, live up은 다른 말이다. 중국어에는 쓰지 않는다(한 글자가 다르면 다른 말이다)
 */
export function nearly(right: string, said: string): boolean {
  const [a, b] = [right.split(' '), said.split(' ')];
  if (a.length !== b.length || right === said) return false;
  return a.every((x, i) => {
    const y = b[i]!;
    if (x === y) return true;
    if (x.length < 4 || y.length < 3 || x[0] !== y[0]) return false;
    return distance(x, y) <= (x.length >= 9 ? 2 : 1);
  });
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

type Typed = Board & { typed?: { key: string; before: Card; after: Card; log: string } };

/**
 * 맞게 쳐 넣은 빈칸은 그 말의 읽기 카드의 맞힘이다(쳐 넣을 수 있으면 읽을 수 있다). 기한이면 그날의 복습, 기한 전이면 간격의 절반이 지났을 때만 계산한다.
 * 틀린 답은 부르지 않는다: 쳐 넣지 못한 것이 읽지 못한 것은 아니다. 카드가 없거나 후보이면 아무 일도 없다
 */
export function typedRight(p: Typed, c: Clock, itemId: string, g: Grade, ref: string): void {
  delete p.typed;
  const key = keyOf(itemId, 'read');
  const before = p.cards[key];
  if (!before || before.status !== 'active') return;
  const due = (before.dueDay ?? Infinity) <= p.day;
  const screen: PlannedScreen = { id: `t${p.day}-${p.logBase}-${p.logN}`, dir: 'read', sentence: { ref, lang: 'en', text: '', ko: '', spans: [], variant: false }, targets: [key], hinted: false, est: 0 };
  reviewGrade(p, c, key, g, screen, 0, { due }, { src: 'practice', countMiss: false, show: false, early: 'half', how: 'typed' });
  p.typed = { key, before, after: p.cards[key]!, log: `${p.day}:${p.logBase}:${p.logN}` };
}

/** 마지막에 쳐 넣은 답을 거둔다: 카드는 전의 모습으로, 기록에는 되돌림 줄 */
export function typedBack(p: Typed, c: Clock): void {
  const u = p.typed;
  delete p.typed;
  if (!u || JSON.stringify(p.cards[u.key]) !== JSON.stringify(u.after) || JSON.stringify(u.after) === JSON.stringify(u.before)) return;
  log(p, c, u.after, u.before, 'undo', undefined, true, { undoes: u.log });
  putCard(p, u.before);
}
