import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Changes, Dir, Pack } from '../../src/engine/index.ts';
import {
  addToReview, applyToDay, applyToPractice, fixItem, holdItem, homeSummary, markItem, memoryOf, notebook, peekItem, practiceDispatch, practicePreview,
  practiceStep, resumeItem, startDay, startPractice, stepOf,
} from '../../src/engine/index.ts';
import { grade } from '../../src/engine/memory.ts';
import { ace, at, blankProgress, cardOf, dayRec, fixture, open, save, world, type World, steady } from './helpers.ts';

const T = 700;
const P = 'zh.d.orig-0001';
const due = (itemId: string, line: string, o: Partial<Card> = {}, dir: Dir = 'listen'): Card => ({
  itemId, dir, status: 'active', evidenceAt: [T - 9], srcRef: `${P}/${line}`, s: 2.3065, d: 2.11810397, dueDay: T, lastDay: T - 3, lastGrade: 3, reps: 1, lapses: 0, shown: {}, ...o,
});
function met(cards: Card[], pack: Pack = fixture(P)): World {
  const w = world([pack]);
  w.s.progress = [blankProgress(P, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, days: 2, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 9, { started: true }), dayRec(T - 8, { started: true })];
  w.s.cards = cards;
  return w;
}
// 화면 셋: L1(喝), L4(錢), L5(六十). 기억 확률이 낮은 순
const three = () => met([due('zh:喝:o1', 'L1', { s: 1 }), due('zh:錢:o1', 'L4', { s: 2 }), due('zh:六十:o1', 'L5', { s: 3 })]);
/** 하루 밖에서 생긴 변경을 저장하고 진행 중인 하루에 접는다 */
function outside(w: World, day: ReturnType<typeof open>, ch: Changes) {
  save(w, ch);
  day.replace(applyToDay(day.d, ch));
}
const know = { type: 'review' as const, missed: [] as string[], replayed: false };
const refOf = (day: ReturnType<typeof open>) => {
  const s = day.step;
  return s.kind === 'review' ? s.screen.targets.map((t) => t.item.lemma).join() : s.kind;
};

test('하루 밖의 빼기: 진행 중인 하루의 다음 사건이 보류를 되돌리지 않음', () => {
  const w = three();
  const day = open(w, T);
  day.send({ type: 'review', missed: [], replayed: false });
  outside(w, day, holdItem(w.s, 'zh:六十:o1', at(T, 50)));
  day.finish();
  assert.deepEqual([cardOf(w, 'zh:六十:o1', 'listen')!.status, cardOf(w, 'zh:六十:o1', 'listen')!.heldBy, cardOf(w, 'zh:六十:o1', 'listen')!.reps], ['suspended', 'user', 1]);
});

test('빼기: 앞으로 나올 화면에서 그 대상이 빠지고 대상이 없는 화면은 나오지 않음. 순서와 seq는 그대로', () => {
  const w = three();
  const day = open(w, T);
  const before = day.d;
  outside(w, day, holdItem(w.s, 'zh:錢:o1', at(T, 5)));
  assert.deepEqual([day.d.seq, day.d.screenAt, refOf(day)], [before.seq, before.screenAt, '喝']);
  day.send(know);
  assert.equal(refOf(day), '六十', '錢의 화면은 건너뜀');
  day.finish();
  assert.equal(cardOf(w, 'zh:錢:o1', 'listen')!.reps, 1);
});

test('빼기: 지금 보이는 화면의 카드는 판정해도 반영되지 않음. 이미 지난 화면의 카드는 판정이 남고 보류만 됨', () => {
  const w = three();
  const day = open(w, T);
  outside(w, day, holdItem(w.s, 'zh:喝:o1', at(T, 5)));
  const s = day.step;
  assert.ok(s.kind === 'review' && s.screen.targets.length === 0);
  assert.equal(day.send({ type: 'review', missed: ['zh:喝:o1'], replayed: false }), true);
  assert.deepEqual([cardOf(w, 'zh:喝:o1', 'listen')!.status, cardOf(w, 'zh:喝:o1', 'listen')!.reps, w.log.length], ['suspended', 1, 0]);
  day.send(know);
  outside(w, day, holdItem(w.s, 'zh:錢:o1', at(T, 50)));
  day.finish();
  assert.deepEqual([cardOf(w, 'zh:錢:o1', 'listen')!.status, cardOf(w, 'zh:錢:o1', 'listen')!.reps], ['suspended', 2]);
});

