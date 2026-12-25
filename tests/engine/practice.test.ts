import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Dir, Filter, PracticeEvent, PracticeState } from '../../src/engine/index.ts';
import { addToReview, homeSummary, peekItem, practiceDispatch, practicePreview, practiceStep, startDay, startPractice } from '../../src/engine/index.ts';
import { grade } from '../../src/engine/memory.ts';
import { at, beginner, blankProgress, builtin, cardOf, dayRec, fixture, open, rng, runDay, save, world, type World } from './helpers.ts';
import { synthPacks } from './synth.ts';

const P = 'zh.d.orig-0001';
const blank = (itemId: string, dir: Dir = 'listen'): Card => ({ itemId, dir, status: 'candidate', priority: 3, evidenceAt: [0], srcRef: `${P}/L1`, reps: 0, lapses: 0, shown: {} });
/** 0일에 첫 '알았음'을 받은 카드(안정도 2.3065, 기한 3일) */
const first = (itemId: string, dir: Dir = 'listen') => grade(blank(itemId, dir), 3, 0).card;
function met(cards: Card[], doneDays: number[] = [0]): World {
  const w = world([fixture(P)]);
  w.s.progress = [blankProgress(P, { status: 'done', step: 'END', startedDay: 0, endedDay: 0, days: 1, tryouts: { T1: { day: 0, result: 'ok' }, T2: { day: 0, result: 'ok' }, T3: { day: 0, result: 'ok' } } })];
  w.s.days = doneDays.map((d) => dayRec(d, { started: true }));
  w.s.cards = cards;
  return w;
}
type Bare = PracticeEvent extends infer E ? (E extends unknown ? Omit<E, 'at'> : never) : never;
/** 연습을 열고 사건을 보내며 저장하는 손 */
function practise(w: World, day: number, f: Filter = {}) {
  let p = startPractice(w.s, w.log, f, at(day, 100))!;
  assert.ok(p, '연습을 시작할 수 있어야 함');
  let t = 100;
  return {
    get p() { return p; },
    get step() { return practiceStep(p); },
    send(e: Bare, secs = 5) {
      t += secs;
      const n = practiceDispatch(p, { ...e, at: p.seq } as PracticeEvent, at(day, t));
      const changed = n !== p;
      p = n;
      if (changed) save(w, p.changes);
      return changed;
    },
    /** 화면마다 모두 맞히거나(miss 없음) 정한 항목만 틀리며 끝까지 */
    run(miss: string[] = []) {
      for (let s = practiceStep(p); s.kind === 'review'; s = practiceStep(p)) {
        if (s.screen.dir === 'produce') this.send({ type: 'produce', result: miss.includes(s.screen.targets[0]!.item.id) ? 'missed' : 'known' });
        else this.send({ type: 'review', missed: miss, replayed: false });
      }
    },
  };
}
const one: Filter = { q: '還是', kind: ['word'] };
const ID = 'zh:還是:o1';

test('8장 규칙 1: 기한이 된 카드의 연습 판정은 그날의 복습(안정도 13.83, 기한 17일)이고 같은 날 복습 화면에 다시 나오지 않음', () => {
  const w = met([first(ID)]);
  assert.deepEqual(startDay(w.s, at(3)).screens.map((s) => s.targets), [[`${ID}|listen`]]);
  assert.deepEqual(homeSummary(w.s, at(3)).dueItems, 1);
  const pr = practise(w, 3, one);
  const s = pr.step;
  assert.ok(s.kind === 'review');
  assert.deepEqual([s.screen.targets[0]!.ifKnown, s.screen.targets[0]!.ifMissed, pr.p.dueIncluded], [17, 4, 1]);
  pr.send({ type: 'review', missed: [], replayed: false });
  const c = cardOf(w, ID, 'listen')!;
  assert.deepEqual([Math.round(c.s! * 100) / 100, c.dueDay, c.lastDay, c.reps, Object.values(c.shown).map((x) => x.n)], [13.83, 17, 3, 2, [1]]);
  assert.deepEqual([w.log[0]!.src, w.log[0]!.changed, w.log[0]!.due, w.log[0]!.grade], ['practice', true, true, 3]);
  assert.equal(startDay(w.s, at(3)).screens.length, 0);
  assert.deepEqual([homeSummary(w.s, at(3)).dueItems, homeSummary(w.s, at(3)).notebook.due], [0, 0], '홈의 예정에서도 곧 빠짐');
  const done = pr.step;
  assert.ok(done.kind === 'done');
  assert.deepEqual(done.summary, { known: 1, missed: 0, counted: 1, tomorrow: 0, held: [], missedNoCard: [], canMore: false });
  assert.deepEqual(w.s.days.find((r) => r.day === 3), { ...dayRec(3, { done: false, course: null }), reviewed: 1, extra: { secs: 5, screens: 1 }, usedRefs: [`${P}/L3`] });
});

