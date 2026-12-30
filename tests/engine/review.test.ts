import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Dir, Item, Sentence } from '../../src/engine/index.ts';
import { buildReview, screenEst, type ReviewInput } from '../../src/engine/review.ts';
import { buildIndex, rankSentences, type SentenceIndex } from '../../src/engine/sentences.ts';
import { reviewQueue } from '../../src/engine/candidates.ts';
import { fixture } from './helpers.ts';
import { synthPacks } from './synth.ts';

const T = 200;
const pack = fixture('zh.d.orig-0001');
const P = pack.id;
const items = (list: Item[]): Record<string, Item> => Object.fromEntries(list.map((it) => [it.id, it]));
const index = buildIndex([pack], [], new Set([P]), []);
const lineOf = (itemId: string) => {
  const line = pack.lines.find((l) => l.spans.some((sp) => sp.item === itemId));
  return line ? `${P}/${line.id}` : undefined;
};
const due = (itemId: string, dir: Dir = 'listen', o: Partial<Card> = {}): Card => ({
  itemId, dir, status: 'active', evidenceAt: [T - 10], srcRef: lineOf(itemId), s: 3, d: 5, dueDay: T, lastDay: T - 3, reps: 1, lapses: 0, shown: {}, ...o,
});
const cand = (itemId: string, dir: Dir = 'listen', o: Partial<Card> = {}): Card => ({
  itemId, dir, status: 'candidate', priority: 3, evidenceAt: [T - 1], srcRef: lineOf(itemId), reps: 0, lapses: 0, shown: {}, ...o,
});
const build = (cards: Card[], o: Partial<ReviewInput> = {}) =>
  buildReview({ cards, items: items(pack.items), index, today: T, cap: 10_000, scale: 1, newLeft: 20, idPrefix: 'r', ...o });
const refs = (screens: { sentence: Sentence }[]) => screens.map((s) => s.sentence.ref.replace(`${P}/`, ''));

test('5.4 한 문장은 방향과 관계없이 하루에 한 번, 같은 줄의 대상은 한 화면에', () => {
  const screens = build(pack.items.map((it) => cand(it.id)));
  assert.equal(new Set(refs(screens)).size, screens.length);
  assert.deepEqual(refs(screens).sort(), ['L1', 'L2', 'L3', 'L4', 'L5']);
  const all = screens.flatMap((s) => s.targets);
  assert.equal(new Set(all).size, all.length, '한 카드는 한 화면에만');
});

test('5.4 한 화면의 판정 대상은 최대 6개', () => {
  const many: Item[] = Array.from({ length: 9 }, (_, i) => ({ id: `w${i}`, kind: 'word', lemma: `w${i}`, ko: '뜻', rev: 1 }));
  const one: Sentence = { ref: 'p/L1', lang: 'en', text: 'x', ko: '뜻', variant: false, spans: many.map((it, i) => ({ item: it.id, r: [[i, i + 1]] })) };
  const idx: SentenceIndex = { byRef: { 'p/L1': one }, byItem: Object.fromEntries(many.map((it) => [it.id, [one]])), colloc: {} };
  const screens = buildReview({ cards: many.map((it) => due(it.id, 'listen', { srcRef: 'p/L1' })), items: items(many), index: idx, today: T, cap: 10_000, scale: 1, newLeft: 20, idPrefix: 'r' });
  assert.equal(screens.length, 1);
  assert.equal(screens[0]!.targets.length, 6);
});

test('5.4 대상 목록: 예정 카드는 기억 확률이 낮은 순, 이어서 후보', () => {
  const q = reviewQueue(
    [cand('zh:喝:o1'), due('zh:大:o1', 'listen', { s: 30 }), due('zh:小:o1', 'listen', { s: 2 }), due('zh:錢:o1', 'listen', { dueDay: T + 1 })],
    items(pack.items), T,
  );
  assert.deepEqual(q.map((c) => c.itemId), ['zh:小:o1', 'zh:大:o1', 'zh:喝:o1']);
});

