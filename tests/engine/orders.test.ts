// 0.11.0 순서와 무작위: 섞어도 그날 내는 말은 같고, 씨앗이 같으면 차례가 같다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, DrillState } from '../../src/engine/index.ts';
import { answerDrill, deckStatus, drillOf, flashOf, seedOf, setDeck, setPrefs, shuffled, startDrill, startFlash, startPart, wordsOrder } from '../../src/engine/index.ts';
import { mixed, ordered } from '../../src/engine/sorts.ts';
import { paceOf, quotaOf } from '../../src/engine/decks.ts';
import { buildIndex, rankSentences } from '../../src/engine/sentences.ts';
import { startedPacks } from '../../src/engine/plan.ts';
import { at, bothWorld, save, steady } from './helpers.ts';

const DAY = 24_200;

test('씨앗으로 섞기: 같은 씨앗이면 같은 차례, 다른 씨앗이면 다른 차례, 들어 있는 것은 같다', () => {
  const list = Array.from({ length: 40 }, (_, i) => i);
  assert.deepEqual(shuffled(list, 7), shuffled(list, 7));
  assert.notDeepEqual(shuffled(list, 7), shuffled(list, 8));
  assert.notDeepEqual(shuffled(list, 7), list);
  assert.deepEqual([...shuffled(list, 7)].sort((a, b) => a - b), list);
  assert.equal(seedOf('dk:abc:en:word1'), seedOf('dk:abc:en:word1'));
  assert.notEqual(seedOf('dk:abc:en:word1'), seedOf('dk:abc:en:word2'));
});

test('섞어서: 여덟씩의 칸 안에서만 섞여 급한 것이 뒤로 밀리지 않고, 헷갈리는 짝은 붙어 나오지 않는다', () => {
  const list = Array.from({ length: 30 }, (_, i) => i);
  const never = () => false;
  const out = mixed(list, 5, never);
  for (let i = 0; i < 30; i += 8) assert.deepEqual([...out.slice(i, i + 8)].sort((a, b) => a - b), list.slice(i, i + 8), `칸 ${i}`);
  assert.notDeepEqual(out, list);
  // 짝: 2와 3, 10과 11
  const near = (a: number, b: number) => Math.min(a, b) % 8 === 2 && Math.abs(a - b) === 1;
  for (let seed = 0; seed < 60; seed++) {
    const m = mixed(list, seed, near);
    assert.ok(m.every((x, i) => i === 0 || !near(m[i - 1]!, x)), `씨앗 ${seed}: ${m}`);
    assert.deepEqual([...m].sort((a, b) => a - b), list);
  }
});

test('한 판의 차례: 급한 것부터는 그대로, 약한 것부터, 넣은 차례, 무작위는 최근에 낸 것을 뒤로, 새로 넣은 말 먼저', () => {
  const list = [1, 2, 3, 4, 5, 6, 7, 8];
  const o = { weak: (x: number) => (x % 4 === 0 ? 1 : 0), added: (x: number) => -x, recent: (x: number) => x <= 2 };
  assert.deepEqual([ordered(list, 'urgent', 1, o), ordered(list, 'weak', 1, o), ordered(list, 'added', 1, o)], [list, [4, 8, 1, 2, 3, 5, 6, 7], [8, 7, 6, 5, 4, 3, 2, 1]]);
  const r = ordered(list, 'random', 3, o);
  assert.deepEqual([[...r.slice(6)].sort(), [...r].sort(), r.join() !== list.join()], [[1, 2], list, true]);
  assert.deepEqual(ordered(list, 'urgent', 1, { ...o, first: (x) => x > 6 }), [7, 8, 1, 2, 3, 4, 5, 6]);
});

test('복습: 섞어도 그날 내는 말은 급한 것부터와 같고, 닫았다 다시 열어도 차례가 같다. 다른 날은 다른 차례다', () => {
  const keys = (w: ReturnType<typeof bothWorld>, day = DAY) => startPart(w.s, null, 'review', at(day))!.screens.map((sc) => sc.targets.join('+'));
  const [urgent, mix, again] = [keys(steady(bothWorld(DAY))), keys(bothWorld(DAY)), keys(bothWorld(DAY))];
  const targets = (list: string[]) => list.flatMap((x) => x.split('+')).sort();
  assert.deepEqual([targets(mix), mix, mix.join() !== urgent.join()], [targets(urgent), again, true]);
  assert.ok(urgent.length > 12, `${urgent.length}`);
});

