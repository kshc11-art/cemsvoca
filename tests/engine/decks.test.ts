import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Deck, LibEntry } from '../../src/engine/index.ts';
import { adopt, cardKey, checkOf, deckQuery, deckStatus, dispatch, homeSummary, makeDeck, nextUnseen, notebook, promote, removeDeck, setDeck, startDay, tagsOf, unflag } from '../../src/engine/index.ts';
import { expired } from '../../src/engine/candidates.ts';
import { WORDS, quotaOf } from '../../src/engine/decks.ts';
import { ace, at, beginner, builtin, cardOf, rng, runDay, save, world, type World, steady } from './helpers.ts';
import { synthPacks } from './synth.ts';

const DAY = 22_000;
const NOUNS = ['apple', 'bridge', 'cloud', 'door', 'engine', 'forest', 'garden', 'hammer', 'island', 'jacket'];

/** 지어낸 낱말 i: 글자만으로 된 이름(숫자는 뜻 번호로 읽힌다) */
const word = (i: number): string => `zib${[...i.toString(26)].map((ch) => String.fromCharCode(97 + parseInt(ch, 26))).join('')}`;
const id = (i: number): string => `en:${word(i)}:uw1`;

/** 지어낸 영어 자료실: 예문 둘 */
function entry(i: number, o: Partial<LibEntry> = {}): LibEntry {
  const lemma = word(i);
  const attrs = { cefr: i % 2 ? 'B2' : 'B1', priority: `P${(i % 3) + 1}` };
  const by: LibEntry['by'] = { cefr: i % 4 === 1 ? 'source' : 'guess', priority: 'calc' };
  const ex = [
    { text: `The ${NOUNS[i % 10]} near the ${lemma} was painted last ${i} weeks.`, ai: i % 5 === 0 },
    { text: `Nobody expected a ${lemma} to appear beside the ${NOUNS[(i + 3) % 10]} at ${i}.` },
  ];
  const e: LibEntry = { id: `en:${lemma}:uw1`, rev: 1, lang: 'en', kind: 'word', lemma, key: lemma, ko: `뜻${i}`, attrs, by, ex, tags: [], upload: 'up:en:x', n: i, ...o };
  e.tags = tagsOf(e, {}, ['sheet:word']);
  return e;
}

const lib = (n: number): LibEntry[] => Array.from({ length: n }, (_, i) => entry(i));
const members = (list: LibEntry[]) => ({ ids: list.map((e) => e.id), keys: list.map((e) => e.key), noExample: 0 });

/** 저장 층과 화면의 접착이 하는 일: 하루를 시작하기 전에 덱의 다음 낱말과 수를 싣는다 */
function feedOf(w: World, all: LibEntry[]): void {
  const deck = (w.s.decks ?? []).find((d) => d.on && d.kind === 'words');
  if (!deck) return;
  const m = members(all);
  const byId = new Map(all.map((e) => [e.id, e]));
  w.s.feed = { [deck.id]: nextUnseen(w.s, deck, m, WORDS.feed).map((id) => byId.get(id)!) };
  const st = deckStatus(w.s, deck, m, at(Math.max(DAY, ...w.s.days.map((r) => r.day))));
  w.s.counts = { [deck.id]: { total: st.total, unseen: st.unseen } };
}

function wordsWorld(all: LibEntry[], o: { packs?: boolean; targetDays?: number; minutes?: 10 | 20 | 30 } = {}): World {
  const w = world(o.packs ? builtin() : [], o.minutes ?? 20);
  if (!o.packs) w.s.settings.courses = [];
  save(w, makeDeck(w.s, { name: '시험 낱말', kind: 'words', on: true, query: { lang: 'en' }, sort: ['priority'], targetDay: o.targetDays === undefined ? undefined : DAY + o.targetDays }, at(DAY)));
  feedOf(w, all);
  return w;
}

const deckOf = (w: World): Deck => w.s.decks!.find((d) => d.kind === 'words' && d.on)!;

test('올라오기: 언어, 값마다의 출처, 예문마다 교체 문장과 그 자리, AI 예문 표시', () => {
  const e = entry(5, { check: true, read: undefined });
  const { item, variants } = promote(e, '영어 자료', DAY);
  assert.deepEqual([item.id, item.lang, item.by, item.met, item.check], [id(5), 'en', 'library', DAY, true]);
  assert.deepEqual(item.attrs, { cefr: { v: 'B2', by: 'source', src: '영어 자료' }, priority: { v: 'P3', by: 'calc', src: '영어 자료' } });
  assert.deepEqual(variants.map((v) => [v.id, v.item, v.origin]), [[`v:${id(5)}:1`, item.id, 'ai'], [`v:${id(5)}:2`, item.id, 'user']]);
  for (const v of variants) assert.equal(v.text.slice(v.r[0]![0], v.r[0]![1]), word(5));
  assert.deepEqual(promote({ ...e, ex: [{ text: '자리를 준 예문 zibf.', at: [10, 14] }, { text: '못 쓰는 예문', bad: true }] }, '').variants.map((v) => v.r), [[[10, 14]]]);
});

