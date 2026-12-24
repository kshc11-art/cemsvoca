import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Dir, Filter, LogEntry } from '../../src/engine/index.ts';
import { addToReview, holdItem, homeSummary, markItem, memoryOf, notebook, peekItem, resumeItem, startDay, statusOf } from '../../src/engine/index.ts';
import { fold } from '../../src/engine/notebook.ts';
import { ace, at, blankProgress, cardOf, dayRec, fixture, runDay, save, world, type World } from './helpers.ts';
import { synthPacks } from './synth.ts';

const T = 500;
const P = 'zh.d.orig-0001';
const card = (itemId: string, o: Partial<Card> = {}, dir: Dir = 'listen'): Card => ({
  itemId, dir, status: 'active', evidenceAt: [T - 9], srcRef: `${P}/L1`, s: 5, d: 5, dueDay: T + 4, lastDay: T - 2, lastGrade: 3, reps: 2, lapses: 0, shown: {}, ...o,
});
function met(cards: Card[] = []): World {
  const w = world([fixture(P), ...synthPacks(1)]);
  w.s.progress = [blankProgress(P, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, days: 2, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 9), dayRec(T - 8)];
  w.s.cards = cards;
  return w;
}
const list = (w: World, f: Filter = {}, recent: LogEntry[] = []) => notebook(w.s, recent, f, 'due', at(T));
const ids = (w: World, f: Filter = {}, recent: LogEntry[] = []) => list(w, f, recent).rows.map((r) => r.item.lemma);

const seven = [
  card('zh:還是:o1', { dueDay: T }),
  card('zh:六十:o1', { status: 'candidate', s: undefined, d: undefined, dueDay: undefined, lastDay: undefined, reps: 0 }),
  card('zh:要:o2', { lastGrade: 1 }),
  card('zh:杯:o1'),
  card('zh:大:o1', { s: 21 }),
  card('zh:塊:o1', { status: 'suspended', heldBy: 'misses', lapses: 4 }),
];

test('5.16 상태 판정: 기한, 대기, 약함, 익히는 중, 안정, 보류, 복습 밖', () => {
  const w = met(seven);
  const by = Object.fromEntries(list(w).rows.map((r) => [r.item.id, r]));
  assert.deepEqual(
    ['zh:還是:o1', 'zh:六十:o1', 'zh:要:o2', 'zh:杯:o1', 'zh:大:o1', 'zh:塊:o1', 'zh:你好:o1'].map((id) => by[id]!.status),
    ['due', 'waiting', 'weak', 'learning', 'stable', 'held', 'none'],
  );
  assert.deepEqual([by['zh:還是:o1']!.hideKo, by['zh:杯:o1']!.hideKo, by['zh:杯:o1']!.nextDay, by['zh:六十:o1']!.nextDay], [true, false, T + 4, undefined]);
  assert.deepEqual(list(w).counts, { all: 21, due: 1, weak: 1, held: 1, star: 0, lost: 0 });
});

test('5.16 안정은 안정도 21일 이상, 약함은 21일 미만이고 직전이 몰랐음이거나 몰랐음 2회 이상', () => {
  assert.equal(statusOf(card('a', { s: 20.9 }), T), 'learning');
  assert.equal(statusOf(card('a', { s: 21 }), T), 'stable');
  assert.equal(statusOf(card('a', { s: 20.9, lapses: 2 }), T), 'weak');
  assert.equal(statusOf(card('a', { s: 21, lapses: 3, lastGrade: 1 }), T), 'stable');
  assert.equal(statusOf(card('a', { s: 30, dueDay: T + 9, checkDay: T }), T), 'due', '확인일이 된 카드');
  assert.equal(statusOf(undefined, T), 'none');
});

test('5.16 대표 상태와 다음 기한: 방향이 여럿이면 가장 이른 날', () => {
  const w = met([card('zh:多少錢:o1', { s: 30, dueDay: T + 20 }), card('zh:多少錢:o1', { dueDay: T + 2, lastGrade: 1 }, 'produce')]);
  const row = list(w).rows.find((r) => r.item.id === 'zh:多少錢:o1')!;
  assert.deepEqual([row.status, row.nextDay, row.cards], ['weak', T + 2, [{ dir: 'listen', status: 'stable', dueDay: T + 20 }, { dir: 'produce', status: 'weak', dueDay: T + 2 }]]);
  assert.deepEqual(ids(w, { status: ['stable'], dir: ['produce'] }), [], '상태와 방향은 같은 카드가 맞아야 함');
  assert.deepEqual(ids(w, { status: ['stable'], dir: ['listen'] }), ['多少錢']);
});