test('문장: 무작위는 바로 전의 문장을 빼고 고르고 그날과 그 카드가 같으면 같은 문장이다. 처음 두 번과 몰랐음 뒤는 처음 문장 그대로다', () => {
  const w = bothWorld(DAY);
  const index = buildIndex(w.s.packs, w.s.variants, startedPacks(w.s), w.s.flags, w.s.items);
  const many = w.s.cards.find((k) => (index.byItem[k.itemId]?.length ?? 0) >= 2 && k.status === 'active')!;
  assert.ok(many, '문장이 둘 이상인 카드');
  const refs = index.byItem[many.itemId]!.map((x) => x.ref);
  const card: Card = { ...many, reps: 3, lastGrade: 3, lastRef: refs[0]!, srcRef: refs[0]! };
  const pick = (seed: number) => rankSentences(card, index, seed)[0]!.ref;
  assert.deepEqual([pick(1) !== refs[0], pick(1), rankSentences(card, index, 1).at(-1)!.ref], [true, pick(1), refs[0]]);
  assert.equal(rankSentences({ ...card, reps: 1 }, index, 1)[0]!.ref, refs[0]);
  assert.equal(rankSentences({ ...card, lastGrade: 1 }, index, 1)[0]!.ref, refs[0]);
});

test('플래시카드: 무작위가 기본이고 급한 것부터를 고를 수 있다. 방향을 섞으면 장마다 방향이 적힌다. 새 단어의 차례는 덱의 순서가 기본이다', () => {
  const w = bothWorld(DAY);
  const ids = (ms: number) => startFlash(w.s, w.log, { lang: 'en' }, { size: 30, dir: 'toKo' }, [], { ms, tz: 540 })!.flash.map((x) => x.itemId);
  const c = at(DAY, 1);
  const met = new Set(w.s.items.filter((it) => it.lang === 'en').map((it) => it.id));
  assert.deepEqual([ids(c.ms), ids(c.ms).join() !== ids(c.ms + 5000).join(), ids(c.ms).every((id) => met.has(id)), new Set(ids(c.ms)).size], [ids(c.ms), true, true, 30]);
  const p = startFlash(w.s, w.log, { lang: 'en' }, { size: 30, dir: 'mixed' }, [], c)!;
  const sides = p.flash.map((x) => x.dir);
  assert.ok(sides.filter((d) => d === 'fromKo').length === Math.floor(sides.length / 2) && sides.every((d) => d !== undefined) && p.dir === 'toKo', sides.join());
  save(w, setPrefs(w.s, { order: { practice: 'urgent' } }, c));
  const first = flashOf(startFlash(w.s, w.log, { lang: 'en' }, { size: 30, dir: 'toKo' }, [], c)!)!;
  assert.ok(w.s.cards.some((k) => k.itemId === first.itemId && k.status === 'active' && k.dueDay! <= DAY), '급한 것부터면 기한인 단어가 첫 장');
  const deck = w.s.decks![0]!;
  assert.deepEqual(wordsOrder(deck, w.s.settings), { sort: deck.sort ?? ['file'] });
  save(w, setPrefs(w.s, { order: { words: 'random' } }, c));
  assert.deepEqual(wordsOrder(deck, w.s.settings), { sort: ['random'], seed: seedOf(deck.id) });
  assert.deepEqual(wordsOrder({ ...deck, picked: ['a', 'b'], seed: 3 }, w.s.settings), { sort: deck.sort ?? ['file'], picked: ['a', 'b'], seed: 3 });
  save(w, setPrefs(w.s, { order: { words: 'newest' } }, c));
  assert.deepEqual(wordsOrder(deck, w.s.settings).sort[0], 'newest');
});

