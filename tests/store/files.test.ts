// 묶음 가져오기(6.4)와 백업(6.7)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import type { Card, Changes, DayEvent, DayState, DrillAnswer, DrillState, FlashState, Item, LibEntry, LogEntry, Pack, Settings } from '../../src/engine/index.ts';
import { answerDrill, applyToDay, askLater, dispatch, drillOf, findInText, lookup, markItem, parseWords, planText, promote, removeText, startDay, startDrill } from '../../src/engine/index.ts';
import { builtinPacks } from '../../src/content/index.ts';
import type { Store } from '../../src/store/store.ts';
import { DB_VERSION } from '../../src/store/db.ts';
import { at, keptRecord, ZH } from '../engine/helpers.ts';
import { entry as entry1, file } from './lib.ts';
import { everything, failAt, newDevice, openApp, plain } from './device.ts';

const DAY = 21_000;
const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
const card = (itemId: string, o: Partial<Card> = {}): Card => ({ itemId, dir: 'listen', status: 'active', evidenceAt: [DAY], reps: 1, lapses: 0, shown: {}, dueDay: DAY + 1, ...o });
const entry = (id: string): LogEntry => ({ id, ts: 1, day: DAY, ymd: 20270701, tz: 540, itemId: 'zh:杯:o1', dir: 'listen', kind: 'word', src: 'review', grade: undefined, changed: true, first: true, app: 'x', params: 'x' });
const p1 = builtinPacks[0]!;

/** 학습한 흔적이 모든 저장소에 있는 기기 */
async function used(): Promise<{ idb: IDBFactory; app: Store }> {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  await app.saveSettings({ courses: [ZH], ai: { provider: 'gemini', model: 'flash', key: 'SECRET' } });
  const d = startDay((await app.loadSnapshot()).snapshot, at(DAY));
  await app.saveChanges({
    cards: [card('zh:杯:o1', { srcRef: `${p1.id}/L3`, shown: { [`${p1.id}/L3`]: { day: DAY, n: 1 } } })], removedCards: [],
    progress: Object.values(d.progress), day: d.record, log: [entry('a'), entry('b')],
    flags: [{ sentenceRef: `${p1.id}/L1`, at: 1, kind: 'odd', resolved: false }],
    marks: [{ itemId: 'zh:還是:x', star: true, note: '#헷갈림 或者와 구분', at: 2 }], settings: { lastCourse: ZH },
  }, { day: d });
  await rows(idb, 'readwrite', (tx) => {
    tx.objectStore('checks').put({ day: DAY, course: ZH, packId: p1.id, listen: 1 });
    tx.objectStore('variants').put({ id: 'v:zh:杯:o1:d1', item: 'zh:杯:o1', text: '兩杯', seg: ['兩', '杯'], read: ['liǎng', 'bēi'], ko: '두 잔', r: [[1, 2]] });
    tx.objectStore('library').put({ id: 'en:bank1:uw', rev: 1, lang: 'en', key: 'bank', tags: ['toefl:High'], upload: 'u1' });
    tx.objectStore('uploads').put({ id: 'u1', name: 'a.xlsx' });
    tx.objectStore('decks').put({ id: 'd1', name: '시험', kind: 'packs', on: true, order: 0, createdDay: DAY });
    tx.objectStore('aijobs').add({ type: 'B', input: 'x', status: 'wait' });
  });
  return { idb, app };
}

/** 저장소를 직접 여는 길 */
function rows<T>(idb: IDBFactory, mode: IDBTransactionMode, work: (tx: IDBTransaction) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = idb.open('cems');
    open.onsuccess = () => {
      const tx = open.result.transaction([...open.result.objectStoreNames], mode);
      const value = work(tx);
      tx.oncomplete = () => { open.result.close(); resolve(value); };
      tx.onabort = () => reject(tx.error);
    };
  });
}
const count = async (idb: IDBFactory, name: string) => (await rows(idb, 'readonly', (tx) => tx.objectStore(name).count())).result;

const bundle = (...packs: unknown[]) => JSON.stringify({ format: 'cems-bundle-1', packs });
const edited = (p: Pack, edit: (p: Pack) => void) => { const q = structuredClone(p); edit(q); return q; };
const results = (r: Awaited<ReturnType<Store['importPacks']>>) => (r.ok ? r.packs.map((p) => [p.id, p.result]) : r);

/** 붙여 넣은 글 하나를 읽던 기기: 사전의 뜻과 직접 넣은 뜻, 표시만 한 곳, 빠진 후보, 함께 든 항목이 있는 교체 문장 */
async function reader(): Promise<{ idb: IDBFactory; app: Store; pack: Pack }> {
  const idb = newDevice();
  const app = openApp(idb);
  const { snapshot } = await app.loadSnapshot();
  const text = 'The harbour was quiet at sunrise. Nobody had asked the fishermen why they stayed at home, and the gulls waited in vain for the boats.';
  const pack = planText(text, '시험 글', snapshot, at(DAY)).packs[0]!;
  await app.saveChanges({ ...NOTHING, packs: [pack], settings: { courses: ['en.reading'] } }, {});
  const quiet: Item = { id: 'en:quiet:d1', rev: 1, kind: 'word', lemma: 'quiet', ko: '조용하다', by: 'dict', lang: 'en', attrs: { level: { v: '1', by: 'source', src: '사전' } } };
  const picked: Pack = { ...pack, lines: pack.lines.map((l, i) => (i ? l : { ...l, spans: [{ item: quiet.id, r: [[16, 21]] }] })) };
  await app.saveChanges({
    ...NOTHING, packs: [picked], items: [quiet, { id: 'en:gull:m1', rev: 1, kind: 'word', lemma: 'gull', ko: '갈매기', by: 'user', lang: 'en' }],
    cards: [card(quiet.id, { dir: 'read', srcRef: `${pack.id}/L1` })],
    progress: [{ packId: pack.id, status: 'active', step: 'READ', days: 0, lookups: 2, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, unknown: [{ line: 'L2', r: [105, 109], word: 'vain' }], notFirst: 1, words: 25, para: 1 }],
    marks: [{ itemId: 'en:gull:m1', at: 3, lost: [{ day: DAY, dir: 'read', ref: `${pack.id}/L2` }] }],
    variants: [{ id: 'v:t', item: quiet.id, text: 'A quiet harbour.', ko: '', r: [[2, 7]], more: [{ item: 'en:harbour:u1', r: [[8, 15]] }] }],
  }, {});
  return { idb, app, pack: picked };
}

