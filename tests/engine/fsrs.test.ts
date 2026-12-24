import test from 'node:test';
import assert from 'node:assert/strict';
import { fsrs, generatorParameters, createEmptyCard, type Card as FCard, type Grade as FGrade } from 'ts-fsrs';
import { grade, dueAfter, retrievability, nextMemory, nextDay } from '../../src/engine/memory.ts';
import { W } from '../../src/engine/constants.ts';
import { noon } from '../../src/engine/day.ts';
import type { Card, Grade } from '../../src/engine/types.ts';
import { rng } from './helpers.ts';

const blank = (): Card => ({ itemId: 'x', dir: 'listen', status: 'candidate', evidenceAt: [0], reps: 0, lapses: 0, shown: {} });
const direct = fsrs(generatorParameters({ w: W, request_retention: 0.9, maximum_interval: 365, enable_fuzz: false, enable_short_term: false }));

test('8장 매개변수: FSRS-6 기본 가중치 21개', () => {
  assert.equal(W.length, 21);
  assert.deepEqual(W.slice(0, 4), [0.212, 1.2931, 2.3065, 8.2956]);
  assert.equal(W[20], 0.1542);
});

test('8장 첫 복습: 몰랐음·겨우·알았음은 1·2·3일 후, 안정도 0.212·1.2931·2.3065', () => {
  const want: [Grade, number, number][] = [[1, 0.212, 1], [2, 1.2931, 2], [3, 2.3065, 3]];
  for (const [g, s, days] of want) {
    const r = grade(blank(), g, 100);
    assert.equal(r.changed, true);
    assert.equal(r.card.status, 'active');
    assert.equal(r.card.s, s);
    assert.equal(r.card.dueDay, 100 + days);
    assert.equal(r.card.lastDay, 100);
    assert.equal(r.card.reps, 1);
  }
});

test("8장 '알았음' 연속: 3, 14, 57, 196일 후, 그다음은 상한 365일", () => {
  let card = blank();
  let day = 100;
  const got: number[] = [];
  for (let i = 0; i < 6; i++) {
    card = grade(card, 3, day).card;
    got.push(card.dueDay! - day);
    day = card.dueDay!;
  }
  assert.deepEqual(got.slice(0, 4), [3, 14, 57, 196]);
  for (const n of got.slice(4)) assert.ok(Math.abs(n - 365) <= 1, `상한 365일(허용 차 1일): ${n}`);
});

test('8장 ts-fsrs와 같은 값: 만든 이력 300개', () => {
  const next = rng(20261224);
  let steps = 0;
  for (let h = 0; h < 300; h++) {
    let mine = blank();
    let theirs: FCard = createEmptyCard(noon(50));
    let day = 50 + Math.floor(next() * 5);
    const len = 2 + Math.floor(next() * 10);
    for (let i = 0; i < len; i++) {
      const g = (next() < 0.25 ? 1 : next() < 0.3 ? 2 : 3) as Grade;
      const out = direct.next(theirs, noon(day), g as unknown as FGrade);
      const r = grade(mine, g, day);
      assert.equal(r.card.s, out.card.stability, `안정도 이력 ${h} ${i}회째`);
      assert.equal(r.card.d, out.card.difficulty, `난이도 이력 ${h} ${i}회째`);
      // '몰랐음'은 5.4에 따라 다음 날, 나머지는 라이브러리의 간격
      if (g === 1) assert.equal(r.card.dueDay, day + 1);
      else assert.equal(r.card.dueDay, day + out.card.scheduled_days);
      assert.ok(out.card.scheduled_days >= 1 && out.card.scheduled_days <= 366);
      mine = r.card;
      theirs = out.card;
      // 예정보다 이르거나 늦은 복습을 섞는다(같은 날은 제외)
      const drift = next() < 0.3 ? Math.floor(next() * 20) : next() < 0.2 ? -Math.floor(next() * 3) : 0;
      day = Math.max(day + 1, mine.dueDay! + drift);
      steps++;
    }
  }
  assert.ok(steps > 1500);
});

test('8장 기억 확률: 라이브러리의 값과 같고 안정도만큼 지나면 90%', () => {
  const card = grade(blank(), 3, 10).card;
  const lib = direct.retrievability(
    { ...createEmptyCard(noon(10)), stability: card.s!, difficulty: card.d!, state: 2, last_review: noon(10) },
    noon(13),
  );
  assert.ok(Math.abs(retrievability(card, 13) - lib) < 1e-6);
  assert.ok(Math.abs(retrievability({ s: 20, lastDay: 0 }, 20) - 0.9) < 1e-9);
  assert.equal(retrievability(blank(), 5), 0);
});

test('8장 같은 학습일: 두 번째 판정은 상태 불변, 몰랐음이면 예정일은 두고 확인일을 다음 날로', () => {
  const first = grade(blank(), 3, 100);
  const again = grade(first.card, 3, 100);
  assert.equal(again.changed, false);
  assert.deepEqual(again.card, first.card);
  const miss = grade(first.card, 1, 100);
  assert.equal(miss.changed, false);
  assert.equal(miss.card.s, first.card.s);
  assert.equal(miss.card.d, first.card.d);
  assert.equal(miss.card.reps, 1);
  assert.deepEqual([miss.card.dueDay, miss.card.checkDay, nextDay(miss.card)], [103, 101, 101]);
});

test('8장 학습일 번호가 거꾸로 가면 같은 날로 봄', () => {
  const first = grade(blank(), 3, 100);
  const back = grade(first.card, 1, 99);
  assert.equal(back.changed, false);
  assert.equal(back.card.checkDay, 101);
  assert.equal(back.card.lastDay, 100);
});

test("8장 예정보다 이른 판정: 3일 후 예정 카드를 1일 만에 '알았음' → 안정도 7.32, 7일 후", () => {
  const first = grade(blank(), 3, 100).card;
  const early = grade(first, 3, 101);
  assert.equal(early.changed, true);
  assert.equal(Math.round(early.card.s! * 100) / 100, 7.32);
  assert.equal(early.card.dueDay, 108);
});

test("5.4 '몰랐음' 카드는 간격이 길었어도 다음 날 다시 나옴", () => {
  let card = blank();
  let day = 0;
  for (let i = 0; i < 4; i++) {
    card = grade(card, 3, day).card;
    day = card.dueDay!;
  }
  const lib = nextMemory(card, 1, day);
  assert.ok(lib.interval > 1, '라이브러리의 간격은 하루보다 김');
  const miss = grade(card, 1, day).card;
  assert.equal(miss.dueDay, day + 1);
  assert.equal(miss.s, lib.s);
});

test('5.15 미리 보기: dueAfter는 판정 후의 예정일과 같음', () => {
  let card = blank();
  let day = 10;
  const next = rng(7);
  for (let i = 0; i < 40; i++) {
    const g = (1 + Math.floor(next() * 3)) as Grade;
    const want = dueAfter(card, g, day);
    card = grade(card, g, day).card;
    assert.equal(nextDay(card), want);
    day = next() < 0.3 ? day : card.dueDay!;
  }
});

test('8장 방향별 상태: 판정은 넘겨받은 카드만 바꾸고 원본을 고치지 않음', () => {
  const a = blank();
  const before = JSON.stringify(a);
  grade(a, 3, 5);
  assert.equal(JSON.stringify(a), before);
});