test('5.9 후보의 순서: 우선순위, 문형·표현이 낱말보다 먼저, 오래된 후보 먼저', () => {
  const q = reviewQueue(
    [
      cand('zh:喝:o1', 'listen', { evidenceAt: [T - 2] }), cand('zh:大:o1', 'listen', { evidenceAt: [T - 5] }),
      cand('zh:謝謝:o1'), cand('zh:小:o1', 'listen', { priority: 2 }), cand('zh:多少錢:o1', 'produce', { priority: 1 }),
    ],
    items(pack.items), T,
  );
  assert.deepEqual(q.map((c) => c.itemId), ['zh:多少錢:o1', 'zh:小:o1', 'zh:謝謝:o1', 'zh:大:o1', 'zh:喝:o1']);
});

test('5.9 후보는 다음 학습일부터 대상 목록에 들어감', () => {
  assert.equal(build([cand('zh:喝:o1', 'listen', { evidenceAt: [T] })]).length, 0);
  assert.equal(build([cand('zh:喝:o1', 'listen', { evidenceAt: [T - 1] })]).length, 1);
});

test('5.1 새 카드는 하루 20개까지', () => {
  const packs = synthPacks(2);
  const all = [...packs[0]!.items, ...packs[1]!.items];
  const idx = buildIndex(packs, [], new Set(packs.map((p) => p.id)), []);
  const cards = all.map((it) => cand(it.id, 'listen', { srcRef: undefined }));
  const fresh = (newLeft: number) => buildReview({ cards, items: items(all), index: idx, today: T, cap: 10_000, scale: 1, newLeft, idPrefix: 'r' }).flatMap((s) => s.targets).length;
  assert.ok(cards.length > 30);
  assert.equal(fresh(20), 20);
  assert.equal(fresh(3), 3);
  assert.equal(fresh(0), 0);
});

test('5.4 상한: 예상 시간의 합이 C 이하이고, 예정 카드만으로 채우면 새 카드가 없음', () => {
  const dues = ['zh:喝:o1', 'zh:一:o1', 'zh:小:o1', 'zh:錢:o1'].map((id) => due(id));
  const cards = [...dues, cand('zh:塊:o1')];
  const screens = build(cards, { cap: 44 });
  assert.equal(screens.reduce((n, s) => n + s.est, 0), 44);
  assert.equal(screens.length, 4);
  assert.ok(screens.every((s) => !s.targets.some((k) => k.startsWith('zh:塊'))));
  assert.equal(build(cards, { cap: 44, scale: 2 }).length, 2, '실제가 예상의 두 배면 절반만');
});

test('5.1 화면 예상 시간: 알아보기 8초 + 대상 3초(새 카드 6초), 꺼내 쓰기 18초(새 카드 36초)', () => {
  assert.equal(screenEst('listen', [due('a'), due('b'), cand('c')]), 8 + 3 + 3 + 6);
  assert.equal(screenEst('produce', [due('a', 'produce')]), 18);
  assert.equal(screenEst('produce', [cand('a', 'produce')]), 36);
});

test('5.6 1회째와 2회째는 원래 문장, 3회째부터 직전 문장을 뺀 가장 오래전 문장', () => {
  const two = buildIndex(synthPacks(2), [], new Set(synthPacks(2).map((p) => p.id)), []);
  const reused = synthPacks(2)![1]!.items.at(-1)!.id;
  const all = two.byItem[reused]!.map((s) => s.ref);
  assert.equal(all.length, 3, '원래 줄, 다음 묶음의 줄, 교체 문장');
  const origin: string = all.find((r) => r.includes('synth-0001/'))!;
  const later: string = all.find((r) => r.includes('synth-0002/'))!;
  const variant: string = all.find((r) => r.startsWith('v:'))!;
  const c = (o: Partial<Card>) => rankSentences(due(reused, 'listen', { srcRef: origin, ...o }), two).map((s) => s.ref);
  assert.equal(c({ reps: 0 })[0], origin);
  assert.equal(c({ reps: 1, lastRef: origin })[0], origin);
  assert.deepEqual(c({ reps: 2, lastRef: origin, shown: { [origin]: { day: 5, n: 2 } } }), [variant, later, origin], '한 번도 내지 않은 문장은 ID 순서');
  assert.equal(c({ reps: 3, lastRef: variant, shown: { [origin]: { day: 5, n: 2 }, [variant]: { day: 9, n: 1 } } })[0], later);
  assert.equal(c({ reps: 4, lastRef: later, shown: { [origin]: { day: 5, n: 2 }, [variant]: { day: 9, n: 1 }, [later]: { day: 20, n: 1 } } })[0], origin, '가장 오래전에 낸 문장');
});

