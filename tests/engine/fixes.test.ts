import test from 'node:test';
import assert from 'node:assert/strict';
import { ace, blankProgress, cardOf, dayRec, fixture, open, runDay, world, type Learner, type World } from './helpers.ts';
import { synthPacks } from './synth.ts';

const T = 1100;
const P = 'zh.d.orig-0001';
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
