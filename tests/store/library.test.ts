// 자료실과 덱의 저장(자료실과 덱 계획 3장, Task 12-S)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  addSentence, sentenceBank, adopt, applyToDay, checkOf, deckStatus, dispatch, fixItem, fixLine, flashWant, freqOf, groupOf, hideWord, homeSummary, mainlandReads, makeDeck, matchTags, mergeWords, nextUnseen, parseWords, phraseKeysOf, planText, planUpload, promote, readAnswer, recognize, removeDeck, usesOf, removeText, seedOf, setPrefs, sortPage, sortWords, startDay, startPart, startPractice, tagItems, tagList, tagsAt, tagsFor, tagsOf, unmergeWord, WORDS,
} from '../../src/engine/index.ts';
import type { AttrValue, Card, Changes, DayEvent, Deck, DeckQuery, Item, LibEntry, LibFile, Order, Snapshot, Table, Variant } from '../../src/engine/index.ts';
import { builtinPacks } from '../../src/content/index.ts';
import { at, beginner, runDay, world } from '../engine/helpers.ts';
import type { Store } from '../../src/store/store.ts';
import { dump, everything, failAt, newDevice, openApp, plain } from './device.ts';
import { entry, file, madeUpWord, manyEntries } from './lib.ts';
import { createFeeder } from '../../src/ui/feed.ts';
import { changedSince } from '../../src/store/store.ts';

const DAY = 21_000;
const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
const attrs: Record<string, AttrValue> = { freq: { v: '5', by: 'source', src: 'COCA' }, register: { v: '격식', by: 'user' } };
const deck: Deck = { id: 'd1', name: '시험', kind: 'words', on: true, order: 0, createdDay: DAY, query: { lang: 'en', attrs: { toefl: ['High'] } }, sort: ['priority', 'file'], targetDay: DAY + 90 };
const item: Item = { id: 'en:bank1:uw', rev: 1, kind: 'word', lemma: 'bank', ko: '은행', by: 'library', lang: 'en', attrs, extra: { en: 'a place for money' } };
const variant: Variant = { id: 'v:en:bank1:uw:1', item: item.id, text: 'He went to the bank.', ko: '', r: [[15, 19]], origin: 'user' };

test('덱이 없거나 꺼져 있으면 하루는 전과 같고, 낱말 덱을 켜면 낱말 확인이 들어온다', () => {
  const w = world(builtinPacks);
  const learner = beginner(new Set());
  for (const n of [0, 1, 2, 3]) runDay(w, DAY + n, learner);
  const c = at(DAY + 4);
  const row: LibEntry = { ...entry('badoki'), upload: 'u1', n: 0 };
  const more = (on: boolean): Snapshot => ({ ...w.s, decks: [{ ...deck, on }], feed: { d1: [row] }, counts: { d1: { total: 1, unseen: 1 } }, uploads: [] });
  assert.ok(startDay(w.s, c).screens.length > 0, '비교할 것이 있다');
  assert.deepEqual(plain(startDay(more(false), c)), plain(startDay(w.s, c)));
  assert.deepEqual(plain(homeSummary(more(false), c)), plain(homeSummary(w.s, c)));
  assert.deepEqual(plain(startPractice(more(true), w.log, {}, c)), plain(startPractice(w.s, w.log, {}, c)), '연습은 덱과 관계없다');

  const day = startDay(more(true), c);
  assert.deepEqual(day.check!.feed.map((e) => e.id), [row.id]);
  assert.equal(homeSummary(more(true), c).words!.name, deck.name);
});

test('항목, 예문, 덱의 변경은 카드와 한 번에 저장된다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const before = await everything(idb);
  const changes: Changes = {
    ...NOTHING, items: [item], variants: [variant], decks: [deck],
    cards: [{ itemId: item.id, dir: 'read', status: 'candidate', priority: 2, evidenceAt: [DAY], reps: 0, lapses: 0, shown: {} }],
  };
  const writes = 5; // 항목, 예문, 덱, 카드, 저장 번호
  for (let n = 1; n <= writes; n += 1) {
    const window = openApp(idb);
    await window.loadSnapshot();
    const restore = failAt(n, 'full');
    await assert.rejects(window.saveChanges(changes), { code: 'full' });
    restore();
    assert.deepEqual(await everything(idb), before, `${n}번째 쓰기`);
  }
  const done = failAt(0, 'full');
  await app.saveChanges(changes);
  assert.equal(done(), writes);
  const { snapshot } = await app.loadSnapshot();
  assert.deepEqual(plain(snapshot.items.find((i) => i.id === item.id)), plain(item));
  assert.deepEqual([plain(snapshot.variants), plain(snapshot.decks)], [plain([variant]), plain([deck])]);
  assert.equal(snapshot.cards[0]!.itemId, item.id);

  const { lang: _lang, ...bare } = item;
  await app.saveChanges({ ...NOTHING, items: [bare] });
  const count = await new Promise<number>((resolve) => {
    idb.open('cems').onsuccess = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      const request = db.transaction('items').objectStore('items').index('lang+lemma').count(['en', item.lemma]);
      request.onsuccess = () => { db.close(); resolve(request.result); };
    };
  });
  assert.equal(count, 1, '이미 있던 항목의 언어는 남는다');
});

test('백업에 자료실, 올린 파일, 덱의 자리가 있고 비어 있어도 남는다', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const first = JSON.parse((await app.exportBackup()).text);
  assert.deepEqual([first.content.library, first.state.decks, first.state.uploads], [[], [], []]);
  const other = openApp(newDevice(), { builtins: [] });
  assert.equal((await other.restoreBackup(JSON.stringify(first))).ok, true);
  const again = JSON.parse((await other.exportBackup()).text);
  assert.deepEqual([again.content, again.state], [first.content, first.state]);
});

test('이 자리가 생기기 전에 만든 백업도 복원된다', async () => {
  const text = readFileSync(new URL('./fixtures/backup-before-library.json', import.meta.url), 'utf8');
  const file = JSON.parse(text);
  assert.ok(!('library' in file.content) && !('decks' in file.state) && !('uploads' in file.state));
  const app = openApp(newDevice());
  await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, decks: [deck] });
  assert.deepEqual(await app.restoreBackup(text), { ok: true, exportedAt: '2027-07-01T12:00:00.000Z' });
  const { snapshot } = await app.loadSnapshot();
  assert.deepEqual(plain(snapshot.cards), plain(file.state.cards));
  assert.deepEqual(plain(snapshot.marks), plain(file.state.marks));
  assert.deepEqual(snapshot.decks, [], '전부 바꾸므로 지금의 덱도 남지 않는다');
  assert.deepEqual(plain(await app.logSince(0)), plain(file.log));
});

// ── 자료실 ──────────────────────────────────────────────

/** 자료실의 모든 행과 올린 파일. 줄의 순서는 뜻이 없다 */
async function shelf(app: Store): Promise<{ rows: LibEntry[]; uploads: object[] }> {
  const ids = [...Object.keys(await app.library.known('en')), ...Object.keys(await app.library.known('zh-TW'))].sort();
  return plain({ rows: await app.library.entries(ids), uploads: await app.library.uploads() });
}
const put = (app: Store, made: LibFile, when = 1) => app.library.saveLibFile(made, 100, 'aa', when);
const words = (o: Partial<DeckQuery> = {}): Deck => ({ ...deck, query: { lang: 'en', ...o }, sort: ['priority'] });

test('정리본을 두 번 넣으면 둘째는 더한 것도 바뀐 것도 없다', async () => {
  const app = openApp(newDevice());
  const made = file(manyEntries(60));
  assert.deepEqual(await put(app, made), { added: 60, changed: 0, same: 0 });
  const before = await shelf(app);
  assert.ok(before.rows.every((r) => r.clean && r.sum && r.upload === 'lib:en:시험 자료'));
  assert.deepEqual(await put(app, made), { added: 0, changed: 0, same: 60 });
  assert.deepEqual(await shelf(app), before);
});

test('고친 정리본: 바뀐 행만 판이 오르고, 없어진 행은 지워지고, 올라온 항목은 뜻만 따라간다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const [a, b, c] = [entry('badoki', { extra: { en: 'x' } }), entry('lumeno'), entry('pariso')];
  await put(app, file([a, b, c]));
  const up = [a, b].map((e) => promote({ ...e, upload: 'u', n: 0 }, '시험 자료', DAY));
  const cards: Changes['cards'] = [{ itemId: a.id, dir: 'read', status: 'candidate', priority: 2, evidenceAt: [DAY], srcRef: `v:${a.id}:1`, reps: 0, lapses: 0, shown: {} }];
  up[0]!.item.aliasOf = 'pack:item'; // 묶음의 항목으로 합쳐진 것
  await app.saveChanges({ ...NOTHING, items: up.map((u) => u.item), variants: up.flatMap((u) => u.variants), cards });

  const fixed = { ...a, ko: '고친 뜻', ex: [...a.ex, { text: 'My badoki broke again today.' }] };
  assert.deepEqual(await put(app, file([c, fixed]), 2), { added: 0, changed: 1, same: 1 });
  const { rows } = await shelf(app);
  assert.deepEqual(rows.map((r) => [r.lemma, r.rev, r.n, r.ko]), [['badoki', 2, 1, '고친 뜻'], ['pariso', 1, 0, 'pariso의 뜻']]);

  const { snapshot } = await app.loadSnapshot();
  const mine = snapshot.items.filter((i) => i.by === 'library');
  assert.deepEqual(mine.map((i) => [i.lemma, i.ko, i.rev, i.met, i.lang]), [['badoki', '고친 뜻', 2, DAY, 'en'], ['lumeno', 'lumeno의 뜻', 1, DAY, 'en']]);
  assert.deepEqual(mine.map((i) => i.aliasOf), ['pack:item', undefined]);
  assert.deepEqual(snapshot.variants.map((v) => v.id).sort(), [`v:${a.id}:1`, `v:${a.id}:2`, `v:${b.id}:1`]);
  assert.deepEqual(plain(snapshot.cards), plain(cards), '카드는 그대로');
  assert.ok(snapshot.items.filter((i) => i.by !== 'library').every((i) => !('lang' in i)));
  await app.saveSettings({ minutes: 30 }); // 가져오기는 하던 학습의 저장을 막지 않는다.
});

test("제외한 예문은 글을 따라간다: 고친 예문과 없어진 예문은 제외가 풀리고, 그대로인 예문은 자리가 바뀌어도 제외된 채다", async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const [bad, good, other] = ['The badoki are broken again.', 'My badoki works well now.', 'Two badoki stood by the door.'].map((text) => ({ text }));
  const row = (...ex: { text: string }[]) => file([entry('badoki', { ex })]);
  await put(app, row(bad!, good!, other!));
  const id = 'en:badoki:uw1';
  const { item, variants } = promote((await app.library.entries([id]))[0]!, '시험 자료', DAY);
  const flag = (n: number) => ({ sentenceRef: `v:${id}:${n}`, at: 1, kind: 'odd', resolved: false });
  await app.saveChanges({ ...NOTHING, items: [item], variants, flags: [flag(1), flag(2), flag(3), { ...flag(1), sentenceRef: 'pack/L1' }] });
  const out = async () => {
    const { snapshot } = await app.loadSnapshot();
    const live = new Set(snapshot.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
    assert.ok(live.has('pack/L1'), '묶음의 문장은 건드리지 않는다');
    return snapshot.variants.filter((v) => live.has(v.id)).map((v) => v.text);
  };
  assert.deepEqual(await out(), [bad!.text, good!.text, other!.text]);
  // 첫 예문은 고치고, 둘째와 셋째는 자리를 바꾸고
  await put(app, row({ text: 'The badoki is broken again.' }, other!, good!), 2);
  assert.deepEqual((await out()).sort(), [good!.text, other!.text].sort());
  // 둘째 자리의 예문을 뺐다가, 그 자리에 새 글이 들어온다
  await put(app, row({ text: 'The badoki is broken again.' }), 3);
  assert.deepEqual(await out(), []);
  await put(app, row({ text: 'The badoki is broken again.' }, { text: 'She painted her badoki blue.' }), 4);
  assert.deepEqual(await out(), []);
});

/** 저장소의 교체 문장. [ID, 글] */
const sentencesOf = async (app: Store, id: string) => (await app.loadSnapshot()).snapshot.variants.filter((v) => v.item === id).map((v) => [v.id, v.text]).sort();

test('지운 글에서 남긴 문장은 자료의 새 판이 지우지 않는다: 그 문장이 하나뿐인 복습한 카드는 새 판 뒤에도 물어본다', async () => {
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  // 둘째 뜻에는 예문이 없다. 첫 뜻과 ladder에는 있다
  const rows = (end = '') => file([entry('harbour'), entry('harbour', { sense: 2, ko: `품다${end}`, ex: [] }), entry('ladder', { ko: `사다리${end}` })]);
  await put(app, rows());
  const [bare, full] = ['en:harbour:uw2', 'en:ladder:uw1'];
  const text = 'She did not want to harbour a grudge against her brother after all these years.\n\nThe old ladder stood near the barn and nobody had used it for a very long time indeed.';
  const pack = planText(text, '시험 글', (await app.loadSnapshot()).snapshot, at(DAY)).packs[0]!;
  const lib = await app.library.entries([bare, full]);
  const up = lib.map((e) => promote(e, '', DAY));
  const spans = [{ item: bare, r: [[20, 27]] as [number, number][] }, { item: full, r: [[8, 14]] as [number, number][] }];
  await app.saveChanges({
    ...NOTHING, items: up.map((u) => u.item), variants: up.flatMap((u) => u.variants), settings: { courses: ['en.reading'] },
    packs: [{ ...pack, items: up.map((u) => u.item), lines: pack.lines.map((l, i) => ({ ...l, spans: [spans[i]!] })) }],
    cards: [bare, full].map((itemId, i) => ({ itemId, dir: 'read', status: 'active', evidenceAt: [DAY], srcRef: `${pack.id}/L${i + 1}`, reps: 2, lapses: 0, shown: {}, s: 3, d: 5, lastDay: DAY + 1, dueDay: DAY + 4 })),
  });
  await app.saveChanges(removeText((await app.loadSnapshot()).snapshot, pack.id, at(DAY + 2)));
  const kept = (id: string, line: number) => `v:${pack.id}/L${line}:${id}`;
  assert.deepEqual((await sentencesOf(app, bare)).map(([id]) => id), [kept(bare, 1)]);
  // ladder의 남긴 문장은 '문장 제외'했다
  await app.saveChanges({ ...NOTHING, flags: [{ sentenceRef: kept(full, 2), at: 1, kind: 'odd', resolved: false }] });

  assert.deepEqual(await put(app, rows(' 고침'), 2), { added: 0, changed: 2, same: 1 });
  const { snapshot } = await app.loadSnapshot();
  assert.deepEqual((await sentencesOf(app, bare)), [[kept(bare, 1), 'She did not want to harbour a grudge against her brother after all these years.']]);
  assert.deepEqual((await sentencesOf(app, full)).map(([id]) => id), [`v:${full}:1`, kept(full, 2)].sort());
  assert.deepEqual(snapshot.items.map((i) => i.ko).sort(), ['사다리 고침', '품다 고침'], '뜻은 따라간다');
  assert.deepEqual(snapshot.flags.map((f) => [f.sentenceRef, f.resolved]), [[kept(full, 2), false]], '남긴 문장의 제외도 그대로다');
  assert.deepEqual(startDay(snapshot, at(DAY + 4)).screens.flatMap((s) => s.targets.map((k) => k.split('|')[0])).sort(), [bare, full], '둘 다 물어본다');
});