test('하루 몫: 남은 700개와 60일이면 12, 최대 20, 목표일이 없으면 덱의 복습 시간 ÷ 70초', () => {
  const base = { waiting: 0, rate: 1, today: DAY };
  assert.equal(quotaOf({ ...base, unseen: 700, targetDay: DAY + 60, reviewSecs: 840 }), 12);
  assert.equal(quotaOf({ ...base, unseen: 5000, targetDay: DAY + 60, reviewSecs: 840 }), 20);
  assert.equal(quotaOf({ ...base, unseen: 700, reviewSecs: 360 }), 5);
  assert.equal(quotaOf({ ...base, unseen: 700, reviewSecs: 840 }), 12);
  assert.equal(quotaOf({ ...base, unseen: 1000, rate: 0.5, waiting: 10, targetDay: DAY + 30, reviewSecs: 840 }), 17);
  assert.equal(quotaOf({ ...base, unseen: 0, reviewSecs: 840 }), 0);
});

test('낱말 덱만 켠 날: 복습 70%, 낱말 확인이 복습 다음에 나오고 글·대화는 없다', () => {
  const all = lib(40);
  const w = wordsWorld(all, { targetDays: 4 });
  const d = startDay(w.s, at(DAY));
  assert.equal(d.cap, 1200 * 0.7);
  assert.equal(d.phase, 'check');
  assert.deepEqual([d.check!.quota, d.check!.budget, d.record.words], [10, 360, deckOf(w).id]);
  const k = checkOf(d)!;
  assert.deepEqual([k.kind, k.entry.id, k.index, k.total, k.ifMissed, k.item.ko], ['check', id(0), 0, 40, DAY + 1, '뜻0']);
  assert.equal(k.sentence.text.slice(k.sentence.spans[0]!.r[0]![0], k.sentence.spans[0]!.r[0]![1]), word(0));
});

test('낱말 확인: 알았음은 항목만, 몰랐음은 후보가 되어 다음 학습일에 첫 예문으로, 3회째에 둘째 예문', () => {
  const all = lib(6);
  const w = wordsWorld(all, { targetDays: 1 });
  const unknown = new Set([id(1), id(4)]);
  const r = runDay(w, DAY, ace, { check: (k) => !unknown.has(k.entry.id) });
  assert.equal(r.d.phase, 'done');
  assert.equal(w.s.items.filter((it) => it.by === 'library').length, 6, '확인한 낱말은 모두 항목이 된다');
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.dir, c.status, c.priority, c.srcRef]), [
    [id(1), 'read', 'candidate', 2, `v:${id(1)}:1`], [id(4), 'read', 'candidate', 2, `v:${id(4)}:1`],
  ]);
  assert.equal(w.log.length, 0, '확인은 기억 상태의 판정이 아니다');
  assert.deepEqual([r.d.record.checked, r.d.record.done, r.d.tally.added], [6, true, 2]);

  feedOf(w, all);
  const d1 = runDay(w, DAY + 1, ace);
  assert.deepEqual(d1.refs.sort(), [`v:${id(1)}:1`, `v:${id(4)}:1`]);
  assert.deepEqual([d1.d.record.newCards, d1.d.record.deckNew], [2, 2]);
  const card = cardOf(w, id(1), 'read')!;
  assert.deepEqual([card.status, card.dueDay], ['active', DAY + 4]);
  const d2 = runDay(w, DAY + 4, ace);
  assert.ok(d2.refs.includes(`v:${id(1)}:1`), '2회째는 원래 문장');
  const d3 = runDay(w, cardOf(w, id(1), 'read')!.dueDay!, ace);
  assert.ok(d3.refs.includes(`v:${id(1)}:2`), '3회째는 둘째 예문');
});

test('홈의 요약: 새 대화를 시작할 날에는 복습과 낱말 확인이 앞에 있어도 그 대화와 시간이 보인다', () => {
  const w = wordsWorld(lib(40), { packs: true });
  const alone = world(builtin());
  const [with_, without] = [homeSummary(w.s, at(DAY)), homeSummary(alone.s, at(DAY))];
  assert.ok(without.pack && without.minutes.text > 0);
  assert.deepEqual([with_.pack, with_.minutes.text, with_.minutes.tryout], [without.pack, without.minutes.text, without.minutes.tryout]);
  assert.equal(startDay(w.s, at(DAY)).phase, 'check');
  const r = runDay(w, DAY, ace);
  assert.equal(r.d.touched[0], with_.pack!.id);
});

test('낱말 확인에서 몰랐던 낱말이 20개여도 그날의 새 대화는 시작한다: 보류는 그 과정의 후보만 센다', () => {
  const all = lib(200);
  const w = wordsWorld(all, { packs: true, targetDays: 10 });
  // 앞서 모른다고 한 낱말 25개가 기다리고 있다
  for (const e of all.slice(100, 125)) save(w, adopt(w.s, e, at(DAY - 1)));
  assert.equal(w.s.cards.filter((c) => c.status === 'candidate').length, 25);
  const r = runDay(w, DAY, ace, { check: () => false });
  assert.deepEqual(r.d.touched, [homeSummary(world(builtin()).s, at(DAY)).pack!.id]);
});

