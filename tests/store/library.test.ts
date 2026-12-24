// 자료실과 덱의 자리(자료실과 덱 계획 17.1, Task 11). 동작은 아직 없고, 있어도 없어도 같아야 한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { homeSummary, notebook, startDay, startPractice } from '../../src/engine/index.ts';
import type { AttrValue, Changes, Deck, Filter, Item, LibEntry, Snapshot, Variant } from '../../src/engine/index.ts';
import { builtinPacks } from '../../src/content/index.ts';
import { at, beginner, runDay, world } from '../engine/helpers.ts';
import { everything, failAt, newDevice, openApp, plain } from './device.ts';

const DAY = 21_000;
const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
const attrs: Record<string, AttrValue> = { freq: { v: '5', by: 'source', src: 'COCA' }, register: { v: '격식', by: 'user' } };
const deck: Deck = { id: 'd1', name: '시험', kind: 'words', on: true, order: 0, createdDay: DAY, query: { lang: 'en', attrs: { toefl: ['High'] } }, sort: ['priority', 'file'], targetDay: DAY + 90 };
const row: LibEntry = { id: 'en:bank1:uw', rev: 1, lang: 'en', kind: 'word', lemma: 'bank', key: 'bank', ko: '은행', attrs: { toefl: 'High' }, ex: [{ text: 'He went to the bank.' }], tags: ['toefl:High'], upload: 'u1', n: 0 };
const item: Item = { id: 'en:bank1:uw', rev: 1, kind: 'word', lemma: 'bank', ko: '은행', attrs, extra: { en: 'a place for money' } };
const variant: Variant = { id: 'v:en:bank1:uw:1', item: item.id, text: 'He went to the bank.', ko: '', r: [[15, 19]], origin: 'user' };

test('새 필드가 있는 Snapshot에서도 하루, 홈, 표현장, 연습의 결과가 같다', () => {
  const w = world(builtinPacks);
  const learner = beginner(new Set());
  for (const n of [0, 1, 2, 3]) runDay(w, DAY + n, learner);
  const tag = (list: Item[]) => list.map((i) => ({ ...i, attrs, extra: { en: 'x' } }));
  const more: Snapshot = {
    ...w.s,
    packs: w.s.packs.map((p) => ({ ...p, items: tag(p.items) })), items: tag(w.s.items),
    marks: [{ itemId: 'zh:杯:o1', attrs, at: 1 }], days: w.s.days.map((d) => ({ ...d, deck: 'd1' })),
    decks: [deck], feed: { d1: [row] }, counts: { d1: { total: 1, unseen: 1 } },
  };
  // 항목에 붙은 것은 그대로 따라다니므로 비교할 때만 뗀다.
  const bare = <T>(value: T): T => JSON.parse(JSON.stringify(value, (_, v: unknown) => {
    if (!v || typeof v !== 'object' || !('lemma' in v)) return v;
    const { attrs: _a, extra: _e, ...rest } = v as Item;
    return rest;
  }));
  const c = at(DAY + 4);
  const filter: Filter = { star: false };
  const extra: Filter = { ...filter, attrs: { freq: ['5'] }, aiToo: true, deck: 'd1' };
  assert.ok(startDay(w.s, c).screens.length > 0 && startPractice(w.s, w.log, filter, c), '비교할 것이 있다');
  assert.deepEqual(bare(startDay(more, c)), bare(startDay(w.s, c)));
  assert.deepEqual(homeSummary(more, c), homeSummary(w.s, c));
  assert.deepEqual(bare(notebook(more, w.log, extra, 'due', c)), bare(notebook(w.s, w.log, filter, 'due', c)));
  assert.deepEqual(bare(startPractice(more, w.log, extra, c)), bare(startPractice(w.s, w.log, filter, c)));
});

test('항목, 예문, 덱의 변경은 카드와 한 번에 저장된다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const before = await everything(idb);
  const old = builtinPacks[0]!.items[0]!;
  const changes: Changes = {
    ...NOTHING, items: [item, { ...old, attrs }], variants: [variant], decks: [deck],
    cards: [{ itemId: item.id, dir: 'read', status: 'candidate', priority: 2, evidenceAt: [DAY], reps: 0, lapses: 0, shown: {} }],
  };
  const writes = 6; // 항목 둘, 예문, 덱, 카드, 저장 번호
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
  assert.deepEqual(plain(snapshot.items.find((i) => i.id === old.id)), plain({ ...old, attrs }));
  assert.deepEqual([plain(snapshot.variants), plain(snapshot.decks)], [plain([variant]), plain([deck])]);
  assert.equal(snapshot.cards[0]!.itemId, item.id);

  const count = await new Promise<number>((resolve) => {
    idb.open('cems').onsuccess = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      const request = db.transaction('items').objectStore('items').index('lang+lemma').count(['zh-TW', old.lemma]);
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