test('자료를 지우고 고친 판을 받거나, 빠졌던 행이 고쳐져 돌아와도 이미 만난 말의 뜻과 예문이 따라간다', async () => {
  const id = 'en:ladder:uw1';
  const row = (ko: string, text: string) => entry('ladder', { ko, ex: [{ text }] });
  const [old, fixed] = [row('틀린 뜻', 'The ladder is old and broken.'), row('고친 뜻', 'The ladder was painted green.')];
  const seen = async (app: Store) => { const { snapshot } = await app.loadSnapshot(); const it = snapshot.items.find((i) => i.id === id)!; return [it.ko, it.met, it.aliasOf, (await sentencesOf(app, id)).map(([, text]) => text)]; };
  const start = async () => {
    const app = openApp(newDevice(), { builtins: [] });
    await app.loadSnapshot();
    await put(app, file([old, entry('badoki')]));
    const { item, variants } = promote((await app.library.entries([id]))[0]!, '시험 자료', DAY);
    await app.saveChanges({ ...NOTHING, items: [{ ...item, aliasOf: 'en:other:t1' }], variants });
    return app;
  };
  const want = ['고친 뜻', DAY, 'en:other:t1', ['The ladder was painted green.']];
  const a = await start();
  await a.library.removeUpload('lib:en:시험 자료');
  await put(a, file([fixed]), 2);
  assert.deepEqual(await seen(a), want);
  const b = await start();
  await put(b, file([entry('badoki')]), 2);
  assert.equal((await seen(b))[0], '틀린 뜻', '행이 빠지면 만난 말은 그대로 있다');
  await put(b, file([fixed, entry('badoki')]), 3);
  assert.deepEqual(await seen(b), want);
  // 0.4.0에서 이미 어긋난 채로 있는 기기: 자료실의 행은 새것인데 만난 말은 옛것이다. 같은 파일을 다시 받으면 맞는다
  const c = await start();
  const stale = (await c.loadSnapshot()).snapshot;
  await put(c, file([fixed]), 2);
  await c.saveChanges({ ...NOTHING, items: stale.items, variants: stale.variants });
  assert.deepEqual(await put(c, file([fixed]), 3), { added: 0, changed: 0, same: 1 });
  assert.deepEqual(await seen(c), want);
  // 엑셀도 같다
  const d = openApp(newDevice(), { builtins: [] });
  await d.loadSnapshot();
  await d.library.save(await upload(d, table(['ladder', '틀린 뜻', 'The ladder is old and broken.', 'B1'])));
  const mine = (await d.library.search('en', 'ladder', 1))[0]!;
  const up = promote(mine, 'a.xlsx', DAY);
  await d.saveChanges({ ...NOTHING, items: [up.item], variants: up.variants });
  await d.library.removeUpload((await d.library.uploads())[0]!.id);
  await d.library.save(await upload(d, table(['ladder', '고친 뜻', 'The ladder was painted green.', 'B1']), 'a.xlsx', 6));
  assert.deepEqual([(await d.loadSnapshot()).snapshot.items[0]!.ko, (await sentencesOf(d, mine.id)).map(([, text]) => text)], ['고친 뜻', ['The ladder was painted green.']]);
});

test('새 판에서 예문이 모두 빠진 행: 물을 다른 문장이 없으면 앞의 예문을 둔다', async () => {
  const id = 'en:ladder:uw1';
  const row = (...ex: string[]) => file([entry('ladder', { ko: `뜻 ${ex.length}`, ex: ex.map((text) => ({ text })) })]);
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await put(app, row('The ladder is old and broken.', 'He climbed the ladder twice.'));
  const { item, variants } = promote((await app.library.entries([id]))[0]!, '시험 자료', DAY);
  await app.saveChanges({ ...NOTHING, items: [item], variants });
  const before = await sentencesOf(app, id);
  await put(app, row(), 2);
  assert.deepEqual([await sentencesOf(app, id), (await app.loadSnapshot()).snapshot.items[0]!.ko], [before, '뜻 0']);
  // 지운 글에서 남긴 문장이 있으면 그것으로 묻는다
  await app.saveChanges({ ...NOTHING, variants: [{ id: `v:text/L1:${id}`, item: id, text: 'The ladder leaned on the wall.', ko: '', r: [[4, 10]], origin: 'user' }] });
  await put(app, row(), 3);
  assert.ok((await sentencesOf(app, id)).some(([v]) => v === `v:text/L1:${id}`));
});

const table = (...rows: string[][]): Table[] => [{ name: '낱말', rows: [['Word', 'Meaning', 'Example1', 'CEFR'], ...rows] }];
async function upload(app: Store, tables: Table[], name = 'a.xlsx', when = 5) {
  return planUpload(recognize(tables), tables, { lang: 'en', name, bytes: 1, sha256: 'bb', at: when, known: await app.library.known('en') });
}

test('번역과 판정이 붙은 새 파일: 이미 배우는 말의 문장에도 번역이 온다. 카드와 문장의 ID는 그대로이고, 사용자가 고친 번역과 제외는 남으며, 다른 뜻의 예문은 문장에서 빠진다', async () => {
  const lemmas = ['ladder', 'kettle', 'basket', 'candle'];
  const ex = (w: string) => [`The ${w} stood by the gate.`, `Nobody saw the ${w} fall.`, `A ${w} of another kind.`].map((text) => ({ text }));
  const old = file(lemmas.map((w) => entry(w, { ex: ex(w) })));
  const next = file(lemmas.map((w) => entry(w, { ex: ex(w).map((x, i) => ({ ...x, ko: `${w} 번역 ${i + 1}`, ai: true, ...(i === 0 && { dull: true }), ...(i === 2 && { bad: true, other: true as const, otherKo: '명사: 다른 뜻' }) })) })));
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await put(app, old);
  const load = async () => (await app.loadSnapshot()).snapshot;
  for (const w of lemmas.slice(0, 3)) await app.saveChanges(adopt(await load(), (await app.library.entries([`en:${w}:uw1`]))[0]!, at(DAY)));
  await app.saveChanges({ ...NOTHING, cards: (await load()).cards.map((k): Card => ({ ...k, status: 'active', s: 6, d: 5, reps: 1, lastDay: DAY, dueDay: DAY + 2, lastGrade: 3 })) }); // 처음 두 번은 처음 만난 문장으로 묻는다
  await app.saveChanges(fixLine(await load(), 'v:en:kettle:uw1:1', { ko: '내가 적은 번역' }, at(DAY)));
  await app.saveChanges({ ...NOTHING, flags: [{ sentenceRef: 'v:en:basket:uw1:2', at: 1, kind: 'odd', resolved: false }] });
  // 복습하던 하루가 열려 있는 채로 받는다
  let day = startDay(await load(), at(DAY + 2));
  await app.saveChanges(day.changes, { day });
  const before = await load();
  assert.ok(before.variants.every((v) => v.ko === '' || v.id === 'v:en:kettle:uw1:1') && day.screens.length === 3);
  await put(app, next, 2);
  const s = await load();
  assert.deepEqual(plain(s.cards), plain(before.cards));
  const line = (x: Snapshot, id: string) => x.variants.find((v) => v.id === id);
  assert.deepEqual([line(s, 'v:en:ladder:uw1:1')!.ko, line(s, 'v:en:ladder:uw1:1')!.dull, line(s, 'v:en:ladder:uw1:2')!.ko, line(s, 'v:en:ladder:uw1:3')], ['ladder 번역 1', true, 'ladder 번역 2', undefined]);
  assert.equal(line(s, 'v:en:kettle:uw1:1')!.ko, '내가 적은 번역');
  assert.deepEqual(plain(s.flags.map((f) => [f.sentenceRef, f.resolved, f.fix?.ko?.v, f.fix?.ko?.old, f.fix?.ko?.changed]).sort()), [['v:en:basket:uw1:2', false, null, null, null], ['v:en:kettle:uw1:1', true, '내가 적은 번역', 'kettle 번역 1', true]]);
  assert.equal(line(s, 'v:en:basket:uw1:2')!.ko, 'basket 번역 2');
  // 열려 있던 하루의 화면에도 번역이 온다
  day = applyToDay(day, changedSince(before, s));
  assert.deepEqual(day.screens.map((x) => x.sentence.ko).sort(), ['basket 번역 1', 'ladder 번역 1', '내가 적은 번역']);
  // 찾기, 이름으로 읽기, 백업에 판정이 함께 온다
  const [row] = await app.library.search('en', 'candle', 5);
  assert.deepEqual(row!.ex[2], { text: 'A candle of another kind.', ko: 'candle 번역 3', ai: true, bad: true, other: true, otherKo: '명사: 다른 뜻' });
  const moved = openApp(newDevice(), { builtins: [] });
  await moved.loadSnapshot();
  assert.ok((await moved.restoreBackup((await app.exportBackup()).text)).ok);
  const there = (await moved.loadSnapshot()).snapshot;
  assert.deepEqual([plain(there.variants), (await moved.library.entries([row!.id]))[0]!.ex], [plain(s.variants), row!.ex]);
  assert.deepEqual((await app.library.quizRows(s, { lang: 'en', pos: [''], levels: [], n: 9 }, 1)).find((e) => e.lemma === 'candle')!.ex, row!.ex);
});


test('목록에서 모른다고 누른 말은 덱의 어디에 있든 새 단어의 맨 앞에 누른 차례로 온다: 하루, 플래시카드. 수는 그대로이고, 만난 말과 지운 말은 빠지며, 목록에는 다시 나오지 않는다. 한 저녁에 600개를 가를 수 있다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await put(app, file(Array.from({ length: 700 }, (_, i) => entry(madeUpWord(i)))));
  await app.saveChanges({ ...NOTHING, decks: [{ ...words(), sort: ['file'] }], settings: { minutes: 20 } });
  const load = async () => { const { snapshot: s } = await app.loadSnapshot(); return { ...s, ...(await createFeeder(app.library).load(s, at(DAY))) }; };
  const all = Array.from({ length: 700 }, (_, i) => `en:${madeUpWord(i)}:uw1`);
  const first = [all[650]!, all[5]!, all[300]!];
  const plainDeck = await load();
  await app.saveChanges({ ...NOTHING, decks: [{ ...plainDeck.decks![0]!, first }] });
  let s: Snapshot = await load();
  assert.deepEqual(s.feed![deck.id]!.slice(0, 6).map((e) => e.id), [...first, all[0], all[1], all[2]]);
  assert.deepEqual(plain(s.status), plain(plainDeck.status));
  assert.deepEqual(startPart(s, null, 'words:en', at(DAY))!.check!.feed.slice(0, 4).map((e) => e.id), [...first, all[0]]);
  const want = flashWant(s, { lang: 'en', fresh: true, deck: deck.id }, 10)!;
  assert.deepEqual((await app.library.flashRows(s, want)).map((e) => e.id), [...first, ...all.slice(0, 5), all[6], all[7]]);
  assert.equal(await app.library.flashCount(s, want), 700);
  await app.saveChanges(adopt(s, (await app.library.entries([first[0]!]))[0]!, at(DAY)));
  await app.saveChanges(hideWord(await load(), first[2]!, at(DAY), (await app.library.entries([first[2]!]))[0]));
  assert.deepEqual((await load()).feed![deck.id]!.slice(0, 2).map((e) => e.id), [first[1], all[0]]);

  // 덱이 끝날 때까지 이어 가른다. 쪽마다 셋을 누른다. 넘긴 말도 누른 말도 다시 나오지 않는다
  await app.saveChanges({ ...NOTHING, decks: [{ ...plainDeck.decks![0]!, first: [] }] });
  const seen: string[] = [];
  const tapped: string[] = [];
  for (let n = 0; n < 100; n += 1) {
    s = await load();
    const page = sortPage(s, deck.id).map((e) => e.id);
    if (!page.length) break;
    assert.ok(page.every((x) => !seen.includes(x)), `${n}쪽`);
    seen.push(...page);
    tapped.push(...page.slice(0, 3));
    await app.saveChanges(sortWords(s, deck.id, page, page.slice(0, 3), at(DAY, n * 20), 12));
  }
  assert.equal(seen.length, 698, '만난 말과 지운 말을 뺀 모두를 한 번씩');
  s = await load();
  assert.deepEqual([s.feed![deck.id]!.slice(0, 60).map((e) => e.id), s.decks![0]!.first], [tapped.slice(0, 60), tapped]);
});

test('깨진 문장의 자리에 새 문장이 온 파일: 그 문장으로 배우던 카드는 기억 그대로 새 문장과 번역을 보인다. 사용자가 고친 문장은 고친 대로다', async () => {
  const [bad, fine] = [(w: string) => `The ${w} it was broken of.`, (w: string) => `Nobody saw the ${w} fall.`];
  const lemmas = ['ladder', 'kettle', 'basket'];
  const old = file(lemmas.map((w) => entry(w, { ex: [{ text: bad(w) }, { text: fine(w) }] })));
  const next = file(lemmas.map((w) => entry(w, { ex: [{ text: `A new ${w} stood in the hall.`, ko: `${w}: 새 번역`, ai: true }, { text: fine(w), ko: `${w}: 번역` }] })));
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await put(app, old);
  const load = async () => (await app.loadSnapshot()).snapshot;
  for (const w of lemmas) await app.saveChanges(adopt(await load(), (await app.library.entries([`en:${w}:uw1`]))[0]!, at(DAY)));
  await app.saveChanges({ ...NOTHING, cards: (await load()).cards.map((k): Card => ({ ...k, status: 'active', s: 6, d: 5, reps: 1, lastDay: DAY, dueDay: DAY + 2, lastGrade: 3 })) });
  await app.saveChanges(fixLine(await load(), 'v:en:kettle:uw1:1', { text: 'The kettle was broken by the cat.', ko: '고양이가 깼다.' }, at(DAY)));
  const before = await load();
  assert.ok(before.cards.every((k) => /:1$/.test(k.srcRef!)));
  await put(app, next, 2);
  const s = await load();
  assert.deepEqual(plain(s.cards.map(({ srcRef: _s, ...k }) => k)), plain(before.cards.map(({ srcRef: _s, ...k }) => k)), '기억은 그대로다');
  const shown = Object.fromEntries(startDay(s, at(DAY + 2)).screens.map((x) => [x.targets[0]!.split(':')[1], [x.sentence.text, x.sentence.ko]]));
  assert.deepEqual(shown, { ladder: ['A new ladder stood in the hall.', 'ladder: 새 번역'], kettle: ['The kettle was broken by the cat.', '고양이가 깼다.'], basket: ['A new basket stood in the hall.', 'basket: 새 번역'] });
  assert.ok(!s.variants.some((v) => v.text === bad('ladder') || v.text === bad('basket')), '깨진 문장은 남지 않는다');
});