test('확인을 멈추는 때: 기다리는 후보가 하루 몫의 2배, 시간, 낱말 소진', () => {
  const all = lib(200);
  const w = wordsWorld(all, { targetDays: 100 });
  const r = runDay(w, DAY, ace, { check: () => false });
  assert.equal(r.d.check!.quota, 2);
  assert.equal(r.d.record.checked, 4, '몫 2의 2배에서 멈춘다');

  const slow = wordsWorld(all, { targetDays: 10 });
  const s = runDay(slow, DAY, ace, { check: () => true, checkSecs: 100 });
  assert.equal(s.d.record.checked, 4, '시간 360초: 100초씩 네 개째에서 넘는다');

  const few = wordsWorld(lib(3), { targetDays: 1 });
  assert.equal(runDay(few, DAY, ace).d.record.checked, 3);
});

test('새 카드: 낱말 덱의 몫만큼만 오늘 카드가 되고 하루 20개를 넘지 않는다', () => {
  const all = lib(120);
  const w = wordsWorld(all, { targetDays: 2 });
  // 첫날 확인에서 모두 몰랐음: 실제로 카드가 되는 속도(하루 12개)의 2배인 24개가 후보
  runDay(w, DAY, ace, { check: () => false, checkSecs: 1 });
  assert.equal(w.s.cards.filter((c) => c.status === 'candidate').length, 24);
  feedOf(w, all);
  const d = startDay(w.s, at(DAY + 1));
  const fresh = d.screens.flatMap((sc) => sc.targets).filter((k) => d.cards[k]?.status === 'candidate');
  assert.equal(fresh.length, 20);
  save(w, setDeck(w.s, deckOf(w).id, { targetDay: DAY + 31 }, at(DAY + 1)));
  feedOf(w, all);
  const eased = startDay(w.s, at(DAY + 1));
  assert.equal(eased.check!.quota, 4, '남은 120개 ÷ 30일');
  assert.equal(eased.screens.flatMap((sc) => sc.targets).filter((k) => eased.cards[k]?.status === 'candidate').length, 4);
});

test('글·대화 덱과 함께: 복습 60%, 남은 시간은 글·대화 3 대 써 보기 1, 낱말 덱의 새 카드는 덱의 카드가 복습 상한의 절반을 넘지 않을 때만', () => {
  const all = lib(200);
  const w = wordsWorld(all, { packs: true });
  const d0 = startDay(w.s, at(DAY));
  assert.deepEqual([d0.cap, d0.textPart, d0.check!.budget, d0.check!.quota], [720, 0.75, 120, 5]);
  // 낱말 덱의 카드를 많이 만들어 기한이 되게 한다
  const due: Card[] = all.slice(0, 80).map((e) => ({ itemId: e.id, dir: 'read', status: 'active', evidenceAt: [DAY - 5], srcRef: `v:${e.id}:1`, s: 2.3, d: 2.1, dueDay: DAY, lastDay: DAY - 3, reps: 1, lapses: 0, shown: {} }));
  for (const e of all.slice(0, 80)) {
    const p = promote(e, '', DAY - 5);
    save(w, { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null, items: [p.item], variants: p.variants });
  }
  w.s.cards.push(...due);
  feedOf(w, all);
  const d = startDay(w.s, at(DAY));
  // 기한이 된 카드는 절반에 묶이지 않고 급한 순서로 상한까지 나온다. 새 카드는 없다
  const libSecs = d.screens.filter((sc) => sc.targets.every((k) => k.startsWith('en:'))).reduce((n, sc) => n + sc.est, 0);
  assert.ok(libSecs > 360 && libSecs <= 720, `낱말 덱의 복습 예상 시간 ${libSecs}초`);
  assert.equal(d.screens.flatMap((sc) => sc.targets).filter((k) => d.cards[k]?.status === 'candidate').length, 0);
  // 기한이 된 것이 절반에 못 미치면 남은 만큼만 새 카드가 든다: 기한 25장 275초, 새 카드 14초씩 6장이면 359초
  w.s.cards = w.s.cards.slice(0, 25);
  for (const e of all.slice(100, 130)) save(w, adopt(w.s, e, at(DAY - 1)));
  const part = startDay(w.s, at(DAY));
  const fresh = part.screens.flatMap((sc) => sc.targets).filter((k) => part.cards[k]?.status === 'candidate').length;
  assert.equal(fresh, 5, '몫 5와 절반 상한 가운데 작은 쪽');
  w.s.decks = w.s.decks!.map((x) => ({ ...x, targetDay: DAY + 2 }));
  const pushed = startDay(w.s, at(DAY));
  assert.equal(pushed.screens.flatMap((sc) => sc.targets).filter((k) => pushed.cards[k]?.status === 'candidate').length, 6, '몫이 20이어도 절반 상한까지');
  assert.equal(homeSummary(w.s, at(DAY)).words!.total, 200);
});