test('다시 복습: 하루 도중에 풀어도 다음 사건 후에 풀린 채로 남고 오늘 화면에는 끼어들지 않음', () => {
  const w = three();
  w.s.cards.push(due('zh:大:o1', 'L3', { status: 'suspended', heldBy: 'user' }));
  const day = open(w, T);
  day.send(know);
  outside(w, day, resumeItem(w.s, 'zh:大:o1', at(T, 9)));
  const total = day.d.screens.length;
  day.finish();
  assert.deepEqual([cardOf(w, 'zh:大:o1', 'listen')!.status, cardOf(w, 'zh:大:o1', 'listen')!.dueDay, total], ['active', T + 1, 3]);
  const w2 = three();
  const d2 = open(w2, T);
  outside(w2, d2, holdItem(w2.s, 'zh:六十:o1', at(T, 5)));
  outside(w2, d2, resumeItem(w2.s, 'zh:六十:o1', at(T, 6)));
  d2.send(know);
  d2.send(know);
  assert.notEqual(d2.step.kind, 'review', '풀린 카드는 다음 날 예정이라 오늘은 나오지 않음');
});

test('복습에 넣기: 하루 도중에 넣은 후보가 남고, 같은 날 그 뜻을 열어 봐도 후보 하나', () => {
  const w = world([fixture(P)]);
  const day = open(w, T);
  day.until((s) => s.kind === 'lines');
  w.s.progress[0]!.status = 'active';
  outside(w, day, addToReview(w.s, ['zh:喝:o1'], at(T, 30)));
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:喝:o1', line: 0 }), true);
  day.finish(ace);
  const c = cardOf(w, 'zh:喝:o1', 'listen')!;
  assert.deepEqual([c.status, c.priority, c.evidenceAt, w.s.cards.filter((k) => k.itemId === 'zh:喝:o1').length], ['candidate', 2, [T], 1]);
});

test("뜻을 봄: 아직 나오지 않은 기한 카드는 나올 때 '알았음'이 2로 계산되고 화면의 다음 기한도 같음. 이미 판정한 카드에는 영향 없음", () => {
  const w = three();
  const day = open(w, T);
  day.send(know);
  const done = cardOf(w, 'zh:喝:o1', 'listen')!;
  outside(w, day, peekItem(w.s, 'zh:喝:o1', at(T, 20)));
  assert.deepEqual(cardOf(w, 'zh:喝:o1', 'listen'), done, '오늘 판정한 카드는 기한이 아님');
  outside(w, day, peekItem(w.s, 'zh:錢:o1', at(T, 21)));
  const s = day.step;
  assert.ok(s.kind === 'review' && s.screen.targets[0]!.item.lemma === '錢');
  assert.equal(s.screen.targets[0]!.ifKnown, s.screen.targets[0]!.ifPartly);
  day.send(know);
  const c = cardOf(w, 'zh:錢:o1', 'listen')!;
  assert.deepEqual([c.lastGrade, c.peekDay, c.dueDay], [2, undefined, s.screen.targets[0]!.ifKnown]);
  assert.equal(w.log.at(-1)!.peeked, true);
});

test('북마크와 메모: 하루의 상태를 바꾸지 않음', () => {
  const w = three();
  const day = open(w, T);
  const ch = markItem(w.s, 'zh:喝:o1', { star: true, note: '메모' }, at(T, 5));
  assert.equal(applyToDay(day.d, ch), day.d);
  outside(w, day, ch);
  day.finish();
  assert.deepEqual(w.s.marks.map((m) => [m.star, m.note]), [[true, '메모']]);
});

test('신고와 지워진 카드: 앞으로 나올 화면에서 그 문장과 대상이 빠짐', () => {
  const w = three();
  const day = open(w, T);
  const ch: Changes = { cards: [], removedCards: [{ itemId: 'zh:六十:o1', dir: 'listen' }], progress: [], day: null, log: [], flags: [{ sentenceRef: `${P}/L4`, at: 1, kind: 'odd', resolved: false }], marks: [], settings: null };
  day.replace(applyToDay(day.d, ch));
  day.send(know);
  assert.notEqual(day.step.kind, 'review');
});

test('같은 변경을 두 번 접어도 같고, 직전 사건의 changes에 남은 옛 사본도 바뀜', () => {
  const w = three();
  const day = open(w, T);
  day.send(know);
  const ch = holdItem(w.s, 'zh:喝:o1', at(T, 9));
  const once = applyToDay(day.d, ch);
  assert.deepEqual(applyToDay(once, ch), once);
  assert.deepEqual(once.changes.cards.map((c) => [c.itemId, c.status]), [['zh:喝:o1', 'suspended']]);
  assert.notEqual(once, day.d);
  assert.equal(JSON.stringify(day.d.cards['zh:喝:o1|listen']!.status), '"active"', '넘겨받은 상태를 고치지 않음');
  assert.equal(stepOf(once).kind, 'review');
});