test('자료실의 ID로 만든 대화를 가져와도 자료실에서 올라온 항목은 그대로다: 만난 날, 덱의 표시, 합쳐진 곳', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const mine: Item = { id: 'zh:杯:o1', rev: 1, kind: 'word', lemma: '杯', read: 'bēi', ko: '잔', by: 'library', lang: 'zh-TW', tags: ['use:deck'], met: DAY, aliasOf: 'zh:other:t1' };
  // 대화의 말 하나를 자료실에서 올라온 것으로 바꿔 두고, 그 말의 정의가 더 높은 대화를 가져온다
  await app.saveChanges({ ...NOTHING, items: [mine] });
  const next = edited(p1, (p) => { p.rev += 1; p.items = p.items.map((it) => ({ ...it, rev: it.rev + 5 })); });
  assert.deepEqual(results(await app.importPacks(bundle(next))), [[p1.id, 'replaced']]);
  const { items } = (await app.loadSnapshot()).snapshot;
  assert.deepEqual(plain(items.find((i) => i.id === mine.id)), plain(mine));
  assert.equal(items.length, 1);
});

test('붙여 넣은 글: 뜻을 선택할 때마다 글과 항목과 후보가 한 번에 저장되고, 지우면 글만 없어진다', async () => {
  const { idb, app, pack } = await reader();
  const { snapshot } = await openApp(idb).loadSnapshot();
  assert.deepEqual(plain(snapshot.packs.find((p) => p.id === pack.id)), plain(pack));
  assert.equal(snapshot.items.find((i) => i.id === 'en:gull:m1')!.lang, 'en', '묶음 밖의 항목은 언어를 알아야 다른 글에서 찾아진다');
  // 도중에 실패하면 글도 그대로다
  const before = await everything(idb);
  const next = { ...pack, title: '바뀐 제목' };
  for (const n of [1, 2, 3]) {
    const window = openApp(idb);
    await window.loadSnapshot();
    const restore = failAt(n, 'killed');
    await assert.rejects(window.saveChanges({ ...NOTHING, packs: [next], cards: [card('en:quiet:d1', { dir: 'read', reps: 2 })] }));
    restore();
    assert.deepEqual(await everything(idb), before, `${n}번째 쓰기`);
  }
  await app.loadSnapshot();
  await app.saveChanges(removeText((await app.loadSnapshot()).snapshot, pack.id, at(DAY)), {});
  const after = (await openApp(idb).loadSnapshot()).snapshot;
  assert.equal(after.packs.some((p) => p.id === pack.id), false);
  const quiet = after.items.find((i) => i.id === 'en:quiet:d1')!;
  assert.deepEqual([quiet.by, quiet.lang, quiet.ko], ['dict', 'en', '조용하다'], '사전에서 선택한 뜻은 글 밖에 남는다');
  assert.equal(after.cards[0]!.srcRef, `v:${pack.id}/L1:en:quiet:d1`);
  assert.equal(after.variants.find((v) => v.id === after.cards[0]!.srcRef)!.text, 'The harbour was quiet at sunrise.');
  assert.equal(after.progress[0]!.packId, pack.id);
  // 새 글에서 전에 선택한 뜻으로 걸린다
  const again = planText('It was a quiet evening and the two of them walked along the shore without saying a word to each other.', '', after, at(DAY + 1)).packs[0]!;
  assert.deepEqual(findInText(again, after, []).map((f) => f.itemId), ['en:quiet:d1']);
});

