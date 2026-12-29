import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, DayEvent, Dir, Pack } from '../../src/engine/index.ts';
import { dispatch, gloss, lineSentence, stepOf } from '../../src/engine/index.ts';
import { at, blankProgress, cardOf, dayRec, fixture, open, save, world, type World, steady } from './helpers.ts';
import { synthPacks } from './synth.ts';

const T = 300;
const pack = () => fixture('zh.d.orig-0001');
const P = 'zh.d.orig-0001';
const items = Object.fromEntries(pack().items.map((it) => [it.id, it]));
const active = (itemId: string, dir: Dir, o: Partial<Card> = {}): Card => ({
  itemId, dir, status: 'active', evidenceAt: [T - 9], srcRef: `${P}/${pack().lines.find((l) => l.spans.some((sp) => sp.item === itemId))!.id}`,
  s: 2.3065, d: 2.118, dueDay: T, lastDay: T - 3, reps: 1, lapses: 0, shown: {}, ...o,
});
/** 예시 묶음을 마친 학습자 */
function after(cards: Card[], p: Pack = pack()): World {
  const w = world([p]);
  w.s.cards = cards;
  w.s.progress = [blankProgress(P, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, lastDay: T - 8, days: 2, tryouts: { T1: { day: T - 8, result: 'ok' }, T2: { day: T - 5, result: 'ok' }, T3: { day: T - 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 9), dayRec(T - 8), dayRec(T - 1)];
  return w;
}

test('5.7 조각을 누르면 표현·문형이 먼저, 그 아래에 조각의 뜻', () => {
  const l4 = lineSentence(pack(), pack().lines[3]!);
  assert.deepEqual(gloss(l4, 'zh:多少:o1', 6, items).map((g) => [g.item.lemma, g.candidate]), [['多少錢', true], ['多少', true]]);
  const l3 = lineSentence(pack(), pack().lines[2]!);
  assert.deepEqual(gloss(l3, 'zh:還是:o1', 3, items).map((g) => [g.item.lemma, g.candidate]), [['…還是…？', true], ['還是', false]], '고정 부분과 정확히 같으면 문형만 후보');
  const l2 = lineSentence(pack(), pack().lines[1]!);
  assert.deepEqual(gloss(l2, 'zh:我:o1', 0, items).map((g) => [g.item.lemma, g.candidate]), [['我要…', true], ['我', true]]);
  assert.deepEqual(gloss(l4, 'zh:謝謝:o1', 3, items).map((g) => [g.item.lemma, g.candidate]), [['謝謝', true]]);
  assert.deepEqual(gloss(l4, 'zh:大:o1', 0, items).map((g) => [g.item.lemma, g.candidate]), [['大', true]]);
});

test('5.9 뜻을 1회 열어 봄: 대화 묶음은 listen 후보, 우선순위 3, 증거가 생긴 줄 기록', () => {
  const w = world([pack()]);
  const day = open(w, T);
  day.until((s) => s.kind === 'lines' && s.line === 3);
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:多少:o1', line: 3, pos: 6 }), true);
  for (const id of ['zh:多少:o1', 'zh:多少錢:o1']) {
    assert.deepEqual(cardOf(w, id, 'listen'), { itemId: id, dir: 'listen', status: 'candidate', priority: 3, evidenceAt: [T], srcRef: `${P}/L4`, reps: 0, lapses: 0, shown: {} });
  }
  assert.equal(w.log.length, 0, '뜻을 열어 본 순간은 복습이 아님');
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:多少:o1', line: 3, pos: 6 }), false, '같은 항목을 다시 눌러도 그대로');
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:多少:o1', line: 2 }), false, '지금 줄이 아님');
  assert.equal(w.s.progress[0]!.lookups, 1);
});

test('5.9 인명·지명 항목은 눌러도 후보가 되지 않음', () => {
  const p = pack();
  p.items.find((it) => it.id === 'zh:珍珠奶茶:o1')!.name = true;
  const w = world([p]);
  const day = open(w, T);
  day.until((s) => s.kind === 'lines' && s.line === 1);
  day.send({ type: 'lookup', itemId: 'zh:珍珠奶茶:o1', line: 1 });
  assert.equal(w.s.cards.length, 0);
  assert.equal(w.s.progress[0]!.lookups, 0);
});

test('5.9 같은 항목의 뜻을 서로 다른 날 2회 열어 보면 우선순위 2', () => {
  const packs = synthPacks(2);
  const reused = packs[1]!.lines[0]!.spans.at(-1)!.item;
  const w = world(packs);
  w.s.progress = [blankProgress(packs[0]!.id, { status: 'done', step: 'END', startedDay: T - 3, endedDay: T - 2, days: 2 })];
  w.s.days = [dayRec(T - 3), dayRec(T - 2)];
  w.s.cards = [{ itemId: reused, dir: 'listen', status: 'candidate', priority: 3, evidenceAt: [T], srcRef: `${packs[0]!.id}/L1`, reps: 0, lapses: 0, shown: {} }];
  const day = open(w, T);
  day.until((s) => s.kind === 'lines');
  day.send({ type: 'lookup', itemId: reused, line: 0 });
  assert.equal(cardOf(w, reused, 'listen')!.priority, 3, '같은 날은 한 번으로 셈');
  w.s.cards = [{ ...cardOf(w, reused, 'listen')!, evidenceAt: [T - 3] }];
  w.s.days = w.s.days.filter((r) => r.day !== T);
  w.s.progress = w.s.progress.filter((p) => p.packId === packs[0]!.id);
  // 후보를 복습에서 '다른 날'로 넘기려고 꺼내 쓰기가 아닌 알아듣기 화면에서 신고한다
  const again = open(w, T);
  again.until((s) => s.kind === 'review');
  again.send({ type: 'flag' });
  again.until((s) => s.kind === 'lines');
  again.send({ type: 'lookup', itemId: reused, line: 0 });
  const c = cardOf(w, reused, 'listen')!;
  assert.deepEqual([c.priority, c.evidenceAt, c.status], [2, [T - 3, T], 'candidate']);
  assert.equal(w.s.progress.find((p) => p.packId === packs[1]!.id)!.relookups, 1, '이전 묶음에서 만난 항목의 재조회');
});

test("5.9 이미 카드인 항목의 뜻을 다시 열어 보면 '몰랐음', 보류된 카드는 풀려 다음 날 예정", () => {
  const packs = synthPacks(2);
  const [a, b] = [packs[1]!.lines[0]!.spans.at(-1)!.item, packs[1]!.lines[1]!.spans.at(-1)!.item];
  const w = world(packs);
  w.s.progress = [blankProgress(packs[0]!.id, { status: 'done', step: 'END', startedDay: T - 3, endedDay: T - 2, days: 2 })];
  w.s.days = [dayRec(T - 3), dayRec(T - 2)];
  const base = { dir: 'listen' as const, evidenceAt: [T - 3], s: 20, d: 5, lastDay: T - 2, reps: 3, shown: {} };
  w.s.cards = [{ ...base, itemId: a, status: 'active', dueDay: T + 20, lapses: 0 }, { ...base, itemId: b, status: 'suspended', dueDay: T + 20, lapses: 4 }];
  const day = open(w, T);
  day.until((s) => s.kind === 'lines');
  day.send({ type: 'lookup', itemId: a, line: 0 });
  const ca = cardOf(w, a, 'listen')!;
  assert.deepEqual([ca.dueDay, ca.lastDay, ca.lastGrade, ca.reps], [T + 1, T, 1, 4]);
  assert.ok(ca.s! < 20);
  assert.deepEqual([w.log[0]!.src, w.log[0]!.grade, w.log[0]!.changed, w.log[0]!.dir], ['lookup', 1, true, 'listen']);
  day.send({ type: 'next' });
  day.send({ type: 'lookup', itemId: b, line: 1 });
  const cb = cardOf(w, b, 'listen')!;
  assert.deepEqual([cb.status, cb.dueDay, cb.lapses, cb.s], ['active', T + 1, 0, 20]);
});

test("5.4 알아보기 화면: 누른 대상은 '몰랐음', 누르지 않은 대상은 '알았음', 기록은 항목마다", () => {
  const w = after([active('zh:大:o1', 'listen', { srcRef: `${P}/L3` }), active('zh:小:o1', 'listen'), active('zh:還是:o1', 'listen')]);
  const day = open(w, T);
  const s = day.step;
  assert.ok(s.kind === 'review' && s.screen.dir === 'listen');
  assert.deepEqual([s.screen.sentence.ref, s.screen.targets.length, s.index, s.total], [`${P}/L3`, 3, 0, 1]);
  day.send({ type: 'review', missed: ['zh:小:o1'], replayed: false, revealMs: 2100, plays: 1 }, 12);
  assert.deepEqual(['zh:大:o1', 'zh:小:o1', 'zh:還是:o1'].map((id) => cardOf(w, id, 'listen')!.lastGrade), [3, 1, 3]);
  assert.equal(cardOf(w, 'zh:小:o1', 'listen')!.dueDay, T + 1);
  assert.equal(cardOf(w, 'zh:小:o1', 'listen')!.lapses, 1);
  assert.deepEqual(cardOf(w, 'zh:大:o1', 'listen')!.shown, { [`${P}/L3`]: { day: T, n: 1 } });
  assert.equal(w.log.length, 3);
  const e = w.log.find((x) => x.itemId === 'zh:小:o1')!;
  assert.deepEqual(
    [e.src, e.grade, e.changed, e.first, e.elapsedDays, e.screen, e.targets, e.sentenceRef, e.sentenceShown, e.revealMs, e.totalMs, e.plays, e.kind, e.ymd, e.tz, e.params],
    ['review', 1, true, false, 3, 1, 3, `${P}/L3`, 1, 2100, 12000, 1, 'word', 19701028, 540, 'fsrs6-default-r90-m365'],
  );
  assert.ok(e.sBefore === 2.3065 && e.sAfter! < 2.3065 && e.rBefore! > 0.8 && e.dueDayAfter === T + 1);
  assert.equal(w.s.days.find((r) => r.day === T)!.reviewed, 3);
});

test("5.4 답을 열기 전에 다시 들은 알아듣기 화면: 누르지 않은 대상은 '겨우'", () => {
  const w = after([active('zh:大:o1', 'listen', { srcRef: `${P}/L3` }), active('zh:小:o1', 'listen')]);
  const day = open(w, T);
  day.send({ type: 'review', missed: ['zh:小:o1'], replayed: true });
  assert.deepEqual(['zh:大:o1', 'zh:小:o1'].map((id) => cardOf(w, id, 'listen')!.lastGrade), [2, 1]);
});

test('5.15 복습 화면의 다음 기한은 그 판정을 보낸 후의 예정일과 같음', () => {
  for (const pick of ['known', 'partly', 'missed'] as const) {
    const w = after([active('zh:大:o1', 'listen', { srcRef: `${P}/L3`, s: 14, lastDay: T - 14 }), active('zh:小:o1', 'listen', { status: 'candidate', s: undefined, d: undefined, dueDay: undefined, lastDay: undefined, reps: 0, evidenceAt: [T - 1] })]);
    const day = open(w, T);
    const s = day.step;
    assert.ok(s.kind === 'review');
    const want = s.screen.targets.map((t) => (pick === 'known' ? t.ifKnown : pick === 'partly' ? t.ifPartly : t.ifMissed));
    day.send({ type: 'review', missed: pick === 'missed' ? s.screen.targets.map((t) => t.item.id) : [], replayed: pick === 'partly' });
    assert.deepEqual(s.screen.targets.map((t) => cardOf(w, t.item.id, 'listen')!.dueDay), want, pick);
    if (pick === 'missed') assert.deepEqual(want, [T + 1, T + 1]);
    if (pick === 'known') assert.equal(want[1], T + 3);
  }
});

test("5.9 복습에서 '몰랐음'이 4회 쌓인 카드는 보류", () => {
  const w = after([active('zh:六十:o1', 'listen', { lapses: 3 })]);
  const day = open(w, T);
  day.send({ type: 'review', missed: ['zh:六十:o1'], replayed: false });
  assert.deepEqual([cardOf(w, 'zh:六十:o1', 'listen')!.status, cardOf(w, 'zh:六十:o1', 'listen')!.lapses], ['suspended', 4]);
  day.finish();
  assert.equal(open(w, T + 1).step.kind !== 'review', true, '보류된 카드는 복습에 나오지 않음');
});

test("5.9 답 화면의 '빼기': 그 대상만 보류하고 나머지는 판정", () => {
  const w = after([active('zh:大:o1', 'listen', { srcRef: `${P}/L3` }), active('zh:小:o1', 'listen')]);
  const day = open(w, T);
  assert.equal(day.send({ type: 'suspend', itemId: 'zh:大:o1' }), true);
  const s = day.step;
  assert.ok(s.kind === 'review' && s.screen.targets.length === 1);
  assert.equal(day.send({ type: 'suspend', itemId: 'zh:大:o1' }), false);
  day.send({ type: 'review', missed: [], replayed: false });
  assert.deepEqual([cardOf(w, 'zh:大:o1', 'listen')!.status, cardOf(w, 'zh:大:o1', 'listen')!.reps, cardOf(w, 'zh:小:o1', 'listen')!.reps], ['suspended', 1, 2]);
  const lone = after([active('zh:六十:o1', 'listen')]);
  const d2 = open(lone, T);
  d2.send({ type: 'suspend', itemId: 'zh:六十:o1' });
  assert.notEqual(d2.step.kind, 'review', '대상이 없어진 화면은 넘어감');
});

test('5.4 대상이 아닌 조각을 눌러 뜻을 보면 뜻을 열어 봄으로 처리', () => {
  const w = after([active('zh:大:o1', 'listen', { srcRef: `${P}/L3` })]);
  const day = open(w, T);
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:大:o1', line: 0 }), false, '대상은 몰랐던 조각으로 보냄');
  assert.equal(day.send({ type: 'lookup', itemId: 'zh:小:o1', line: 0 }), true);
  assert.deepEqual([cardOf(w, 'zh:小:o1', 'listen')!.status, cardOf(w, 'zh:小:o1', 'listen')!.srcRef], ['candidate', `${P}/L3`]);
  assert.equal(day.step.kind, 'review');
});

test("7.4 '이상함': 그 복습은 반영하지 않고 문장은 문장 선택에서 빠짐", () => {
  const w = after([active('zh:喝:o1', 'listen')]);
  const day = open(w, T);
  day.send({ type: 'flag' });
  assert.deepEqual(w.s.flags.map((f) => [f.sentenceRef, f.resolved]), [[`${P}/L1`, false]]);
  assert.equal(cardOf(w, 'zh:喝:o1', 'listen')!.reps, 1);
  assert.equal(w.log.length, 0);
  day.finish();
  const next = open(w, T + 1).step;
  assert.ok(next.kind === 'review' && next.screen.sentence.ref === 'v:zh:喝:o1:01');
});

test("5.5 '다른 말로 함': 상태는 그대로, 다음 날 뜻과 함께 다시 나오고 '알았음'은 2로 기록", () => {
  const w = after([active('zh:多少錢:o1', 'produce', { s: 14, lastDay: T - 14 })]);
  const day = open(w, T);
  const s = day.step;
  assert.ok(s.kind === 'review' && s.screen.dir === 'produce' && !s.screen.hinted && s.screen.cue === '값이 얼마인지 물어보세요.');
  assert.equal(day.send({ type: 'review', missed: [], replayed: false }), false, '꺼내 쓰기 화면의 사건이 아님');
  day.send({ type: 'produce', result: 'other' });
  const c = cardOf(w, 'zh:多少錢:o1', 'produce')!;
  assert.deepEqual([c.s, c.reps, c.lastDay, c.dueDay, c.checkDay, c.hinted], [14, 1, T - 14, T, undefined, true]);
  assert.deepEqual([w.log[0]!.src, w.log[0]!.grade, w.log[0]!.changed], ['other', undefined, false]);
  day.finish();
  const d2 = open(w, T + 1);
  const s2 = d2.step;
  assert.ok(s2.kind === 'review' && s2.screen.hinted);
  assert.equal(s2.screen.targets[0]!.ifKnown, s2.screen.targets[0]!.ifPartly);
  d2.send({ type: 'produce', result: 'known' });
  const c2 = cardOf(w, 'zh:多少錢:o1', 'produce')!;
  assert.deepEqual([c2.lastGrade, c2.hinted, c2.dueDay], [2, undefined, s2.screen.targets[0]!.ifKnown]);
  assert.equal(w.log.at(-1)!.hinted, true);
});

test('5.5 꺼내 쓰기 화면의 몰랐음·겨우·알았음은 1·2·3', () => {
  for (const [result, g] of [['missed', 1], ['partly', 2], ['known', 3]] as const) {
    const w = after([active('zh:多少錢:o1', 'produce')]);
    open(w, T).send({ type: 'produce', result });
    assert.equal(cardOf(w, 'zh:多少錢:o1', 'produce')!.lastGrade, g);
  }
});

test("5.8 역할 말하기 '막힘': 그 줄의 문형과 굳은 표현 모두가 꺼내 쓰기 후보(우선순위 1), '됐음'은 반영 없음", () => {
  const w = world([pack()]);
  const day = open(w, T);
  const s = day.until((x) => x.kind === 'role');
  assert.ok(s.kind === 'role' && s.speaker === 'B' && s.line === 1, '첫날은 두 번째 화자');
  day.send({ type: 'role', ok: true });
  assert.equal(w.s.cards.length, 0);
  const s2 = day.step;
  assert.ok(s2.kind === 'role' && s2.line === 3);
  day.send({ type: 'role', ok: false });
  assert.deepEqual(
    w.s.cards.map((c) => [c.itemId, c.dir, c.status, c.priority, c.srcRef]).sort(),
    [['zh:多少錢:o1', 'produce', 'candidate', 1, `${P}/L4`], ['zh:謝謝:o1', 'produce', 'candidate', 1, `${P}/L4`]],
  );
  assert.deepEqual(w.s.progress[0]!.roles, { B: { day: T, ok: 1, stuck: 1 } });
});

/** 다음 학습일의 새 상황 T1(我要…)까지 간 하루 */
function atTryout(cards: Card[]) {
  const w = world([pack()]);
  w.s.cards = cards;
  w.s.progress = [blankProgress(P, { status: 'active', step: 'NOW', startedDay: T - 1, lastDay: T - 1, days: 1 })];
  w.s.days = [dayRec(T - 1)];
  const day = open(w, T);
  const s = day.until((x) => x.kind === 'tryout');
  assert.ok(s.kind === 'tryout' && s.tryout.id === 'T1');
  return { w, day, s };
}

test("5.8 새 상황 '막힘': 카드가 없으면 꺼내 쓰기 후보(우선순위 1), 카드가 있으면 '몰랐음'", () => {
  const a = atTryout([]);
  assert.deepEqual(a.s.targets.map((t) => [t.item.id, t.card, t.ifOk, t.ifStuck]), [['zh:我要…:o1', null, null, null]]);
  a.day.send({ type: 'tryout', result: 'stuck' });
  assert.deepEqual([cardOf(a.w, 'zh:我要…:o1', 'produce')!.status, cardOf(a.w, 'zh:我要…:o1', 'produce')!.priority, cardOf(a.w, 'zh:我要…:o1', 'produce')!.srcRef], ['candidate', 1, `${P}/L2`]);
  assert.equal(a.w.s.progress[0]!.tryouts.T1!.result, 'stuck');
  const b = atTryout([active('zh:我要…:o1', 'produce', { dueDay: T + 9, lastDay: T - 2 })]);
  assert.equal(b.s.targets[0]!.ifStuck, T + 1);
  b.day.send({ type: 'tryout', result: 'stuck' });
  const c = cardOf(b.w, 'zh:我要…:o1', 'produce')!;
  assert.deepEqual([c.lastGrade, c.dueDay, c.lastDay], [1, T + 1, T]);
  assert.deepEqual([b.w.log[0]!.src, b.w.log[0]!.grade, b.w.log[0]!.changed], ['tryout', 1, true]);
});

test("8장 써 보기에서 온 이른 판정: 3일 후 예정 카드를 1일 만에 '됐음' → 7일 후, 화면의 날짜와 같음", () => {
  const { w, day, s } = atTryout([active('zh:我要…:o1', 'produce', { s: 2.3065, d: 2.11810397, dueDay: T + 2, lastDay: T - 1 })]);
  assert.equal(s.targets[0]!.ifOk, T + 7);
  day.send({ type: 'tryout', result: 'ok' });
  const c = cardOf(w, 'zh:我要…:o1', 'produce')!;
  assert.deepEqual([c.dueDay, Math.round(c.s! * 100) / 100, c.lastGrade], [T + 7, 7.32, 3]);
});

test("5.8 새 상황 '다른 말로 됨': 카드에 반영하지 않고 기록만", () => {
  const card = active('zh:我要…:o1', 'produce', { dueDay: T + 2, lastDay: T - 1 });
  const { w, day } = atTryout([card]);
  day.send({ type: 'tryout', result: 'other' });
  assert.deepEqual(cardOf(w, 'zh:我要…:o1', 'produce'), card);
  assert.deepEqual([w.log[0]!.src, w.log[0]!.changed, w.log[0]!.grade], ['other', false, undefined]);
});

test("5.8 같은 학습일에 이미 복습한 카드: 상태는 그대로, '막힘'이면 확인일을 다음 날로", () => {
  for (const result of ['stuck', 'ok'] as const) {
    const before = active('zh:我要…:o1', 'produce', { s: 9, dueDay: T + 9, lastDay: T, reps: 2 });
    const { w, day, s } = atTryout([before]);
    assert.equal(s.targets[0]!.ifStuck, T + 1);
    assert.equal(s.targets[0]!.ifOk, T + 9);
    day.send({ type: 'tryout', result });
    const c = cardOf(w, 'zh:我要…:o1', 'produce')!;
    assert.deepEqual([c.s, c.reps, c.dueDay, c.checkDay], [9, 2, T + 9, result === 'stuck' ? T + 1 : undefined]);
    assert.equal(w.log[0]!.changed, false);
  }
});

test('5.9 후보가 학습한 날로 14일 동안 카드가 되지 못하면 삭제', () => {
  const cand = (evidenceAt: number[]): Card => ({ itemId: 'zh:喝:o1', dir: 'listen', status: 'candidate', priority: 3, evidenceAt, reps: 0, lapses: 0, shown: {} });
  const run = (studied: number) => {
    const w = world([pack()]);
    w.s.cards = [cand([T - 30])];
    w.s.days = Array.from({ length: studied }, (_, i) => dayRec(T - 1 - i));
    const day = open(w, T);
    return { w, d: day.d };
  };
  const kept = run(13);
  assert.equal(kept.w.s.cards.length, 1);
  const gone = run(14);
  assert.deepEqual(gone.d.changes.removedCards, [{ itemId: 'zh:喝:o1', dir: 'listen' }]);
  assert.equal(gone.w.s.cards.length, 0, '하루를 시작할 때 지움');
  assert.equal(run(3).w.s.cards.length, 1, '쉰 날은 세지 않음');
});

test('5.9 간격이 365일에 닿은 카드도 계속 남음', () => {
  const w = after([active('zh:六十:o1', 'listen', { s: 900, lastDay: T - 365, reps: 9 })]);
  open(w, T).send({ type: 'review', missed: [], replayed: false });
  const c = cardOf(w, 'zh:六十:o1', 'listen')!;
  assert.deepEqual([c.status, c.dueDay], ['active', T + 365]);
});

test('사건이 지금 화면의 것이 아니면 아무 일도 일어나지 않음: 두 번 온 누름, 다른 화면의 사건', () => {
  const w = after([active('zh:大:o1', 'listen', { srcRef: `${P}/L3` }), active('zh:六十:o1', 'listen', { s: 9 })]);
  const day = open(w, T);
  const d0 = day.d;
  const tap: DayEvent = { type: 'review', missed: [], replayed: false, at: d0.seq };
  const d1 = dispatch(d0, tap, at(T, 5));
  assert.notEqual(d1, d0);
  assert.equal(dispatch(d1, tap, at(T, 6)), d1, '같은 누름이 두 번');
  assert.equal(dispatch(d1, { type: 'next', at: d1.seq }, at(T, 6)), d1, '이 화면의 사건이 아님');
  assert.equal(dispatch(d1, { type: 'more', at: d1.seq }, at(T, 6)), d1);
  assert.equal(dispatch(d1, { type: 'tryout', result: 'ok', at: d1.seq + 1 }, at(T, 6)), d1);
  assert.equal(stepOf(d1).kind, 'review');
  assert.equal(JSON.stringify(d0), JSON.stringify(day.d), '넘겨받은 상태를 고치지 않음');
});

test('changes는 그 사건이 바꾼 것만 담고, 두 번 써도 같음', () => {
  const w = steady(after([active('zh:大:o1', 'listen', { srcRef: `${P}/L3` }), active('zh:小:o1', 'listen'), active('zh:六十:o1', 'listen', { s: 9 })]));
  const day = open(w, T);
  day.send({ type: 'review', missed: ['zh:小:o1'], replayed: false });
  const ch = day.d.changes;
  assert.deepEqual([ch.cards.length, ch.log.length, ch.progress.length, ch.day!.reviewed, ch.settings], [2, 2, 0, 2, { lastCourse: 'zh-TW.dialogue' }]);
  assert.deepEqual(ch.log.map((e) => e.id), [`${T}:${at(T).ms}:1`, `${T}:${at(T).ms}:2`]);
  const once = JSON.stringify([w.s, w.log]);
  save(w, ch);
  save(w, ch);
  assert.equal(JSON.stringify([w.s, w.log]), once);
  day.send({ type: 'review', missed: [], replayed: false });
  assert.deepEqual(day.d.changes.cards.map((c) => c.itemId), ['zh:六十:o1']);
});