test('연습 도중의 빼기와 뜻을 봄도 같은 규칙', () => {
  const w = three();
  let p = startPractice(w.s, [], {}, at(T))!;
  const order = p.screens.map((s) => s.targets[0]);
  const hold = holdItem(w.s, 'zh:錢:o1', at(T, 3));
  save(w, hold);
  p = applyToPractice(p, hold);
  assert.deepEqual(applyToPractice(p, hold), p);
  const peek = peekItem(w.s, 'zh:六十:o1', at(T, 4));
  save(w, peek);
  p = applyToPractice(p, peek);
  assert.equal(p.seq, 0);
  const seen: string[] = [];
  for (let s = practiceStep(p); s.kind === 'review'; s = practiceStep(p)) {
    seen.push(s.screen.targets.map((t) => t.item.lemma).join());
    p = practiceDispatch(p, { type: 'review', missed: [], replayed: false, at: p.seq }, at(T, 10 + seen.length));
    save(w, p.changes);
  }
  assert.ok(order.length > 3 && seen.every((x) => !x.split(',').includes('錢')));
  assert.deepEqual([cardOf(w, 'zh:錢:o1', 'listen')!.status, cardOf(w, 'zh:錢:o1', 'listen')!.reps, cardOf(w, 'zh:六十:o1', 'listen')!.lastGrade], ['suspended', 1, 2]);
});

/** L5를 뺀 새 판의 묶음: 六十과 塊의 문장이 없어짐 */
function withoutL5(): Pack {
  const p = fixture(P);
  p.rev = 2;
  p.lines = p.lines.slice(0, 4);
  p.items = p.items.filter((it) => !['zh:六十:o1', 'zh:塊:o1'].includes(it.id));
  return p;
}

test('6.4 쓸 문장이 남지 않은 카드는 어디에서도 기한으로 세지 않고 표현장에서 보류로 보임. 저장되는 것은 없음', () => {
  const cards = [due('zh:六十:o1', 'L5', { shown: { [`${P}/L5`]: { day: T - 3, n: 1 } }, lastRef: `${P}/L5` }), due('zh:喝:o1', 'L1')];
  const w = met(cards, withoutL5());
  // 항목 정의는 저장소에 남아 있다
  w.s.items = fixture(P).items;
  const before = JSON.stringify(w.s.cards);
  const home = homeSummary(w.s, at(T));
  assert.deepEqual([home.dueItems, home.notebook.due], [1, 1]);
  const d = startDay(w.s, at(T));
  assert.deepEqual(d.screens.map((s) => s.targets), [['zh:喝:o1|listen']]);
  const day = open(w, T);
  const end = day.finish();
  assert.ok(end.kind === 'done');
  assert.equal(end.summary.forecast.reduce((n, f) => n + f.count, 0), 1, '예정에 六十이 없음');
  assert.equal(practicePreview(w.s, [], {}, at(T + 1)).dueIncluded, 0);
  assert.deepEqual(memoryOf('zh:六十:o1', w.s, [], at(T))!.dirs, [{ dir: 'listen', status: 'empty', dueDay: undefined }]);
  assert.equal(JSON.stringify(w.s.cards.filter((c) => c.itemId === 'zh:六十:o1')), JSON.stringify(JSON.parse(before).filter((c: Card) => c.itemId === 'zh:六十:o1')));
});

test('6.4 문장이 다시 생기면 카드가 스스로 돌아오고, 없어진 줄을 가리키는 srcRef와 shown은 무시', () => {
  const stale = due('zh:喝:o1', 'L9', { reps: 5, lastRef: `${P}/L9`, shown: { [`${P}/L9`]: { day: T - 3, n: 5 } } });
  const gone = steady(met([due('zh:六十:o1', 'L5'), stale], withoutL5()));
  gone.s.packs[0]!.items = fixture(P).items.filter((it) => it.id !== 'zh:塊:o1');
  const rows = notebook(gone.s, [], {}, 'due', at(T));
  // 六十은 묶음에 정의만 남고 쓰인 줄이 없다
  assert.equal(rows.rows.find((r) => r.item.lemma === '六十')!.status, 'empty');
  assert.deepEqual(rows.counts.due, 1);
  assert.deepEqual(startDay(gone.s, at(T)).screens.map((s) => [s.sentence.ref, s.targets]), [['v:zh:喝:o1:01', ['zh:喝:o1|listen']]], '없어진 줄 대신 남은 문장으로');
  const back = met([due('zh:六十:o1', 'L5')]);
  assert.equal(notebook(back.s, [], {}, 'due', at(T)).rows.find((r) => r.item.lemma === '六十')!.status, 'due');
  assert.equal(homeSummary(back.s, at(T)).dueItems, 1);
  assert.equal(grade(due('zh:六十:o1', 'L5'), 3, T).changed, true);
});

test('대화의 단어 하나를 고침: 하루가 든 단어 가운데 그것만 바뀌고, 어느 단어도 언어를 잃지 않는다', () => {
  const w = three();
  const day = open(w, T);
  const before = structuredClone(day.d.items);
  assert.ok(Object.keys(before).length > 2 && Object.values(before).every((it) => it.lang === 'zh-TW'));
  outside(w, day, fixItem(w.s, 'zh:喝:o1', { ko: '들이켜다' }, at(T, 1)));
  assert.deepEqual(day.d.items, { ...before, 'zh:喝:o1': { ...before['zh:喝:o1'], ko: '들이켜다' } });
});