test('깨졌거나 다른 뜻이라고 판정된 문장으로 배우던 카드: 쓸 다른 예문이 있으면 그 문장으로 묻고, 없으면 있던 문장으로 묻는다', async () => {
  const texts = (w: string) => [`The ${w} it was broken of.`, `A dull ${w} here.`, `Nobody saw the ${w} fall.`];
  const made = (judged: boolean) => file(['ladder', 'kettle', 'basket'].map((w, i) => entry(w, { ex: texts(w).slice(0, w === 'basket' ? 1 : 3).map((text, k) => ({ text, ...(judged && k === 0 && { bad: true, ...(i === 1 && { other: true as const, otherKo: '다른 뜻' }) }), ...(judged && k === 1 && { dull: true as const }) })) })));
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await put(app, made(false));
  const load = async () => (await app.loadSnapshot()).snapshot;
  for (const w of ['ladder', 'kettle', 'basket']) await app.saveChanges(adopt(await load(), (await app.library.entries([`en:${w}:uw1`]))[0]!, at(DAY)));
  await app.saveChanges({ ...NOTHING, cards: (await load()).cards.map((k): Card => ({ ...k, status: 'active', s: 6, d: 5, reps: 1, lastDay: DAY, dueDay: DAY + 2, lastGrade: 3 })) });
  await put(app, made(true), 2);
  const shown = Object.fromEntries(startDay(await load(), at(DAY + 2)).screens.map((x) => [x.targets[0]!.split(':')[1], x.sentence.text]));
  assert.deepEqual(shown, { ladder: texts('ladder')[2], kettle: texts('kettle')[2], basket: texts('basket')[0] });
});

test('낱말 확인의 단추 넷과 목록: 아는 말 확인의 카드, 넘긴 말, 단추마다의 수가 저장소, 새 자료, 백업, 학습 기록 지우기를 지난다. 한 낱말 뒤로를 저장하면 답하기 전과 같다', async () => {
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  const list = (more: string) => file(Array.from({ length: 40 }, (_, i) => entry(madeUpWord(i), { ko: `뜻 ${i}${more}`, attrs: { priority: 'P1' }, by: { priority: 'calc' } })));
  await put(app, list(''));
  await app.saveChanges({ ...NOTHING, decks: [{ ...words(), targetDay: DAY + 3 }], settings: { minutes: 60 } });
  const fed = async (day: number): Promise<Snapshot> => { const { snapshot: s } = await app.loadSnapshot(); return { ...s, ...(await createFeeder(app.library).load(s, at(day))) }; };
  let [day, n] = [startPart(await fed(DAY), null, 'words:en', at(DAY))!, 0];
  await app.saveChanges(day.changes, { day });
  const say = async (e: object) => { const next = dispatch(day, { ...e, at: day.seq } as DayEvent, at(DAY, n += 1)); assert.notEqual(next, day, JSON.stringify(e)); day = next; await app.saveChanges(day.changes, { day }); };
  for (const g of [1, 2, 3, 4] as const) {
    const before = await everything(idb, []);
    await say({ type: 'check', known: g > 1, g });
    await say({ type: 'checkBack' });
    const after = await everything(idb, []);
    for (const name of ['cards', 'items', 'variants', 'marks'] as const) assert.deepEqual(after.loaded.snapshot[name], before.loaded.snapshot[name], `${g} ${name}`);
    await say({ type: 'check', known: g > 1, g });
  }
  // 목록(아는 단어 먼저 빼기): 누르지 않은 말은 넘김, 누른 말은 만나지 않은 채 덱에 적힌다
  const page = sortPage(await fed(DAY), deck.id, 10).map((e) => e.id);
  await app.saveChanges(sortWords(await fed(DAY), deck.id, page, [page[2]!], at(DAY, 500)));
  const s = (await app.loadSnapshot()).snapshot;
  const id = (k: number) => day.check!.feed[k]!.id;
  assert.deepEqual([s.cards.find((c) => c.itemId === id(2))!.probe, s.cards.some((c) => c.itemId === id(3)), s.items.find((it) => it.id === id(4))!.passed, s.items.filter((it) => it.passed === DAY).length, s.decks![0]!.first, s.items.some((it) => it.id === page[2])], [DAY, false, DAY, 9, [page[2]], false]);
  assert.deepEqual(s.days.at(-1)!.checkBy, day.record.checkBy);
  // 새 자료를 받아도 넘긴 말은 넘긴 말이고, 확인에 뽑힌 날도 남는다
  await app.saveChanges({ ...NOTHING, items: [{ ...s.items.find((it) => it.id === id(5))!, probed: DAY + 30 }] });
  await put(app, list(' 새 판'), 2);
  const next = (await app.loadSnapshot()).snapshot;
  const flags = (x: Snapshot) => plain(x.items.map((it) => [it.id, it.passed, it.probed, it.met]).sort());
  const wanted = plain(s.items.map((it) => [it.id, it.passed, it.id === id(5) ? DAY + 30 : it.probed, it.met]).sort());
  assert.deepEqual(flags(next), wanted);
  assert.ok(next.items.every((it) => / 새 판$/.test(it.ko)));
  assert.deepEqual(plain(next.cards), plain(s.cards));
  const moved = openApp(newDevice(), { builtins: [] });
  await moved.loadSnapshot();
  assert.ok((await moved.restoreBackup((await app.exportBackup()).text)).ok);
  const there = (await moved.loadSnapshot()).snapshot;
  assert.deepEqual([flags(there), plain(there.cards), plain(there.days)], [wanted, plain(next.cards), plain(next.days)]);
  // 학습 기록을 지우면 넘긴 말도 다시 새 단어다. 문장을 더해 남는 말에도 넘김이 남지 않는다
  await app.saveChanges(addSentence(next, id(4), { text: `Here is a ${day.check!.feed[4]!.lemma}.` }, at(DAY + 1)));
  await (await app.prepareErase('records')).erase();
  const fresh = (await app.loadSnapshot()).snapshot;
  assert.deepEqual(fresh.items.map((it) => [it.id, it.passed, it.probed]), [[id(4), undefined, undefined]]);
  assert.ok(fresh.cards.every((c) => c.probe === undefined));
});

test('원본에서 한 행으로 합친 두 뜻: 없어진 쪽을 배우고 있었으면 합친 행의 말이 카드를 이어받는다. 덱은 그 말을 새 단어로 또 내지 않고, 하던 하루도 이어진다', async () => {
  const row = (lemma: string, sense: number, ko: string) => entry(lemma, { sense, ko, ex: [{ text: `The ${lemma} number ${sense} is old.`, ko: '지어낸 번역' }] });
  const words1 = ['ladder', 'kettle', 'basket', 'candle', 'pillow'];
  const old = file([...words1.flatMap((w) => [row(w, 1, `${w} 하나`), row(w, 2, `${w} 둘`)]), entry('ribbon')]);
  const merged = Object.fromEntries(words1.map((w) => [`en:${w}:uw2`, `en:${w}:uw1`]));
  const next = file([...words1.map((w) => row(w, 1, `${w} 하나, 둘`)), entry('ribbon')], { merged: { ...merged, 'en:ribbon:uw2': 'en:없는 행:uw1' } });
  const card = (itemId: string, reps: number) => ({ itemId, dir: 'read' as const, status: 'active' as const, evidenceAt: [DAY], reps, lapses: 1, shown: {}, s: reps * 2, d: 5, lastDay: DAY, dueDay: DAY + 3, lastGrade: 3 as const, srcRef: `v:${itemId}:1` });
  const make = async () => {
    const app = openApp(newDevice(), { builtins: [] });
    await app.loadSnapshot();
    await put(app, old);
    const meet = async (id: string) => { const [e] = await app.library.entries([id]); const { cards: _c, ...rest } = adopt((await app.loadSnapshot()).snapshot, e!, at(DAY)); await app.saveChanges({ ...rest, cards: [] }); };
    // 사다리: 없어질 쪽만. 주전자: 둘 다(없어질 쪽을 더 많이). 바구니: 둘 다(남을 쪽을 더 많이). 양초: 없어질 쪽을 알았음으로 만남. 베개: 없어질 쪽을 지움
    for (const id of ['en:ladder:uw2', 'en:kettle:uw1', 'en:kettle:uw2', 'en:basket:uw1', 'en:basket:uw2', 'en:candle:uw2', 'en:pillow:uw2']) await meet(id);
    await app.saveChanges({ ...NOTHING, decks: [{ ...words(), sort: ['file'] }], cards: [card('en:ladder:uw2', 6), card('en:kettle:uw1', 2), card('en:kettle:uw2', 5), card('en:basket:uw1', 7), card('en:basket:uw2', 3), card('en:pillow:uw2', 4)], marks: [{ itemId: 'en:ladder:uw2', at: 1, star: true }] });
    await app.saveChanges(hideWord((await app.loadSnapshot()).snapshot, 'en:pillow:uw2', at(DAY)));
    return app;
  };
  const fed = async (app: Store, day: number): Promise<Snapshot> => { const { snapshot: s } = await app.loadSnapshot(); return { ...s, ...(await createFeeder(app.library).load(s, at(day))) }; };
  const cards = (s: Snapshot) => Object.fromEntries(s.cards.map((c) => [`${c.itemId}|${c.dir}`, c.reps]));

  const app = await make();
  const start = (await app.loadSnapshot()).snapshot;
  await put(app, next, 2);
  const s = await fed(app, DAY + 4);
  assert.deepEqual(cards(s), { 'en:ladder:uw1|read': 6, 'en:kettle:uw1|read': 5, 'en:basket:uw1|read': 7, 'en:pillow:uw2|read': 4 });
  const { itemId: _i, ...memory } = s.cards.find((c) => c.itemId === 'en:ladder:uw1')!;
  assert.deepEqual(plain({ itemId: 'en:ladder:uw2', ...memory }), plain(start.cards.find((c) => c.itemId === 'en:ladder:uw2')));
  assert.equal(s.items.find((it) => it.id === 'en:ladder:uw1')!.ko, 'ladder 하나, 둘');
  assert.ok(s.marks.some((m) => m.itemId === 'en:ladder:uw1' && m.star));
  assert.deepEqual(s.feed![deck.id]!.map((e) => e.id), ['en:pillow:uw1', 'en:ribbon:uw1'], '배우던 말과 알았음이라 한 말은 새 단어가 아니다. 한쪽을 지운 말의 남은 뜻은 새 단어다');
  // 기한인 날에 한 번씩만 묻는다
  assert.deepEqual(startDay(s, at(DAY + 4)).screens.flatMap((x) => x.targets).sort(), ['en:basket:uw1|read', 'en:kettle:uw1|read', 'en:ladder:uw1|read']);
  // 다시 받아도 그대로이고, 풀 수 있다
  await put(app, next, 3);
  const again = (await app.loadSnapshot()).snapshot;
  assert.deepEqual([cards(again), plain(again.marks.length)], [cards(s), s.marks.length]);
  const free = unmergeWord(again, 'en:ladder:uw2', at(DAY + 1));
  assert.ok('cards' in free);
  await app.saveChanges(free);
  assert.equal(cards((await app.loadSnapshot()).snapshot)['en:ladder:uw2|read'], 6);

  // 합친 것을 모르던 앱(0.10.0)이 그 파일을 먼저 받아 합친 행의 카드가 따로 생긴 뒤에도 된다
  const late = await make();
  const { merged: _m, ...unknown } = next;
  await put(late, unknown, 2);
  await late.saveChanges({ ...NOTHING, items: [promote((await late.library.entries(['en:ladder:uw1']))[0]!, '시험 자료', DAY).item], cards: [card('en:ladder:uw1', 1)] });
  await put(late, next, 3);
  assert.deepEqual(cards((await late.loadSnapshot()).snapshot), cards(s));

  // 하던 하루: 앱처럼 차이를 접고 마친다. 옮겨 간 카드는 다음 날 묻는다
  const busy = await make();
  let day = startDay(await fed(busy, DAY + 4), at(DAY + 4));
  await busy.saveChanges(day.changes, { day });
  const before = (await busy.loadSnapshot()).snapshot;
  await put(busy, next, 2);
  day = applyToDay(day, changedSince(before, (await busy.loadSnapshot()).snapshot));
  await busy.saveChanges(NOTHING, { day });
  for (let n = 1; day.phase !== 'done' && n < 60; n += 1) {
    const event = checkOf(day) ? { type: 'check' as const, known: false } : { type: 'review' as const, missed: [], replayed: false };
    const more = dispatch(day, { ...event, at: day.seq } as DayEvent, { ...at(DAY + 4), ms: at(DAY + 4).ms + n * 9000 });
    if (more === day) break;
    day = more;
    await busy.saveChanges(day.changes, { day });
  }
  assert.deepEqual([day.phase, day.struck ?? []], ['done', []]);
  const after = cards((await busy.loadSnapshot()).snapshot);
  for (const [k, reps] of Object.entries(cards(s))) assert.ok(after[k]! >= reps, `${k} ${after[k]}`);
  assert.ok(!Object.keys(after).some((k) => /uw2/.test(k) && !/pillow/.test(k)), Object.keys(after).join(' '));
  const tomorrow = startDay(await fed(busy, DAY + 5), at(DAY + 5));
  const asked = tomorrow.screens.flatMap((x) => x.targets);
  assert.deepEqual([...new Set(asked)].length, asked.length);
});

test('엑셀: 정리본에 있는 행은 덮지 못하고, 다시 올리면 같음·바뀜·없어짐이 맞는다', async () => {
  const app = openApp(newDevice());
  await put(app, file([entry('badoki')]));
  const clean = (await shelf(app)).rows[0];
  const first = table(['badoki', '다른 뜻', 'I lost my badoki in the park.', 'C2'], ['lumeno', '뜻', 'We found a lumeno in the box.', 'B1'], ['parisu', '뜻', 'Keep the parisu dry and warm.', '']);
  const plan = await upload(app, first);
  assert.deepEqual([plan.counts.added, plan.counts.skipped, plan.problems[0]!.kind], [2, 1, 'in-clean']);
  await app.library.save(plan);
  assert.deepEqual((await shelf(app)).rows.find((r) => r.lemma === 'badoki'), clean);

  const again = await upload(app, first);
  assert.deepEqual([again.counts.added, again.counts.changed, again.counts.same, again.removed], [0, 0, 2, []]);
  const second = await upload(app, table(['lumeno', '새 뜻', 'We found a lumeno in the box.', 'B1']), 'a.xlsx', 6);
  assert.deepEqual([second.counts.changed, second.removed], [1, ['en:parisu:uw1']]);
  await app.library.save(second);
  assert.deepEqual((await shelf(app)).rows.map((r) => [r.lemma, r.rev, r.ko]), [['badoki', 1, 'badoki의 뜻'], ['lumeno', 2, '새 뜻']]);
  assert.deepEqual((await app.library.uploads()).map((u) => u.id), ['lib:en:시험 자료', 'up:en:a.xlsx'], '올린 순서');
});