test('자료실의 뜻을 선택했다 거두면 항목과 예문이 저장소에서도 없어진다. 전부터 있던 것과 북마크·메모를 남긴 것은 남고, 실패한 저장을 다시 보내도 같다', async () => {
  const c = (n: number) => at(DAY + 5, n);
  const words = ['harbour', 'orchard', 'lantern', 'kettle'];
  const text = 'The harbour was quiet, the orchard was wet, and an old lantern hung over the kettle that nobody had used since the spring.';
  /** 네 단어를 선택하고 모두 거둔다. orchard는 전부터 있던 항목, lantern은 북마크, kettle은 메모. fail: 거두는 저장의 몇 번째 쓰기에서 멈추는가 */
  const run = async (fail?: { pick?: number; back?: number }) => {
    const idb = newDevice();
    const app = openApp(idb, { builtins: [] });
    await app.loadSnapshot();
    const rowOf = (w: string) => entry1(w, { ko: `${w}의 뜻`, ex: [{ text: `He walked past the ${w} twice.` }, { text: `Nobody mentioned the ${w} again.` }] });
    await app.library.saveLibFile(file(words.map(rowOf)), 1, 'a', 1);
    const lib = await app.library.lookup('en', words);
    const old = promote(lib.find((e) => e.key === 'orchard')!, '', DAY);
    await app.saveChanges({ ...NOTHING, items: [old.item], variants: old.variants, settings: { courses: ['en.reading'] } });
    const pack = planText(text, '', (await app.loadSnapshot()).snapshot, c(0)).packs[0]!;
    await app.saveChanges({ ...NOTHING, packs: [pack] });
    let { snapshot } = await app.loadSnapshot();
    let day = startDay(snapshot, c(1));
    let n = 1;
    const save = async (changes: Changes, stop?: number) => {
      if (stop === undefined) return app.saveChanges(changes, { day });
      const restore = failAt(stop, 'full');
      await assert.rejects(app.saveChanges(changes, { day }), { code: 'full' });
      restore();
    };
    const send = async (e: object, stop?: number) => { day = dispatch(day, { ...e, at: day.seq } as DayEvent, c(++n)); await save(day.changes, stop); };
    const place = (w: string): [number, number] => [text.indexOf(w), text.indexOf(w) + w.length];
    for (const w of words) {
      const sense = lookup(pack, 0, place(w)[0], snapshot, lib, []).senses[0]!;
      await send({ type: 'pick', line: 0, sense, rank: 0 }, w === 'harbour' ? fail?.pick : undefined);
    }
    await app.saveChanges(NOTHING, {}); // 저장하지 못한 것은 다음 저장에 함께 간다
    snapshot = (await app.loadSnapshot()).snapshot;
    assert.deepEqual(snapshot.items.map((i) => i.lemma).sort(), [...words].sort());
    assert.equal(snapshot.variants.length, 8);
    for (const [w, o] of [['lantern', { star: true }], ['kettle', { note: '물 끓이는 것' }]] as const) {
      const ch = markItem(snapshot, `en:${w}:uw1`, o, c(++n));
      day = applyToDay(day, ch);
      await save(ch);
    }
    for (const w of words) await send({ type: 'unpick', line: 0, word: place(w) }, w === 'harbour' ? fail?.back : undefined);
    await app.saveChanges(NOTHING, {});
    return { ...(await everything(idb, [])), rows: (await rows(idb, 'readonly', (tx) => tx.objectStore('library').count())).result };
  };
  const want = await run();
  const s = want.loaded.snapshot;
  assert.deepEqual(s.items.map((i) => i.lemma).sort(), ['kettle', 'lantern', 'orchard'], '전부터 있던 것과 북마크, 메모를 남긴 것');
  assert.deepEqual([...new Set(s.variants.map((v) => v.item))].sort(), ['en:kettle:uw1', 'en:lantern:uw1', 'en:orchard:uw1'], '예문도');
  assert.equal(s.variants.length, 6);
  assert.deepEqual([s.cards, s.packs.find((p) => p.source.type === 'pasted')!.lines[0]!.spans.map((x) => x.item)], [[], []]);
  assert.deepEqual(s.marks.map((m) => [m.itemId, m.star ?? false, m.note ?? '']).sort(), [['en:kettle:uw1', false, '물 끓이는 것'], ['en:lantern:uw1', true, '']]);
  assert.equal(want.rows, 4, '자료실의 행은 그대로다');
  for (const n of [1, 2, 3, 5, 8]) {
    assert.deepEqual(await run({ back: n }), want, `거두는 저장이 ${n}번째 쓰기에서 멈춤`);
    assert.deepEqual(await run({ pick: n, back: n }), want, `고르는 저장과 거두는 저장이 ${n}번째에서 멈춤`);
  }
});

test('백업 → 새 기기에 복원: 붙여 넣은 글, 표시만 한 곳, 빠진 후보, 함께 든 항목, 사전의 항목이 같다', async () => {
  const { idb, app, pack } = await reader();
  const next = newDevice();
  assert.ok((await openApp(next).restoreBackup((await app.exportBackupFile()).bytes)).ok);
  const [was, now] = [await everything(idb), await everything(next)];
  assert.deepEqual(now, was);
  const s = now.loaded.snapshot;
  assert.equal(s.items.find((i) => i.id === 'en:quiet:d1')!.by, 'dict');
  assert.equal(s.progress[0]!.unknown![0]!.word, 'vain');
  assert.equal(s.marks[0]!.lost![0]!.ref, `${pack.id}/L2`);
  assert.equal(s.variants[0]!.more![0]!.item, 'en:harbour:u1');
});

test('모르는 단어의 목록과 채점하는 연습의 기록: 다른 설정을 바꿔도 남고, 백업과 복원을 지나도 같다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const lines = parseWords('doomscrolling\n蘿蔔\nstaycation');
  await app.saveChanges(askLater((await app.loadSnapshot()).snapshot, lines, true));
  const drill = (n: number, itemId: string, more: Partial<LogEntry>): LogEntry => ({
    id: `21000:1:${n}`, ts: n, day: 21_000, ymd: 20270701, tz: 540, itemId, dir: 'read', kind: 'word', src: 'drill', changed: false, first: false, app: '0.8.0', params: '', ...more,
  });
  const log = [
    drill(1, 'zh:杯:u1', { dir: 'produce', drill: { kind: 'tone', ok: false, said: '4' } }), drill(2, 'zh:杯:u1', { sentenceRef: 'zh.d.orig-0001/L1', drill: { kind: 'order', ok: true } }),
    drill(3, 'en:quiet:d1', { drill: { kind: 'cloze', ok: false, said: 'quite' } }), drill(4, '', { sentenceRef: 'en.r.pasted-1/L3', drill: { kind: 'order', ok: false, said: '2 1 3' } }),
  ];
  await app.saveChanges({ ...NOTHING, log });
  await app.saveSettings({ minutes: 30 });
  await app.updateFeed((old) => ({ ...old, repo: 'someone/data' }));
  const same = async (device: IDBFactory) => {
    const here = openApp(device);
    const { snapshot } = await here.loadSnapshot();
    assert.deepEqual(snapshot.settings.asked, lines.map(({ lang, word }) => ({ lang, word })));
    assert.deepEqual([plain(await here.logSince(0)), plain(await here.recentLog(1, at(21_000)))], [plain(log), plain(log)]);
    assert.deepEqual((await here.itemLog('zh:杯:u1')).map((e) => e.id), ['21000:1:1', '21000:1:2']);
    assert.ok((await here.itemLog('en:quiet:d1')).every((e) => e.grade === undefined));
  };
  await same(idb);
  const next = newDevice();
  assert.ok((await openApp(next).restoreBackup((await openApp(idb).exportBackupFile()).bytes)).ok);
  await same(next);
  // 하나를 빼고, 모두 빼면 빈 목록이다
  await app.loadSnapshot();
  await app.saveChanges(askLater((await app.loadSnapshot()).snapshot, lines.slice(1), false));
  assert.deepEqual((await app.loadSnapshot()).snapshot.settings.asked, [{ lang: 'en', word: 'doomscrolling' }]);
});