test("5.6 '몰랐음' 직후의 다음 복습은 원래 문장으로 돌아감", () => {
  const c = due('zh:喝:o1', 'listen', { reps: 5, lastGrade: 1, lastRef: lineOf('zh:喝:o1'), shown: { [lineOf('zh:喝:o1')!]: { day: T - 1, n: 3 } } });
  assert.equal(rankSentences(c, index)![0]!.ref, `${P}/L1`);
  assert.equal(rankSentences({ ...c, lastGrade: 3 }, index)![0]!.ref, 'v:zh:喝:o1:01');
});

test('5.6 문장이 하나뿐이면 있는 문장을 반복하고, 신고된 문장은 제외', () => {
  const lone = due('zh:六十:o1', 'listen', { reps: 4, lastRef: `${P}/L5` });
  assert.deepEqual(rankSentences(lone, index).map((s) => s.ref), [`${P}/L5`]);
  const flagged = buildIndex([pack], [], new Set([P]), [{ sentenceRef: `${P}/L5`, at: 0, kind: 'odd', resolved: false }]);
  assert.deepEqual(rankSentences(lone, flagged), []);
  assert.equal(buildReview({ cards: [lone], items: items(pack.items), index: flagged, today: T, cap: 999, scale: 1, newLeft: 20, idPrefix: 'r' }).length, 0, '쓸 문장이 없으면 다음 날로');
});

test('5.6 시작하지 않은 묶음의 줄은 문장 후보가 아님', () => {
  const packs = synthPacks(2);
  const idx = buildIndex(packs, [], new Set([packs[0]!.id]), []);
  assert.ok(Object.keys(idx.byRef).every((r) => !r.startsWith(`${packs[1]!.id}/`)));
});

test('5.4 그 문장이 오늘 이미 나왔으면 다음 순위 문장, 없으면 다음 날', () => {
  const a = due('zh:喝:o1', 'listen', { s: 1 });
  const b = due('zh:什麼:o1', 'listen', { s: 2 });
  const first = build([a]);
  assert.deepEqual(refs(first), ['L1']);
  // 喝의 화면에 什麼도 함께 실린다. 따로 떼어 놓으려면 방향이 달라야 한다
  assert.deepEqual(build([a, b]).map((s) => s.targets.length), [2]);
  const produce = due('zh:請問:o1', 'produce', { s: 5 });
  const withProduce = build([a, produce]);
  assert.deepEqual(refs(withProduce), ['L1'], '꺼내 쓰기의 문장 L1이 이미 나와 다음 날로');
  const alt = build([due('zh:喝:o1', 'listen', { s: 9 }), due('zh:請問:o1', 'produce', { s: 1 })]);
  assert.deepEqual(alt.map((s) => `${s.dir} ${s.sentence.ref.replace(`${P}/`, '')}`).sort(), ['listen v:zh:喝:o1:01', 'produce L1'], '원래 문장이 나왔으면 교체 문장');
});

test('5.4 꺼내 쓰기는 화면 하나에 항목 하나이고 상황 문구는 그 항목의 것', () => {
  const screens = build([due('zh:你好:o1', 'produce'), due('zh:請問:o1', 'produce', { s: 9 })]);
  assert.equal(screens.length, 1, '같은 줄의 두 표현은 하루에 하나만');
  assert.deepEqual(screens[0]!.targets, ['zh:你好:o1|produce']);
  assert.equal(screens[0]!.cue, '가게에 들어온 손님에게 인사하세요.');
});

test('5.4 같은 항목의 알아듣기 카드가 같은 날 대상이면 꺼내 쓰기는 다음 날', () => {
  const screens = build([due('zh:多少錢:o1', 'produce', { s: 1 }), due('zh:多少錢:o1', 'listen', { s: 9 })]);
  assert.deepEqual(screens.map((s) => s.dir), ['listen']);
  const candFirst = build([cand('zh:多少錢:o1', 'produce', { priority: 1 }), cand('zh:多少錢:o1', 'listen')]);
  assert.deepEqual(candFirst.map((s) => s.dir), ['produce'], '둘 다 후보면 먼저 온 쪽만');
});