test("8장 규칙 1: 기한 카드의 연습 '몰랐음'은 복습의 몰랐음으로 셈(4회 보류)", () => {
  const w = met([{ ...first(ID), lapses: 3 }]);
  practise(w, 3, one).send({ type: 'review', missed: [ID], replayed: false });
  assert.deepEqual([cardOf(w, ID, 'listen')!.status, cardOf(w, ID, 'listen')!.heldBy, cardOf(w, ID, 'listen')!.lapses], ['suspended', 'misses', 4]);
});

test("8장 규칙 2: 기한 전 카드의 성공은 기록만, '몰랐음'은 반영(안정도 1.51, 난이도 7.39, 기한 다음 날, 몰랐음 횟수 그대로)", () => {
  const stable = grade(first(ID), 3, 3).card;
  const w = met([stable]);
  const pr = practise(w, 5, one);
  const s = pr.step;
  assert.ok(s.kind === 'review');
  assert.deepEqual([s.screen.targets[0]!.ifKnown, s.screen.targets[0]!.ifPartly, s.screen.targets[0]!.ifMissed, pr.p.dueIncluded], [17, 17, 6, 0], '맞히면 기한 그대로');
  pr.send({ type: 'review', missed: [], replayed: false });
  assert.deepEqual(cardOf(w, ID, 'listen'), stable);
  assert.deepEqual([w.log[0]!.src, w.log[0]!.changed, w.log[0]!.due, w.log[0]!.grade, w.log[0]!.dueDayAfter], ['practice', false, false, 3, 17]);

  const w2 = met([stable]);
  practise(w2, 5, one).send({ type: 'review', missed: [ID], replayed: false });
  const c = cardOf(w2, ID, 'listen')!;
  assert.deepEqual([Math.round(c.s! * 100) / 100, Math.round(c.d! * 100) / 100, c.dueDay, c.lapses, c.lastGrade, c.shown], [1.51, 7.39, 6, 0, 1, {}]);
  assert.deepEqual([w2.log[0]!.changed, w2.log[0]!.due], [true, false]);
});

test("8장 규칙 3: 그날 표현장에서 뜻을 본 카드의 '알았음'은 2로 계산(안정도 9.23)", () => {
  const w = met([first(ID)]);
  save(w, peekItem(w.s, ID, at(3)));
  assert.equal(cardOf(w, ID, 'listen')!.peekDay, 3);
  const pr = practise(w, 3, one);
  pr.send({ type: 'review', missed: [], replayed: false });
  const c = cardOf(w, ID, 'listen')!;
  assert.deepEqual([Math.round(c.s! * 100) / 100, c.lastGrade, c.peekDay], [9.23, 2, undefined]);
  assert.deepEqual([w.log[0]!.grade, w.log[0]!.peeked], [2, true]);

  const w2 = met([first(ID)]);
  save(w2, peekItem(w2.s, ID, at(2)));
  assert.equal(cardOf(w2, ID, 'listen')!.peekDay, undefined, '기한이 아닌 카드에는 남지 않음');
  const w3 = met([first(ID)]);
  save(w3, peekItem(w3.s, ID, at(3)));
  open(w3, 3).send({ type: 'review', missed: [], replayed: false });
  assert.equal(cardOf(w3, ID, 'listen')!.lastGrade, 2, '하루 흐름의 복습에서도 같음');
});