test('두 언어가 든 엑셀은 함께 저장되거나 전혀 저장되지 않는다', async () => {
  const app = openApp(newDevice());
  const en = await upload(app, table(['lumeno', '뜻', 'We found a lumeno in the box.', 'B1']));
  const zhTables: Table[] = [{ name: '중국어', rows: [['Traditional_CH', 'Pinyin', 'Meaning_KO', 'Example_CH'], ['雨傘', 'yǔsǎn', '우산', '外面下雨你帶雨傘了嗎？']] }];
  const zh = planUpload(recognize(zhTables), zhTables, { lang: 'zh-TW', name: 'a.xlsx', bytes: 1, sha256: 'bb', at: 5, known: {} });
  assert.deepEqual([en.counts.added, zh.counts.added], [1, 1]);
  const restore = failAt(3, 'full'); // 영어의 행, 올린 파일, 중국어의 행
  await assert.rejects(app.library.save(en, zh), { code: 'full' });
  restore();
  assert.deepEqual(await shelf(app), { rows: [], uploads: [] });
  await app.library.save(en, zh);
  assert.deepEqual((await shelf(app)).rows.map((r) => r.lemma), ['lumeno', '雨傘']);
});

test('올린 파일마다 지금 자료실에 있는 행의 수가 함께 온다. 파일의 줄 수나 백업에 적힌 수가 아니다', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  await put(app, file([entry('badoki'), entry('lumeno')]));
  await app.library.save(await upload(app, table(['badoki', '다른 뜻', 'I lost my badoki in the park.', ''], ['parisu', '뜻', 'Keep the parisu dry and warm.', ''])));
  const counts = async () => (await app.loadSnapshot()).snapshot.uploads!.map((u) => [u.id, u.stored]);
  assert.deepEqual(await counts(), [['lib:en:시험 자료', 2], ['up:en:a.xlsx', 1]]);
  await put(app, file([entry('badoki'), entry('lumeno'), entry('parisu')]), 9);
  assert.deepEqual(Object.fromEntries(await counts()), { 'lib:en:시험 자료': 3, 'up:en:a.xlsx': 0 }, '다른 파일이 가져간 행은 세지 않는다');
  assert.ok(!(await app.exportBackup()).text.includes('"stored"'));
});

test('미리 보기를 띄워 둔 사이 다른 창이 정리본을 넣어도 정리본이 이긴다', async () => {
  const idb = newDevice();
  const [app, other] = [openApp(idb), openApp(idb)];
  await app.library.save(await upload(app, table(['lumeno', '엑셀의 뜻', 'We found a lumeno in the box.', ''])));
  const plan = await upload(app, table(['badoki', '엑셀의 뜻', 'I lost my badoki in the park.', '']));
  assert.deepEqual([plan.counts.added, plan.removed], [1, ['en:lumeno:uw1']]);
  await put(other, file([entry('badoki'), entry('lumeno')]));
  await app.library.save(plan);
  assert.deepEqual((await shelf(app)).rows.map((r) => r.ko), ['badoki의 뜻', 'lumeno의 뜻']);
});

test('정리본이 엑셀의 행을 대신하고, 올린 파일을 지우면 그 행만 없어진다', async () => {
  const app = openApp(newDevice());
  await app.library.save(await upload(app, table(['badoki', '뜻', 'I lost my badoki in the park.', ''], ['lumeno', '뜻', 'We found a lumeno in the box.', ''])));
  assert.deepEqual(await put(app, file([entry('badoki')])), { added: 0, changed: 1, same: 0 });
  assert.deepEqual((await shelf(app)).rows.map((r) => [r.lemma, r.clean ?? false]), [['badoki', true], ['lumeno', false]]);
  await app.library.removeUpload('up:en:a.xlsx');
  assert.deepEqual((await shelf(app)).rows.map((r) => r.lemma), ['badoki']);
  assert.deepEqual((await app.library.uploads()).map((u) => u.id), ['lib:en:시험 자료']);
});

test('members와 facets는 행을 하나씩 엔진의 matchTags로 가린 것과 같다', async () => {
  const app = openApp(newDevice());
  await put(app, file(manyEntries(400)));
  await put(app, file(manyEntries(40, 'zh-TW'), { lang: 'zh-TW' }), 2);
  await app.library.save(await upload(app, table(['zzword', '뜻', 'This is a zzword for you all.', 'B2'])));
  // 빈도의 단계는 행의 토막에 없다. 파일이 적지 않았으면 z에서 온다
  const rows = (await shelf(app)).rows.map((r) => { const f = r.attrs.freq ? undefined : freqOf(r.lang, r.z); return f ? { ...r, tags: [...r.tags, `freq:${f}`, `freq!:${f}`] } : r; });
  const queries: DeckQuery[] = [
    { lang: 'en', attrs: { freq: ['1', '4'] } }, { lang: 'zh-TW', attrs: { freq: ['4'] }, sure: true }, { lang: 'en', attrs: { freq: ['2'], priority: ['P1'] }, not: ['freq:없는 값'] }, { lang: 'en', attrs: { freq: ['K2'] } },
    { lang: 'en' }, { lang: 'zh-TW' }, { lang: 'en', attrs: { priority: ['P1'] } }, { lang: 'en', attrs: { priority: ['P1', 'P2'], list: ['시험'] } },
    { lang: 'en', attrs: { cefr: ['B2'] } }, { lang: 'en', attrs: { cefr: ['B2', 'C1'] }, sure: true }, { lang: 'en', kind: ['expr'], sheet: ['idiom'], not: ['tw:other'] },
    { lang: 'en', sheet: ['word', 'idiom'], attrs: { register: ['격식'], cefr: [] } }, { lang: 'en', upload: ['up:en:a.xlsx'] }, { lang: 'en', attrs: { cefr: ['없는 값'] } },
  ];
  for (const q of queries) {
    const own = rows.filter((r) => matchTags(r.tags, q) && (!q.upload || q.upload.includes(r.upload)));
    const usable = own.filter((r) => r.ex.length);
    const got = await app.library.members({ ...deck, query: q });
    assert.deepEqual([[...got.ids].sort(), got.noExample], [usable.map((r) => r.id), own.length - usable.length], JSON.stringify(q));
    assert.deepEqual(got.keys, got.ids.map((id) => rows.find((r) => r.id === id)!.key));

    const facets = await app.library.facets(q);
    for (const [name, values] of Object.entries(facets)) {
      const others: DeckQuery = name === 'kind' ? { ...q, kind: undefined } : name === 'sheet' ? { ...q, sheet: undefined } : { ...q, attrs: { ...q.attrs, [name]: [] } };
      const base = rows.filter((r) => r.ex.length && matchTags(r.tags, others) && (!q.upload || q.upload.includes(r.upload)));
      for (const [value, n] of Object.entries(values)) {
        assert.deepEqual(n, { all: base.filter((r) => r.tags.includes(`${name}:${value}`)).length, sure: base.filter((r) => r.tags.includes(`${name}!:${value}`)).length }, `${JSON.stringify(q)} ${name}:${value}`);
      }
    }
  }
  const { cefr, list } = await app.library.facets({ lang: 'en' });
  assert.ok(cefr!.B2!.all > cefr!.B2!.sure && cefr!.B2!.sure > 0 && list!.시험!.all > 0);
  assert.equal((await app.library.members({ ...deck, query: undefined })).ids.length, 0);
});

test('덱의 낱말마다의 급수: 덱의 조건에 쓴 것, 없으면 중국어는 TOCFL(없는 덱은 HSK), 영어는 CEFR. 필터가 쓰는 모양이고 순서는 ids와 같다', async () => {
  const app = openApp(newDevice());
  await put(app, file(manyEntries(60)));
  const zh = (lemma: string, attrs: Record<string, string>, kind: 'word' | 'expr' = 'word') => entry(lemma, { lang: 'zh-TW', attrs, kind, by: { tocfl: 'source', hsk: 'source' }, ex: [{ text: `這是${lemma}。` }] });
  await put(app, file([zh('杯子', { tocfl: 'L1', hsk: '2' }), zh('書', { hsk: '1' }), zh('雨傘', { tocfl: 'L2|L3' }), zh('梯子', {}), zh('加油', { hsk: '3' }, 'expr')], { lang: 'zh-TW' }), 2);
  const levels = async (query: DeckQuery, sort?: string[]) => {
    const m = await app.library.members({ ...deck, query, sort });
    assert.equal(m.levels.length, m.ids.length);
    return m.keys.map((key, i) => `${key} ${m.levels[i]}`);
  };
  assert.deepEqual(await levels({ lang: 'zh-TW' }, ['file']), ['杯子 tocfl:L1', '書 ', '雨傘 tocfl:L2', '梯子 ', '加油 ']);
  assert.deepEqual(await levels({ lang: 'zh-TW', attrs: { hsk: ['1', '2', '3'] } }, ['file']), ['杯子 hsk:2', '書 hsk:1', '加油 hsk:3']);
  assert.deepEqual(await levels({ lang: 'zh-TW', attrs: { tocfl: ['L1'], hsk: ['2'] } }, ['file']), ['杯子 tocfl:L1']);
  assert.deepEqual(await levels({ lang: 'zh-TW', kind: ['expr'] }), ['加油 hsk:3']);
  assert.deepEqual(await levels({ lang: 'zh-TW', attrs: { tocfl: [] }, kind: ['expr'] }), ['加油 hsk:3'], '켠 값이 없는 조건은 조건이 아니다');
  const { rows } = await shelf(app);
  const m = await app.library.members({ ...deck, query: { lang: 'en' } });
  assert.deepEqual(m.levels, m.ids.map((id) => { const { cefr } = rows.find((r) => r.id === id)!.attrs; return cefr ? `cefr:${cefr}` : ''; }));
  assert.ok(new Set(m.levels).size === 7);
});

test('물은 중국어 단어의 글자가 든 행을 모두 준다: 뜻이 여럿인 말과 문형까지, 고친 읽기로, 필요한 칸만. 낱말 파일이 없으면 빈 목록', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const asked = parseWords('垃圾\n法國: 프랑스\nladder');
  assert.deepEqual(await app.library.readingsOf(asked), []);
  // 말마다 뜻이 셋인 2,700행에 모두 물은 글자가 있다: 천 행마다 나누어 읽으면 한 말의 행들이 갈라지고, 거기서 잃거나 두 번 세면 수가 달라진다
  const many = manyEntries(900, 'zh-TW').flatMap((e) => [1, 2, 3].map((sense) => entry(`${e.lemma}法`, { lang: 'zh-TW', read: 'x', sense, ex: [] })));
  const zh = (lemma: string, read: string, readCN?: string) => entry(lemma, { lang: 'zh-TW', read, ex: [], ...(readCN && { extra: { readCN, simp: '간체' } }) });
  await put(app, file([...many, zh('垃圾', 'lèsè', 'lājī'), zh('垃圾桶', 'lèsètǒng', 'lājītǒng'), zh('方法', 'fāngfǎ'), zh('國家', 'guójiā'), zh('杯子', 'bēizi'), zh('…法…', 'fǎ')], { lang: 'zh-TW' }));
  await put(app, file([entry('ladder'), entry('法 ladder')]), 2);
  const by = (list: { lemma: string }[]) => list.map((e) => e.lemma).sort();
  const got = await app.library.readingsOf(asked);
  const { rows } = await shelf(app);
  assert.deepEqual(by(got), by(rows.filter((r) => r.lang === 'zh-TW' && /[垃圾法國]/.test(r.lemma))));
  assert.equal(got.filter((e) => e.read === 'x').length, 2700);
  assert.deepEqual(got.find((e) => e.lemma === '垃圾桶'), { lemma: '垃圾桶', read: 'lèsètǒng', extra: { readCN: 'lājītǒng' } });
  assert.deepEqual(got.find((e) => e.lemma === '方法'), { lemma: '方法', read: 'fāngfǎ' });
  // 고친 읽기로 센다. 만난 적 없는 말이어도 같다
  const [row] = await app.library.lookup('zh-TW', ['國家']);
  await app.saveChanges(fixItem((await app.loadSnapshot()).snapshot, row!.id, { read: 'guójiá' }, at(DAY), row));
  assert.equal((await app.library.readingsOf(asked)).find((e) => e.lemma === '國家')!.read, 'guójiá');
  // 엔진이 표를 만든다: 垃圾의 대륙 읽기로 돌아온 답에 표시가 붙는다
  const sheet = readAnswer('垃圾 | lājī | 쓰레기 | |\n法國 | Fǎguó | 프랑스 | |', asked, mainlandReads(got));
  assert.deepEqual(sheet.answers.map((a) => [a.word, a.twCheck]), [['垃圾', '垃圾'], ['法國', undefined]]);
  assert.deepEqual(await app.library.readingsOf(parseWords('ladder')), [], '중국어 단어가 없으면 읽지 않는다');
});

test('열쇠가 천 개를 넘어도 단어를 찾는다: 여러 단어 표현만 한꺼번에 읽는다', async () => {
  const app = openApp(newDevice());
  const list = manyEntries(700);
  await put(app, file([...list, entry('give up', { kind: 'expr' }), entry('badoki', { sense: 2 })]));
  const keys = [...list.flatMap((e) => [e.key, `${e.key}s`]), 'give up'];
  assert.ok(keys.length > 1000);
  const found = await app.library.lookup('en', keys);
  assert.equal(new Set(found.map((e) => e.id)).size, found.length);
  assert.deepEqual(new Set(found.map((e) => e.key)), new Set([...list.map((e) => e.key), 'give up']));
});