/** 채점하는 연습(0.8.0)도 연습의 자리 하나를 쓴다. 저장 층은 종류를 가리지 않는다 */
const running = (practice: DrillState | null) => ({ practice });
const drillIn = async (app: Store) => (await app.loadSnapshot()).practice as DrillState | null;
const wrong = (p: DrillState): DrillAnswer => { const d = drillOf(p)!; return d.kind === 'tone' ? { kind: 'tone', tones: d.tones.map((t) => (t % 4) + 1) } : d.kind === 'order' ? { kind: 'order', order: d.pieces.map((_, i) => i) } : { kind: 'cloze', text: '' }; };

test('하던 채점하는 연습은 연습과 같다: 답마다 저장되고, 앱을 닫거나 백업을 지나도 이어지며, 먼저 저장한 창이 이긴다', async () => {
  const { idb, app } = await used();
  // 시작한 때가 기록의 이름에 들어간다
  for (const [kind, from] of [['tone', 0], ['order', 100]] as const) {
    const { snapshot } = await app.loadSnapshot();
    let p = startDrill(snapshot, [], {}, kind, at(DAY + 1, from))!;
    assert.ok(p.drills.length > 2, kind);
    await app.saveChanges(p.changes, running(p));
    // 저장하지 못하면 답도 기록도 남지 않고, 다음 저장에 함께 들어간다
    p = answerDrill(p, wrong(p), at(DAY + 1, from + 5));
    const was = await everything(idb);
    const full = failAt(2, 'full');
    await assert.rejects(app.saveChanges(p.changes, running(p)), { code: 'full' });
    full();
    assert.deepEqual(await everything(idb), was);
    p = answerDrill(p, wrong(p), at(DAY + 1, from + 10));
    await app.saveChanges(p.changes, running(p));
    assert.deepEqual(plain(await drillIn(openApp(idb))), plain(p), '다시 연 앱');
    assert.deepEqual((await app.logSince(0)).filter((e) => e.src === 'drill' && e.ts >= at(DAY + 1, from).ms).map((e) => [e.drill!.kind, e.drill!.ok, e.grade]), [[kind, false, undefined], [kind, false, undefined]]);

    const next = newDevice();
    assert.ok((await openApp(next).restoreBackup((await app.exportBackup()).text)).ok);
    assert.deepEqual(plain(await drillIn(openApp(next))), plain(p), '복원한 기기');
    assert.deepEqual(plain(await openApp(next).logSince(0)), plain(await app.logSince(0)));

    // 두 창
    const [a, b] = [openApp(idb), openApp(idb)];
    const [mine, theirs] = [(await drillIn(a))!, (await drillIn(b))!];
    const one = answerDrill(mine, wrong(mine), at(DAY + 1, from + 20));
    await a.saveChanges(one.changes, running(one));
    const late = answerDrill(theirs, wrong(theirs), at(DAY + 1, from + 30));
    await assert.rejects(b.saveChanges(late.changes, running(late)), { code: 'stale' });
    assert.deepEqual(plain(await drillIn(b)), plain(one));
    await b.saveChanges(NOTHING, running(null));
    assert.equal(await drillIn(openApp(idb)), null);
    await app.loadSnapshot();
  }
});

/** 채점하는 연습을 하던 기기에 앱이 손질할 것(0.5.0까지의 글이 들던 항목의 사본)이 있다 */
async function untidyDrill(): Promise<{ idb: IDBFactory; p: DrillState; left: (app: Store) => Promise<number> }> {
  const { idb, app, pack } = await reader();
  const { snapshot } = await app.loadSnapshot();
  const p = { ...startDrill((await (await used()).app.loadSnapshot()).snapshot, [], {}, 'tone', at(DAY + 1))! };
  // 0.5.0의 앱이 다녀간 글: 항목의 사본을 들고 있다
  const text = snapshot.packs.find((x) => x.id === pack.id)!;
  await app.saveChanges({ ...NOTHING, packs: [{ ...text, items: [{ id: 'en:quiet:d1', rev: 1, kind: 'word', lemma: 'quiet', ko: '조용하다', by: 'dict', lang: 'en' }] }] }, running(p));
  return { idb, p, left: async (here) => (await here.loadSnapshot()).snapshot.packs.find((x) => x.id === pack.id)!.items.length };
}

test('접을 수 없는 연습(더 새 앱의 것, 손상된 것)은 버리고 까닭을 콘솔에 남긴다. 앱은 열리고 손질도 되며 기록은 그대로다', async (t) => {
  const { idb, p, left } = await untidyDrill();
  await rows(idb, 'readwrite', (tx) => tx.objectStore('running').put({ name: 'practice', state: { v: 1, kind: 'later', day: p.day } }));
  const said = t.mock.method(console, 'error', () => {});
  const log = await rows(idb, 'readonly', (tx) => tx.objectStore('log').getAll());
  const app = openApp(idb);
  assert.equal(await drillIn(app), null);
  assert.deepEqual([said.mock.callCount(), await left(app)], [1, 0]);
  assert.deepEqual(plain(await app.logSince(0)), plain(log.result));
  await app.saveChanges(NOTHING, {});
});

test('채점하는 연습을 하던 중에도 앱을 열 때 손질한다', async (t) => {
  const { idb, p, left } = await untidyDrill();
  const said = t.mock.method(console, 'error', () => {});
  assert.equal(await left(openApp(idb)), 0, '처음 연 때 손질했다');
  assert.equal(said.mock.callCount(), 0, '실패해서 미룬 것이 아니다');
  assert.deepEqual(plain(await drillIn(openApp(idb))), plain(p));
});