test('8장 규칙 4: 후보와 카드 없는 항목은 연습 후에도 카드 수와 상태가 같고, 복습 밖에서 틀린 표현을 알려 줌', () => {
  const w = met([blank('zh:喝:o1')]);
  const before = JSON.stringify(w.s.cards);
  const pr = practise(w, 3, { packs: [P], kind: ['word'] });
  const s = pr.step;
  assert.ok(s.kind === 'review' && s.total === 5);
  assert.deepEqual(s.screen.targets.map((t) => [t.ifKnown, t.ifPartly, t.ifMissed]).flat().filter((x) => x !== null), []);
  pr.run(['zh:喝:o1', 'zh:六十:o1']);
  assert.equal(JSON.stringify(w.s.cards), before);
  const done = pr.step;
  assert.ok(done.kind === 'done');
  assert.deepEqual([done.summary.missedNoCard.map((it) => it.lemma), done.summary.missed, done.summary.counted, done.summary.tomorrow], [['六十'], 2, 0, 0]);
  assert.ok(w.log.length > 10 && w.log.every((e) => e.src === 'practice' && !e.changed));
  save(w, addToReview(w.s, done.summary.missedNoCard.map((it) => it.id), at(3)));
  assert.equal(cardOf(w, 'zh:六十:o1', 'listen')!.status, 'candidate');
});

test("8장 규칙 7: 같은 학습일의 나중 '막힘'은 예정일은 두고 확인일을 다음 날로. 확인일의 성공은 그대로, '몰랐음'은 반영", () => {
  const item = 'zh:多少錢:o1';
  const setup = () => {
    const w = world([fixture(P)]);
    w.s.cards = [first(item, 'produce')];
    w.s.progress = [blankProgress(P, { status: 'active', step: 'NOW', startedDay: 0, lastDay: 0, days: 1, tryouts: { T1: { day: 0, result: 'ok' } } })];
    w.s.days = [dayRec(0, { started: true })];
    // 3일: 복습에서 '알았음', 이어서 지연 확인이 아닌 새 상황이 없으므로 써 보기의 막힘을 직접 만든다
    const day = open(w, 3);
    day.send({ type: 'produce', result: 'known' });
    const stuck = grade(cardOf(w, item, 'produce')!, 1, 3);
    assert.equal(stuck.changed, false);
    w.s.cards = [stuck.card];
    day.finish();
    return w;
  };
  const w = setup();
  const c = cardOf(w, item, 'produce')!;
  assert.deepEqual([c.checkDay, c.dueDay, Math.round(c.s! * 100) / 100], [4, 17, 13.83]);
  assert.equal(startDay(w.s, at(3, 9000)).screens.length, 0);
  const d4 = open(w, 4);
  const s = d4.step;
  assert.ok(s.kind === 'review' && s.screen.targets[0]!.ifKnown === 17 && s.screen.targets[0]!.ifMissed === 5);
  d4.send({ type: 'produce', result: 'known' });
  const kept = cardOf(w, item, 'produce')!;
  assert.deepEqual([kept.dueDay, kept.checkDay, kept.lastDay, kept.reps, w.log.at(-1)!.changed], [17, undefined, 3, 2, false]);

  const w2 = setup();
  open(w2, 4).send({ type: 'produce', result: 'missed' });
  const lost = cardOf(w2, item, 'produce')!;
  assert.deepEqual([Math.round(lost.s! * 100) / 100, lost.dueDay, lost.checkDay], [1.49, 5, undefined]);
});