test('플래시카드의 새 단어: 구분과 덱의 조건대로, 만나지 않았고 예문이 있는 것만, 덱의 순서로 고침을 입혀 준다. 저장소는 그대로다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const p = (lemma: string, priority: string, o: Parameters<typeof entry>[1] = {}) => entry(lemma, { attrs: { priority }, by: { priority: 'calc' }, ...o });
  const phrasal = { sheet: 'phrasalverb', kind: 'expr' as const };
  await put(app, file([p('ladder', 'P2'), p('kettle', 'P1'), p('basket', 'P1', { ex: [] }), p('candle', 'P1'), p('put off', 'P3', phrasal), p('hand in', 'P1', phrasal), p('look after', 'P2', phrasal), p('pillow', 'P1')]));
  const rows = async (query: Partial<DeckQuery>, n: number, id: string | null = null) => (await app.library.flashRows((await app.loadSnapshot()).snapshot, { query: { lang: 'en', ...query }, deck: id, n })).map((e) => e.lemma);
  assert.deepEqual(await rows({ sheet: ['phrasalverb'] }, 10), ['hand in', 'look after', 'put off'], '덱이 없으면 우선순위로');
  assert.deepEqual(await rows({ sheet: ['word'] }, 2), ['kettle', 'candle']);
  // 덱이 있으면 그 덱의 순서
  await app.saveChanges({ ...NOTHING, decks: [{ ...deck, query: { lang: 'en' }, sort: ['file'] }] });
  assert.deepEqual(await rows({ sheet: ['word'] }, 10, deck.id), ['ladder', 'kettle', 'candle', 'pillow'], '예문이 없는 바구니는 없다');
  // 만난 단어와, 대만에서 쓰지 않는 말로 적은 것은 빠진다. 고친 뜻으로 온다
  const one = async (lemma: string) => (await app.library.lookup('en', [lemma]))[0]!;
  await app.saveChanges(adopt((await app.loadSnapshot()).snapshot, await one('kettle'), at(DAY)));
  await app.saveChanges(fixItem((await app.loadSnapshot()).snapshot, (await one('candle')).id, { ko: '고친 뜻' }, at(DAY), await one('candle')));
  await app.saveChanges(fixItem((await app.loadSnapshot()).snapshot, (await one('pillow')).id, { tw: true }, at(DAY), await one('pillow')));
  const before = await everything(idb);
  const { snapshot } = await app.loadSnapshot();
  const got = await app.library.flashRows(snapshot, { query: { lang: 'en', sheet: ['word'] }, deck: null, n: 10 });
  assert.deepEqual(got.map((e) => [e.lemma, e.ko]), [['candle', '고친 뜻'], ['ladder', 'ladder의 뜻']]);
  assert.deepEqual([await app.library.flashRows(snapshot, null), await rows({ sheet: ['idiom'] }, 10)], [[], []]);
  assert.deepEqual(await everything(idb), before);
});

test('안 배운 단어의 수는 플래시카드의 행과 같은 규칙으로 센다: 구분, 덱의 조건, 만난 것, 사전에서 선택한 뜻, 시작한 대화의 말', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  await put(app, file(manyEntries(400)));
  await put(app, file([entry('杯', { lang: 'zh-TW', ex: [{ text: '一杯。' }] }), entry('雨傘', { lang: 'zh-TW', ex: [{ text: '我的雨傘。' }] })], { lang: 'zh-TW' }), 2);
  const queries: DeckQuery[] = [{ lang: 'en' }, { lang: 'en', sheet: ['idiom'] }, { lang: 'en', sheet: ['word'], attrs: { cefr: ['B2'] } }, { lang: 'en', sheet: ['word', 'idiom'], not: ['tw:other'] }, { lang: 'zh-TW' }, { lang: 'en', sheet: ['none'] }];
  const same = async () => {
    const { snapshot: s } = await app.loadSnapshot();
    const out: number[] = [];
    for (const query of queries) {
      const n = await app.library.flashCount(s, { query, deck: null, n: 10 });
      assert.equal(n, (await app.library.flashRows(s, { query, deck: null, n: 1e6 })).length, JSON.stringify(query));
      out.push(n);
    }
    return out;
  };
  const first = await same();
  assert.ok(first[0]! > 300 && first[1]! > 50 && first[2]! > 10);
  assert.deepEqual([first[4], first[5]], [2, 0]);
  const { snapshot } = await app.loadSnapshot();
  const [a, b, c] = await app.library.flashRows(snapshot, { query: { lang: 'en' }, deck: null, n: 3 });
  await app.saveChanges(adopt(snapshot, a!, at(DAY)));
  await app.saveChanges(fixItem(snapshot, b!.id, { tw: true }, at(DAY), b));
  await app.saveChanges({ ...NOTHING, items: [{ id: `en:${c!.key}:d1`, rev: 1, kind: 'word', lemma: c!.lemma, ko: '사전의 뜻', by: 'dict', lang: 'en' }] });
  // 시작한 대화에 든 말
  await app.saveChanges({ ...NOTHING, progress: [{ packId: builtinPacks[0]!.id, status: 'done', step: 'END', days: 5, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {} }] });
  const then = await same();
  assert.deepEqual([then[0], then[4]], [first[0]! - 3, 1]);
  assert.equal(await app.library.flashCount(snapshot, null), 0);
});

test('오답 보기의 재료: 구분과 품사마다 n개까지 앞의 급수부터, 고친 뜻으로. 숨긴 말과 합쳐진 말은 없고, 씨앗이 같으면 같은 행이다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  const POS = ['명사', '동사', '형용사, 명사', '전치사'];
  const en = manyEntries(400).map((e, i) => (e.kind === 'word' ? { ...e, pos: POS[i % 40 === 1 ? 3 : i % 3]! } : { ...e, tags: e.tags.map((t) => (t === 'sheet:idiom' && i % 10 ? 'sheet:phrasalverb' : t)) }));
  await put(app, file(en));
  await put(app, file(manyEntries(60, 'zh-TW').map((e) => ({ ...e, pos: '명사' })), { lang: 'zh-TW' }), 2);
  const load = async () => (await app.loadSnapshot()).snapshot;
  const levels = ['cefr:B1', 'cefr:B2'];
  const far = (e: { attrs: Record<string, string> }) => { const i = levels.indexOf(`cefr:${e.attrs.cefr}`); return i < 0 ? 2 : i; };
  const has = (e: { pos?: string }, pos: string) => (pos === '' ? !e.pos : (e.pos ?? '').split(', ').includes(pos));
  const want = { lang: 'en' as const, pos: ['명사', '동사', '전치사'], levels, n: 25 };
  const rows = await app.library.quizRows(await load(), want, 7);
  assert.equal(new Set(rows.map((e) => e.id)).size, rows.length);
  for (const pos of want.pos) {
    const all = en.filter((e) => has(e, pos));
    // 한 행이 두 품사에 들 수 있다('형용사, 명사'): 품사마다 앞의 급수부터 씨앗의 차례로 n개를 보고, 모두 들어 있는지
    const place = (e: { id: string }) => seedOf(`7:${e.id}`);
    const first = [...all].sort((a, b) => far(a) - far(b) || place(a) - place(b)).slice(0, want.n);
    for (const e of first) assert.ok(rows.some((r) => r.id === e.id), `${pos} ${e.id}`);
  }
  assert.ok(rows.every((e) => want.pos.some((pos) => has(e, pos))) && rows.length <= want.n * 3);
  assert.deepEqual((await app.library.quizRows(await load(), want, 7)).map((e) => e.id), rows.map((e) => e.id));
  assert.notDeepEqual((await app.library.quizRows(await load(), want, 8)).map((e) => e.id), rows.map((e) => e.id));
  // 품사가 없는 것은 구분으로 가른다
  for (const group of ['phrasal', 'expr'] as const) {
    const got = await app.library.quizRows(await load(), { ...want, pos: [''], n: 12, group: [group] }, 3);
    assert.ok(got.length === 12 && got.every((e) => groupOf(e) === group && !e.pos), group);
  }
  assert.equal((await app.library.quizRows(await load(), { ...want, pos: [''], n: 5, group: ['phrasal', 'expr'] }, 3)).length, 10, '짝마다 다섯');
  assert.deepEqual([await app.library.quizRows(await load(), null, 1), await app.library.quizRows(await load(), { ...want, pos: ['없는 품사'] }, 1)], [[], []]);
  assert.ok((await app.library.quizRows(await load(), { lang: 'zh-TW', pos: ['명사'], levels: [], n: 9 }, 1)).every((e) => e.lang === 'zh-TW'));
  // 숨긴 말, 다른 말로 합쳐진 말, 고친 뜻
  const [hidden, joined, into, mine] = rows;
  for (const e of [joined!, into!]) await app.saveChanges(adopt(await load(), e, at(DAY)));
  await app.saveChanges(hideWord(await load(), hidden!.id, at(DAY), hidden));
  const ch = mergeWords(await load(), joined!.id, into!.id, at(DAY));
  assert.ok('cards' in ch);
  await app.saveChanges(ch);
  await app.saveChanges(fixItem(await load(), mine!.id, { ko: '고친 뜻' }, at(DAY), mine));
  const next = await app.library.quizRows(await load(), want, 7);
  assert.ok(!next.some((e) => e.id === hidden!.id || e.id === joined!.id));
  assert.equal(next.find((e) => e.id === mine!.id)!.ko, '고친 뜻');
  assert.ok(rows.slice(2).every((e) => next.some((x) => x.id === e.id)), '나머지는 그대로다');
});

test('짝의 뜻(비슷한 말, 반대말, 격식의 짝)을 한 번에: 고친 뜻으로, 뜻이 여럿이면 어느 것인지 아는 때만, 모르면 뺀다', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const e = (lemma: string, ko: string, extra: Record<string, string> = {}, o: Parameters<typeof entry>[1] = {}) => entry(lemma, { ko, extra, ...o });
  await put(app, file([
    e('workout', '운동', { syn: 'Exercise, jog, unknown word' }), e('exercise', '운동; 훈련', { ant: 'rest' }), e('exercise', '행사하다', { syn: 'exert' }, { sense: 2 }), e('jog', '조깅하다', {}, { ex: [] }),
    e('exert', '힘을 가하다', { syn: 'exercise' }), e('advanced', '고급의', { ant: 'basic' }), e('basic', '기본적인', { ant: 'advanced' }), e('advanced', '발전된', {}, { sense: 2 }), e('simple', '간단한', { ant: 'advanced, bond' }),
    e('bond', '유대', {}), e('bond', '채권', {}, { sense: 2 }), e('link', '연결', { similar: 'bond', formal: 'nexus' }), e('nexus', '연계'), e('nexus', '연계', {}, { sense: 2 }), e('put up with', '참다', { syn: 'stand' }, { kind: 'expr' }), e('stand', '참다'), e('stand', '서다', {}, { sense: 2 }),
  ]));
  await put(app, file([entry('整', { lang: 'zh-TW', ko: '전체의', extra: { ant: '半' }, ex: [] }), entry('整', { lang: 'zh-TW', ko: '정돈하다', sense: 2, ex: [] }), entry('半', { lang: 'zh-TW', ko: '반', extra: { ant: '整', syn: '一半' } }), entry('一半', { lang: 'zh-TW', ko: '절반' })], { lang: 'zh-TW' }), 2);
  const items = (await app.library.entries((await shelf(app)).rows.map((r) => r.id))).map((r) => promote(r, '').item);
  const of = async (...lemmas: string[]) => { const list = items.filter((it) => lemmas.includes(it.lemma)); const got = await app.library.partnersOf(list); return Object.fromEntries(list.filter((it) => got[it.id]).map((it) => [`${it.lemma} ${it.ko}`, got[it.id]])); };
  assert.deepEqual(await of('workout', 'exert', 'basic', 'simple', 'link', 'put up with'), {
    'workout 운동': { Exercise: '운동; 훈련', jog: '조깅하다' }, 'exert 힘을 가하다': { exercise: '행사하다' }, 'basic 기본적인': { advanced: '고급의' }, 'link 연결': { nexus: '연계' }, 'put up with 참다': { stand: '참다' },
  });
  assert.deepEqual(await of('半'), { '半 반': { 整: '전체의', 一半: '절반' } });
  // 고친 뜻으로. 답 화면의 줄에 그대로 실린다
  const [jog] = await app.library.lookup('en', ['jog']);
  await app.saveChanges(fixItem((await app.loadSnapshot()).snapshot, jog!.id, { ko: '가볍게 뛰다' }, at(DAY), jog));
  const workout = items.find((it) => it.lemma === 'workout')!;
  const got = await app.library.partnersOf([workout]);
  assert.deepEqual(usesOf(workout, 'en', (t) => got[workout.id]?.[t])[0]!.parts, [{ text: 'Exercise', ko: '운동; 훈련' }, { text: 'jog', ko: '가볍게 뛰다' }, { text: 'unknown word' }]);
  assert.deepEqual([await app.library.partnersOf([]), await app.library.partnersOf([{ ...workout, extra: undefined }, { ...workout, lang: undefined }])], [{}, {}]);
});

/** 구분이 섞인 낱말 파일 둘. 중국어의 시트 이름은 급수의 것(hsk)이다: 단어와 표현은 종류로 가른다 */
const GROUPED = (() => {
  const e = (lemma: string, sheet: string, kind: 'word' | 'expr', o: Parameters<typeof entry>[1] = {}) => entry(lemma, { sheet, kind, ...o });
  const bare = e('nowhere', 'word', 'expr');
  const zh = (lemma: string, kind: 'word' | 'expr', sheet: string) => entry(lemma, { lang: 'zh-TW', kind, sheet, ex: [{ text: `${lemma}。` }] });
  return {
    en: [e('ladder', 'word', 'word'), e('kettle', 'word', 'word'), e('basket', 'word', 'word', { ex: [] }), e('of course', 'word', 'expr'), e('put off', 'phrasalverb', 'expr'), e('hand in', 'phrasalverb', 'expr'), e('on the mend', 'idiom', 'expr'), e('strong tea', 'collocation', 'word'), { ...bare, tags: bare.tags.filter((t) => !t.startsWith('sheet:')) }],
    zh: [zh('雨傘', 'word', 'hsk'), zh('杯子', 'word', 'hsk'), zh('沒問題', 'expr', 'hsk'), zh('加油', 'expr', 'zh'), zh('地圖', 'word', 'zh')],
  };
})();
async function grouped(): Promise<{ idb: IDBFactory; app: Store }> {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  await put(app, file(GROUPED.en));
  await put(app, file(GROUPED.zh, { lang: 'zh-TW' }), 2);
  return { idb, app };
}

test('플래시카드의 행과 수는 고른 구분의 것만이다(엔진의 groupOf): 덱이 있어도 없어도. 한 판의 수는 거른 뒤에 센다', async () => {
  const { app } = await grouped();
  await app.saveChanges({ ...NOTHING, decks: [{ ...deck, query: { lang: 'en' }, sort: ['file'] }] });
  const { snapshot: s } = await app.loadSnapshot();
  const { rows } = await shelf(app);
  for (const [lang, id] of [['en', undefined], ['en', deck.id], ['zh-TW', undefined]] as const) for (const group of [undefined, ['word'], ['phrasal'], ['expr'], ['word', 'phrasal']] as const) {
    const want = flashWant(s, { lang, fresh: true, ...(id && { deck: id }), ...(group && { group: [...group] }) }, 20)!;
    const got = (await app.library.flashRows(s, want)).map((r) => r.id).sort();
    assert.deepEqual(got, rows.filter((r) => r.lang === lang && r.ex.length && (!group || (group as readonly string[]).includes(groupOf(r)))).map((r) => r.id).sort(), `${lang} ${id} ${group}`);
    assert.equal(await app.library.flashCount(s, want), got.length);
  }
  const phrasal = { ...flashWant(s, { lang: 'en', fresh: true, deck: deck.id, group: ['phrasal'] }, 10)!, n: 1 };
  assert.deepEqual([(await app.library.flashRows(s, phrasal)).map((r) => r.lemma), await app.library.flashCount(s, phrasal)], [['put off'], 2]);
});

