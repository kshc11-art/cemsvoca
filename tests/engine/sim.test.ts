import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pack } from '../../src/engine/index.ts';
import { builtin, cardOf, rng, runDay, world, type Learner } from './helpers.ts';
import { synthPacks } from './synth.ts';

const START = 20_000;
const DAYS = 30;

/** 5.14의 가정: 새 낱말은 모두 뜻을 열어 봄, 첫 복습 성공 60%, 이후 90%, 질문 정답 65%, 새 상황 성공 50% */
function learner(seed: number, seen: Set<string>): Learner {
  const next = rng(seed);
  const jitter = () => 0.8 + next() * 0.6;
  return (step, d) => {
    switch (step.kind) {
      case 'review': {
        const fresh = step.screen.targets.filter((t) => t.card.status === 'candidate').length;
        if (step.screen.dir === 'produce') {
          const r = next();
          const result = r < (fresh ? 0.4 : 0.1) ? 'missed' : r < 0.55 ? 'partly' : r < 0.6 ? 'other' : 'known';
          return { e: { type: 'produce', result }, secs: (fresh ? 36 : 18) * jitter() };
        }
        const missed = step.screen.targets.filter((t) => next() < (t.card.status === 'candidate' ? 0.4 : 0.1)).map((t) => t.item.id);
        return { e: { type: 'review', missed, replayed: next() < 0.1 }, secs: (8 + 3 * step.screen.targets.length + 3 * fresh) * jitter() };
      }
      case 'listen': return { e: { type: 'next' }, secs: step.pack.lines.length * (step.again ? 5 : 6) + 10 };
      case 'questions': return { e: { type: 'answers', picked: step.pack.questions!.map((q) => (next() < 0.65 ? q.answer : (q.answer + 1) % 3)) }, secs: 25 };
      case 'lines': {
        const lookups = step.pack.lines[step.line]!.spans
          .filter((sp) => d.items[sp.item]?.kind === 'word' && !seen.has(sp.item))
          .map((sp) => ({ itemId: sp.item, pos: sp.r[0]![0] }));
        for (const l of lookups) seen.add(l.itemId);
        return { e: { type: 'next' }, secs: 14 + 4 * lookups.length, lookups };
      }
      case 'shadow': return { e: { type: 'next' }, secs: step.line === 'all' ? step.pack.lines.length * 10 : 16 };
      case 'role': return { e: { type: 'role', ok: next() < 0.75 }, secs: 12 };
      case 'tryout': {
        const r = next();
        return { e: { type: 'tryout', result: r < 0.35 ? 'ok' : r < 0.5 ? 'other' : 'stuck' }, secs: 30 };
      }
      default: return { e: { type: 'next' }, secs: 5 };
    }
  };
}

type Row = { review: number; text: number; tryout: number; total: number; longest: number; packs: number; cards: number; maxCand: number; expired: number; holds: number; lastPackDay: number };