test("5.5 '다른 말로 함'은 예정일을 옮기지 않음: 기한 카드는 다음 날에도 기한이고 그 성공은 '겨우'까지 반영", () => {
  const item = 'zh:多少錢:o1';
  const w = met([first(item, 'produce')]);
  const pr = practise(w, 3, { q: '多少錢' });
  pr.send({ type: 'produce', result: 'other' });
  const c = cardOf(w, item, 'produce')!;
  assert.deepEqual([c.dueDay, c.checkDay, c.hinted, c.reps], [3, undefined, true, 1]);
  const d4 = open(w, 4);
  const s = d4.step;
  assert.ok(s.kind === 'review' && s.screen.hinted);
  d4.send({ type: 'produce', result: 'known' });
  assert.deepEqual([cardOf(w, item, 'produce')!.lastGrade, cardOf(w, item, 'produce')!.reps], [2, 2]);
});

test('8장 규칙 9: 연습에서 낸 문장은 그날의 복습에 다시 나오지 않고, 기한 전 카드의 낸 횟수는 그대로', () => {
  const far = grade(first('zh:大:o1'), 3, 3).card;
  const w = met([{ ...far, srcRef: `${P}/L3` }, { ...first('zh:小:o1'), srcRef: `${P}/L3` }]);
  const pr = practise(w, 3, { q: '大', kind: ['word'] });
  const s = pr.step;
  assert.ok(s.kind === 'review' && s.screen.sentence.ref === `${P}/L3`);
  pr.send({ type: 'review', missed: [], replayed: false });
  assert.deepEqual(cardOf(w, 'zh:大:o1', 'listen')!.shown, far.shown);
  const today = startDay(w.s, at(3, 500));
  assert.deepEqual(today.record.usedRefs, [`${P}/L3`]);
  assert.deepEqual([today.record.extra, today.record.started, today.course], [{ secs: 5, screens: 1 }, true, 'zh-TW.dialogue'], '연습이 만든 기록을 이어받음');
  assert.equal(today.screens.length, 0, '小의 문장은 L3뿐이라 다음 날로');
  assert.deepEqual(startDay(w.s, at(4)).screens.map((x) => x.sentence.ref), [`${P}/L3`]);
});

test('5.16 연습은 한 번에 10화면, 하루 시간과 복습 상한 밖이며 더 하면 다음 10화면', () => {
  const packs = synthPacks(3);
  const w = world(packs);
  const seen = new Set<string>();
  for (let i = 0; i < 6; i++) runDay(w, i, beginner(seen));
  const pre = practicePreview(w.s, w.log, {}, at(5, 9000));
  assert.deepEqual([pre.items, pre.screens, pre.blocked], [54, 10, null]);
  const before = structuredClone(w.s.days.find((r) => r.day === 5)!);
  const pr = practise(w, 5);
  pr.run();
  const done = pr.step;
  assert.ok(done.kind === 'done' && done.summary.canMore);
  assert.equal(pr.p.at, 10);
  assert.equal(pr.send({ type: 'review', missed: [], replayed: false }), false);
  pr.send({ type: 'more' });
  assert.equal(pr.step.kind, 'review');
  pr.send({ type: 'stop' });
  assert.equal(pr.step.kind, 'done');
  const rec = w.s.days.find((r) => r.day === 5)!;
  assert.deepEqual([rec.secs, rec.screens, rec.done], [before.secs, before.screens, true]);
  assert.equal(rec.extra!.screens, 10);
  assert.equal(new Set(pr.p.screens.map((s) => s.sentence.ref)).size, pr.p.screens.length, '한 문장은 한 번');
});

test('5.16 대상이 없으면 연습을 시작할 수 없음. 하루가 열려 있어도 시작한다(0.9.0)', () => {
  const w = met([first(ID)]);
  assert.equal(startPractice(w.s, w.log, { q: '없는 말' }, at(3)), null);
  const day = open(w, 3);
  assert.notEqual(startPractice(w.s, w.log, one, at(3, 50)), null);
  assert.equal(practicePreview(w.s, w.log, one, at(3, 50)).blocked, null);
  day.finish();
  assert.notEqual(startPractice(w.s, w.log, {}, at(3, 900)), null, '하루를 마친 후에는 가능');
});