test('중국어 낱말 파일의 단어는 단어이고 표현은 표현이다', async () => {
  const { app } = await grouped();
  const { snapshot: s } = await app.loadSnapshot();
  const of = async (group: 'word' | 'expr') => (await app.library.flashRows(s, flashWant(s, { lang: 'zh-TW', fresh: true, group: [group] }, 10))).map((r) => r.lemma).sort();
  assert.deepEqual([await of('word'), await of('expr')], [['地圖', '杯子', '雨傘'].sort(), ['加油', '沒問題'].sort()]);
});

test('Snapshot.groups: 언어와 구분마다 쓸 예문이 있는 행의 수. 한 번 세어 적어 두고, 자료나 구분의 규칙이 바뀌면 다시 센다. 백업에는 없다', async () => {
  assert.equal((await openApp(newDevice()).loadSnapshot()).snapshot.groups, undefined, '낱말 파일이 없다');
  const { idb, app } = await grouped();
  const { rows } = await shelf(app);
  const wanted: Snapshot['groups'] = {};
  for (const r of rows) if (r.ex.length) { const g = (wanted[r.lang] ??= {}); g[groupOf(r)] = (g[groupOf(r)] ?? 0) + 1; }
  const now = async (device = idb) => { const { groups } = (await openApp(device).loadSnapshot()).snapshot; return groups && plain(groups); };
  assert.deepEqual(await now(), plain(wanted));
  assert.deepEqual((await now())!.en, { expr: 2, phrasal: 2, word: 4 });
  // 적어 둔 것을 쓴다: 다음에 열 때 쓰지도 세지도 않는다
  const kept = ((await dump(idb)).stores.settings!.rows as { name: string; stamp?: string }[]).find((r) => r.name === 'groups')!;
  const writes = failAt(0, 'full');
  await now();
  assert.equal(writes(), 0);
  const wrong = { ...kept, groups: { en: { word: 99 } } };
  const write = (value: object) => new Promise<void>((done) => { const open = idb.open('cems'); open.onsuccess = () => { const tx = open.result.transaction('settings', 'readwrite'); tx.objectStore('settings').put(value); tx.oncomplete = () => { open.result.close(); done(); }; }; });
  await write(wrong);
  assert.deepEqual(await now(), { en: { word: 99 } });
  await write({ ...wrong, stamp: kept.stamp!.replace('"group":"word"', '"group":"expr"') });
  assert.deepEqual(await now(), plain(wanted), '구분의 규칙이 다른 때에 센 것은 쓰지 않는다');
  const next = newDevice();
  const { text } = await app.exportBackup();
  assert.ok(!text.includes('"stamp"'));
  assert.ok((await openApp(next).restoreBackup(text)).ok);
  assert.deepEqual(await now(next), plain(wanted));
  await app.loadSnapshot();
  await put(app, file(GROUPED.en.slice(0, 4)), 3);
  assert.deepEqual((await now())!.en, { word: 3 });
  for (const u of await app.library.uploads()) await app.library.removeUpload(u.id);
  assert.equal(await now(), undefined);
});

/** 자료실에서 보이는 것 모두. entries는 이름으로 읽는 것이라 넣지 않는다 */
async function seenOf(app: Store) {
  const { snapshot: s } = await app.loadSnapshot();
  const queries: DeckQuery[] = [{ lang: 'en' }, { lang: 'zh-TW' }, { lang: 'en', sheet: ['idiom'] }, { lang: 'en', attrs: { priority: ['P1', 'P2'] } }, { lang: 'en', attrs: { cefr: ['B2'] }, sure: true }, { lang: 'en', upload: ['lib:en:시험 자료'] },
    { lang: 'en', attrs: { freq: ['1'] } }, { lang: 'zh-TW', attrs: { freq: ['3', '4'] }, sure: true }];
  const out: unknown[] = [plain(s.groups)];
  for (const query of queries) {
    out.push(await app.library.members({ ...words(), query }), await app.library.members({ ...words(), query, sort: ['freq', 'cefr'] }), await app.library.facets(query));
    const want = { query, deck: null, n: 500 };
    out.push((await app.library.flashRows(s, want)).map((e) => e.id), await app.library.flashCount(s, want));
  }
  const all = manyEntries(60).concat(manyEntries(20, 'zh-TW'));
  for (const lang of ['en', 'zh-TW'] as const) out.push((await app.library.lookup(lang, all.map((e) => e.key))).map((e) => e.id));
  for (const e of all) out.push((await app.library.search(null, e.lemma, 50)).map((x) => x.id), (await app.library.search(e.lang, e.ko, 50)).map((x) => x.id));
  return plain([...out, await app.library.partnersOf(all.map((e) => ({ id: e.id, lang: e.lang, lemma: e.lemma, ko: e.ko, kind: e.kind, extra: { syn: e.extra!.syn! } })))]);
}

test('지운(숨긴) 말은 그 행이 자료에 없는 것과 같다: 덱, 수, 구분, 필터, 검색, 뜻 찾기, 플래시카드, 짝의 뜻. 되살리면 모두 돌아온다', async () => {
  const [en, zh] = [manyEntries(60), manyEntries(20, 'zh-TW')];
  const fill = async (gone: Set<string>) => {
    const app = openApp(newDevice(), { builtins: [] });
    await app.loadSnapshot();
    await put(app, file(en.filter((e) => !gone.has(e.id))));
    await put(app, file(zh.filter((e) => !gone.has(e.id)), { lang: 'zh-TW' }), 2);
    return app;
  };
  // 예문이 있는 것과 없는 것(7의 배수), 표현(5의 배수), 중국어
  const gone = new Set([3, 7, 10, 22].map((n) => en[n]!.id).concat([1, 5].map((n) => zh[n]!.id)));
  const app = await fill(new Set());
  const whole = await seenOf(app);
  await app.saveChanges({ ...NOTHING, marks: [...gone].map((itemId) => ({ itemId, at: 5, off: { at: 5 } })) });
  const without = await seenOf(await fill(gone));
  assert.notDeepEqual(whole, without);
  assert.deepEqual(await seenOf(app), without);
  assert.deepEqual((await app.library.entries([...gone])).map((e) => e.id), [...gone], '이름으로는 읽힌다(되살리기, 고친 것의 목록)');

  // 자료를 다시 받아도, 백업으로 옮겨도 돌아오지 않는다
  await put(app, file(en.map((e) => ({ ...e, ko: `${e.ko} 새로` }))), 3);
  const next = openApp(newDevice(), { builtins: [] });
  await next.loadSnapshot();
  assert.ok((await next.restoreBackup((await app.exportBackup()).text)).ok);
  for (const each of [app, next]) for (const id of gone) assert.ok(!(await each.library.members({ ...words(), query: { lang: id.startsWith('en') ? 'en' : 'zh-TW' } })).ids.includes(id));

  await put(app, file(en), 1);
  await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, marks: [...gone].map((itemId) => ({ itemId, at: 6 })) });
  assert.deepEqual(await seenOf(app), whole);
});

test('사용자가 고친 분류의 값(급수, 우선순위, 빈도)은 파일에 그렇게 적힌 것과 같다: 덱의 조건과 순서, 필터의 수, 확인된 값', async () => {
  const [en, zh] = [manyEntries(60), manyEntries(20, 'zh-TW')];
  const said: Record<string, Record<string, string>> = { [en[4]!.id]: { cefr: 'B2', freq: '1' }, [en[9]!.id]: { priority: 'P1' }, [en[12]!.id]: { cefr: 'B2', list: '시험|학술' }, [en[16]!.id]: { freq: '4', register: '격식' }, [en[7]!.id]: { freq: '1' }, [zh[2]!.id]: { freq: '1' } };
  const fill = async (list: (e: (typeof en)[number]) => (typeof en)[number]) => {
    const app = openApp(newDevice(), { builtins: [] });
    await app.loadSnapshot();
    await put(app, file(en.map(list)));
    await put(app, file(zh.map(list), { lang: 'zh-TW' }), 2);
    return app;
  };
  const app = await fill((e) => e);
  const before = await seenOf(app);
  await app.saveChanges({ ...NOTHING, marks: Object.entries(said).map(([itemId, x]) => ({ itemId, at: 5, attrs: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, { v, by: 'user' as const }])) })) });
  const written = await fill((e) => {
    if (!said[e.id]) return e;
    const next = { ...e, attrs: { ...e.attrs, ...said[e.id] }, by: { ...e.by, ...Object.fromEntries(Object.keys(said[e.id]!).map((k) => [k, 'user' as const])) } };
    return { ...next, tags: tagsOf(next, {}, e.tags.filter((t) => /^sheet:|^tw:/.test(t))) };
  });
  const now = await seenOf(app);
  assert.notDeepEqual(now, before);
  assert.deepEqual(now, await seenOf(written));
  await app.saveChanges({ ...NOTHING, marks: Object.keys(said).map((itemId) => ({ itemId, at: 6 })) });
  assert.deepEqual(await seenOf(app), before);
});

test('태그를 조건으로 한 덱: 그 태그가 달린 행만. 태그는 표시에 있고, 떼면 바로 빠진다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  const list = ['ladder', 'kettle', 'basket', 'candle'].map((lemma) => entry(lemma));
  await put(app, file(list));
  const tag = (lemma: string, ...tags: string[]) => ({ itemId: list.find((e) => e.lemma === lemma)!.id, at: 5, tags });
  await app.saveChanges({ ...NOTHING, marks: [tag('ladder', '회화'), tag('kettle', '회화', '시험 전'), tag('candle', '시험 전'), { itemId: 'en:없는 말:uw1', at: 5, tags: ['회화'] }] });
  const of = async (...tags: string[]) => (await app.library.members({ ...words({ tags }), sort: ['file'] })).keys;
  assert.deepEqual([await of('회화'), await of('시험 전'), await of('회화', '시험 전'), await of('없는 태그'), await of()], [['ladder', 'kettle'], ['kettle', 'candle'], ['ladder', 'kettle', 'candle'], [], ['ladder', 'kettle', 'basket', 'candle']]);
  assert.ok(!('tag' in await app.library.facets({ lang: 'en' })));
  await app.saveChanges({ ...NOTHING, marks: [tag('kettle', '시험 전')] });
  assert.deepEqual(await of('회화'), ['ladder']);
});

test('엑셀에 적은 태그: 만난 말도 만나지 않은 행도 같은 규칙이다(표시가 있으면 표시, 없으면 파일). 덱의 조건, 필터의 수, 태그의 수. 만나지 않은 행에 태그를 달아도 파일의 태그를 잃지 않는다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  const made = (tags: Record<string, string>) => file(['ladder', 'kettle', 'basket', 'candle', 'pillow', 'ribbon'].map((lemma, i) => entry(lemma, { attrs: { priority: i % 2 ? 'P1' : 'P2' }, by: { priority: 'calc' }, ...(tags[lemma] && { extra: { tags: tags[lemma] } }) })));
  const id = (lemma: string) => `en:${lemma}:uw1`;
  await put(app, made({ ladder: '부엌, 회화', kettle: '부엌', basket: '회화', candle: '부엌, 회화', pillow: '부엌' }));
  const load = async () => (await app.loadSnapshot()).snapshot;
  await app.saveChanges(adopt(await load(), (await app.library.entries([id('ladder')]))[0]!, at(DAY)));
  /** 규칙대로 행을 하나씩 본 것과 저장 층, 엔진의 수가 같다 */
  const check = async (want: Record<string, string[]>) => {
    const s = await load();
    const { rows } = await shelf(app);
    const own = Object.fromEntries(rows.flatMap((r) => { const tags = tagsFor(s.marks.find((m) => m.itemId === r.id), r); return tags.length ? [[r.lemma, tags] as const] : []; }));
    assert.deepEqual(Object.fromEntries(Object.entries(own).map(([k, v]) => [k, [...v].sort()])), want);
    for (const r of rows) assert.deepEqual(tagsAt(s, r.id), own[r.lemma] ?? [], r.lemma);
    for (const tag of ['부엌', '회화', '시험 전', '없는 태그']) {
      const has = rows.filter((r) => own[r.lemma]?.includes(tag));
      const q: DeckQuery = { lang: 'en', tags: [tag] };
      assert.deepEqual((await app.library.members({ ...words(), query: q })).ids.sort(), has.map((r) => r.id), tag);
      assert.equal(tagList(s).find((t) => t.tag === tag)?.n ?? 0, has.length, `${tag}의 수`);
      for (const v of ['P1', 'P2']) assert.equal((await app.library.facets(q)).priority?.[v]?.all ?? 0, has.filter((r) => r.attrs.priority === v).length);
    }
    return s;
  };
  const table = async () => (await app.fixes()).filter((r) => r.field === 'tags').map((r) => [r.lemma, r.old, r.now]).sort();
  await check({ ladder: ['부엌', '회화'], kettle: ['부엌'], basket: ['회화'], candle: ['부엌', '회화'], pillow: ['부엌'] });
  assert.deepEqual(await table(), []);
  // 만난 말과 만나지 않은 행 여럿에 한 번에 달고, 만나지 않은 행에서 하나를 떼고, 모두 뗀다
  await app.saveChanges(tagItems(await load(), ['ladder', 'kettle', 'ribbon'].map(id), ['시험 전'], [], at(DAY)));
  await app.saveChanges(tagItems(await load(), [id('candle')], [], ['회화'], at(DAY)));
  await app.saveChanges(tagItems(await load(), [id('pillow')], [], ['부엌'], at(DAY)));
  const now = { ladder: ['부엌', '시험 전', '회화'], kettle: ['부엌', '시험 전'], basket: ['회화'], candle: ['부엌'], ribbon: ['시험 전'] };
  await check(now);
  const listed = [['candle', '부엌, 회화', '부엌'], ['kettle', '부엌', '부엌, 시험 전'], ['ladder', '부엌, 회화', '부엌, 회화, 시험 전'], ['pillow', '부엌', ''], ['ribbon', '', '시험 전']];
  assert.deepEqual(await table(), listed);
  // 백업을 지나도 같다. 새 자료의 태그는 표시가 없는 말에만 온다
  const next = openApp(newDevice(), { builtins: [] });
  await next.loadSnapshot();
  assert.ok((await next.restoreBackup((await app.exportBackup()).text)).ok);
  assert.deepEqual((await next.library.members(words({ tags: ['부엌'] }))).ids, (await app.library.members(words({ tags: ['부엌'] }))).ids);
  await put(app, made({ ladder: '거실', kettle: '부엌, 시험 전', basket: '거실', pillow: '부엌' }), 2);
  await check({ ...now, basket: ['거실'] });
  assert.deepEqual((await table()).map(([lemma]) => lemma), ['candle', 'ladder', 'pillow', 'ribbon'], '원본이 같아진 것은 표에서 빠진다');
  // 다른 파일이 그 행을 가져가면 그 파일의 태그다
  await put(app, { ...made({}), name: '둘째 자료' }, 3);
  await check({ ladder: now.ladder, kettle: now.kettle, candle: now.candle, ribbon: now.ribbon });
});