test("5.16 필터: 그룹 안은 '또는', 그룹 사이는 '그리고', 빈 필터는 전체", () => {
  const w = met(seven);
  assert.equal(ids(w).length, 21);
  assert.deepEqual(ids(w, { status: ['due', 'weak'] }).sort(), ['要', '還是']);
  assert.deepEqual(ids(w, { status: ['due', 'weak'], kind: ['pattern', 'expr'] }), []);
  assert.deepEqual(ids(w, { status: ['none'], kind: ['pattern'] }).sort(), ['…還是…？', '我要…']);
  assert.deepEqual(ids(w, { dir: ['produce'] }), []);
  assert.equal(ids(w, { packs: [P] }).length, 21);
  assert.equal(ids(w, { packs: ['zh.d.other'] }).length, 0);
  assert.equal(ids(w, { level: [1], course: ['zh-TW.dialogue'] }).length, 21);
  assert.equal(ids(w, { level: [2] }).length, 0);
  assert.equal(ids(w, { course: ['en.reading'] }).length, 0);
});

test('5.16 시작하지 않은 묶음의 항목은 보여 주지 않음', () => {
  const w = met();
  const unstarted = synthPacks(1)[0]!.items[0]!;
  assert.equal(ids(w, { q: unstarted.lemma }).length, 0);
  assert.equal(list(world([fixture(P)])).rows.length, 0, '첫날');
  assert.deepEqual(list(w).facets, { packs: [{ id: P, title: '買飲料', n: 21 }], levels: [1], exams: ['none'], courses: ['zh-TW.dialogue'], attrs: {} });
});

test("5.16 급수 필터: 'none'은 exam이 없는 항목만", () => {
  const w = met();
  w.s.packs[0]!.items.find((it) => it.id === 'zh:喝:o1')!.exam = { tocfl: 'L1' };
  w.s.packs[0]!.items.find((it) => it.id === 'zh:錢:o1')!.exam = { tocfl: 'L2', hsk: 1 };
  assert.deepEqual(ids(w, { exam: ['tocfl:L1'] }), ['喝']);
  assert.deepEqual(ids(w, { exam: ['tocfl:L1', 'hsk:1'] }).sort(), ['喝', '錢']);
  assert.equal(ids(w, { exam: ['none'] }).length, 19);
  assert.deepEqual(list(w).facets.exams, ['hsk:1', 'none', 'tocfl:L1', 'tocfl:L2']);
});

test('5.16 검색: 성조 없는 읽는 소리, 기본형, 뜻, 메모', () => {
  const w = met();
  assert.deepEqual(ids(w, { q: 'haishi' }).sort(), ['…還是…？', '還是']);
  assert.deepEqual(ids(w, { q: 'Duōshǎo qián' }), ['多少錢']);
  assert.deepEqual(ids(w, { q: '珍珠' }), ['珍珠奶茶']);
  assert.deepEqual(ids(w, { q: '버블티' }), ['珍珠奶茶']);
  save(w, markItem(w.s, 'zh:杯:o1', { note: '#헷갈림 양사' }, at(T)));
  assert.deepEqual(ids(w, { q: '헷갈림' }), ['杯']);
  assert.equal(fold('Nǚ  hái'), fold('nvhai'));
  assert.equal(fold('Nǚ  hái'), fold('nu hai'));
});

test('5.16 북마크와 메모: 200자까지, 표시 필터', () => {
  const w = met();
  save(w, markItem(w.s, 'zh:杯:o1', { star: true }, at(T)));
  save(w, markItem(w.s, 'zh:杯:o1', { note: `  ${'가'.repeat(250)}  ` }, at(T, 5)));
  save(w, markItem(w.s, 'zh:大:o1', { note: '메모' }, at(T)));
  assert.deepEqual(w.s.marks.map((m) => [m.itemId, m.star, m.note?.length, m.at]), [['zh:杯:o1', true, 200, at(T, 5).ms], ['zh:大:o1', undefined, 2, at(T).ms]]);
  assert.deepEqual(ids(w, { star: true }), ['杯']);
  assert.deepEqual(ids(w, { noted: true }).sort(), ['大', '杯']);
  assert.equal(list(w).counts.star, 1);
  save(w, markItem(w.s, 'zh:杯:o1', { star: false, note: '' }, at(T, 9)));
  assert.deepEqual([ids(w, { star: true }), ids(w, { noted: true })], [[], ['大']]);
});

test('5.16 최근: 만남 7일, 틀림 7일', () => {
  const w = met(seven);
  assert.equal(ids(w, { recent: 'met' }).length, 0, '9일 전에 만남');
  w.s.progress[0]!.startedDay = T - 6;
  assert.equal(ids(w, { recent: 'met' }).length, 21);
  const miss = (itemId: string, day: number) => ({ itemId, day, grade: 1 }) as LogEntry;
  const recent = [miss('zh:杯:o1', T - 6), miss('zh:大:o1', T - 7), { ...miss('zh:小:o1', T - 1), grade: 3 } as LogEntry];
  assert.deepEqual(ids(w, { recent: 'missed' }, recent), ['杯']);
  assert.equal(list(w, {}, recent).rows.find((r) => r.item.lemma === '杯')!.missedDay, T - 6);
});