test('5.4 꺼내 쓰기가 더 오래 밀렸으면 그날은 꺼내 쓰기를 내고 알아듣기를 넘김(날마다 틀리는 알아듣기에 밀려 굶지 않게)', () => {
  const screens = build([due('zh:多少錢:o1', 'produce', { dueDay: T - 2 }), due('zh:多少錢:o1', 'listen', { s: 0.5, dueDay: T }), due('zh:錢:o1', 'listen', { s: 0.4 })]);
  assert.deepEqual(screens.map((s) => [s.dir, s.targets]), [['produce', ['zh:多少錢:o1|produce']]], '錢의 문장 L4는 꺼내 쓰기가 썼고, 多少錢 듣기는 함께 실리지 않음');
  const next = build([due('zh:多少錢:o1', 'produce', { dueDay: T + 5 }), due('zh:多少錢:o1', 'listen', { dueDay: T - 1 })]);
  assert.deepEqual(next.map((s) => s.dir), ['listen']);
});

test('5.4 방향이 섞이도록 순서를 정함', () => {
  const packs = synthPacks(1);
  const idx = buildIndex(packs, [], new Set([packs[0]!.id]), []);
  const its = packs[0]!.items;
  const cards = [...its.filter((it) => it.kind === 'word').map((it) => due(it.id, 'listen', { srcRef: undefined })), ...its.filter((it) => it.kind === 'expr').map((it) => due(it.id, 'produce', { srcRef: undefined, s: 99 }))];
  const dirs = buildReview({ cards, items: items(its), index: idx, today: T, cap: 10_000, scale: 1, newLeft: 20, idPrefix: 'r' }).map((s) => s.dir);
  assert.equal(dirs.filter((d) => d === 'produce').length, 2);
  assert.notEqual(dirs.at(-1), 'produce');
  assert.ok(dirs.indexOf('produce') > 0 && dirs.lastIndexOf('produce') - dirs.indexOf('produce') > 1);
});

test('복습 화면 구성은 주어진 카드 목록으로도 만들 수 있음(고른 목록 연습)', () => {
  const notDue = [due('zh:錢:o1', 'listen', { dueDay: T + 30 }), due('zh:喝:o1', 'listen', { dueDay: T + 9 })];
  assert.equal(build(notDue).length, 0);
  assert.deepEqual(refs(build(notDue, { queue: notDue })), ['L4', 'L1']);
});

test('같은 입력은 같은 화면', () => {
  const cards = pack.items.map((it, i) => (i % 2 ? cand(it.id) : due(it.id, 'listen', { s: 1 + i })));
  assert.deepEqual(build(cards), build([...cards].reverse()));
});

test('5.1 기한이 된 카드만으로 복습 시간이 차는 날에는 새 카드를 싣지 않는다(같은 문장에 얹는 것도). 다 들어가는 날에는 얹는다', () => {
  const words = pack.items.filter((it) => it.kind === 'word' && !it.name);
  const lineItems = (l: (typeof pack.lines)[number]) => [...new Set(l.spans.map((sp) => sp.item))].filter((id) => words.some((w) => w.id === id));
  // 줄마다 첫 단어는 기한, 둘째 단어는 후보
  const dueCards = pack.lines.flatMap((l) => lineItems(l).slice(0, 1)).filter((id, i, all) => all.indexOf(id) === i).map((id, i) => due(id, 'listen', { s: 1 + i }));
  const taken = new Set(dueCards.map((c) => c.itemId));
  const cands = pack.lines.flatMap((l) => lineItems(l).slice(1, 2)).filter((id, i, all) => all.indexOf(id) === i && !taken.has(id)).map((id) => cand(id));
  assert.ok(dueCards.length >= 4 && cands.length >= 2);
  const fresh = (screens: { targets: string[] }[]) => screens.flatMap((s) => s.targets).filter((k) => cands.some((c) => `${c.itemId}|listen` === k)).length;
  const roomy = build([...dueCards, ...cands]);
  assert.ok(fresh(roomy) > 0, '시간이 남으면 같은 문장의 후보를 얹는다');
  const tight = build([...dueCards, ...cands], { cap: 25 });
  assert.ok(tight.length < dueCards.length, '기한인 카드가 다 들어가지 못한다');
  assert.equal(fresh(tight), 0);
});