test('연습의 사건도 지금 화면의 것이 아니면 무시하고, 저장했다 되살려도 같은 결과', () => {
  const run = (roundTrip: boolean) => {
    const w = met(fixture(P).items.slice(0, 12).map((it, i) => ({ ...first(it.id), dueDay: i % 2 ? 3 : 9, srcRef: undefined })));
    let p: PracticeState = startPractice(w.s, w.log, {}, at(3))!;
    const tap: PracticeEvent = { type: 'review', missed: [], replayed: false, at: p.seq };
    const p1 = practiceDispatch(p, tap, at(3, 5));
    assert.equal(practiceDispatch(p1, tap, at(3, 6)), p1, '두 번 온 누름');
    for (let i = 0; practiceStep(p).kind === 'review' && i < 50; i++) {
      const s = practiceStep(p);
      const e: PracticeEvent = s.kind === 'review' && s.screen.dir === 'produce' ? { type: 'produce', result: 'partly', at: p.seq } : { type: 'review', missed: i % 3 ? [] : ['zh:杯:o1', 'zh:大:o1'], replayed: i % 2 === 0, at: p.seq };
      p = practiceDispatch(p, e, at(3, 10 * (i + 1)));
      const ch = p.changes;
      save(w, ch);
      save(w, ch);
      if (roundTrip) p = JSON.parse(JSON.stringify(p));
    }
    return JSON.stringify([w.s, w.log, p]);
  };
  assert.equal(run(true), run(false));
});

test('5.16 연습 30화면을 매일 끼워 넣은 30일: 복습 시간이 상한 이내, 같은 문장 하루 2회 0건, 매일 완료', (t) => {
  for (const [name, packs] of [['내장 4편', builtin()], ['만든 40편', synthPacks(40)]] as const) {
    const w = world(packs);
    const seen = new Set<string>();
    const next = rng(11);
    let practised = 0;
    let reviewSecs = 0;
    for (let i = 0; i < 30; i++) {
      const day = 1000 + i;
      const used: string[] = [];
      // 짝수 날은 연습을 먼저, 홀수 날은 하루를 마친 후에
      const doPractice = () => {
        let p = startPractice(w.s, w.log, {}, at(day, 20_000 + (i % 2) * 9000));
        for (let n = 0; p && n < 30; n++) {
          const s = practiceStep(p);
          if (s.kind === 'done') {
            if (!s.summary.canMore) break;
            p = practiceDispatch(p, { type: 'more', at: p.seq }, at(day, 20_000));
            continue;
          }
          used.push(s.screen.sentence.ref);
          const missed = s.screen.targets.filter(() => next() < 0.15).map((x) => x.item.id);
          p = practiceDispatch(p, s.screen.dir === 'produce' ? { type: 'produce', result: missed.length ? 'missed' : 'known', at: p.seq } : { type: 'review', missed, replayed: false, at: p.seq }, at(day, 20_000));
          save(w, p.changes);
          practised++;
        }
      };
      if (i % 2 === 0) doPractice();
      const r = runDay(w, day, beginner(seen), { from: 30_000 });
      used.push(...r.refs);
      if (i % 2 === 1) doPractice();
      assert.equal(r.steps.at(-1)!.kind, 'done', `${name} ${i + 1}일째`);
      assert.equal(new Set(used).size, used.length, `${name} ${i + 1}일째: 같은 문장이 하루에 두 번`);
      assert.ok(r.reviewSecsAtLastScreenStart < r.d.cap, `${name} ${i + 1}일째: 복습 상한`);
      const rec = w.s.days.find((x) => x.day === day)!;
      assert.equal(rec.done, true);
      reviewSecs += rec.secs.review;
    }
    for (const c of w.s.cards) if (c.status === 'active') assert.ok(c.dueDay! > c.lastDay! && c.dueDay! - c.lastDay! <= 366);
    t.diagnostic(`${name}: 연습 화면 ${practised}개, 하루 평균 복습 ${(reviewSecs / 30 / 60).toFixed(1)}분, 카드 ${w.s.cards.filter((c) => c.status === 'active').length}개`);
  }
});