test('5.16 정렬: 기한순은 이른 날부터(기한 없는 것은 뒤), 최근순은 만난 날이 늦은 것부터', () => {
  const w = met(seven);
  assert.deepEqual(list(w).rows.slice(0, 4).map((r) => r.nextDay), [T, T + 4, T + 4, T + 4]);
  assert.equal(list(w).rows[0]!.item.lemma, '還是');
  assert.ok(list(w).rows.slice(4).every((r) => r.nextDay === undefined));
  assert.equal(notebook(w.s, [], {}, 'recent', at(T)).rows.length, 21);
});

test('5.16 복습에 넣기: 카드가 없는 항목에 후보(우선순위 2), 다음 학습일의 복습에 새 카드로, 하루 20개 한도에 포함', () => {
  const w = met([card('zh:杯:o1')]);
  const ch = addToReview(w.s, ['zh:喝:o1', 'zh:杯:o1', 'zh:없음:o1'], at(T));
  assert.deepEqual(ch.cards, [{ itemId: 'zh:喝:o1', dir: 'listen', status: 'candidate', priority: 2, pinned: true, evidenceAt: [T], srcRef: `${P}/L1`, reps: 0, lapses: 0, shown: {} }]);
  save(w, ch);
  assert.equal(list(w).rows.find((r) => r.item.lemma === '喝')!.status, 'waiting');
  assert.equal(startDay(w.s, at(T)).screens.length, 0, '오늘은 아직');
  const next = startDay(w.s, at(T + 1));
  assert.deepEqual(next.screens.map((sc) => sc.targets), [['zh:喝:o1|listen']]);
  save(w, addToReview(w.s, fixture(P).items.map((it) => it.id), at(T)));
  const full = startDay(w.s, at(T + 1));
  assert.equal(full.screens.flatMap((sc) => sc.targets).length, 20);
});

test("5.16 빼기와 다시 복습: 보류(heldBy user), 풀면 '몰랐음' 0회에 다음 날 예정, 기억 상태가 없으면 후보", () => {
  const w = met([card('zh:多少錢:o1', { lapses: 3 }), card('zh:多少錢:o1', { status: 'candidate', s: undefined, d: undefined, dueDay: undefined, lastDay: undefined }, 'produce')]);
  save(w, holdItem(w.s, 'zh:多少錢:o1', at(T)));
  assert.deepEqual(w.s.cards.map((k) => [k.status, k.heldBy]), [['suspended', 'user'], ['suspended', 'user']]);
  assert.equal(list(w).rows.find((r) => r.item.lemma === '多少錢')!.status, 'held');
  assert.equal(memoryOf('zh:多少錢:o1', w.s, [], at(T))!.heldBy, 'user');
  save(w, resumeItem(w.s, 'zh:多少錢:o1', at(T)));
  const [a, b] = [cardOf(w, 'zh:多少錢:o1', 'listen')!, cardOf(w, 'zh:多少錢:o1', 'produce')!];
  assert.deepEqual([a.status, a.heldBy, a.lapses, a.dueDay, a.s], ['active', undefined, 0, T + 1, 5]);
  assert.deepEqual([b.status, b.heldBy, b.priority, b.evidenceAt], ['candidate', undefined, 2, [T]]);
});

test("5.9 보류한 까닭을 기록: 복습의 '몰랐음' 4회는 misses, 답 화면의 '빼기'는 user", () => {
  const w = met([card('zh:六十:o1', { dueDay: T, lapses: 3, srcRef: `${P}/L5` }), card('zh:喝:o1', { dueDay: T })]);
  runDay(w, T, (step, d) => (step.kind === 'review' ? { e: { type: 'review', missed: step.screen.targets.map((t) => t.item.id), replayed: false }, secs: 5 } : ace(step, d)));
  assert.deepEqual([cardOf(w, 'zh:六十:o1', 'listen')!.status, cardOf(w, 'zh:六十:o1', 'listen')!.heldBy, cardOf(w, 'zh:喝:o1', 'listen')!.heldBy], ['suspended', 'misses', undefined]);
});

test('5.16 뜻을 본 표시는 오늘 기한인 카드에만 남음', () => {
  const w = met([card('zh:還是:o1', { dueDay: T }), card('zh:杯:o1')]);
  assert.deepEqual(peekItem(w.s, 'zh:杯:o1', at(T)).cards, []);
  const ch = peekItem(w.s, 'zh:還是:o1', at(T));
  assert.deepEqual(ch.cards.map((k) => k.peekDay), [T]);
  save(w, ch);
  assert.deepEqual(peekItem(w.s, 'zh:還是:o1', at(T)).cards, [], '두 번 눌러도 한 번');
});

test('5.16 표현 자세히: 방향별 다음 기한과 쓰인 문장, 홈의 표현 수', () => {
  const w = met([card('zh:喝:o1', { dueDay: T }), card('zh:多少錢:o1', {}, 'produce')]);
  const m = memoryOf('zh:喝:o1', w.s, [], at(T))!;
  assert.deepEqual(m.dirs, [{ dir: 'listen', status: 'due', dueDay: T }]);
  assert.deepEqual(m.sentences.map((x) => x.ref), ['v:zh:喝:o1:01', `${P}/L1`]);
  assert.deepEqual(homeSummary(w.s, at(T)).notebook, { all: 21, due: 1, lost: 0 });
});
