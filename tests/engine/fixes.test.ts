import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Dir } from '../../src/engine/index.ts';
import { applyToDay, dueOn, forecastOf, homeSummary, peekItem, practiceDispatch, practiceStep, startPractice } from '../../src/engine/index.ts';
import { ace, at, blankProgress, cardOf, dayRec, fixture, open, runDay, save, world, type Learner, type World } from './helpers.ts';
import { synthPacks } from './synth.ts';

const T = 1100;
const P = 'zh.d.orig-0001';
const card = (itemId: string, line: string, o: Partial<Card> = {}, dir: Dir = 'listen'): Card => ({
  itemId, dir, status: 'active', evidenceAt: [T - 9], srcRef: `${P}/${line}`, s: 2.3065, d: 2.11810397, dueDay: T, lastDay: T - 3, lastGrade: 3, reps: 1, lapses: 0, shown: {}, ...o,
});
function met(cards: Card[]): World {
  const w = world([fixture(P)]);
  w.s.progress = [blankProgress(P, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, days: 2, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 9, { started: true }), dayRec(T - 8, { started: true })];
  w.s.cards = cards;
  return w;
}

test('5.4 복습 화면 하나에 세는 시간은 60초까지: 10분 과정에서 12분 멈춰 있어도 복습이 이어짐', () => {
  const packs = synthPacks(1);
  const w = world(packs, 10);
  w.s.progress = [blankProgress(packs[0]!.id, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, days: 2, heardDay: T - 1, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 1, { started: true })];
  w.s.cards = packs[0]!.items.map((it, i) => ({ itemId: it.id, dir: 'listen', status: 'active', evidenceAt: [T - 9], s: 2 + i, d: 5, dueDay: T, lastDay: T - 2, reps: 2, lapses: 0, shown: {} }));
  let n = 0;
  const paused: Learner = (step, d) => (step.kind === 'review' ? { e: { type: 'review', missed: [], replayed: false }, secs: n++ === 0 ? 720 : 8 } : ace(step, d));
  const r = runDay(w, T, paused);
  const shown = r.steps.filter((s) => s.kind === 'review').length;
  assert.ok(shown >= 6 && shown === r.d.screens.length, `화면 ${shown}/${r.d.screens.length}`);
  assert.equal(w.s.days.at(-1)!.secs.review, 60 + 8 * (shown - 1));
});

test('5.7 대화 단계의 시간 상한은 그대로 300초', () => {
  const w = world([fixture(P)]);
  const day = open(w, T);
  day.send({ type: 'next' }, 500);
  assert.equal(day.d.record.secs.text, 300);
});

test('5.9 뜻을 열어 봄은 후보가 되는 항목마다 셈: 낱말을 먼저 열고 문형 안의 같은 낱말을 열면 문형도 후보', () => {
  const w = world([fixture(P)]);
  const day = open(w, T);
  // 줄 순서를 거슬러 볼 수 없으므로 L2(我要…의 要)보다 뒤인 L3의 要를 다음 날 먼저 본 것으로 둔다
  day.until((s) => s.kind === 'lines' && s.line === 1);
  day.d.looked.push('zh:要:o2');
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:要:o2', line: 1, pos: 1 }), true);
  assert.equal(cardOf(w, 'zh:我要…:o1', 'listen')?.status, 'candidate');
  assert.equal(cardOf(w, 'zh:要:o2', 'listen'), undefined, '이미 센 낱말은 다시 세지 않음');
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:要:o2', line: 1, pos: 1 }), false, '같은 누름을 두 번');
  assert.equal(w.s.progress[0]!.lookups, 0, '낱말은 이미 센 것');
});

test('5.9 고정 부분과 같아 낱말이 후보가 아니었던 조각도, 다른 줄에서 낱말로 열면 후보', () => {
  const w = world([fixture(P)]);
  const day = open(w, T);
  day.until((s) => s.kind === 'lines' && s.line === 2);
  day.send({ type: 'lookup', itemId: 'zh:還是:o1', line: 2, pos: 3 });
  assert.deepEqual(w.s.cards.map((c) => c.itemId), ['zh:…還是…？:o1']);
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:杯:o1', line: 2, pos: 2 }), true);
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:杯:o1', line: 2, pos: 6 }), false);
  assert.equal(w.s.progress[0]!.lookups, 2);
});