/** 0.9.0이 새로 저장하는 것: 부분의 하루와 기록, 내 조합과 마지막 연습, 하던 플래시카드(연습의 자리) */
async function parted(): Promise<{ idb: IDBFactory; app: Store; day: DayState; flash: FlashState; settings: Partial<Settings> }> {
  const { idb, app } = await used();
  const { snapshot, day: open } = await app.loadSnapshot();
  const day: DayState = { ...open!, parts: { order: ['review', 'words:en', 'text:zh-TW.dialogue'], done: ['review'], begun: ['text:zh-TW.dialogue'], at: 'text:zh-TW.dialogue', only: true }, record: { ...open!.record, parts: ['review'] } };
  const row: LibEntry = { ...entry1('ladder'), upload: 'u1', n: 0 };
  const flash: FlashState = {
    v: 1, kind: 'flash', dir: 'toKo', day: DAY, seq: 1, lastMs: at(DAY, 9).ms, logBase: at(DAY).ms, logN: 1, secs: 9, at: 1, known: [false],
    flash: [{ itemId: row.id, lang: 'en', word: 'ladder', ko: row.ko, sentence: { ref: `v:${row.id}:1`, text: row.ex[0]!.text, ko: '', r: [[11, 17]] }, fresh: true }, { itemId: 'zh:杯:o1', lang: 'zh-TW', word: '杯', read: 'bēi', ko: '잔', sentence: { ref: `${p1.id}/L3`, text: '一杯', ko: '한 잔', r: [[1, 2]] } }],
    cards: { 'zh:杯:o1|listen': snapshot.cards[0]! }, items: {}, fresh: { [row.id]: row }, added: [], record: day.record, changes: { ...NOTHING },
  };
  const settings: Partial<Settings> = {
    mix: { weekday: ['review', 'words:en'], weekend: ['review', 'text:en.reading'], minutes: { review: 5, words: 10 } }, groups: { en: ['phrasal'], 'zh-TW': ['word', 'expr'] },
    practice: { kind: 'flash', select: { lang: 'en', group: ['phrasal'], fresh: true }, size: 20, dir: 'fromKo' },
  };
  await app.saveChanges({ ...NOTHING, day: day.record, settings }, { day, ...running(flash as unknown as DrillState) });
  return { idb, app, day, flash, settings };
}

test('부분의 하루, 내 조합, 하던 플래시카드: 앱을 닫거나 다른 설정을 바꾸거나 백업을 지나도 같고, 먼저 저장한 창이 이긴다', async () => {
  const { idb, app, day, flash, settings } = await parted();
  await app.saveSettings({ minutes: 30 });
  const same = async (device: IDBFactory) => {
    const now = await openApp(device).loadSnapshot();
    assert.deepEqual([plain(now.day), plain(now.practice)], [plain(day), plain(flash)]);
    assert.deepEqual(now.snapshot.days.map((r) => r.parts), [['review']]);
    const { mix, groups, practice, minutes } = now.snapshot.settings;
    assert.deepEqual([{ mix, groups, practice }, minutes], [settings, 30]);
  };
  await same(idb);
  const next = newDevice();
  assert.ok((await openApp(next).restoreBackup((await app.exportBackupFile()).bytes)).ok);
  await same(next);
  const [a, b] = [openApp(idb), openApp(idb)];
  await a.loadSnapshot();
  await b.loadSnapshot();
  const further = { ...flash, at: 2, known: [false, true] };
  await a.saveChanges(NOTHING, running(further as unknown as DrillState));
  await assert.rejects(b.saveChanges(NOTHING, { day: { ...day, seq: day.seq + 1 } }), { code: 'stale' });
  assert.deepEqual(plain((await b.loadSnapshot()).practice), plain(further));
});

test('등급 4와 채점의 기록(rule, how, want), 등급이 든 플래시카드: 저장, 다시 열기, 백업과 복원을 지나도 같다. 0.9.0의 기록에는 새 칸이 생기지 않는다', async () => {
  const kept = keptRecord();
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  const easy = kept.s.cards.map((k): Card => (k.lastGrade === 3 ? { ...k, lastGrade: 4 } : k));
  const last = kept.log.at(-1)!;
  const line = (n: number, o: Partial<LogEntry>): LogEntry => ({ ...last, id: `${last.day}:9:${n}`, rule: 'four', want: 0.9, ...o });
  const added = [
    line(1, { src: 'review', grade: 4, how: 'button', changed: true }), line(2, { src: 'review', grade: 2, how: 'twice' }), line(3, { src: 'review', grade: 3, how: 'untouched' }), line(4, { src: 'review', grade: 1, how: 'tap' }),
    line(5, { src: 'drill', how: 'typed', drill: { kind: 'cloze', ok: true, said: 'kettel' } }), line(6, { src: 'drill', how: 'button', drill: { kind: 'flash', ok: true, g: 4 } }),
  ];
  const flash: FlashState = { ...kept.flash, grades: [4, 1, 2], flash: kept.flash.flash.map((x) => ({ ...x, front: 'word', card: 'read', uses: [{ kind: 'near', parts: [{ text: 'pot', ko: '냄비' }], say: true }] })) };
  await app.saveChanges({ ...NOTHING, packs: kept.s.packs, items: kept.s.items, variants: kept.s.variants, cards: easy, log: [...kept.log, ...added], settings: kept.s.settings }, { day: kept.day, ...running(flash as unknown as DrillState) });
  const same = async (device: IDBFactory) => {
    const here = openApp(device, { builtins: [] });
    const now = await here.loadSnapshot();
    const by = (list: Card[]) => plain([...list].sort((a, b) => (`${a.itemId}|${a.dir}` < `${b.itemId}|${b.dir}` ? -1 : 1)));
    assert.deepEqual([by(now.snapshot.cards), plain(now.practice), plain(now.day)], [by(easy), plain(flash), plain(kept.day)]);
    assert.deepEqual(plain(await here.logSince(0)), plain([...kept.log, ...added]));
    assert.ok((await here.logSince(0)).slice(0, kept.log.length).every((e) => !('rule' in e) && !('how' in e) && !('want' in e)));
  };
  assert.ok(easy.filter((k) => k.lastGrade === 4).length > 20);
  await same(idb);
  const next = newDevice();
  assert.ok((await openApp(next, { builtins: [] }).restoreBackup((await app.exportBackupFile()).bytes)).ok);
  await same(next);
});