function simulate(packs: Pack[], seed: number, minutes: 10 | 20 | 30 = 20): Row {
  const w = world(packs, minutes);
  const seen = new Set<string>();
  const play = learner(seed, seen);
  const row: Row = { review: 0, text: 0, tryout: 0, total: 0, longest: 0, packs: 0, cards: 0, maxCand: 0, expired: 0, holds: 0, lastPackDay: 0 };
  for (let i = 0; i < DAYS; i++) {
    const day = START + i;
    const r = runDay(w, day, play, { roundTrip: i % 3 === 0 });
    const last = r.steps.at(-1)!;
    assert.equal(last.kind, 'done', `${i + 1}일째: 완료에 도달`);
    assert.equal(new Set(r.refs).size, r.refs.length, `${i + 1}일째: 같은 문장이 하루에 두 번`);
    assert.ok(r.reviewSecsAtLastScreenStart < r.d.cap, `${i + 1}일째: 복습 상한을 한 화면보다 더 넘김`);
    assert.ok(r.d.record.newCards <= 20, `${i + 1}일째: 새 카드 ${r.d.record.newCards}개`);
    for (const s of r.steps) {
      if (s.kind !== 'review') continue;
      assert.ok(s.screen.targets.length >= 1 && s.screen.targets.length <= 6);
      for (const t of s.screen.targets) {
        const c = cardOf(w, t.item.id, s.screen.dir)!;
        // 확인일로 나온 카드를 같은 날 새 상황에서 써 보여 간격이 는 것은 화면의 예고와 다를 수 있다
        const byTryout = w.log.some((e) => e.day === day && e.itemId === t.item.id && e.dir === s.screen.dir && e.src === 'tryout');
        if (c.lastDay === day && c.status === 'active' && !byTryout) assert.ok([t.ifKnown, t.ifPartly, t.ifMissed].includes(c.dueDay!), '화면의 다음 기한 가운데 하나');
      }
    }
    const rec = w.s.days.find((x) => x.day === day)!;
    assert.equal(rec.done, true);
    const sum = rec.secs.review + rec.secs.text + rec.secs.tryout;
    row.review += rec.secs.review;
    row.text += rec.secs.text;
    row.tryout += rec.secs.tryout;
    row.total += sum;
    row.longest = Math.max(row.longest, sum);
    row.holds += rec.hold ? 1 : 0;
    row.expired += r.d.changes.removedCards.length;
    row.maxCand = Math.max(row.maxCand, w.s.cards.filter((c) => c.status === 'candidate').length);
    const done = w.s.progress.filter((p) => p.status === 'done').length;
    if (done > row.packs) row.lastPackDay = i + 1;
    row.packs = done;
  }
  row.cards = w.s.cards.filter((c) => c.status !== 'candidate').length;
  for (const c of w.s.cards) if (c.status === 'active') assert.ok(c.dueDay! - c.lastDay! >= 1 && c.dueDay! - c.lastDay! <= 366);
  return row;
}

const min = (secs: number) => (secs / DAYS / 60).toFixed(1);
const line = (name: string, r: Row) =>
  `${name}: 하루 평균 복습 ${min(r.review)}분 · 글·대화 ${min(r.text)}분 · 써 보기 ${min(r.tryout)}분 · 합 ${min(r.total)}분, 가장 긴 날 ${(r.longest / 60).toFixed(1)}분, ` +
  `마친 묶음 ${r.packs}편(마지막 ${r.lastPackDay}일째), 카드 ${r.cards}개, 후보 최대 ${r.maxCand}개, 삭제된 후보 ${r.expired}개, 보류일 ${r.holds}일`;

test('5.14 모의 실행: 내장 묶음 4편으로 30일(그 후 새 묶음 없음)', (t) => {
  const packs = builtin();
  for (const seed of [1, 2, 3]) {
    const r = simulate(packs, seed);
    assert.equal(r.packs, 4);
    t.diagnostic(line(`내장 4편, 난수 ${seed}`, r));
  }
});

test('5.14 모의 실행: 만든 묶음 4편과 40편으로 30일', (t) => {
  for (const [count, seed, minutes] of [[4, 1, 20], [40, 1, 20], [40, 2, 20], [40, 3, 10], [40, 4, 30]] as const) {
    const r = simulate(synthPacks(count), seed, minutes);
    assert.ok(r.longest <= minutes * 60 + 150, `가장 긴 날 ${(r.longest / 60).toFixed(1)}분`);
    if (count === 4) assert.equal(r.packs, 4);
    else assert.ok(r.packs >= 8);
    t.diagnostic(line(`만든 ${count}편, ${minutes}분, 난수 ${seed}`, r));
  }
});

test('같은 입력은 같은 결과: 두 번 돌린 30일이 같음', () => {
  assert.deepEqual(simulate(synthPacks(6), 9), simulate(synthPacks(6), 9));
});