test('덱의 수와 예상: 만남, 복습, 보류, 예상 완료일과 늦은 날', () => {
  const all = lib(100);
  const w = wordsWorld(all, { targetDays: 10 });
  const deck = deckOf(w);
  const m = { ...members(all), noExample: 7 };
  const s0 = deckStatus(w.s, deck, m, at(DAY));
  assert.deepEqual(s0, { total: 100, unseen: 100, known: 0, waiting: 0, cards: 0, held: 0, empty: 0, noExample: 7, quota: 10, reviewSecs: 840, finishDay: DAY + 9, lateDays: 0 });
  runDay(w, DAY, ace, { check: (k) => k.index % 2 === 0 });
  const s1 = deckStatus(w.s, deck, m, at(DAY + 1));
  assert.deepEqual([s1.unseen + s1.known + s1.waiting, s1.known, s1.waiting], [100, 20, 20]);

  // 7일 동안 하루 2개씩만 카드가 되었다면 실제 속도로 예상한다
  w.s.days = Array.from({ length: 7 }, (_, i) => ({ day: DAY + 1 + i, course: null, secs: { review: 0, text: 0, tryout: 0 }, reviewed: 0, newCards: 2, done: true, screens: 0, est: 0, hold: false, started: true, words: deck.id, deckNew: 2 }));
  const late = deckStatus(w.s, deck, m, at(DAY + 8));
  assert.equal(late.finishDay, DAY + 8 + Math.ceil((late.waiting + late.unseen * 0.5) / 2), '확인 40개 가운데 20개를 몰랐으므로 남은 것의 절반으로 어림');
  assert.ok(late.lateDays > 0);
  assert.ok(homeSummary({ ...w.s, counts: { [deck.id]: { total: 100, unseen: late.unseen } } }, at(DAY + 8)).words!.lateDays > 0);
  save(w, setDeck(w.s, deck.id, { targetDay: late.finishDay! }, at(DAY + 8)));
  assert.equal(deckStatus(w.s, deckOf(w), m, at(DAY + 8)).lateDays, 0);
  save(w, setDeck(w.s, deck.id, { targetDay: undefined }, at(DAY + 8)));
  assert.equal(deckOf(w).targetDay, undefined);
});