test('무작위 덱: 씨앗이 정한 차례이고 날마다 같다. 행이 빠지거나 늘어도 나머지의 차례는 그대로다. 뽑은 수만큼만 그 덱이다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await put(app, file(manyEntries(200)));
  const random = (o: Partial<Deck> = {}): Deck => ({ ...words(), sort: ['random'], seed: 77, ...o });
  const [all, file1] = [await app.library.members(random()), await app.library.members(words())];
  assert.deepEqual([[...all.ids].sort(), all.noExample], [[...file1.ids].sort(), file1.noExample]);
  const place = (id: string) => seedOf(`77:${id}`);
  assert.deepEqual(all.ids, [...file1.ids].sort((a, b) => place(a) - place(b)));
  assert.deepEqual([all.keys, all.levels], [all.ids.map((id) => file1.keys[file1.ids.indexOf(id)]), all.ids.map((id) => file1.levels[file1.ids.indexOf(id)])]);
  assert.notDeepEqual((await app.library.members(random({ seed: 78 }))).ids, all.ids);

  const some = await app.library.members(random({ pick: 30 }));
  assert.deepEqual([some.ids, some.keys.length, some.levels.length, some.noExample], [all.ids.slice(0, 30), 30, 30, 0]);
  // 플래시카드의 새 단어도 뽑은 것 안에서만, 그 차례로
  await app.saveChanges({ ...NOTHING, decks: [random({ pick: 30 })] });
  const { snapshot: s } = await app.loadSnapshot();
  for (const group of [undefined, ['word'], ['expr']] as const) {
    const want = { query: random().query!, deck: deck.id, n: 200, ...(group && { group: [...group] }) };
    const ids = some.ids.filter((id) => !group || (group as readonly string[]).includes(groupOf(manyEntries(200).find((e) => e.id === id)!)));
    assert.deepEqual((await app.library.flashRows(s, want)).map((e) => e.id), ids);
    assert.equal(await app.library.flashCount(s, want), ids.length);
  }

  // 뽑아 둔 덱: 적힌 행만 적힌 차례로. 자료가 늘어도 그대로이고, 지운 말과 없어진 행만 빠진다
  const picked = [...some.ids.slice(0, 10)].reverse();
  const fixed = { ...random({ pick: 10 }), picked: [picked[0]!, 'en:없는 행:uw1', ...picked.slice(1)] };
  assert.deepEqual(await app.library.members(fixed), { ids: picked, keys: picked.map((id) => file1.keys[file1.ids.indexOf(id)]), levels: picked.map((id) => file1.levels[file1.ids.indexOf(id)]), noExample: 0 });

  await app.saveChanges({ ...NOTHING, marks: [{ itemId: all.ids[4]!, at: 5, off: { at: 5 } }] });
  assert.deepEqual((await app.library.members(random())).ids, all.ids.filter((_, i) => i !== 4));
  assert.deepEqual((await app.library.members(fixed)).ids, picked.filter((id) => id !== all.ids[4]));
  await app.saveChanges({ ...NOTHING, marks: [{ itemId: all.ids[4]!, at: 5 }] });
  await put(app, file(manyEntries(260)), 2);
  const more = (await app.library.members(random())).ids;
  assert.ok(more.length > all.ids.length);
  assert.deepEqual(more.filter((id) => all.ids.includes(id)), all.ids);
  assert.deepEqual((await app.library.members(fixed)).ids, picked);
});

test('새 단어의 차례는 설정을 따른다: 덱의 순서, 무작위, 나중에 올린 파일 먼저. 플래시카드도 같다. 말을 지우면 다음 단어에서 바로 빠진다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await put(app, file(manyEntries(60)));
  await put(app, file(['zeta', 'yarrow'].map((lemma) => entry(lemma, { attrs: { priority: 'P3' }, by: { priority: 'calc' } })), { name: '둘째 자료' }), 2);
  await app.saveChanges({ ...NOTHING, decks: [words()] });
  const next = async (order?: Order['words']) => {
    if (order) await app.saveChanges(setPrefs((await app.loadSnapshot()).snapshot, { order: { words: order } }, at(DAY)));
    const { snapshot: s } = await app.loadSnapshot();
    const fed = (await createFeeder(app.library).load(s, at(DAY))).feed![deck.id]!.map((e) => e.id);
    for (const want of [flashWant(s, { lang: 'en', fresh: true, deck: deck.id }, 10)!]) assert.deepEqual((await app.library.flashRows(s, want)).map((e) => e.id), fed.slice(0, 10));
    return fed;
  };
  const byDeck = (await app.library.members(words())).ids;
  const first = await next();
  assert.deepEqual(first, byDeck.slice(0, first.length));
  const random = await next('random');
  const place = (id: string) => seedOf(`${seedOf(deck.id)}:${id}`);
  assert.deepEqual(random, [...byDeck].sort((a, b) => place(a) - place(b)).slice(0, random.length));
  const newest = await next('newest');
  assert.deepEqual(newest.slice(0, 2).sort(), ['en:yarrow:uw1', 'en:zeta:uw1']);
  assert.deepEqual(newest.slice(2), byDeck.filter((id) => !/yarrow|zeta/.test(id)).slice(0, newest.length - 2));
  const row = (await app.library.entries([newest[2]!]))[0]!;
  await app.saveChanges(hideWord((await app.loadSnapshot()).snapshot, row.id, at(DAY), row));
  assert.deepEqual((await next()).slice(0, 5), [...newest.slice(0, 2), ...newest.slice(3, 6)]);
});

test('덱의 순서: 우선순위, 빈도, 급수, 가나다. 급수순은 값의 순서. 파일 순은 올린 순서', async () => {
  const app = openApp(newDevice());
  const e = (lemma: string, priority: string | undefined, z: number | undefined, cefr?: string) =>
    entry(lemma, { attrs: { ...(priority && { priority }), ...(cefr && { cefr }) }, by: {}, z });
  await put(app, file([
    e('vapa', undefined, 9), e('tusu', 'P2', 5), e('rima', 'P1', 4, 'B2'), e('noki', 'P1', 4, 'A2'), e('mebo', 'P1', 4, 'B2'), e('lula', 'P1', undefined), e('kida', 'P1', 4.5, 'C1'),
  ]));
  await put(app, file([e('azeno', 'P3', 1, 'A1')], { name: '둘째 자료' }), 2);
  const order = async (sort?: string[]) => (await app.library.members({ ...words(), sort })).keys.join(' ');
  assert.equal(await order(['priority']), 'kida noki mebo rima lula tusu azeno vapa');
  assert.equal(await order(['cefr']), 'azeno noki mebo rima kida vapa tusu lula');
  assert.equal(await order(['file']), 'vapa tusu rima noki mebo lula kida azeno');
  assert.equal(await order(), await order(['file']));
  await put(app, file([e('vapa', undefined, 9)]), 3);
  assert.equal(await order(['file']), 'azeno vapa', '다시 넣은 파일은 뒤');
});

test('낱말 확인에서 제외한 예문(카드 없는 말): 이유와 함께 백업과 고친 것의 표에 나가고, 새 자료를 받아도 남는다. 거두면 표에서 빠진다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  const list = (ko: string) => file(['ladder', 'kettle'].map((w) => entry(w, { ex: [{ text: `The ${w} is odd.`, ko }, { text: `Nobody saw the ${w}.`, ko }] })));
  await put(app, list('하나'));
  await app.saveChanges({ ...NOTHING, decks: [{ ...words(), sort: ['file'], targetDay: DAY + 3 }], settings: { minutes: 60 } });
  const load = async () => { const { snapshot: s } = await app.loadSnapshot(); return { ...s, ...(await createFeeder(app.library).load(s, at(DAY))) }; };
  let day = startPart(await load(), null, 'words:en', at(DAY))!;
  const say = async (e: object, n: number) => { const next = dispatch(day, { ...e, at: day.seq } as DayEvent, at(DAY, n)); assert.notEqual(next, day); day = next; await app.saveChanges(day.changes, { day }); };
  await say({ type: 'flag', why: 'vague' }, 1);
  const table = async () => (await app.fixes()).map((r) => [r.id, r.lemma, r.field, r.ref, r.of, r.old, r.now]);
  const row = ['en:ladder:uw1', 'ladder', 'ex.removed', 'v:en:ladder:uw1:1', 'The ladder is odd.', 'The ladder is odd.', ''];
  const flags = async (x: Store) => plain((await x.loadSnapshot()).snapshot.flags.map(({ at: _at, ...f }) => f));
  assert.deepEqual([await table(), await flags(app), (await load()).items], [[row], [{ kind: 'vague', of: 'The ladder is odd.', resolved: false, sentenceRef: 'v:en:ladder:uw1:1' }], []]);
  const moved = openApp(newDevice(), { builtins: [] });
  await moved.loadSnapshot();
  assert.ok((await moved.restoreBackup((await app.exportBackup()).text)).ok);
  assert.deepEqual(await flags(moved), await flags(app));
  await put(app, list('새 번역'), 2);
  assert.deepEqual([await table(), (await flags(app)).length], [[row], 1]);
  // 원본에서 빠진 판을 받으면 표에서도 빠진다
  await put(moved, file(['ladder', 'kettle'].map((w) => entry(w, { ex: [{ text: `Nobody saw the ${w}.` }] }))), 3);
  assert.deepEqual(await moved.fixes(), []);
  await say({ type: 'checkBack' }, 2);
  assert.deepEqual([await table(), day.check!.at], [[], 0]);
});

test('찾기: 열쇠로, 글자로(성조와 띄어쓰기 없이), 뜻으로', async () => {
  const app = openApp(newDevice());
  await put(app, file([
    entry('badoki', { z: 1 }), entry('badokina', { z: 5 }), entry('lubado', { z: 3 }), entry('café run', { ko: '커피를 사러 감' }), entry('badoki', { sense: 2, ko: '다른 뜻', ex: [] }),
    entry('9/10', { ko: '열에 아홉' }),
  ]));
  await put(app, file([entry('杯子', { lang: 'zh-TW', read: 'bēizi', ko: '컵', ex: [] }), entry('杯', { lang: 'zh-TW', read: 'bēi', ko: '잔', ex: [] })], { lang: 'zh-TW' }), 2);
  const names = async (...args: [LibEntry['lang'] | null, string, number]) => (await app.library.search(...args)).map((e) => `${e.lemma}${e.sense ?? ''}`);
  assert.deepEqual(await names('en', 'Badoki', 20), ['badoki', 'badoki2', 'badokina']);
  assert.deepEqual(await names('en', 'bado', 2), ['badokina', 'badoki']);
  assert.deepEqual(await names(null, 'cafe r', 20), ['café run']);
  assert.deepEqual(await names(null, 'beizi', 20), ['杯子']);
  assert.deepEqual(await names('zh-TW', 'bei', 20), ['杯', '杯子']);
  assert.deepEqual(await names(null, '커피', 20), ['café run']);
  assert.deepEqual([await names('zh-TW', 'badoki', 20), await names(null, '  ', 20)], [[], []]);
  assert.deepEqual((await app.library.lookup('en', ['badoki', 'none', 'lubado', 'badoki'])).map((e) => e.id), ['en:badoki:uw1', 'en:badoki:uw2', 'en:lubado:uw1']);
  assert.deepEqual((await app.library.entries(['en:lubado:uw1', 'none', 'en:badoki:uw2'])).map((e) => e.lemma), ['lubado', 'badoki']);
  assert.deepEqual([(await app.library.lookup('en', ['9/10'])).map((e) => e.id), await names('en', '9/10', 20)], [['en:9/10:uw1'], ['9/10']], '글자가 없는 기본형');
});

