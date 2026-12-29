import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Dir } from '../../src/engine/index.ts';
import { dueOn, homeSummary, memoryOf, notebook, peekItem, practiceDispatch, practiceStep, returnDay, startDay, startPractice } from '../../src/engine/index.ts';
import { ace, at, blankProgress, cardOf, dayRec, fixture, open, runDay, save, world, type World, steady } from './helpers.ts';

const T = 900;
const P = 'zh.d.orig-0001';
const card = (itemId: string, line: string, o: Partial<Card> = {}, dir: Dir = 'listen'): Card => ({
  itemId, dir, status: 'active', evidenceAt: [T - 9], srcRef: `${P}/${line}`, s: 2.3065, d: 2.11810397, dueDay: T, lastDay: T - 3, lastGrade: 3, reps: 1, lapses: 0, shown: {}, ...o,
});
function met(cards: Card[]): World {
  const w = world([fixture(P)]);
  w.s.progress = [blankProgress(P, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, days: 2, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 9, { started: true }), dayRec(T - 8, { started: true })];
  w.s.cards = cards;
  return steady(w);
}
const miss = (id: string) => ({ type: 'review' as const, missed: [id], replayed: false });
const ID = 'zh:六十:o1';

test("5.9 네 번째 '몰랐음'을 앞둔 카드: 화면은 날짜 대신 쉬어 감을 알리고, 완료 요약은 내일 예정에 넣지 않고 따로 셈", () => {
  const w = met([card(ID, 'L5', { lapses: 3 }), card('zh:喝:o1', 'L1', { lapses: 2 })]);
  const day = open(w, T);
  const s = day.until((x) => x.kind === 'review' && x.screen.targets[0]!.item.id === ID);
  assert.ok(s.kind === 'review');
  assert.deepEqual([s.screen.targets[0]!.ifMissed, s.screen.targets[0]!.heldIfMissed, s.screen.targets[0]!.ifKnown], [null, true, T + 14]);
  day.send(miss(ID));
  const c = cardOf(w, ID, 'listen')!;
  assert.deepEqual([c.status, c.heldBy, c.heldDay], ['suspended', 'misses', T]);
  const end = day.finish((step, d) => (step.kind === 'review' ? { e: miss('zh:喝:o1'), secs: 5 } : ace(step, d)));
  assert.ok(end.kind === 'done');
  assert.deepEqual(end.summary.held.map((it) => it.lemma), ['六十']);
  assert.deepEqual([end.summary.forecast[0]!.count, end.summary.missed], [1, 2], '내일 예정은 喝 하나');
});

test('5.9 보통의 몰랐음은 내일 날짜이고 heldIfMissed가 거짓', () => {
  const w = met([card(ID, 'L5', { lapses: 2 })]);
  const s = open(w, T).step;
  assert.ok(s.kind === 'review');
  assert.deepEqual([s.screen.targets[0]!.ifMissed, s.screen.targets[0]!.heldIfMissed], [T + 1, false]);
});

test("5.9 '몰랐음' 횟수는 이어진 것만 셈: '알았음'이면 0으로, '겨우'는 그대로", () => {
  for (const [replayed, want] of [[false, 0], [true, 3]] as const) {
    const w = met([card(ID, 'L5', { lapses: 3 })]);
    open(w, T).send({ type: 'review', missed: [], replayed });
    assert.equal(cardOf(w, ID, 'listen')!.lapses, want);
  }
});

test("5.9 '몰랐음'으로 쉬어 가는 표현은 14일 후 스스로 돌아옴. 사용자가 뺀 것은 돌아오지 않음. 0.2.0의 기록(heldDay 없음)은 마지막 복습일에서 셈", () => {
  const held = (o: Partial<Card>) => card(ID, 'L5', { status: 'suspended', heldBy: 'misses', lapses: 4, dueDay: T - 13, lastDay: T - 14, lastGrade: 1, ...o });
  const w = met([held({ heldDay: T - 13 }), held({ itemId: 'zh:喝:o1', srcRef: `${P}/L1` }), held({ itemId: 'zh:錢:o1', srcRef: `${P}/L4`, heldBy: 'user' })]);
  const d = startDay(w.s, at(T));
  assert.deepEqual(d.changes.cards.map((c) => [c.itemId, c.status, c.lapses, c.heldBy, c.heldDay, c.dueDay]), [['zh:喝:o1', 'active', 0, undefined, undefined, T]]);
  assert.deepEqual(d.screens.map((s) => s.targets), [['zh:喝:o1|listen']]);
  const next = startDay(w.s, at(T + 1));
  assert.equal(next.changes.cards.length, 2);
  assert.equal(next.screens.length, 2);
  assert.deepEqual(w.s.cards.map((c) => returnDay(c, T)), [T + 1, T, undefined], '돌아올 날');
  save(w, next.changes);
  assert.equal(cardOf(w, 'zh:錢:o1', 'listen')!.status, 'suspended');
});