test('여러 묶음 파일: 순서대로 검사해 통과한 것만 넣고 실패한 것은 사유를 돌려준다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  const broken = edited(p1, (p) => { p.id = 'zh.d.x'; p.order = 1.5; p.lines[0]!.spans[0]!.item = 'zh:없음:o1'; });
  const r = await app.importPacks(bundle(builtinPacks[3], builtinPacks[2], broken, builtinPacks[1], p1)); // 파일 안의 차례와 관계없이 order 순서
  assert.deepEqual(results(r), [[p1.id, 'added'], [broken.id, 'failed'], ...builtinPacks.slice(1).map((p) => [p.id, 'added'])]);
  assert.ok(r.ok);
  const failed = r.packs[1]!;
  assert.equal(failed.title, broken.title);
  assert.ok(failed.errors.some((e) => e.rule === 'K3' && e.where.startsWith('lines.L1')), JSON.stringify(failed.errors));
  const { snapshot } = await app.loadSnapshot();
  assert.deepEqual(snapshot.packs.map((p) => p.id).sort(), builtinPacks.map((p) => p.id));
  assert.ok(!snapshot.items.some((i) => i.id === 'zh:없음:o1'));
});

test('묶음 하나인 파일도 가져온다. 문장이 모자란 항목은 경고로 알린다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  const r = await app.importPacks(JSON.stringify(p1));
  assert.deepEqual(results(r), [[p1.id, 'added']]);
  assert.ok(r.ok && r.warnings.length > 0 && r.warnings.every((w) => w.startsWith('K15')));
  const all = await openApp(newDevice(), { builtins: [] }).importPacks(bundle(...builtinPacks));
  assert.deepEqual(all.ok && all.warnings, [], '파일 전체에서 센다');
});

test('같은 판은 건너뛰고 낮은 판은 거절하고 높은 판은 콘텐츠만 바꾼다', async () => {
  const { idb, app } = await used();
  const before = await everything(idb);
  assert.deepEqual(results(await app.importPacks(JSON.stringify(p1))), [[p1.id, 'same']]);
  assert.deepEqual(await everything(idb), before);

  const next = edited(p1, (p) => { p.rev = 3; p.titleKo = '셋째 판'; p.items[0]!.ko = '바뀐 뜻'; p.items[0]!.rev = 2; p.items[1]!.rev = 1; });
  assert.deepEqual(results(await app.importPacks(JSON.stringify(next))), [[p1.id, 'replaced']]);
  const older = edited(p1, (p) => { p.rev = 2; p.titleKo = '둘째 판'; });
  assert.deepEqual(results(await app.importPacks(JSON.stringify(older))), [[p1.id, 'older']]);

  const { loaded, log } = await everything(idb);
  assert.equal(loaded.snapshot.packs.find((p) => p.id === p1.id)!.titleKo, '셋째 판');
  assert.equal(loaded.snapshot.packs.find((p) => p.id === p1.id)!.items[0]!.ko, '바뀐 뜻');
  for (const key of ['cards', 'progress', 'days', 'flags', 'marks', 'settings'] as const) assert.deepEqual(loaded.snapshot[key], before.loaded.snapshot[key], key);
  assert.deepEqual([loaded.day, log], [before.loaded.day, before.log]);
  await app.saveSettings({ minutes: 30 }); // 가져오기는 하던 학습의 저장을 막지 않는다.
});

test('묶음 파일이 아니면 아무것도 바꾸지 않고 이유를 돌려준다', async () => {
  const { idb, app } = await used();
  const before = await everything(idb);
  for (const [text, error] of [['', 'not-json'], ['{"format":', 'not-json'], ['null', 'format'], ['[]', 'format'], ['{"format":"cems-pack-2"}', 'format'],
    ['{"format":"cems-bundle-1"}', 'format'], [(await app.exportBackup()).text, 'format']] as const) {
    assert.deepEqual(await app.importPacks(text), { ok: false, error });
  }
  const junk = await app.importPacks(bundle(null, 3, 'x', [], {}, { format: 'cems-pack-1', id: 7, rev: 'a', order: 'z' }));
  assert.ok(junk.ok && junk.packs.length === 6 && junk.packs.every((p) => p.id === null && p.result === 'failed' && p.errors.length > 0));
  assert.deepEqual(await everything(idb), before);
});

test('필드 하나가 빠지거나 형이 틀린 묶음은 사유와 함께 거절되고, 검사가 멈추지 않는다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  const paths: (string | number)[][] = [];
  const walk = (v: unknown, path: (string | number)[]) => {
    if (path.length) paths.push(path);
    if (Array.isArray(v)) v.slice(0, 2).forEach((x, i) => walk(x, [...path, i]));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
  };
  walk(p1, []);
  const variants = paths.flatMap((path) => [undefined, null, 7, 'x', [], {}].map((value) => edited(p1, (p) => {
    const owner = path.slice(0, -1).reduce<Record<string | number, unknown>>((o, k) => o[k] as Record<string | number, unknown>, p as unknown as Record<string, unknown>);
    owner[path.at(-1)!] = value;
  })));
  const r = await app.importPacks(bundle(...variants));
  assert.ok(r.ok);
  assert.equal(r.packs.length, variants.length);
});

test('가져오는 도중 실패하면 하나도 들어가지 않는다', async () => {
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  const restore = failAt(3, 'full'); // 묶음 넷 가운데 셋째
  await assert.rejects(app.importPacks(bundle(...builtinPacks)), { name: 'StoreError', code: 'full' });
  restore();
  const { snapshot } = await app.loadSnapshot();
  assert.deepEqual([snapshot.packs, snapshot.items], [[], []]);
});