test('채점하는 연습도 순서의 설정을 따른다: 무작위는 지난 판에 틀린 것, 안 물은 것, 오래된 것의 차례는 지키되 그 안에서 씨앗으로 고르고 판을 섞는다. 같은 때면 같은 판이다', () => {
  const ids = (p: DrillState | null) => p!.drills.map((d) => d.itemId);
  const steadyAll = ids(startDrill(steady(bothWorld(DAY)).s, [], { lang: 'zh-TW' }, 'tone', at(DAY, 1), { size: 30 }));
  assert.ok(steadyAll.length >= 20, `성조 문제 ${steadyAll.length}개`);
  const w = bothWorld(DAY);
  const start = (secs: number, log = w.log) => startDrill(w.s, log.filter((e) => e.day === DAY), { lang: 'zh-TW' }, 'tone', at(DAY, secs))!;
  let p = start(1);
  const first = ids(p);
  assert.deepEqual([first, first.join() !== steadyAll.slice(0, 10).join(), new Set(first).size], [ids(start(1)), true, 10]);
  // 첫 문제만 틀리고 판을 마친다
  const missed = first[0]!;
  for (let t = 5; drillOf(p); t += 3) {
    const d = drillOf(p)!;
    assert.ok(d.kind === 'tone');
    p = answerDrill(p, { kind: 'tone', tones: d.itemId === missed ? d.tones.map((x) => (x % 4) + 1) : d.tones }, at(DAY, t));
    save(w, p.changes);
  }
  const second = ids(start(100));
  assert.ok(second.includes(missed), '지난 판에 틀린 것은 다시 나온다');
  assert.ok(second.filter((id) => id !== missed).every((id) => !first.includes(id)), '나머지는 아직 묻지 않은 것에서');
  assert.deepEqual(second, ids(start(100)));
  // 급한 것부터를 고르면 전과 같은 차례다
  save(w, setPrefs(w.s, { order: { practice: 'urgent' } }, at(DAY, 200)));
  assert.deepEqual(ids(startDrill(w.s, [], { lang: 'zh-TW' }, 'tone', at(DAY, 201), { size: 30 })), steadyAll);
});

test('하루 새 카드는 설정의 수다: 덱의 하루 몫도 그 수까지 가고, 덱 하나만 켜져 있고 과정이 꺼져 있고 목표일이 없으면 그 수를 따른다. 목표일을 정했으면 목표일의 셈이 먼저다', () => {
  const base = { waiting: 0, unseen: 1000, rate: 1, today: DAY, reviewSecs: 840 };
  assert.deepEqual([quotaOf(base), quotaOf({ ...base, max: 40 }), quotaOf({ ...base, max: 40, follow: true }), quotaOf({ ...base, max: 8, follow: true }), quotaOf({ ...base, max: 8 })], [12, 12, 40, 8, 8]);
  assert.deepEqual([quotaOf({ ...base, max: 40, follow: true, targetDay: DAY + 100 }), quotaOf({ ...base, max: 40, targetDay: DAY + 10 }), quotaOf({ ...base, targetDay: DAY + 10 })], [10, 40, 20]);
  assert.deepEqual([paceOf([], 'dk', DAY, 7000), paceOf([], 'dk', DAY, 7000, 40), paceOf([], 'dk', DAY, 7000, 8)], [20, 40, 8]);
  // 덱 둘이 켜진 세계: 덱의 몫은 시간으로 어림한다. 하나만 켜면 설정의 수를 따른다
  const w = bothWorld(DAY);
  const [en, zh] = w.s.decks!;
  const m = { ids: [], keys: [], noExample: 0 };
  save(w, setPrefs(w.s, { newPerDay: 40 }, at(DAY)));
  const two = deckStatus(w.s, en!, m, at(DAY)).quota;
  save(w, setDeck(w.s, zh!.id, { on: false }, at(DAY)));
  const withText = deckStatus(w.s, en!, m, at(DAY)).quota;
  w.s.settings = { ...w.s.settings, courses: [] };
  w.s.counts = { [en!.id]: { total: 500, unseen: 400 } };
  const one = deckStatus(w.s, en!, { ...m, ids: Array.from({ length: 400 }, (_, i) => `en:new${i}:uw1`), keys: Array.from({ length: 400 }, (_, i) => `new${i}`) }, at(DAY)).quota;
  assert.deepEqual([two <= 20, withText <= 20, one], [true, true, 40]);
  const d = startPart(w.s, null, `words:en`, at(DAY))!;
  assert.equal(d.check?.quota, 40);
  save(w, setPrefs(w.s, { newPerDay: 7 }, at(DAY)));
  assert.equal(startPart(w.s, null, 'review', at(DAY))!.record.newCards <= 7, true);
});