test('같은 열쇠의 만난 항목이 있는 행은 확인에 나오지 않고 만남으로 센다', () => {
  const w = world(builtin());
  runDay(w, DAY, ace);
  const zh = (lemma: string, n: number): LibEntry => {
    const e: LibEntry = { id: `zh:${lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma, key: lemma, read: 'x', ko: '뜻', attrs: {}, ex: [{ text: `這個${lemma}是我的東西。`, ko: '번역' }], tags: [], upload: 'u', n };
    return { ...e, tags: tagsOf(e) };
  };
  const all = [zh('杯', 0), zh('蘋果', 1), zh('喝', 2)];
  save(w, makeDeck(w.s, { name: '중국어 낱말', kind: 'words', on: true, query: { lang: 'zh-TW' } }, at(DAY + 1)));
  const deck = deckOf(w);
  assert.deepEqual(nextUnseen(w.s, deck, members(all), 10), ['zh:蘋果:uw1']);
  const st = deckStatus(w.s, deck, { ...members(all), noExample: 0 }, at(DAY + 1));
  assert.deepEqual([st.total, st.unseen, st.known], [3, 1, 2]);
  w.s.feed = { [deck.id]: [all[1]!] };
  const k = runDay(w, DAY + 1, ace, { check: () => false });
  assert.equal(k.d.record.checked, 1);
  assert.equal(cardOf(w, 'zh:蘋果:uw1', 'listen')?.status, 'candidate', '중국어 낱말 덱의 방향은 듣기');
});

test('덱 만들기와 켜기: 낱말 덱은 하나만 켜지고, 글·대화 덱 둘은 학습일마다 번갈아', () => {
  const w = world(builtin());
  save(w, makeDeck(w.s, { name: '가', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY)));
  save(w, makeDeck(w.s, { name: ' 나 ', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY, 1)));
  assert.deepEqual(w.s.decks!.map((d) => [d.name, d.on, d.order]), [['가', false, 0], ['나', true, 1]]);
  save(w, setDeck(w.s, w.s.decks![0]!.id, { on: true }, at(DAY)));
  assert.deepEqual(w.s.decks!.map((d) => d.on), [true, false]);

  const ids = builtin().map((p) => p.id);
  save(w, makeDeck(w.s, { name: '회화 앞', kind: 'packs', on: true, course: 'zh-TW.dialogue', packIds: ids.slice(0, 2) }, at(DAY, 2)));
  save(w, makeDeck(w.s, { name: '회화 뒤', kind: 'packs', on: true, course: 'zh-TW.dialogue', packIds: ids.slice(2) }, at(DAY, 3)));
  w.s.decks = w.s.decks!.map((d) => (d.kind === 'words' ? { ...d, on: false } : d));
  const names: (string | null)[] = [];
  const packs: string[] = [];
  for (let i = 0; i < 4; i++) {
    const r = runDay(w, DAY + i, ace);
    names.push(homeSummary(w.s, at(DAY + i)).deck?.name ?? null);
    packs.push(r.d.touched[0]!);
  }
  assert.deepEqual(names, ['회화 앞', '회화 뒤', '회화 앞', '회화 뒤']);
  assert.ok(ids.slice(0, 2).includes(packs[0]!) && ids.slice(2).includes(packs[1]!) && ids.slice(0, 2).includes(packs[2]!));
});

test('쓸 문장이 없는 낱말: 대기나 보류가 아니라 empty로 세고, 하루 몫과 예상과 멈추는 수에서 빠진다. 제외를 되돌리면 돌아온다', () => {
  const all = lib(6).map((e) => ({ ...e, ex: e.ex.slice(0, 1) }));
  const w = wordsWorld(all);
  runDay(w, DAY, ace, { check: () => false });
  const deck = deckOf(w);
  const m = { ...members(all), noExample: 0 };
  const status = () => deckStatus(w.s, deck, m, at(DAY + 1));
  assert.deepEqual([status().waiting, status().empty], [6, 0]);
  const refs = [0, 1].map((i) => `v:${id(i)}:1`);
  save(w, { cards: [], removedCards: [], progress: [], day: null, log: [], marks: [], settings: null, flags: refs.map((sentenceRef) => ({ sentenceRef, at: 1, kind: 'odd', resolved: false })) });
  assert.deepEqual([status().waiting, status().empty, status().held], [4, 2, 0]);
  const row = () => notebook(w.s, [], {}, 'due', at(DAY + 1)).rows.find((r) => r.item.id === id(0))!;
  assert.deepEqual([row().status, row().cards[0]!.status], ['empty', 'empty']);
  assert.deepEqual(notebook(w.s, [], { status: ['empty'] }, 'due', at(DAY + 1)).rows.map((r) => r.item.id).sort(), [id(0), id(1)]);
  assert.equal(notebook(w.s, [], { status: ['held', 'waiting'] }, 'due', at(DAY + 1)).rows.length, 4);
  assert.equal(startDay(w.s, at(DAY + 1)).check!.pending, 4);
  // 다른 낱말을 모두 익히면 덱은 다 마친 것이다
  w.s.cards = w.s.cards.map((c) => (refs.includes(c.srcRef!) ? c : { ...c, status: 'active', s: 3, d: 3, dueDay: DAY + 9, lastDay: DAY }));
  assert.deepEqual([status().finishDay, status().quota], [null, 0]);
  save(w, unflag(w.s, refs[0]!));
  assert.deepEqual([status().waiting, status().empty, row().status], [1, 1, 'waiting']);
  assert.deepEqual(unflag(w.s, refs[0]!).flags, [], '이미 되돌린 문장');
});

test('덱 삭제: 덱만 없어지고, 켜져 있던 덱은 끈 것과 같다. 다른 덱을 스스로 켜지 않고 순서는 이어진다', () => {
  const all = lib(40);
  const w = wordsWorld(all, { packs: true, targetDays: 4 });
  runDay(w, DAY, ace, { check: (k) => k.index % 2 === 0 });
  save(w, makeDeck(w.s, { name: '둘째', kind: 'words', on: false, query: { lang: 'en' } }, at(DAY, 1)));
  const [first, second] = w.s.decks!;
  const off = structuredClone(w);
  save(off, setDeck(off.s, first!.id, { on: false }, at(DAY)));
  const before = structuredClone({ cards: w.s.cards, items: w.s.items, variants: w.s.variants, days: w.s.days, log: w.log });
  const changes = removeDeck(w.s, first!.id);
  assert.deepEqual([changes.removedDecks, changes.cards, changes.removedCards, changes.items], [[first!.id], [], [], undefined]);
  save(w, changes);
  assert.deepEqual({ cards: w.s.cards, items: w.s.items, variants: w.s.variants, days: w.s.days, log: w.log }, before);
  assert.deepEqual(w.s.decks!.map((d) => [d.id, d.on]), [[second!.id, false]]);
  // 다음 날의 계획과 홈이 끈 것과 같다
  const plan = (x: World) => { const { logBase: _l, lastMs: _m, ...d } = startDay(x.s, at(DAY + 1)); return d; };
  assert.deepEqual(plan(w), plan(off));
  assert.deepEqual(homeSummary(w.s, at(DAY + 1)), homeSummary(off.s, at(DAY + 1)));
  save(w, makeDeck(w.s, { name: '셋째', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY, 2)));
  assert.equal(w.s.decks!.at(-1)!.order, second!.order + 1);
  assert.deepEqual(removeDeck(w.s, 'zh-TW.dialogue').removedDecks, undefined, '과정은 덱이 아니어서 지워지지 않는다');
});

test('대만에서 다른 말을 쓰는 행은 HSK 급수를 조건으로 한 덱에만 들어간다', () => {
  assert.deepEqual(deckQuery({ lang: 'zh-TW', attrs: { tocfl: ['L1'] } }), { lang: 'zh-TW', attrs: { tocfl: ['L1'] }, not: ['tw:other'] });
  assert.deepEqual(deckQuery({ lang: 'zh-TW', attrs: { hsk2021: ['4'] }, not: ['tw:other'] }), { lang: 'zh-TW', attrs: { hsk2021: ['4'] } });
  assert.deepEqual(deckQuery({ lang: 'zh-TW', attrs: { hsk: [] } }).not, ['tw:other']);
  const w = world([]);
  save(w, makeDeck(w.s, { name: '대만 회화', kind: 'words', on: true, query: { lang: 'zh-TW', attrs: { priority: ['P1'] } } }, at(DAY)));
  assert.deepEqual(w.s.decks![0]!.query!.not, ['tw:other'], '덱을 만드는 곳이 잊어도 엔진이 넣는다');
});

test('검색에서 복습에 넣기: 올라오고 후보가 된다. 쓸 예문이 없으면 항목만', () => {
  const w = world([]);
  const e = entry(3);
  const ch = adopt(w.s, e, at(DAY));
  assert.deepEqual([ch.items!.length, ch.variants!.length, ch.cards.map((c) => [c.status, c.priority, c.dir, c.srcRef])], [1, 2, [['candidate', 2, 'read', `v:${id(3)}:1`]]]);
  save(w, ch);
  assert.deepEqual(adopt(w.s, e, at(DAY)).cards, [], '이미 후보면 그대로');
  const bare = adopt(w.s, entry(4, { ex: [] }), at(DAY));
  assert.deepEqual([bare.items!.length, bare.cards.length], [1, 0]);
  const rows = notebook({ ...w.s }, [], {}, 'due', at(DAY)).rows;
  assert.deepEqual(rows.map((r) => [r.item.id, r.status]), [[id(3), 'waiting']], '올라온 항목은 표현장에 나온다');
});

test('올라오기: 예문의 단어 나눔과 병음도 교체 문장으로 간다. 없는 예문에는 생기지 않는다', () => {
  const seg = ['我們', '去', '散步', '。'];
  const e: LibEntry = { id: 'zh:散步:w1', rev: 1, lang: 'zh-TW', kind: 'word', lemma: '散步', key: '散步', read: 'sànbù', ko: '산책하다', attrs: {}, ex: [{ text: '我們去散步。', seg, read: ['wǒmen', 'qù', 'sànbù', ''] }, { text: '他喜歡散步。' }], tags: [], upload: 'u', n: 0 };
  const [a, b] = promote(e, '').variants;
  assert.deepEqual([a!.seg, a!.read], [seg, ['wǒmen', 'qù', 'sànbù', '']]);
  assert.deepEqual(['seg' in b!, 'read' in b!], [false, false]);
});

test('합치기: 덱에서 카드가 된 말이 시작한 묶음에 나오면 묶음의 항목으로, 카드는 하나', () => {
  const packs = builtin();
  const item = packs[0]!.items.find((it) => it.kind === 'word' && packs[0]!.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  const w = world(packs);
  const e: LibEntry = { id: `zh:${item.lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma: item.lemma, key: item.lemma, read: item.read, ko: `${item.ko}; 자료실의 뜻`, attrs: { hsk: '1' }, by: { hsk: 'source' }, ex: [{ text: `我們今天也有${item.lemma}這個詞。`, ko: '번역' }], tags: [], upload: 'u', n: 0 };
  save(w, adopt(w.s, e, at(DAY - 3)));
  w.s.cards = w.s.cards.map((c) => ({ ...c, status: 'active', s: 5, d: 3, dueDay: DAY + 9, lastDay: DAY - 1, reps: 2 }));
  runDay(w, DAY, ace);
  assert.ok(cardOf(w, e.id, 'listen'), '묶음을 시작한 날에는 아직 그대로');
  const d = startDay(w.s, at(DAY + 1));
  save(w, d.changes);
  assert.equal(w.s.items.find((it) => it.id === e.id)!.aliasOf, item.id);
  assert.equal(cardOf(w, e.id, 'listen'), undefined);
  assert.deepEqual([cardOf(w, item.id, 'listen')!.s, cardOf(w, item.id, 'listen')!.dueDay], [5, DAY + 9]);
  assert.equal(w.s.cards.filter((c) => c.itemId === item.id || c.itemId === e.id).length, 1);
  const rows = notebook(w.s, [], { q: item.lemma }, 'due', at(DAY + 1)).rows.filter((r) => r.item.lemma === item.lemma);
  assert.deepEqual(rows.map((r) => r.item.id), [item.id], '표현장에는 묶음의 항목 하나만');
  // 모른다고 한 날 대화에서도 뜻을 열어 봤으면 묶음 쪽에도 후보가 있다. 합친 후에도 직접 넣은 것이라 지워지지 않는다
  const w3 = world(packs);
  runDay(w3, DAY, ace);
  save(w3, adopt(w3.s, e, at(DAY, 99)));
  const own = cardOf(w3, e.id, 'listen')!;
  assert.deepEqual([own.status, own.pinned], ['candidate', true]);
  w3.s.cards = [...w3.s.cards.filter((c) => c.itemId !== item.id), { itemId: item.id, dir: 'listen', status: 'candidate', priority: 3, evidenceAt: [DAY], srcRef: own.srcRef, reps: 0, lapses: 0, shown: {} }];
  save(w3, startDay(w3.s, at(DAY + 1)).changes);
  const left = w3.s.cards.filter((c) => c.itemId === item.id || c.itemId === e.id);
  assert.deepEqual(left.map((c) => [c.itemId, c.pinned, c.priority, c.evidenceAt]), [[item.id, true, 2, [DAY]]]);
  const later = Array.from({ length: 20 }, (_, i) => ({ ...w3.s.days.at(-1)!, day: DAY + 2 + i }));
  assert.equal(expired(left[0]!, DAY + 30, later), false);
  // 뜻이 둘인 쪽이 있으면 합치지 않는다
  const w2 = world(packs);
  save(w2, adopt(w2.s, e, at(DAY - 3)));
  save(w2, adopt(w2.s, { ...e, id: `zh:${item.lemma}:uw2`, sense: 2, ko: '다른 뜻' }, at(DAY - 3)));
  runDay(w2, DAY, ace);
  assert.equal(startDay(w2.s, at(DAY + 1)).changes.items, undefined);
});

test('표현장: 속성 필터, 확인된 값만, 덱으로 좁히기, 값이 있는 속성의 수', () => {
  const w = world([]);
  for (const i of [0, 1, 2, 3, 5]) save(w, adopt(w.s, entry(i), at(DAY)));
  save(w, makeDeck(w.s, { name: 'B2만', kind: 'words', on: true, query: { lang: 'en', attrs: { cefr: ['B2'] } } }, at(DAY)));
  save(w, makeDeck(w.s, { name: '저장 필터', kind: 'filter', on: false, filter: { attrs: { priority: ['P1'] } } }, at(DAY, 1)));
  const ids = (f: Parameters<typeof notebook>[2]) => notebook(w.s, [], f, 'due', at(DAY)).rows.map((r) => r.item.lemma).sort();
  assert.deepEqual(ids({ attrs: { cefr: ['B2'] } }), [word(1), word(3), word(5)]);
  assert.deepEqual(ids({ attrs: { cefr: ['B2'] }, sure: true }), [word(1), word(5)], '추정값은 빠진다');
  assert.deepEqual(ids({ attrs: { cefr: ['B1'], priority: ['P1', 'P3'] } }), [word(0), word(2)]);
  assert.deepEqual(ids({ attrs: { hsk: ['none'] } }).length, 5, '값이 없는 것은 미지정');
  assert.deepEqual(ids({ deck: w.s.decks![0]!.id }), [word(1), word(3), word(5)]);
  assert.deepEqual(ids({ deck: w.s.decks![1]!.id }), [word(0), word(3)]);
  const f = notebook(w.s, [], {}, 'due', at(DAY)).facets.attrs!;
  assert.deepEqual(f.cefr, { B1: { all: 2, sure: 0 }, B2: { all: 3, sure: 2 } });
  assert.deepEqual(f.priority, { P1: { all: 2, sure: 2 }, P2: { all: 1, sure: 1 }, P3: { all: 2, sure: 2 } });
});

test('켜 둔 필터 덱의 조건에 맞는 후보가 같은 우선순위 안에서 먼저 카드가 된다', () => {
  const w = steady(world([]));
  for (const i of [0, 1, 2, 3, 4, 5]) save(w, adopt(w.s, entry(i), at(DAY)));
  const order = () => startDay(w.s, at(DAY + 1)).screens.map((sc) => sc.targets[0]!.split('|')[0]);
  assert.deepEqual(order(), [0, 1, 2, 3, 4, 5].map((i) => id(i)));
  save(w, makeDeck(w.s, { name: 'P3 먼저', kind: 'filter', on: true, filter: { attrs: { priority: ['P3'] } } }, at(DAY)));
  assert.deepEqual(order().slice(0, 2), [id(2), id(5)]);
});

test('덱이 없는 0.2.0의 기록과 진행 중인 하루는 그대로 돌아간다', () => {
  const w = world(builtin());
  const d = startDay(w.s, at(DAY));
  assert.deepEqual([d.check, d.textPart, d.record.deck, d.record.words, d.changes.items], [undefined, undefined, undefined, undefined, undefined]);
  // 0.2.0이 저장해 둔 하루: 새 필드가 없다
  const old = JSON.parse(JSON.stringify(d));
  const next = dispatch(old, { type: 'stop', at: old.seq }, at(DAY, 5));
  assert.equal(next.phase, 'done');
  assert.equal(checkOf(d), null);
});

test('낱말 덱이 켜진 하루를 사건마다 저장했다 되살려도 카드, 기록, 하루 기록이 같다', () => {
  const all = lib(120);
  const run = (roundTrip: boolean) => {
    const w = wordsWorld(all, { packs: true, targetDays: 20 });
    const seen = new Set<string>();
    const mids: string[] = [];
    for (let i = 0; i < 4; i++) {
      feedOf(w, all);
      const next = rng(11 + i);
      const learner: Parameters<typeof runDay>[2] = (step, d) => {
        if (step.kind === 'review') {
          const missed = step.screen.targets.filter(() => next() < 0.3).map((t) => t.item.id);
          return step.screen.dir === 'produce' ? { e: { type: 'produce', result: next() < 0.3 ? 'missed' : 'known' }, secs: 15 } : { e: { type: 'review', missed, replayed: false }, secs: 10 };
        }
        return beginner(seen)(step, d);
      };
      const r = runDay(w, DAY + i, learner, { roundTrip, check: (k, d) => {
        mids.push(`${d.phase}:${k.index}`);
        return next() < 0.4;
      } });
      assert.equal(r.d.phase, 'done');
    }
    return { w, mids };
  };
  const a = run(false);
  const b = run(true);
  assert.ok(a.mids.length > 8 && a.mids.every((m) => m.startsWith('check:')), '낱말 확인 도중에도 되살렸다');
  assert.deepEqual(b.mids, a.mids);
  const sorted = (w: World) => ({
    cards: [...w.s.cards].sort((x, y) => (cardKey(x) < cardKey(y) ? -1 : 1)),
    items: [...w.s.items].sort((x, y) => (x.id < y.id ? -1 : 1)),
    days: w.s.days, log: w.log, progress: w.s.progress,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(sorted(b.w))), JSON.parse(JSON.stringify(sorted(a.w))));
  assert.ok(a.w.s.cards.some((c) => c.itemId.startsWith('en:') && c.status === 'active') && a.w.log.length > 20);
});

/** 글·대화 덱과 낱말 덱을 함께 켠 날들의 짧은 판. 긴 실행(130~260일)의 결과는 계획 1.9의 표에 있다 */
test('모의 실행: 글·대화와 낱말 덱을 함께 켠 25일', () => {
  for (const [minutes, miss, seed] of [[20, 0.4, 1], [30, 0.2, 2]] as const) {
    const all = lib(400);
    const w = world(synthPacks(20), minutes);
    save(w, makeDeck(w.s, { name: '시험 낱말', kind: 'words', on: true, query: { lang: 'en' }, targetDay: DAY + 40 }, at(DAY)));
    const next = rng(seed);
    const seen = new Set<string>();
    const learner: Parameters<typeof runDay>[2] = (step, d) => {
      if (step.kind === 'review') {
        const fresh = step.screen.targets.filter((t) => t.card.status === 'candidate').length;
        if (step.screen.dir === 'produce') return { e: { type: 'produce', result: next() < (fresh ? miss : 0.1) ? 'missed' : 'known' }, secs: fresh ? 36 : 18 };
        const missed = step.screen.targets.filter((t) => next() < (t.card.status === 'candidate' ? miss : 0.1)).map((t) => t.item.id);
        return { e: { type: 'review', missed, replayed: false }, secs: 8 + 3 * step.screen.targets.length + 3 * fresh };
      }
      if (step.kind === 'tryout') return { e: { type: 'tryout', result: next() < 0.5 ? 'ok' : 'stuck' }, secs: 30 };
      if (step.kind === 'role') return { e: { type: 'role', ok: next() < 0.75 }, secs: 12 };
      return beginner(seen)(step, d);
    };
    let textNew = 0;
    let deckNew = 0;
    for (let i = 0; i < 25; i++) {
      const day = DAY + i;
      feedOf(w, all);
      const late = Math.max(0, ...w.s.cards.filter((c) => c.status === 'active').map((c) => day - (c.dueDay ?? day)));
      assert.ok(late <= 4, `${minutes}분 ${i + 1}일째: 기한이 ${late}일 지난 카드`);
      const r = runDay(w, day, learner, { check: () => next() < 0.3 });
      const rec = w.s.days.find((x) => x.day === day)!;
      assert.equal(rec.done, true, `${minutes}분 ${i + 1}일째: 완료`);
      assert.ok(rec.newCards <= 20, `${i + 1}일째: 새 카드 ${rec.newCards}개`);
      assert.equal(new Set(r.refs).size, r.refs.length, `${i + 1}일째: 같은 문장이 하루에 두 번`);
      const libSecs = r.d.screens.filter((sc) => sc.targets[0]!.startsWith('en:')).reduce((n, sc) => n + sc.est * r.d.scale, 0);
      const libNew = r.d.screens.filter((sc) => sc.targets[0]!.startsWith('en:') && sc.est >= 14).length;
      if (r.d.course !== null && libNew > 0) assert.ok(libSecs <= r.d.cap * WORDS.deckPart + 1, `${i + 1}일째: 새 낱말이 든 날 낱말 덱의 복습 ${Math.round(libSecs)}초, 상한 ${r.d.cap}초`);
      assert.ok(rec.secs.review + rec.secs.text + rec.secs.tryout <= minutes * 60 + 150, `${i + 1}일째: 하루 시간`);
      deckNew += rec.deckNew ?? 0;
      textNew += rec.newCards - (rec.deckNew ?? 0);
    }
    const packs = w.s.progress.filter((p) => p.status === 'done').length;
    assert.ok(deckNew >= 60, `${minutes}분: 낱말 덱에서 카드가 된 수 ${deckNew}`);
    assert.ok(textNew >= 60 && packs >= 6, `${minutes}분: 글·대화가 굶지 않는다(새 카드 ${textNew}개, 마친 대화 ${packs}편)`);
  }
});

/** 낱말 덱만 켠 60일: 아는 낱말 30%, 첫 복습 성공 60%, 이후 90% */
test('모의 실행: 1,000개를 60일 목표로 낱말 덱만 켜면 56~62일째에 마친다', () => {
  const all = lib(1000);
  const w = wordsWorld(all, { targetDays: 60 });
  const next = rng(7);
  const learner: Parameters<typeof runDay>[2] = (step) => {
    if (step.kind !== 'review') return { e: { type: 'next' }, secs: 5 };
    const missed = step.screen.targets.filter((t) => next() < (t.card.status === 'candidate' ? 0.4 : 0.1)).map((t) => t.item.id);
    return { e: { type: 'review', missed, replayed: false }, secs: 8 + 3 * step.screen.targets.length + (step.screen.targets[0]!.card.status === 'candidate' ? 3 : 0) };
  };
  let finished = 0;
  for (let i = 0; i < 70 && !finished; i++) {
    feedOf(w, all);
    const r = runDay(w, DAY + i, learner, { check: () => next() < 0.3 });
    assert.equal(new Set(r.refs).size, r.refs.length, `${i + 1}일째: 같은 문장이 하루에 두 번`);
    assert.ok(r.reviewSecsAtLastScreenStart < r.d.cap, `${i + 1}일째: 복습 상한을 한 화면보다 더 넘김`);
    assert.ok(r.d.record.newCards <= 20, `${i + 1}일째: 새 카드 ${r.d.record.newCards}개`);
    const unseen = all.length - w.s.items.length;
    if (unseen === 0 && !w.s.cards.some((c) => c.status === 'candidate')) finished = i + 1;
  }
  assert.ok(finished >= 56 && finished <= 62, `마친 날: ${finished}일째`);
});