test('문장으로 찾기(searchLines): 글, 번역, 성조 없는 병음에서. 만나지 않은 말의 행만, 짧은 문장 먼저, 고친 값으로. 숨긴 말, 쓰지 않는 예문, 제외한 문장은 없다. 한 번 읽은 뒤에는 행을 다시 읽지 않는다', async () => {
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  const zh = (lemma: string, read: string, ko: string, seg: string, reads: string, line: string, o: object = {}) => entry(lemma, { lang: 'zh-TW', read, ko, ex: [{ text: seg.replaceAll(' ', ''), ko: line, seg: seg.split(' '), read: reads.split(' ').map((x) => x.replace('_', ' ').replace('-', '')), ...o }] });
  await app.library.saveLibFile(file([
    entry('badoki', { ex: [{ text: 'A Badoki stood beside the old mill.', ko: '방앗간 옆에 물레가 서 있었다.' }, { text: 'Old badoki.', bad: true, ko: '물레' }] }),
    entry('kiluba', { ex: [{ text: 'The kiluba is old.', ko: '그 상자는 낡았다.' }] }),
    entry('menopa', { ex: [{ text: 'An old menopa sang at the mill gate.', ko: '노래했다.' }] }),
    entry('risotu', { ex: [{ text: 'He took the risotu.', ko: '그는 물레를 팔았다.' }] }),
  ]), 1, 'a', 1);
  await app.library.saveLibFile(file([
    zh('雨傘', 'yǔsǎn', '우산', '我的 雨傘 壞了 。', 'wǒ_de yǔsǎn huài_le -', '내 우산이 망가졌다.'), zh('鑰匙', 'yàoshi', '열쇠', '鑰匙 不見了 ！', 'yàoshi bú_jiàn_le -', '열쇠가 없어졌다!'), zh('大雨', 'dàyǔ', '큰비', '外面 下 大雨 。', 'wàimiàn xià dàyǔ -', '밖에 큰비가 온다.'),
  ], { lang: 'zh-TW', name: '시험 단어' }), 1, 'b', 2);
  const now = async () => (await app.loadSnapshot()).snapshot;
  const find = async (lang: 'en' | 'zh-TW', q: string, limit = 60) => (await app.library.searchLines(lang, q, limit)).map((e) => e.lemma);
  assert.deepEqual([await find('en', ''), await find('en', '  ')], [[], []]);
  assert.deepEqual(await find('en', 'OLD'), ['kiluba', 'badoki', 'menopa'], '짧은 문장 먼저, 대소문자 없이, 쓰지 않는 예문의 길이는 보지 않는다');
  assert.deepEqual(await find('en', 'old', 2), ['kiluba', 'badoki']);
  assert.deepEqual(await find('en', '물레'), ['risotu', 'badoki']);
  assert.deepEqual([await find('en', 'old mill'), await find('en', 'badoki의 뜻'), await find('en', '雨')], [['badoki'], [], []], '이어진 글로, 문장에서만, 그 언어에서만');
  assert.deepEqual([await find('zh-TW', '雨'), await find('zh-TW', '열쇠'), await find('zh-TW', 'yu san'), await find('zh-TW', 'YǓ'), await find('zh-TW', 'y')], [['大雨', '雨傘'], ['鑰匙'], ['雨傘'], ['大雨', '雨傘'], []]);
  // 행의 고침과 제외, 숨김, 만남. 새 자료를 받지 않아도 바로 보인다
  const [badoki, kiluba, menopa, risotu] = ['badoki', 'kiluba', 'menopa', 'risotu'].map((w) => `en:${w}:uw1`) as [string, string, string, string];
  await app.saveChanges(fixLine(await now(), `v:${risotu}:1`, { text: 'He took the red risotu.', ko: '빨간 것을 팔았다.' }, at(DAY), (await app.library.entries([risotu]))[0]));
  assert.deepEqual([await find('en', '물레'), await find('en', '빨간'), await find('en', 'red ris')], [['badoki'], ['risotu'], ['risotu']]);
  assert.equal((await app.library.searchLines('en', '빨간', 9))[0]!.ex[0]!.text, 'He took the red risotu.');
  await app.saveChanges({ ...NOTHING, flags: [{ sentenceRef: `v:${kiluba}:1`, at: 1, kind: 'odd', resolved: false }] });
  assert.deepEqual(await find('en', 'old'), ['badoki', 'menopa']);
  await app.saveChanges(hideWord(await now(), menopa, at(DAY), (await app.library.entries([menopa]))[0]));
  assert.deepEqual(await find('en', 'old'), ['badoki']);
  await app.saveChanges(adopt(await now(), (await app.library.entries([badoki]))[0]!, at(DAY)));
  assert.deepEqual(await find('en', 'old'), []);

  // 보관함은 받은 행에서 맞는 문장을 고른다: 여기에서 맞지 않은 행은 보관함에서도 맞지 않고, 그 반대도 같다
  const [s, rows] = [await now(), await app.library.entries([badoki, kiluba, menopa, risotu, 'zh:雨傘:uw1', 'zh:鑰匙:uw1', 'zh:大雨:uw1'])];
  const file2 = (id: string) => !s.items.some((it) => it.id === id) && id !== menopa;
  for (const lang of ['en', 'zh-TW'] as const) for (const q of ['old', 'the ', '.', '물레', '그', '雨', 'yu', 'yusan', 'wo de', 'le', 'y s', 'Red', '빨간 것', '밖에 ', 'yǔ', '雨傘壞', '1']) {
    const all = sentenceBank(s, { lang, q, limit: 99 }, rows.filter((e) => file2(e.id))).hits.filter((h) => h.from === 'file').map((h) => h.itemId!);
    const got = (await app.library.searchLines(lang, q, 99)).map((e) => e.id);
    assert.deepEqual([...got].sort(), [...new Set(all)].sort(), `${lang} '${q}'`);
  }

  // 한 번 읽은 뒤에는 맞는 행만 읽는다
  const real = IDBIndex.prototype.getAll;
  let reads = 0;
  IDBIndex.prototype.getAll = function (this: IDBIndex, ...args: Parameters<typeof real>) { reads += 1; return real.apply(this, args); } as typeof real;
  try { await find('zh-TW', '雨'); } finally { IDBIndex.prototype.getAll = real; }
  assert.equal(reads, 0);
  // 새 자료를 받으면 다시 읽는다
  await app.library.saveLibFile(file([entry('kiluba', { ex: [{ text: 'A kiluba of the old kind.' }] })]), 1, 'c', 3);
  assert.deepEqual([await find('en', 'old kind'), await find('en', 'mill')], [['kiluba'], []]);
});

test('글 한 편의 열쇠 수천 개로 찾으면 그 글에 나올 수 있는 여러 단어 표현만 한 번에 준다', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const expr = (lemma: string, ko: string) => entry(lemma, { ko, kind: 'expr', sheet: 'phrasalverb', ex: [] });
  await app.library.saveLibFile(file([entry('harbour'), expr('give up', '포기하다'), expr('look after', '돌보다'), expr('run out of', '다 쓰다')]), 1, 'a', 1);
  const text = 'They gave up in the end. The harbour was looked after by two old men who ran out of paint long before the summer was over.';
  const pack = planText(Array(20).fill(text).join(' '), '', (await app.loadSnapshot()).snapshot, at(DAY)).packs[0]!;
  const keys = [...phraseKeysOf(pack), ...Array.from({ length: 1000 }, (_, i) => `badoki ${i}`)]; // 실제 글 600단어의 열쇠는 1만 개쯤이다
  const found = await app.library.lookup('en', keys);
  assert.deepEqual(found.map((e) => e.key), ['give up', 'look after', 'run out of']);
  assert.deepEqual(await app.library.lookup('zh-TW', keys), []);
  assert.deepEqual((await app.library.lookup('en', ['harbour', ...phraseKeysOf(pack).slice(0, 50)])).some((e) => e.key === 'harbour'), true, '누른 자리의 열쇠로는 단어도');
});

test('중국어 예문의 단어 나눔과 병음은 항목이 올라올 때 교체 문장으로 옮겨 가고, 자료를 다시 넣으면 따라 바뀐다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const umbrella = (read: string[]) => entry('雨傘', { lang: 'zh-TW', sheet: 'hsk', read: 'yǔsǎn', ko: '우산', ex: [{ text: '你帶雨傘了嗎？', ko: '우산 가져왔어?', ...(read.length && { seg: ['你', '帶', '雨傘', '了', '嗎', '？'], read }) }] });
  const bring = (read: string[], sum: string) => app.library.saveLibFile(file([umbrella(read)], { lang: 'zh-TW' }), 1, sum, 1);
  await bring([], 'a');
  const [row] = await app.library.lookup('zh-TW', ['雨傘']);
  const up = promote(row!, '시험');
  assert.equal(up.variants[0]!.seg, undefined);
  await app.saveChanges({ ...NOTHING, items: [up.item], variants: up.variants });
  const read = ['nǐ', 'dài', 'yǔsǎn', 'le', 'ma', ''];
  assert.deepEqual(await bring(read, 'b'), { added: 0, changed: 1, same: 0 });
  const [variant] = (await openApp(idb).loadSnapshot()).snapshot.variants;
  assert.deepEqual([variant!.seg!.join(''), variant!.read], ['你帶雨傘了嗎？', read]);
});

test('들고 있던 것은 다른 창이 가져오거나 지우거나 복원하면 버린다', async () => {
  const idb = newDevice();
  const [app, other] = [openApp(idb), openApp(idb)];
  await app.loadSnapshot();
  const empty = await app.exportBackup();
  await put(app, file([entry('badoki')]));
  const look = async () => [(await app.library.members(words())).ids.length, (await app.library.search('en', 'a', 9)).length, (await app.library.facets({ lang: 'en' })).kind?.word?.all ?? 0];
  assert.deepEqual(await look(), [1, 1, 1]);
  await put(other, file([entry('badoki'), entry('lubado')]), 2);
  assert.deepEqual(await look(), [2, 2, 2]);
  await app.restoreBackup(empty.text);
  assert.deepEqual(await look(), [0, 0, 0]);
});

for (const how of ['full', 'killed'] as const) {
  test(`가져오기의 어느 순간에 끊겨도 앞의 자료실이 그대로 남는다(${how})`, async () => {
    const idb = newDevice();
    const app = openApp(idb);
    await app.loadSnapshot();
    await put(app, file(manyEntries(20)));
    const old = manyEntries(9)[8]!;
    const up = promote({ ...old, upload: 'u', n: 0 }, 's', DAY);
    await app.saveChanges({ ...NOTHING, items: [up.item], variants: up.variants });
    const next = file(manyEntries(30).slice(5).map((e) => ({ ...e, ko: '새 뜻', ex: e.ex.map((x) => ({ ...x, text: x.text.replace('old house', 'new house') })) })));
    const plan = await upload(app, table(['zebra', '뜻', 'We saw a zebra at the zoo.', '']));
    const [before, all] = [await shelf(app), await everything(idb)];
    // 정리본: 행 25개, 올라온 항목과 글이 바뀐 예문 하나, 없어진 행 5개, 올린 기록
    for (const [name, work, writes] of [
      ['정리본', () => put(app, next, 2), 33], ['엑셀', () => app.library.save(plan), 2], ['지우기', () => app.library.removeUpload('lib:en:시험 자료'), 21],
    ] as const) {
      for (const n of [1, 2, Math.ceil(writes / 2), writes - 6, writes].filter((x) => x > 0)) {
        const restore = failAt(n, how);
        await assert.rejects(work(), { name: 'StoreError', code: how === 'full' ? 'full' : 'failed' }, `${name} ${n}`);
        restore();
        assert.deepEqual(await shelf(app), before, `${name} ${n}번째 쓰기`);
      }
    }
    assert.deepEqual(await everything(idb), all);
    const done = failAt(0, how);
    assert.deepEqual(await put(app, next, 2), { added: 10, changed: 15, same: 0 });
    assert.equal(done(), 33);
    assert.equal((await app.loadSnapshot()).snapshot.items.find((i) => i.id === old.id)!.ko, '새 뜻');
  });
}

test('백업 → 새 기기에 복원: 자료실, 올린 파일, 덱이 같다. 누른 파일로도 되고 모르는 필드도 남는다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  await put(app, file(manyEntries(50)));
  await app.library.save(await upload(app, table(['zebra', '뜻', 'We saw a zebra at the zoo.', ''])));
  const day = { ...startDay((await app.loadSnapshot()).snapshot, at(DAY)), heldToday: ['x'] };
  const card = { itemId: 'x', dir: 'read' as const, status: 'suspended' as const, evidenceAt: [], reps: 1, lapses: 0, shown: {}, heldDay: DAY };
  await app.saveChanges({ ...NOTHING, decks: [deck], cards: [card] }, { day });
  const [{ text }, { bytes }] = [await app.exportBackup(new Date(0)), await app.exportBackupFile(new Date(0))];
  assert.ok(bytes.length < text.length / 3);
  for (const backup of [text, bytes]) {
    const other = newDevice();
    const target = openApp(other);
    await target.loadSnapshot();
    assert.equal((await target.restoreBackup(backup)).ok, true);
    const now = await everything(other);
    assert.deepEqual(now, await everything(idb));
    assert.deepEqual([now.loaded.snapshot.cards[0], (now.loaded.day as typeof day).heldToday], [plain(card), ['x']]);
    assert.deepEqual(await shelf(target), await shelf(app));
    assert.deepEqual(await target.library.members(words()), await app.library.members(words()));
  }
  assert.deepEqual(await app.restoreBackup(bytes.slice(0, -9)), { ok: false, error: 'not-json' });
});

test('덱으로 하루: 낱말 확인에서 올라온 항목이 저장되고, 앱을 다시 열어도 이어진다', async () => {
  const idb = newDevice();
  let app = openApp(idb);
  await app.loadSnapshot();
  await put(app, file(manyEntries(80)));
  const c = at(DAY);
  await app.saveChanges(makeDeck((await app.loadSnapshot()).snapshot, { name: '시험 덱', kind: 'words', on: true, query: { lang: 'en', attrs: { priority: ['P1'] } }, sort: ['priority'] }, c));

  const { snapshot } = await app.loadSnapshot();
  const mine = snapshot.decks![0]!;
  const m = await app.library.members(mine);
  const feed = await app.library.entries(nextUnseen(snapshot, mine, m, WORDS.feed));
  const day = startDay({ ...snapshot, feed: { [mine.id]: feed }, counts: { [mine.id]: deckStatus(snapshot, mine, m, c) } }, c);
  await app.saveChanges(day.changes, { day });
  const seen: string[] = [];
  for (const known of [true, false, false]) {
    app = openApp(idb); // 앱을 닫았다 다시 연다.
    const kept = (await app.loadSnapshot()).day!;
    seen.push(checkOf(kept)!.item.id);
    const next = dispatch(kept, { type: 'check', known, at: kept.seq } as DayEvent, at(DAY, 10));
    await app.saveChanges(next.changes, { day: next });
  }
  const after = (await openApp(idb).loadSnapshot()).snapshot;
  assert.deepEqual(seen, m.ids.slice(0, 3));
  const met = after.items.filter((i) => i.by === 'library');
  assert.deepEqual(met.map((i) => i.id).sort(), [...seen].sort());
  assert.ok(met.every((i) => i.lang === 'en' && i.met === DAY && i.attrs!.priority!.v === 'P1' && i.attrs!.priority!.src === '시험 자료'));
  assert.deepEqual(after.cards.map((k) => k.itemId).sort(), seen.slice(1).sort());
  assert.deepEqual(after.uploads!.map((u) => u.name), ['시험 자료']);
  assert.deepEqual(nextUnseen(after, mine, m, 5), m.ids.slice(3, 8));
});

test('덱 삭제: 덱의 줄만 지워지고, 백업에도 없다. 앞의 백업을 복원하면 돌아오고 뒤의 백업을 복원하면 다시 없다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  const c = at(DAY);
  await app.loadSnapshot();
  await put(app, file(manyEntries(20)));
  const deck = async (name: string, ms: number) => app.saveChanges(makeDeck((await app.loadSnapshot()).snapshot, { name, kind: 'words', on: true, query: { lang: 'en' }, sort: ['file'] }, { ...c, ms: c.ms + ms }));
  await deck('하나', 0);
  await deck('둘', 1);
  const [row] = await app.library.entries((await app.library.members((await app.loadSnapshot()).snapshot.decks![0]!)).ids.slice(0, 1));
  await app.saveChanges(adopt((await app.loadSnapshot()).snapshot, row!, c));
  const earlier = (await app.exportBackupFile()).bytes;
  const { snapshot: before } = await app.loadSnapshot();
  const two = before.decks!.find((d) => d.name === '둘')!;

  await app.saveChanges(removeDeck(before, two.id));
  const { snapshot: after } = await openApp(idb).loadSnapshot();
  assert.deepEqual(after.decks!.map((d) => [d.name, d.on]), [['하나', false]]);
  assert.deepEqual([after.cards, after.items, after.variants, after.uploads], [before.cards, before.items, before.variants, before.uploads]);
  const later = (await app.exportBackupFile()).bytes;

  const names = async () => (await app.loadSnapshot()).snapshot.decks!.map((d) => d.name).sort();
  assert.ok((await app.restoreBackup(earlier)).ok);
  assert.deepEqual(await names(), ['둘', '하나']);
  assert.ok((await app.restoreBackup(later)).ok);
  assert.deepEqual(await names(), ['하나']);
});