test('홈의 기한 수: 지금의 자료로 센 내일의 수가 다음 날 홈의 오늘 수와 같고, 표현 단위로 셈', () => {
  const w = met([
    card('zh:多少錢:o1', 'L4'), card('zh:多少錢:o1', 'L4', { dueDay: T + 1 }, 'produce'), card('zh:喝:o1', 'L1', { dueDay: T + 1 }),
    card('zh:錢:o1', 'L4', { dueDay: T + 1 }), card('zh:六十:o1', 'L5', { dueDay: T + 2 }),
    card('zh:大:o1', 'L3', { status: 'suspended', heldBy: 'misses', heldDay: T - 13, dueDay: T - 12 }),
  ]);
  assert.deepEqual([dueOn(w.s, at(T)), homeSummary(w.s, at(T)).dueItems], [1, 1]);
  runDay(w, T, ace);
  const tomorrow = dueOn(w.s, at(T, 9000), 1);
  assert.equal(tomorrow, 4, '多少錢(말하기), 喝, 錢, 돌아오는 大. 오늘 한 多少錢 듣기는 3일 후');
  // 하루를 마친 후의 연습: 喝를 틀려도 내일이고, 錢을 뜻을 보고 맞혀도 기한 전이라 그대로다
  let p = startPractice(w.s, [], { q: '喝' }, at(T, 9100))!;
  p = practiceDispatch(p, { type: 'review', missed: ['zh:喝:o1'], replayed: false, at: p.seq }, at(T, 9110));
  save(w, p.changes);
  assert.equal(dueOn(w.s, at(T, 9200), 1), 4);
  assert.equal(homeSummary(w.s, at(T + 1)).dueItems, 4);
  assert.equal(homeSummary(w.s, at(T + 1)).notebook.due, 4);
});

test("5.8 쉬어 가는 표현에서 '막힘': 풀려서 다음 날 예정이 되고 화면의 날짜와 같음", () => {
  const w = world([fixture(P)]);
  w.s.cards = [card('zh:我要…:o1', 'L2', { status: 'suspended', heldBy: 'misses', heldDay: T - 2, lapses: 4, dueDay: T + 30, checkDay: T - 1 }, 'produce')];
  w.s.progress = [blankProgress(P, { status: 'active', step: 'NOW', startedDay: T - 1, lastDay: T - 1, days: 1 })];
  w.s.days = [dayRec(T - 1, { started: true })];
  const day = open(w, T);
  const s = day.until((x) => x.kind === 'tryout');
  assert.ok(s.kind === 'tryout');
  assert.deepEqual([s.targets[0]!.ifStuck, s.targets[0]!.ifOk], [T + 1, null]);
  day.send({ type: 'tryout', result: 'stuck' });
  const c = cardOf(w, 'zh:我要…:o1', 'produce')!;
  assert.deepEqual([c.status, c.dueDay, c.checkDay, c.heldBy, c.heldDay, c.lapses], ['active', T + 1, undefined, undefined, undefined, 0]);
});

test('5.9 뜻을 열어 보아 풀린 카드는 옛 확인일이 남지 않아 오늘 기한이 아님', () => {
  const packs = synthPacks(2);
  const reused = packs[1]!.lines[0]!.spans.at(-1)!.item;
  const w = world(packs);
  w.s.progress = [blankProgress(packs[0]!.id, { status: 'done', step: 'END', startedDay: T - 3, endedDay: T - 2, days: 2 })];
  w.s.days = [dayRec(T - 3, { started: true }), dayRec(T - 2, { started: true })];
  w.s.cards = [{ itemId: reused, dir: 'listen', status: 'suspended', heldBy: 'user', heldDay: T - 2, evidenceAt: [T - 3], s: 20, d: 5, dueDay: T + 20, checkDay: T - 1, lastDay: T - 2, reps: 3, lapses: 2, shown: {} }];
  const day = open(w, T);
  day.until((s) => s.kind === 'lines');
  day.send({ type: 'lookup', itemId: reused, line: 0 });
  const c = cardOf(w, reused, 'listen')!;
  assert.deepEqual([c.status, c.dueDay, c.checkDay, c.heldDay], ['active', T + 1, undefined, undefined]);
  assert.equal(dueOn(w.s, at(T)), 0);
});

test("5.5 확인일로 나온 카드의 '다른 말로 함': 다음 날 뜻과 함께 묻고, 그 답 후에는 뜻 표시가 남지 않음", () => {
  const w = met([card('zh:多少錢:o1', 'L4', { s: 14, dueDay: T + 10, checkDay: T, lastDay: T - 4 }, 'produce')]);
  open(w, T).send({ type: 'produce', result: 'other' });
  assert.deepEqual([cardOf(w, 'zh:多少錢:o1', 'produce')!.hinted, cardOf(w, 'zh:多少錢:o1', 'produce')!.checkDay], [true, T + 1]);
  runDay(w, T, ace);
  const d2 = open(w, T + 1);
  const s = d2.step;
  assert.ok(s.kind === 'review' && s.screen.hinted);
  d2.send({ type: 'produce', result: 'known' });
  const c = cardOf(w, 'zh:多少錢:o1', 'produce')!;
  assert.deepEqual([c.hinted, c.checkDay, c.dueDay, c.s], [undefined, undefined, T + 10, 14]);
});