test('5.16 연습: 기한이 된 카드만 쉬어 가게 되고, 완료 요약의 내일 다시 볼 표현에 넣지 않음', () => {
  const w = met([card(ID, 'L5', { lapses: 3 }), card('zh:喝:o1', 'L1', { lapses: 3, dueDay: T + 5 })]);
  let p = startPractice(w.s, [], { status: ['due', 'weak'] }, at(T))!;
  const seen: Record<string, [number | null, boolean]> = {};
  for (let s = practiceStep(p); s.kind === 'review'; s = practiceStep(p)) {
    for (const t of s.screen.targets) seen[t.item.lemma] = [t.ifMissed, t.heldIfMissed];
    p = practiceDispatch(p, { type: 'review', missed: s.screen.targets.map((t) => t.item.id), replayed: false, at: p.seq }, at(T, 9));
    save(w, p.changes);
  }
  assert.deepEqual(seen, { 六十: [null, true], 喝: [T + 1, false] });
  const done = practiceStep(p);
  assert.ok(done.kind === 'done');
  assert.deepEqual([done.summary.tomorrow, done.summary.held.map((it) => it.lemma)], [1, ['六十']]);
  assert.deepEqual([cardOf(w, ID, 'listen')!.status, cardOf(w, 'zh:喝:o1', 'listen')!.status, cardOf(w, 'zh:喝:o1', 'listen')!.lapses], ['suspended', 'active', 3]);
});

test('0.2.0에서 저장한 하루(heldToday 없음)를 이어 가도 완료 요약이 나옴', () => {
  const w = met([card(ID, 'L5')]);
  const day = open(w, T);
  const old = JSON.parse(JSON.stringify(day.d));
  delete old.heldToday;
  day.replace(old);
  const end = day.finish();
  assert.ok(end.kind === 'done' && end.summary.held.length === 0);
  void runDay;
});

test('5.9 돌아올 날이 된 표현은 하루를 시작하기 전에도 어디서나 기한으로 보임: 홈, 표현장, 자세히, 연습', () => {
  const held = card(ID, 'L5', { status: 'suspended', heldBy: 'misses', heldDay: T - 14, lapses: 4, dueDay: T - 13, lastDay: T - 14, lastGrade: 1 });
  const w = met([held, card('zh:喝:o1', 'L1')]);
  const nb = notebook(w.s, [], {}, 'due', at(T));
  const row = nb.rows.find((r) => r.item.id === ID)!;
  assert.deepEqual([row.status, row.nextDay, row.hideKo, row.cards], ['due', T, true, [{ dir: 'listen', status: 'due', dueDay: T }]]);
  assert.deepEqual([nb.counts.due, nb.counts.held, dueOn(w.s, at(T)), homeSummary(w.s, at(T)).dueItems, homeSummary(w.s, at(T)).notebook.due], [2, 0, 2, 2, 2]);
  assert.deepEqual(notebook(w.s, [], { status: ['held'] }, 'due', at(T)).rows, []);
  assert.equal(notebook(w.s, [], {}, 'due', at(T - 1)).rows.find((r) => r.item.id === ID)!.status, 'held', '하루 전에는 아직 쉬는 중');
  const m = memoryOf(ID, w.s, [], at(T))!;
  assert.deepEqual([m.status, m.heldBy, m.dirs], ['active', undefined, [{ dir: 'listen', status: 'due', dueDay: T }]]);
  assert.deepEqual(peekItem(w.s, ID, at(T)).cards.map((c) => [c.status, c.peekDay]), [['active', T]]);
  let p = startPractice(w.s, [], { q: '六十' }, at(T))!;
  const s = practiceStep(p);
  assert.ok(s.kind === 'review' && p.dueIncluded === 1);
  assert.deepEqual([s.screen.targets[0]!.ifMissed, s.screen.targets[0]!.heldIfMissed, s.screen.targets[0]!.ifKnown !== null], [T + 1, false, true]);
  p = practiceDispatch(p, { type: 'review', missed: [ID], replayed: false, at: p.seq }, at(T, 5));
  save(w, p.changes);
  const c = cardOf(w, ID, 'listen')!;
  assert.deepEqual([c.status, c.lapses, c.dueDay, c.heldBy, c.lastDay], ['active', 1, T + 1, undefined, T]);
});