test('백업 → 새 기기에 복원: 모든 것이 같고, 열쇠와 대기열은 없다', async () => {
  const { idb, app } = await used();
  const { name, text } = await app.exportBackup(new Date(2027, 6, 5, 21, 30));
  assert.equal(name, 'cems-backup-20270705.json');
  assert.ok(!text.includes('SECRET') && !text.includes('aijobs'));
  const file = JSON.parse(text);
  assert.deepEqual(Object.keys(file), ['format', 'exportedAt', 'app', 'db', 'content', 'state', 'log', 'settings', 'sha256']);
  assert.deepEqual([file.format, file.db, file.app], ['cems-backup-1', DB_VERSION, '0.0.0']);
  assert.ok(!file.state.running.some((r: { name: string }) => r.name === 'rev'));

  const other = newDevice();
  const target = openApp(other, { builtins: [] });
  await target.loadSnapshot();
  assert.deepEqual(await target.restoreBackup(text), { ok: true, exportedAt: file.exportedAt });
  const [from, to] = [await everything(idb), await everything(other, [])];
  delete from.loaded.snapshot.settings.ai!.key;
  assert.deepEqual(to, from);
  const counts = await Promise.all(['checks', 'variants', 'library', 'uploads', 'decks', 'aijobs'].map((s) => count(other, s)));
  assert.deepEqual(counts, [1, 1, 1, 1, 1, 0]);
  assert.equal(to.loaded.snapshot.marks[0]!.note, '#헷갈림 或者와 구분', '카드가 없는 항목의 메모도');
  assert.ok(to.loaded.day, '하던 하루도 이어진다');
});

test('복원은 합치지 않고 바꾸며, 이 기기의 열쇠는 남긴다', async () => {
  const { idb, app } = await used();
  const { text } = await app.exportBackup();
  const before = await everything(idb);
  await app.saveChanges({ ...NOTHING, cards: [card('extra')], marks: [{ itemId: 'extra', star: true, at: 1 }], log: [entry('extra')], settings: { minutes: 30, ai: { provider: 'gemini', key: 'NEW' } } }, { day: null });
  assert.equal((await app.restoreBackup(text)).ok, true);
  const after = await everything(idb);
  assert.equal(after.loaded.snapshot.settings.ai!.key, 'NEW');
  before.loaded.snapshot.settings.ai!.key = 'NEW';
  assert.deepEqual(after, before);
});

test('복원한 뒤에는 다시 읽기 전의 어느 창도 저장하지 못한다', async () => {
  const { idb, app } = await used();
  const other = openApp(idb);
  await other.loadSnapshot();
  await app.loadSnapshot();
  await app.restoreBackup((await app.exportBackup()).text);
  await assert.rejects(app.saveSettings({ minutes: 10 }), { code: 'stale' });
  await assert.rejects(other.saveSettings({ minutes: 10 }), { code: 'stale' });
  await app.loadSnapshot();
  await app.saveSettings({ minutes: 10 });
});

test('틀린 백업은 이유와 함께 거절하고 아무것도 바꾸지 않는다', async () => {
  const { idb, app } = await used();
  const { text } = await app.exportBackup();
  const before = await everything(idb);
  const file = () => JSON.parse(text);
  const cases: [string, string][] = [
    ['not-json', text.slice(0, -100)],
    ['format', bundle(p1)],
    ['format', JSON.stringify({ ...file(), format: 'cems-backup-2' })],
    ['format', 'null'],
    ['newer', JSON.stringify({ ...file(), db: DB_VERSION + 1 })],
    ['checksum', text.replace('"reps":1', '"reps":9')],
    ['checksum', JSON.stringify({ ...file(), log: file().log.slice(1) })],
    ['checksum', JSON.stringify({ ...file(), settings: { ...file().settings, minutes: 10 } })],
    ['checksum', JSON.stringify({ ...file(), sha256: undefined })],
    ['checksum', JSON.stringify({ ...file(), state: undefined })],
  ];
  for (const [error, broken] of cases) assert.deepEqual(await app.restoreBackup(broken), { ok: false, error }, error);
  assert.deepEqual(await everything(idb), before);
  assert.equal((await app.restoreBackup(JSON.stringify(file(), null, 2))).ok, true, '줄을 나누어 고쳐 저장한 파일');
});

test('검사값은 맞지만 내용이 모자란 백업도 거절한다', async () => {
  const { idb, app } = await used();
  const before = await everything(idb);
  const file = JSON.parse((await app.exportBackup()).text);
  const seal = async (edit: (f: typeof file) => void) => {
    const f = structuredClone(file);
    edit(f);
    const bytes = new TextEncoder().encode([f.content, f.state, f.log, f.settings].map((x) => JSON.stringify(x)).join(''));
    f.sha256 = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
    return JSON.stringify(f);
  };
  assert.equal((await openApp(newDevice()).restoreBackup(await seal(() => {}))).ok, true);
  for (const edit of [
    (f: typeof file) => delete f.state.cards,
    (f: typeof file) => { f.log = {}; },
    (f: typeof file) => { f.content.packs = [null]; },
    (f: typeof file) => { f.settings = []; },
    (f: typeof file) => delete f.state.cards[0].itemId,
    (f: typeof file) => { f.log.push(f.log[0]); },
  ]) assert.deepEqual(await app.restoreBackup(await seal(edit)), { ok: false, error: 'broken' }, String(edit));
  assert.deepEqual(await everything(idb), before);
});

for (const how of ['full', 'killed'] as const) {
  test(`복원 도중 실패하면 지금 것이 그대로 남는다(${how})`, async () => {
    const { idb, app } = await used();
    const { text } = await app.exportBackup();
    await app.saveChanges({ ...NOTHING, cards: [card('extra')] });
    const before = await everything(idb);
    const writes = failAt(0, how);
    await openApp(newDevice()).restoreBackup(text);
    const all = writes();
    for (const n of [1, 5, 14, all >> 1, all - 1, all]) {
      const restore = failAt(n, how);
      await assert.rejects(app.restoreBackup(text), { name: 'StoreError', code: how === 'full' ? 'full' : 'failed' });
      assert.ok(restore() >= n);
      assert.deepEqual(await everything(idb), before, `${n}번째 쓰기`);
    }
    await app.saveSettings({ minutes: 10 } satisfies Partial<Settings>);
    assert.equal(plain((await app.loadSnapshot()).snapshot.settings).minutes, 10);
  });
}

// ── 열쇠(0.5.0): 기기의 저장소에만 있고, 화면에는 끝 네 글자만 간다 ──

const KEY = 'github_pat_11MADEUP0_thisIsNotARealKey';