test("5.16 뜻을 본 날의 '알았음'은 기록에도 2로 남고 peeked 표시가 붙음", () => {
  const w = met([card('zh:六十:o1', 'L5')]);
  save(w, peekItem(w.s, 'zh:六十:o1', at(T)));
  open(w, T).send({ type: 'review', missed: [], replayed: false });
  assert.deepEqual([w.log[0]!.grade, w.log[0]!.peeked, cardOf(w, 'zh:六十:o1', 'listen')!.lastGrade], [2, true, 2]);
});

test('완료 후 연습에서 낸 문장은 더 하기에서 다시 나오지 않고, 연습의 기록(extra, usedRefs)이 하루의 다음 사건에 지워지지 않음', () => {
  const packs = synthPacks(1);
  const w = world(packs, 10);
  w.s.progress = [blankProgress(packs[0]!.id, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, days: 2, heardDay: T - 1, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 1, { started: true })];
  w.s.cards = packs[0]!.items.map((it, i) => ({ itemId: it.id, dir: 'listen', status: 'active', evidenceAt: [T - 9], s: 2 + i, d: 5, dueDay: T, lastDay: T - 2, reps: 2, lapses: 0, shown: {} }));
  // 화면마다 60초: 넷째 화면에서 복습 상한에 닿아 남은 화면이 '더 하기'로 넘어간다
  const day = open(w, T);
  const end = day.finish((step, d) => (step.kind === 'review' ? { e: { type: 'review', missed: [], replayed: false }, secs: 60 } : ace(step, d)));
  assert.ok(end.kind === 'done' && end.summary.canMore);
  const left = day.d.screens.slice(day.d.screenAt).map((s) => s.sentence.ref);
  assert.ok(left.length >= 2);
  let p = startPractice(w.s, [], { status: ['due'] }, at(T, 5000))!;
  const used: string[] = [];
  for (let s = practiceStep(p), i = 0; s.kind === 'review' && i < 2; s = practiceStep(p), i++) {
    used.push(s.screen.sentence.ref);
    p = practiceDispatch(p, { type: 'review', missed: [], replayed: false, at: p.seq }, at(T, 5010 + i));
    save(w, p.changes);
    const folded = applyToDay(day.d, p.changes);
    assert.deepEqual(applyToDay(folded, p.changes), folded);
    day.replace(folded);
  }
  assert.ok(used.every((r) => left.includes(r)), '연습이 남은 화면의 문장을 냄');
  const more: string[] = [];
  if (day.send({ type: 'more' })) {
    for (let s = day.step; s.kind === 'review'; s = day.step) {
      more.push(s.screen.sentence.ref);
      day.send({ type: 'review', missed: [], replayed: false });
    }
  }
  assert.deepEqual(more.filter((r) => used.includes(r)), []);
  const rec = w.s.days.find((r) => r.day === T)!;
  assert.equal(rec.extra?.screens, 2);
  assert.ok(used.every((r) => rec.usedRefs!.includes(r)));
});

test('7.4 하나뿐인 문장이 오늘 신고된 카드는 완료 화면의 예정에서도 빠짐', () => {
  const w = met([card('zh:六十:o1', 'L5'), card('zh:喝:o1', 'L1')]);
  const day = open(w, T);
  day.send({ type: 'flag' });
  const end = day.finish();
  assert.ok(end.kind === 'done');
  assert.equal(end.summary.forecast.reduce((n, f) => n + f.count, 0), 1, '六十의 문장은 L5뿐');
  assert.equal(dueOn(w.s, at(T, 900), 1), 0);
});

test('앞으로 14일의 예정을 지금의 자료로 셈: 완료 요약과 같고, 그 후의 연습과 돌아올 표현이 들어감', () => {
  const w = met([
    card('zh:喝:o1', 'L1'), card('zh:錢:o1', 'L4', { dueDay: T + 2 }), card('zh:六十:o1', 'L5', { dueDay: T + 30 }),
    card('zh:大:o1', 'L3', { status: 'suspended', heldBy: 'misses', heldDay: T - 9, dueDay: T - 8 }),
  ]);
  const end = runDay(w, T, ace).steps.at(-1)!;
  assert.ok(end.kind === 'done');
  const now = forecastOf(w.s, at(T, 9000));
  assert.deepEqual(now.map((f) => f.count), [0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1], '錢 2일 후, 大는 5일 후 돌아옴, 喝 14일 후');
  assert.deepEqual(now.filter((_, i) => i !== 4), end.summary.forecast.filter((_, i) => i !== 4));
  let p = startPractice(w.s, [], { q: '錢', kind: ['word'] }, at(T, 9100))!;
  p = practiceDispatch(p, { type: 'review', missed: ['zh:錢:o1'], replayed: false, at: p.seq }, at(T, 9110));
  save(w, p.changes);
  assert.deepEqual(forecastOf(w.s, at(T, 9200)).slice(0, 3).map((f) => f.count), [1, 0, 0]);
});
