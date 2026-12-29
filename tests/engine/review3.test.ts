// 0.3.0 검토에서 나온 것: 사람이 모른다고 한 낱말은 사라지지 않는다, 합쳐도 기억과 표시가 남는다, 덱의 수는 한곳에서 읽는다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Changes, DayRecord, Deck, DeckStatus, LibEntry, LogEntry } from '../../src/engine/index.ts';
import { addToReview, adopt, applyToDay, checkOf, deckStatus, dispatch, homeSummary, idsOf, makeDeck, markItem, memoryOf, notebook, planUpload, promote, recognize, setDeck, startDay, tagsOf } from '../../src/engine/index.ts';
import { ace, at, builtin, cardOf, runDay, save, world, type World, steady } from './helpers.ts';

const DAY = 23_000;
const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
const word = (i: number): string => `zob${[...i.toString(26)].map((ch) => String.fromCharCode(97 + parseInt(ch, 26))).join('')}`;

function en(i: number, o: Partial<LibEntry> = {}): LibEntry {
  const lemma = word(i);
  const e: LibEntry = { id: `en:${lemma}:uw1`, rev: 1, lang: 'en', kind: 'word', lemma, key: lemma, ko: `뜻${i}`, attrs: {}, upload: 'u', n: i, tags: [], ex: [{ text: `Nobody expected a ${lemma} to appear beside the old bridge at ${i}.` }], ...o };
  return { ...e, tags: tagsOf(e) };
}
function zh(lemma: string, n: number, o: Partial<LibEntry> = {}): LibEntry {
  const e: LibEntry = { id: `zh:${lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma, key: lemma, read: 'x', ko: '뜻', attrs: {}, ex: [{ text: `這個${lemma}是我的東西。`, ko: '번역' }], tags: [], upload: 'u', n, ...o };
  return { ...e, tags: tagsOf(e) };
}
const dayRecord = (day: number, o: Partial<DayRecord> = {}): DayRecord => ({ day, course: null, secs: { review: 0, text: 0, tryout: 0 }, reviewed: 0, newCards: 0, done: true, screens: 0, est: 0, hold: false, started: true, ...o });
const deck = (w: World, name: string, lang: 'en' | 'zh-TW', day = DAY, o: Partial<Deck> = {}): Deck => {
  save(w, makeDeck(w.s, { name, kind: 'words', on: true, query: { lang }, ...o }, at(day, w.s.decks?.length ?? 0)));
  return w.s.decks!.find((d) => d.name === name)!;
};
const freshIn = (w: World, day: number): string[] => {
  const d = startDay(w.s, at(day));
  return d.screens.flatMap((sc) => sc.targets).filter((k) => d.cards[k]?.status === 'candidate').map((k) => k.split('|')[0]!);
};

test("1. 낱말 확인에서 '몰랐음'으로 한 낱말은 14학습일이 지나도 지워지지 않는다", () => {
  const w = world([]);
  w.s.settings.courses = [];
  const d0 = deck(w, '영어', 'en');
  w.s.feed = { [d0.id]: [en(0), en(1)] };
  runDay(w, DAY, ace, { check: () => false });
  assert.deepEqual(w.s.cards.map((c) => [c.status, c.pinned]), [['candidate', true], ['candidate', true]]);
  // 카드가 되지 못한 채 학습일 20일이 쌓임
  w.s.days = [...w.s.days, ...Array.from({ length: 20 }, (_, i) => dayRecord(DAY + 1 + i))];
  const d = startDay(w.s, at(DAY + 21));
  assert.deepEqual(d.changes.removedCards, []);
  assert.equal(d.screens.length, 2, '여전히 복습에 새 카드로 나온다');
});

test('1. 표시가 없는 0.3.0 이전의 자료실 후보와 복습에 넣기로 넣은 묶음의 항목도 지워지지 않고, 뜻을 열어 본 후보는 전처럼 14일에 지워진다', () => {
  const w = world(builtin());
  runDay(w, DAY, ace);
  const pack = w.s.packs[0]!;
  const [a, b] = pack.items.filter((it) => it.kind === 'word');
  save(w, addToReview(w.s, [a!.id], at(DAY)));
  assert.equal(cardOf(w, a!.id, 'listen')!.pinned, true);
  const looked: Card = { itemId: b!.id, dir: 'listen', status: 'candidate', priority: 3, evidenceAt: [DAY], srcRef: `${pack.id}/${pack.lines[0]!.id}`, reps: 0, lapses: 0, shown: {} };
  const old = promote(en(5), '', DAY);
  const unpinned: Card = { itemId: old.item.id, dir: 'read', status: 'candidate', priority: 2, evidenceAt: [DAY], srcRef: old.variants[0]!.id, reps: 0, lapses: 0, shown: {} };
  save(w, { ...NOTHING, cards: [looked, unpinned], items: [old.item], variants: old.variants });
  w.s.days = [...w.s.days, ...Array.from({ length: 20 }, (_, i) => dayRecord(DAY + 1 + i, { course: 'zh-TW.dialogue' }))];
  const gone = startDay(w.s, at(DAY + 21)).changes.removedCards.map((k) => k.itemId);
  assert.deepEqual(gone, [b!.id]);
});

test('1. 덱을 다른 언어로 바꾸거나 꺼도 앞 덱에서 모른다고 한 낱말이 먼저 카드가 된다', () => {
  const all = Array.from({ length: 24 }, (_, i) => en(i));
  const w = world([]);
  w.s.settings.courses = [];
  const first = deck(w, '영어', 'en', DAY, { targetDay: DAY + 2 });
  w.s.feed = { [first.id]: all };
  w.s.counts = { [first.id]: { total: 24, unseen: 24 } };
  runDay(w, DAY, ace, { check: () => false, checkSecs: 1 });
  assert.equal(w.s.cards.filter((c) => c.status === 'candidate').length, 24);
  // 이미 다 만난 중국어 덱으로 바꿈: 그 덱의 하루 몫은 0
  const second = deck(w, '중국어', 'zh-TW', DAY + 1);
  // 0.4.0부터 다른 언어의 덱은 함께 켜져 있을 수 있다. 여기서는 앞 덱을 끈다
  assert.equal(w.s.decks!.find((d) => d.id === first.id)!.on, true);
  save(w, setDeck(w.s, first.id, { on: false }, at(DAY + 1)));
  w.s.feed = { [second.id]: [] };
  w.s.counts = { [second.id]: { total: 0, unseen: 0 } };
  assert.equal(freshIn(w, DAY + 1).length, 20, '하루 20개까지 나온다');
  runDay(w, DAY + 1, ace);
  assert.equal(freshIn(w, DAY + 2).length, 4);
  // 덱을 모두 꺼도 같다
  const w2 = world([]);
  w2.s.settings.courses = [];
  const only = deck(w2, '영어', 'en');
  w2.s.feed = { [only.id]: all.slice(0, 6) };
  runDay(w2, DAY, ace, { check: () => false });
  save(w2, setDeck(w2.s, only.id, { on: false }, at(DAY + 1)));
  assert.equal(freshIn(w2, DAY + 1).length, 6);
});

test('1. 다른 언어에서 복습에 넣은 낱말은 켜진 덱의 몫보다 먼저 카드가 된다', () => {
  const w = steady(world([]));
  w.s.settings.courses = [];
  const d0 = deck(w, '영어', 'en', DAY, { targetDay: DAY + 200 });
  w.s.feed = { [d0.id]: Array.from({ length: 10 }, (_, i) => en(i)) };
  w.s.counts = { [d0.id]: { total: 10, unseen: 10 } };
  runDay(w, DAY, ace, { check: () => false });
  save(w, adopt(w.s, zh('蘋果', 0), at(DAY)));
  const fresh = freshIn(w, DAY + 1);
  assert.equal(fresh[0], 'zh:蘋果:uw1');
  assert.equal(fresh.length, 2, '영어 덱의 몫 1과 중국어 낱말 하나');
});

test('1. 낱말 확인은 실제로 카드가 되는 속도의 2배에서 멈춘다(하루 10분에 목표가 빠듯해도)', () => {
  const all = Array.from({ length: 60 }, (_, i) => en(i));
  const w = world(builtin(), 10);
  const d0 = deck(w, '영어', 'en', DAY, { targetDay: DAY + 3 });
  w.s.feed = { [d0.id]: all };
  w.s.counts = { [d0.id]: { total: 60, unseen: 60 } };
  const d = startDay(w.s, at(DAY));
  assert.equal(d.check!.quota, 20);
  // 복습 몫 600 × 0.6 × 0.5 = 180초 → 하루 2개
  assert.equal(d.check!.limit, 4);
  const r = runDay(w, DAY, ace, { check: () => false, checkSecs: 1 });
  assert.equal(r.d.record.checked, 4);
});

test('2. 합칠 때 대화 쪽이 기억 없는 후보이면 낱말 쪽의 기억을 남긴다', () => {
  const packs = builtin();
  const item = packs[0]!.items.find((it) => it.kind === 'word' && packs[0]!.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  const w = world(packs);
  save(w, adopt(w.s, zh(item.lemma, 0, { read: item.read, ko: item.ko }), at(DAY - 9)));
  w.s.cards = w.s.cards.map((c) => ({ ...c, status: 'active', s: 57, d: 3, dueDay: DAY + 40, lastDay: DAY - 3, reps: 3 }));
  runDay(w, DAY, ace);
  // 대화에서 그 낱말의 뜻을 열어 대화 쪽에 후보가 생김
  save(w, { ...NOTHING, cards: [{ itemId: item.id, dir: 'listen', status: 'candidate', priority: 3, evidenceAt: [DAY], srcRef: `${packs[0]!.id}/${packs[0]!.lines[0]!.id}`, reps: 0, lapses: 0, shown: {} }] });
  save(w, startDay(w.s, at(DAY + 1)).changes);
  const own = w.s.cards.filter((c) => c.itemId === item.id || c.itemId === `zh:${item.lemma}:uw1`);
  assert.deepEqual(own.map((c) => [c.itemId, c.status, c.s, c.reps, c.dueDay]), [[item.id, 'active', 57, 3, DAY + 40]]);
});

test('3. 합쳐진 낱말의 북마크와 메모가 따라가고, 지난 복습은 옛 ID의 기록까지 읽는다', () => {
  const packs = builtin();
  const item = packs[0]!.items.find((it) => it.kind === 'word' && packs[0]!.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  const libId = `zh:${item.lemma}:uw1`;
  const w = world(packs);
  save(w, adopt(w.s, zh(item.lemma, 0, { read: item.read, ko: item.ko }), at(DAY - 9)));
  save(w, markItem(w.s, libId, { star: true, note: '내 메모' }, at(DAY - 9)));
  w.s.cards = w.s.cards.map((c) => ({ ...c, status: 'active', s: 14, d: 3, dueDay: DAY + 10, lastDay: DAY - 4, reps: 2 }));
  const entry = (day: number, s: number): LogEntry => ({ id: `${day}:1:1`, ts: day, day, ymd: 0, tz: 540, itemId: libId, dir: 'listen', kind: 'word', src: 'review', grade: 3, changed: true, first: false, sAfter: s, dAfter: 3, dueDayAfter: day + 3, app: 'x', params: 'x' });
  w.log = [entry(DAY - 7, 3), entry(DAY - 4, 14)];
  runDay(w, DAY, ace);
  save(w, startDay(w.s, at(DAY + 1)).changes);
  const mark = w.s.marks.find((m) => m.itemId === item.id)!;
  assert.deepEqual([mark.star, mark.note], [true, '내 메모']);
  const row = notebook(w.s, [], { star: true }, 'due', at(DAY + 1)).rows.find((r) => r.item.id === item.id)!;
  assert.deepEqual([row.star, row.note], [true, '내 메모']);
  assert.deepEqual(idsOf(w.s, item.id).sort(), [item.id, libId].sort());
  assert.deepEqual(idsOf(w.s, libId).sort(), [item.id, libId].sort());
  assert.equal(memoryOf(item.id, w.s, w.log, at(DAY + 1), 'listen')!.reviews.length, 2);
});

test('5. 다 마친 덱은 늦지 않고, 하루와 홈은 실어 준 덱의 수를 그대로 쓴다', () => {
  const all = Array.from({ length: 3 }, (_, i) => en(i));
  const w = world([]);
  w.s.settings.courses = [];
  const d0 = deck(w, '영어', 'en', DAY, { targetDay: DAY + 1 });
  w.s.feed = { [d0.id]: all };
  runDay(w, DAY, ace);
  const m = { ids: all.map((e) => e.id), keys: all.map((e) => e.key), noExample: 0 };
  const done = deckStatus(w.s, d0, m, at(DAY + 30));
  assert.deepEqual([done.unseen, done.waiting, done.lateDays, done.finishDay, done.quota], [0, 0, 0, null, 0]);

  const more = Array.from({ length: 40 }, (_, i) => en(100 + i));
  const second = deck(w, '둘째', 'en', DAY + 1, { targetDay: DAY + 3 });
  w.s.feed = { [second.id]: more };
  const st: DeckStatus = deckStatus(w.s, second, { ids: more.map((e) => e.id), keys: more.map((e) => e.key), noExample: 0 }, at(DAY + 1));
  w.s.status = { [second.id]: st };
  w.s.counts = { [second.id]: { total: st.total, unseen: st.unseen } };
  assert.ok(st.quota === 20 && st.lateDays > 0);
  assert.equal(startDay(w.s, at(DAY + 1)).check!.quota, st.quota);
  assert.equal(homeSummary(w.s, at(DAY + 1)).words!.lateDays, st.lateDays);
});

test('6. 열쇠, 읽기, 뜻이 같은 두 행은 카드 하나가 되고 둘 다 만난 것으로 센다', () => {
  const a = zh('蘋果', 0);
  const twin = { ...zh('蘋果', 1), id: 'zh:蘋果:uw2', sense: 2 };
  const other = { ...zh('蘋果', 2, { ko: '다른 뜻' }), id: 'zh:蘋果:uw3', sense: 3 };
  const w = world([]);
  w.s.settings.courses = [];
  const d0 = deck(w, '중국어', 'zh-TW');
  w.s.feed = { [d0.id]: [a, twin, other] };
  const r = runDay(w, DAY, ace, { check: () => false });
  assert.equal(r.d.record.checked, 2, '같은 행은 한 번만 묻는다');
  assert.deepEqual(w.s.cards.map((c) => c.itemId).sort(), ['zh:蘋果:uw1', 'zh:蘋果:uw3']);
  assert.equal(w.s.items.find((it) => it.id === twin.id)!.aliasOf, a.id);
  const st = deckStatus(w.s, d0, { ids: [a.id, twin.id, other.id], keys: ['蘋果', '蘋果', '蘋果'], noExample: 0 }, at(DAY + 1));
  assert.deepEqual([st.unseen, st.waiting, st.known], [0, 3, 0]);
  // 전에 만난 낱말의 쌍둥이가 나중에 덱에 실려 와도 묻지 않는다
  w.s.feed = { [d0.id]: [{ ...twin, id: 'zh:蘋果:uw4', sense: 4 }] };
  const d = startDay(w.s, at(DAY + 1));
  assert.equal(d.check!.feed.length, 0);
  assert.equal(d.changes.items!.find((it) => it.id === 'zh:蘋果:uw4')!.aliasOf, a.id);
});

test('가벼움: 낱말 확인을 마친 날에는 홈에 낱말의 남은 시간이 없고 다시 시작해도 확인이 없다', () => {
  const all = Array.from({ length: 30 }, (_, i) => en(i));
  const w = world([]);
  w.s.settings.courses = [];
  const d0 = deck(w, '영어', 'en', DAY, { targetDay: DAY + 30 });
  w.s.feed = { [d0.id]: all };
  w.s.counts = { [d0.id]: { total: 30, unseen: 30 } };
  assert.ok(homeSummary(w.s, at(DAY)).minutes.words >= 0 && startDay(w.s, at(DAY)).check);
  runDay(w, DAY, ace, { check: () => false, checkSecs: 20 });
  assert.equal(w.s.days.find((r) => r.day === DAY)!.checkDone, true);
  w.s.feed = { [d0.id]: all.slice(2) };
  assert.equal(homeSummary(w.s, at(DAY, 500)).minutes.words, 0);
  assert.equal(startDay(w.s, at(DAY, 500)).check, undefined);
});

test('가벼움: 하루 도중에 덱을 끄면 남은 낱말 확인을 내지 않는다', () => {
  const w = world([]);
  w.s.settings.courses = [];
  const d0 = deck(w, '영어', 'en');
  w.s.feed = { [d0.id]: Array.from({ length: 10 }, (_, i) => en(i)) };
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  d = dispatch(d, { type: 'check', known: false, at: d.seq }, at(DAY, 5));
  save(w, d.changes);
  assert.ok(checkOf(d));
  const off = setDeck(w.s, d0.id, { on: false }, at(DAY, 6));
  save(w, off);
  const next = applyToDay(d, off);
  assert.equal(checkOf(next), null);
  assert.equal(next.phase, 'done');
  assert.equal(next.record.checkDone, true);
  assert.equal(w.s.cards.length, 1, '이미 모른다고 한 낱말은 남는다');
});

test('가벼움: 합쳐져 쉬어 가는 낱말도 덱으로 좁힌 표현장에 나온다', () => {
  const packs = builtin();
  const item = packs[0]!.items.find((it) => it.kind === 'word' && packs[0]!.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  const w = world(packs);
  const d0 = deck(w, '중국어', 'zh-TW', DAY - 9);
  w.s.decks = w.s.decks!.map((d) => ({ ...d, on: false }));
  save(w, adopt(w.s, zh(item.lemma, 0, { read: item.read, ko: item.ko }), at(DAY - 9)));
  w.s.cards = w.s.cards.map((c) => ({ ...c, status: 'suspended', heldBy: 'misses', heldDay: DAY, s: 2, d: 7, dueDay: DAY + 1, lastDay: DAY, reps: 5, lapses: 4 }));
  runDay(w, DAY, ace);
  save(w, startDay(w.s, at(DAY + 1)).changes);
  const rows = notebook(w.s, [], { deck: d0.id, status: ['held'] }, 'due', at(DAY + 1)).rows;
  assert.deepEqual(rows.map((r) => r.item.id), [item.id]);
});

test('가벼움: 정리본에 같은 열쇠가 있으면 ID 없는 엑셀의 행은 다른 뜻 번호로 들어오지 않는다', () => {
  const head = ['Word', 'POS', 'Meaning1_KO', 'Example1'];
  const t = [{ name: 'V', rows: [head, ['bank', 'noun', '둑', 'They walked along the bank of the river.'], ['pear', 'noun', '배', 'She ate a ripe pear after the long walk.']] }];
  const known = { 'en:bank:uw1': { rev: 2, clean: true, sum: 'x', upload: 'lib:en' } };
  const p = planUpload(recognize(t), t, { lang: 'en', name: 'old.xlsx', bytes: 1, sha256: 'x', at: 1, known });
  assert.deepEqual(p.entries.map((e) => e.id), ['en:pear:uw1']);
  assert.deepEqual(p.problems.map((x) => x.kind), ['in-clean']);
});