test('열쇠는 백업, 앱에 싣는 기록, 진행 중인 하루 어디에도 없고, 끝 네 글자만 내어 준다', async () => {
  const { idb, app } = await used();
  assert.deepEqual([await app.secrets.hints(), await app.secrets.get('github')], [{}, null]);
  await app.secrets.set('github', `  ${KEY}\n`);
  assert.deepEqual([await app.secrets.hints(), await app.secrets.get('github')], [{ github: 'lKey' }, KEY], '붙여 넣을 때 딸려 온 빈칸은 뗀다');
  const loaded = await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, settings: { minutes: 30 } }, { day: startDay(loaded.snapshot, at(DAY + 1)) });
  const file = await app.exportBackupFile();
  const places = {
    백업: (await app.exportBackup()).text, '누른 백업': await new Response(new Blob([file.bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),
    '앱에 싣는 것': JSON.stringify(await app.loadSnapshot()), 하루: JSON.stringify(startDay(loaded.snapshot, at(DAY + 1))),
  };
  for (const [where, text] of Object.entries(places)) assert.ok(!text.includes(KEY) && !text.includes('MADEUP'), where);
  assert.equal(((await rows(idb, 'readonly', (tx) => tx.objectStore('settings').get('main'))).result as { secrets?: unknown }).secrets, undefined, '설정 줄에 없다: 0.4.0의 백업은 설정 줄을 그대로 옮긴다');
  // 다른 창도 본다. 지우면 어디에도 없다
  assert.equal(await openApp(idb).secrets.get('github'), KEY);
  await app.secrets.set('github', null);
  assert.deepEqual(await app.secrets.hints(), {});
  const left = await rows(idb, 'readonly', (tx) => [...tx.objectStoreNames].map((name) => tx.objectStore(name).getAll()));
  assert.ok(!JSON.stringify(left.map((r) => r.result)).includes('MADEUP'));
});

test('설정으로 들어온 열쇠는 저장하지 않고, 복원은 이 기기의 열쇠를 남기며 백업에 든 열쇠를 받지 않는다', async () => {
  const { idb, app } = await used();
  await app.secrets.set('github', KEY);
  await app.saveSettings({ minutes: 30, secrets: { github: 'ghp_other' } });
  assert.equal(await app.secrets.get('github'), KEY);
  assert.ok(!JSON.stringify(await app.loadSnapshot()).includes('ghp_other'));
  // 손으로 열쇠를 써넣은 백업
  const backup = JSON.parse((await app.exportBackup()).text);
  backup.settings.secrets = { github: 'ghp_other' };
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([backup.content, backup.state, backup.log, backup.settings].map((x) => JSON.stringify(x)).join('')));
  backup.sha256 = [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.ok((await app.restoreBackup(JSON.stringify(backup))).ok);
  const text = JSON.stringify((await rows(idb, 'readonly', (tx) => tx.objectStore('settings').getAll())).result);
  assert.deepEqual([await app.secrets.get('github'), text.includes('ghp_other'), text.includes('"minutes":30')], [KEY, false, true]);
  // 열쇠가 없는 새 기기에 복원하면 열쇠는 없다
  const fresh = openApp(newDevice());
  assert.ok((await fresh.restoreBackup((await app.exportBackup()).text)).ok);
  assert.deepEqual(await fresh.secrets.hints(), {});
  // 복원이 도중에 실패해도 열쇠는 그대로다
  const stop = failAt(20, 'full');
  await assert.rejects(app.restoreBackup((await app.exportBackup()).text));
  stop();
  assert.equal(await app.secrets.get('github'), KEY);
});

test('열쇠 지우기: 줄이 없어진다. 저장 공간이 차 있어도 지워지고, 지우지 못했으면 알린다', async () => {
  const { idb, app } = await used();
  const kept = async () => JSON.stringify((await rows(idb, 'readonly', (tx) => tx.objectStore('settings').getAll())).result);
  await app.secrets.set('github', KEY);
  for (const how of ['full', 'killed'] as const) {
    const stop = failAt(1, how);
    await assert.rejects(app.secrets.set('github', null), (error: { name: string }) => error.name === 'StoreError', how);
    stop();
    assert.deepEqual([await app.secrets.get('github'), await app.secrets.hints()], [KEY, { github: 'lKey' }], how);
  }
  // 공간이 차면 쓰기만 안 되고 지우기는 된다
  const { put } = IDBObjectStore.prototype;
  IDBObjectStore.prototype.put = () => { throw new DOMException('', 'QuotaExceededError'); };
  try { await app.secrets.set('github', ' '); } finally { IDBObjectStore.prototype.put = put; }
  assert.equal(await count(idb, 'settings'), 1, '빈 줄도 남지 않는다');
  assert.ok(!(await kept()).includes('MADEUP'));
  await app.secrets.set('github', null); // 없는 것을 지워도 된다
  // 다른 열쇠가 있으면 그것은 남는다
  await app.secrets.set('ai', 'made-up-ai-key');
  await app.secrets.set('github', KEY);
  await app.secrets.set('github', null);
  assert.deepEqual(await app.secrets.hints(), { ai: '-key' });
});

test('다른 열쇠를 넣으면 앞 열쇠의 만료일은 지운다. 같은 열쇠면 그대로다', async () => {
  const { app } = await used();
  const expires = async () => (await app.loadSnapshot()).snapshot.settings.feed;
  await app.secrets.set('github', KEY);
  await app.updateFeed(() => ({ got: { a: { sha: 'x', at: 1, size: 1 } }, seenAt: 5, keyExpires: '2028-03-14' }));
  await app.secrets.set('github', KEY);
  await app.secrets.set('ai', 'made-up-ai-key');
  assert.equal((await expires())!.keyExpires, '2028-03-14');
  await app.secrets.set('github', `${KEY}2`);
  assert.deepEqual(await expires(), { got: { a: { sha: 'x', at: 1, size: 1 } }, seenAt: 5 });
});

test('소스, 빌드 결과, 문서, 시험에 GitHub 열쇠의 꼴인 글자가 없다', () => {
  const found = spawnSync('git', ['grep', '-lIE', '(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9]{20,}_[A-Za-z0-9]{40,})'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8' });
  assert.deepEqual([found.status, found.stdout], [1, ''], 'git grep이 찾은 것이 없으면 1');
});
