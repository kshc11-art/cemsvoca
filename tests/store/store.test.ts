import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test, { mock } from 'node:test';
import { brotliDecompressSync } from 'node:zlib';
import { answerDrill, answerFlash, answerQuiz, backQuiz, quizOf, applyToDay, applyToPractice, backFlash, addToReview, cardKey, checkLibFile, dispatch, fixItem, freqOf, hideWord, holdItem, markItem, memoryOf, mergeWords, notebook, restartWord, saveFilter, setPrefs, tagItems, unhideWord, unmergeWord, practiceDispatch, practiceStep, promote, quizWant, readOf, recordsCsv, startDay, startPart, startQuiz, startPractice, stepOf } from '../../src/engine/index.ts';
import type { Card, Changes, DayEvent, DayState, DrillAnswer, DrillState, QuizAnswer, Filter, FlashState, Item, LibEntry, LibFile, LogEntry, Mark, Pack, PracticeEvent, PracticeState, QuizState, Snapshot, Tally } from '../../src/engine/index.ts';
import { builtinPacks } from '../../src/content/index.ts';
import { DB_VERSION, type StoreErrorCode } from '../../src/store/db.ts';
import { readTable } from '../../src/store/table.ts';
import { applyChanges } from '../../src/ui/changes.ts';
import { createFeeder } from '../../src/ui/feed.ts';
import { at, beginner, keptRecord, leftDays, save, world, ZH, type KeptRecord, type Learner } from '../engine/helpers.ts';
import { asWas, dump, everything, failAt, fill, newDevice, openApp, plain, recorded, sorted, type Dump } from './device.ts';
import { entry as libEntry, file } from './lib.ts';

const DAY = 21_000;
const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
const card = (itemId: string, o = {}): Changes['cards'][number] => ({ itemId, dir: 'listen', status: 'active', evidenceAt: [DAY], reps: 1, lapses: 0, shown: {}, dueDay: DAY + 1, ...o });
const entry = (id: string, o: Partial<LogEntry> = {}): LogEntry => ({ id, ts: 1, day: DAY, ymd: 20270701, tz: 540, itemId: 'zh:杯:o1', dir: 'listen', kind: 'word', src: 'review', changed: true, first: true, app: 'x', params: 'x', ...o });
/** 옛 기록에는 저장 층이 붙이는 빈도가 없어 떼고 견준다. 0.11.0부터의 기록에는 이미 있어 한 글자도 다르지 않아야 한다 */
const like = <T>(now: T, was: unknown): T => (JSON.stringify(was).includes('"freq":{') ? now : asWas(now));
const fails = (code: StoreErrorCode) => (error: unknown) => {
  assert.equal((error as { name: string }).name, 'StoreError');
  assert.equal((error as { code: string }).code, code);
  return true;
};

test('처음 실행: 내장 묶음이 들어 있고 과정은 비어 있다', async () => {
  const idb = newDevice();
  const { snapshot, day, practice } = await openApp(idb).loadSnapshot();
  assert.deepEqual(plain(snapshot.packs), plain(builtinPacks));
  assert.deepEqual(snapshot.items, [], '대화의 항목은 묶음에만 있다. items는 자료실과 사전에서 올라온 것과 직접 넣은 뜻의 자리다');
  assert.deepEqual(snapshot.settings, { courses: [], minutes: 20, levels: {} });
  assert.deepEqual([day, practice, snapshot.cards, snapshot.marks], [null, null, [], []]);
});

test('저장소의 이름, 키, 색인은 설계서 6.6과 자료실 계획 17.1과 같다', async () => {
  const idb = newDevice();
  await openApp(idb).loadSnapshot();
  const db = await new Promise<IDBDatabase>((resolve) => { const r = idb.open('cems'); r.onsuccess = () => resolve(r.result); });
  assert.equal(db.version, DB_VERSION);
  const tx = db.transaction([...db.objectStoreNames]);
  const layout = Object.fromEntries([...db.objectStoreNames].map((name) => {
    const s = tx.objectStore(name);
    return [name, [s.keyPath, s.autoIncrement, [...s.indexNames].sort().map((i) => (s.index(i).multiEntry ? `${i}*` : i))]];
  }));
  db.close();
  assert.deepEqual(layout, {
    packs: ['id', false, ['lang+kind+level']], items: ['id', false, ['lang+lemma']], variants: ['id', false, ['item']],
    cards: [['itemId', 'dir'], false, ['status+dueDay']], progress: ['packId', false, ['status']],
    days: ['day', false, []], checks: [['day', 'course'], false, []], flags: ['sentenceRef', false, []], marks: ['itemId', false, []],
    log: [null, true, ['day', 'id', 'itemId']], settings: ['name', false, []], aijobs: ['id', true, []],
    library: ['id', false, ['lang+key', 'tags*', 'upload']], uploads: ['id', false, []], decks: ['id', false, []],
    running: ['name', false, []],
  });
});

/** 틀리기도 하는 학습자 */
function sloppy(): Learner {
  const base = beginner(new Set());
  let n = 0;
  return (step, d) => {
    n += 1;
    if (step.kind === 'review' && step.screen.dir !== 'produce' && n % 3 === 0) return { e: { type: 'review', missed: [step.screen.targets[0]!.item.id], replayed: false }, secs: 12 };
    if (step.kind === 'role' && n % 2 === 0) return { e: { type: 'role', ok: false }, secs: 10 };
    return base(step, d);
  };
}

test('사건마다 앱을 닫았다 다시 열어도, 닫지 않고 한 것과 같다(하루 6번과 연습 4번)', { timeout: 60_000 }, async () => {
  const idb = newDevice();
  await openApp(idb).loadSnapshot();
  let app = openApp(idb);
  await app.loadSnapshot();
  await app.saveSettings({ courses: [ZH], minutes: 20 });

  const w = world(builtinPacks);
  const learner = sloppy();
  let events = 0;
  let practised = 0;
  for (const day of [0, 1, 2, 3, 5, 8].map((n) => DAY + n)) {
    let secs = 0;
    let mine = startDay(w.s, at(day));
    save(w, mine.changes);
    app = openApp(idb);
    const begun = startDay((await app.loadSnapshot()).snapshot, at(day));
    await app.saveChanges(begun.changes, { day: begun });

    while (stepOf(mine).kind !== 'done') {
      const move = learner(stepOf(mine), mine);
      const sent = [...(move.lookups ?? []).map((l) => ({ type: 'lookup' as const, line: mine.pos, ...l })), move.e];
      for (const e of sent) {
        if (e === move.e) secs += move.secs;
        mine = dispatch(mine, { ...e, at: mine.seq } as DayEvent, at(day, secs));
        save(w, mine.changes);

        app = openApp(idb); // 앱을 닫았다 다시 연다.
        const kept = (await app.loadSnapshot()).day!;
        const next = dispatch(kept, { ...e, at: kept.seq } as DayEvent, at(day, secs));
        await app.saveChanges(next.changes, { day: next });
        events += 1;
      }
    }
    assert.equal(plain((await openApp(idb).loadSnapshot()).day!.phase), 'done', '마친 하루는 더 하기를 위해 남는다');
    if (day < DAY + 2) continue;

    // 표현장: 메모, 복습에 넣기, 빼기, 이어서 모두를 대상으로 연습
    const clock = at(day, secs + 60);
    const filter: Filter = {};
    for (const edit of [
      (s: typeof w.s) => markItem(s, 'zh:杯:o1', { star: true, note: `${day}` }, clock),
      (s: typeof w.s) => addToReview(s, ['zh:一:o1'], clock),
      (s: typeof w.s) => holdItem(s, 'zh:還是:o1', clock),
    ]) {
      save(w, edit(w.s));
      app = openApp(idb);
      await app.saveChanges(edit((await app.loadSnapshot()).snapshot));
    }
    let practice = startPractice(w.s, w.log, filter, clock)!;
    app = openApp(idb);
    const opened = startPractice((await app.loadSnapshot()).snapshot, await app.recentLog(7, clock), filter, clock)!;
    await app.saveChanges(opened.changes, { practice: opened });
    for (let step = practiceStep(practice); step.kind === 'review'; step = practiceStep(practice)) {
      const targets = step.screen.targets.map((t) => t.item.id);
      const e = step.screen.dir === 'produce' ? { type: 'produce', result: 'partly' } : { type: 'review', missed: events % 2 ? targets.slice(0, 1) : [], replayed: false };
      clock.ms += 7000;
      practice = practiceDispatch(practice, { ...e, at: practice.seq } as PracticeEvent, clock);
      save(w, practice.changes);
      app = openApp(idb);
      const kept = (await app.loadSnapshot()).practice as PracticeState;
      const next = practiceDispatch(kept, { ...e, at: kept.seq } as PracticeEvent, clock);
      await app.saveChanges(next.changes, { practice: next });
      events += 1;
      practised += 1;
    }
    await app.saveChanges(NOTHING, { practice: null });
  }
  assert.ok(practised > 20, `연습 화면 ${practised}개`);
  assert.ok(events > 150 && w.log.length > 50, `사건 ${events}건, 기록 ${w.log.length}건`);
  const { loaded, log } = await everything(idb);
  const expected = sorted({ ...w.s, items: loaded.snapshot.items });
  for (const key of ['cards', 'progress', 'days', 'flags', 'marks', 'settings', 'packs'] as const) assert.deepEqual(loaded.snapshot[key], expected[key], key);
  assert.deepEqual(log, plain(w.log));
});

/** 하루의 한 사건: 카드 여러 장과 기록, 진행 중인 상태가 함께 바뀐다. */
async function oneEvent(idb: IDBFactory): Promise<{ changes: Changes; next: DayState }> {
  const app = openApp(idb);
  await app.loadSnapshot();
  await app.saveSettings({ courses: [ZH] });
  const d = startDay((await app.loadSnapshot()).snapshot, at(DAY));
  await app.saveChanges(d.changes, { day: d });
  const next: DayState = { ...d, seq: d.seq + 1 };
  const changes: Changes = {
    cards: [card('zh:杯:o1'), card('zh:要:o1')], removedCards: [{ itemId: 'zh:大:o1', dir: 'listen' }],
    progress: Object.values(d.progress), day: { ...d.record, reviewed: 2 }, log: [entry('a'), entry('b')],
    flags: [{ sentenceRef: 'x/L1', at: 1, kind: 'odd', resolved: false }], marks: [{ itemId: 'zh:杯:o1', star: true, at: 1 }], settings: { lastCourse: ZH },
  };
  return { changes, next };
}

for (const how of ['full', 'killed'] as const) {
  test(`저장의 어느 순간에 실패해도 이전 상태가 그대로이고, 다시 하면 한 번만 반영된다(${how})`, async () => {
    const reference = newDevice();
    const { changes, next } = await oneEvent(reference);
    const app = openApp(reference);
    await app.loadSnapshot();
    const done = failAt(0, how);
    await app.saveChanges(changes, { day: next });
    const writes = done();
    assert.ok(writes >= 12, `쓰기 ${writes}번`);
    const after = await everything(reference);

    for (let n = 1; n <= writes; n += 1) {
      const idb = newDevice();
      const { changes: again, next: state } = await oneEvent(idb);
      const before = await everything(idb);
      const window = openApp(idb);
      await window.loadSnapshot();
      const restore = failAt(n, how);
      await assert.rejects(window.saveChanges(again, { day: state }), fails(how === 'full' ? 'full' : 'failed'));
      restore();
      assert.deepEqual(await everything(idb), before, `${n}번째 쓰기`);
      await window.saveChanges(again, { day: state });
      assert.deepEqual(await everything(idb), after, `${n}번째 쓰기 뒤 다시`);
    }
  });
}

test('저장하지 못한 판정은 다음 저장이나 다시 읽기에 함께 들어간다', async () => {
  const idb = newDevice();
  const { changes, next } = await oneEvent(idb);
  const app = openApp(idb);
  await app.loadSnapshot();
  const fail = async () => {
    const restore = failAt(1, 'full');
    await assert.rejects(app.saveChanges(changes, { day: next }), fails('full'));
    restore();
  };
  await fail();
  await app.saveChanges({ ...NOTHING, log: [entry('c')] });
  let { loaded, log } = await everything(idb);
  assert.deepEqual(log.map((e) => (e as LogEntry).id), ['a', 'b', 'c']);
  assert.equal(loaded.day!.seq, next.seq, '진행 중인 상태도 함께');

  changes.log = [entry('d')];
  await fail();
  assert.equal((await app.loadSnapshot()).snapshot.cards.length, 2);
  ({ loaded, log } = await everything(idb));
  assert.deepEqual(log.map((e) => (e as LogEntry).id), ['a', 'b', 'c', 'd']);
});

test('기록은 더하기만 한다: 같은 이름의 기록은 처음 것이 남는다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, log: [entry('a', { grade: 1 }), entry('a', { grade: 2 })] });
  await app.saveChanges({ ...NOTHING, log: [entry('a', { grade: 3 }), entry('b')] });
  assert.deepEqual((await app.logSince(0)).map((e) => [e.id, e.grade]), [['a', 1], ['b', undefined]]);
});

test('말마다의 답한 수: 카드를 바꾼 채점만, 되돌린 것은 빼고, 새로 시작한 말은 그 뒤의 것만. 새 기록만 더 세고, 새 기록이 없으면 쓰지 않는다', async () => {
  const kept = keptRecord('0.10.0');
  /** 기록 전체를 한 번에 센 것 */
  const count = (log: LogEntry[]): Tally => {
    const undone = new Set(log.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : [])));
    const from = new Map(log.flatMap((e, i) => (e.src === 'reset' ? [[e.itemId, i] as const] : [])));
    const out: Tally = {};
    log.forEach((e, i) => {
      if (!e.changed || e.grade === undefined || undone.has(e.id) || i < (from.get(e.itemId) ?? -1)) return;
      const t = (out[e.itemId] ??= { n: 0, miss: 0 });
      t.n += 1;
      if (e.grade === 1) t.miss += 1;
    });
    return out;
  };
  /** 되돌려져 0이 된 말은 없는 것과 같다 */
  const real = (t: Tally | undefined) => plain(Object.fromEntries(Object.entries(t ?? {}).filter(([, { n }]) => n > 0)));
  const idb = newDevice();
  assert.equal((await openApp(idb).loadSnapshot()).snapshot.tally, undefined, '기록이 없다');
  // 나누어 저장하고 그때마다 앱을 새로 연다. 되돌린 줄과 되돌려진 줄이 다른 때에 저장되기도 한다. 가운데에서 한 말을 새로 시작한다
  const some = kept.log.findLast((e) => e.src === 'undo' && kept.log.some((x) => x.id === e.undoes && x.changed))!;
  const restart = { ...some, id: 'reset:1', src: 'reset' as const, undoes: undefined, changed: true };
  const list = kept.log.flatMap((e, i): LogEntry[] => (i === 300 ? [restart, { ...some, id: 'late', undoes: kept.log.find((x) => x.itemId === some.itemId && x.changed)!.id }, e] : [e]));
  for (const size of [1, 40, 7, 120, 90, 500]) {
    const app = openApp(idb, { builtins: [] });
    const from = (await app.loadSnapshot(), (await app.logSince(0)).length);
    await app.saveChanges({ ...NOTHING, log: list.slice(from, from + size) });
    assert.deepEqual(real(await app.tally()), real(count(list.slice(0, from + size))), `${from + size}줄`);
  }
  assert.ok(Object.keys(count(list)).length > 20 && count(kept.log)[some.itemId]!.n > (count(list)[some.itemId]?.n ?? 0));
  const app = openApp(idb, { builtins: [] });
  const writes = failAt(0, 'full');
  assert.deepEqual(real((await app.loadSnapshot()).snapshot.tally), real(count(list)));
  assert.equal(writes(), 0);
  // 저장 공간이 없어도 센 것은 준다
  await app.saveChanges({ ...NOTHING, log: [{ ...kept.log.find((e) => e.changed && e.grade === 1)!, id: 'more' }] });
  const restore = failAt(1, 'full');
  assert.equal(Object.values((await app.tally())!).reduce((n, t) => n + t.n, 0), Object.values(count(list)).reduce((n, t) => n + t.n, 0) + 1);
  restore();
  // 백업에는 없고, 복원하면 그 기록으로 다시 센다
  const { text } = await app.exportBackup();
  assert.ok(!text.includes('"upTo"'));
  const next = openApp(newDevice(), { builtins: [] });
  await next.loadSnapshot();
  await next.saveChanges({ ...NOTHING, log: kept.log.slice(0, 50).map((e) => ({ ...e, id: `다른 ${e.id}` })) });
  await next.tally();
  assert.ok((await next.restoreBackup(text)).ok);
  assert.deepEqual(real((await next.loadSnapshot()).snapshot.tally), real(await app.tally()));
});

test('기록 찾기: 학습일부터, 최근 며칠, 항목별', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, log: [0, 1, 6, 7, 8].map((n) => entry(`${n}`, { day: DAY - n, itemId: n % 2 ? 'odd' : 'even' })) });
  const ids = (list: LogEntry[]) => list.map((e) => e.id).sort();
  assert.deepEqual(ids(await app.logSince(DAY - 1)), ['0', '1']);
  assert.deepEqual(ids(await app.recentLog(7, at(DAY))), ['0', '1', '6']);
  assert.deepEqual(ids(await app.itemLog('odd')), ['1', '7']);
});

test('설정은 준 것만 바뀌고, 끝난 하루와 연습은 지울 수 있다', async () => {
  const idb = newDevice();
  const { next } = await oneEvent(idb);
  const app = openApp(idb);
  await app.loadSnapshot();
  await app.saveSettings({ minutes: 30 });
  await app.saveSettings({ lastBackupAt: 5 });
  let loaded = await app.loadSnapshot();
  assert.deepEqual(plain(loaded.snapshot.settings), { courses: [ZH], lastBackupAt: 5, levels: {}, minutes: 30 });
  assert.equal(loaded.day!.day, next.day);
  await app.saveChanges(NOTHING, { day: undefined as unknown as null });
  assert.ok((await app.loadSnapshot()).day, '주지 않은 것은 그대로');
  await app.saveChanges(NOTHING, { day: null });
  loaded = await app.loadSnapshot();
  assert.equal(loaded.day, null);
});

test('두 창: 먼저 저장한 창이 이기고, 뒤진 창은 다시 읽어야 저장된다', async () => {
  const idb = newDevice();
  const { changes, next } = await oneEvent(idb);
  const [a, b] = [openApp(idb), openApp(idb)];
  await a.loadSnapshot();
  const old = await b.loadSnapshot();
  await a.saveChanges(changes, { day: next });
  const now = await everything(idb);

  const older = dispatch(old.day!, { type: 'stop', at: old.day!.seq }, at(DAY, 9));
  assert.equal(older.seq, next.seq, '순번이 같아도');
  await assert.rejects(b.saveChanges(older.changes, { day: older }), fails('stale'));
  await assert.rejects(b.saveSettings({ minutes: 10 }), fails('stale'), '하루 밖의 저장도');
  assert.deepEqual(await everything(idb), now);

  assert.equal((await b.loadSnapshot()).day!.seq, next.seq);
  await b.saveSettings({ minutes: 10 });
  await assert.rejects(a.saveSettings({ minutes: 30 }), fails('stale'), '이제는 앞의 창이 뒤졌다');
  const end = await everything(idb);
  assert.equal(end.loaded.snapshot.settings.minutes, 10);
  assert.deepEqual(end.log, now.log);
});

test('읽지 않은 창은 저장하지 못한다', async () => {
  await assert.rejects(openApp(newDevice()).saveSettings({ minutes: 10 }), fails('stale'));
});

test('기다리지 않고 이어 저장해도 부른 순서대로 들어간다', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  await Promise.all([10, 30, 20].map((minutes) => app.saveSettings({ minutes: minutes as 10 | 20 | 30 })));
  assert.equal((await app.loadSnapshot()).snapshot.settings.minutes, 20);
});

test('기다리지 않고 다시 읽어도 앞에 부른 저장이 모두 들어 있다. 앞의 저장이 실패했으면 다시 저장한 뒤에 읽고, 그래도 안 되면 옛것을 주지 않고 알린다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const mark = (itemId: string): Changes => ({ ...NOTHING, marks: [{ itemId, at: 1, star: true }] });
  const marks = async () => (await app.loadSnapshot()).snapshot.marks.map((m) => m.itemId).sort();
  void app.saveChanges(mark('a'));
  void app.saveChanges(mark('b'));
  assert.deepEqual(await marks(), ['a', 'b']);
  // 부른 저장이 아직 끝나지 않았고 곧 실패한다: 읽은 것에 그 변경이 없으면 부분을 다시 열 때 한 것을 되풀이한다
  let restore = failAt(1, 'full');
  const failed = assert.rejects(app.saveChanges(mark('c')), { code: 'full' });
  assert.deepEqual(await marks(), ['a', 'b', 'c']);
  restore();
  await failed;
  const proto = IDBObjectStore.prototype;
  const { put } = proto;
  proto.put = () => { throw new DOMException('', 'QuotaExceededError'); };
  const lost = assert.rejects(app.saveChanges(mark('d')), { code: 'full' });
  await assert.rejects(app.loadSnapshot(), { code: 'full' });
  proto.put = put;
  await lost;
  assert.deepEqual(await marks(), ['a', 'b', 'c', 'd']);
});

test('더 새 앱이 저장소를 고치면 막지 않고, 옛 창은 newer로 알린다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  const upgraded = new Promise<IDBDatabase>((resolve, reject) => {
    const request = idb.open('cems', DB_VERSION + 1);
    request.onblocked = () => reject(new Error('옛 창이 막음'));
    request.onsuccess = () => resolve(request.result);
  });
  const saving = app.saveSettings({ minutes: 10 }).catch((e: unknown) => e);
  (await upgraded).close();
  await saving;
  await assert.rejects(app.saveSettings({ minutes: 30 }), fails('newer'));
  await assert.rejects(app.loadSnapshot(), fails('newer'));
});

// ── 저장소의 판 올리기 ─────────────────────────────────
/** 내보낸 버전마다의 저장소. 만드는 법은 tests/ui/upgrade.mjs */
const RELEASED = readdirSync(new URL('./fixtures/', import.meta.url)).flatMap((f) => /^db-(.+)\.json\.gz$/.exec(f)?.[1] ?? []);
const layoutOf = ({ stores }: Dump) => Object.fromEntries(Object.entries(stores).map(([name, { rows: _rows, keys: _keys, ...layout }]) => [name, layout]));
const fresh = async () => { const idb = newDevice(); await openApp(idb).loadSnapshot(); return dump(idb); };
const NEXT = DB_VERSION + 1;
const without = (d: Dump, stores: string[], index: [string, string]): Dump => {
  const out = structuredClone(d);
  for (const name of stores) delete out.stores[name];
  out.stores[index[0]]!.index = out.stores[index[0]]!.index.filter(([name]) => name !== index[1]);
  return out;
};

test('내보낸 버전의 저장소를 열면 줄은 그대로이고 배치는 새 기기와 같다', async () => {
  assert.ok(RELEASED.includes('0.3.0'));
  const now = layoutOf(await fresh());
  for (const version of RELEASED) {
    const old = recorded(version);
    // 뒤의 것은 저장소 둘과 색인 하나가 아직 없던 판이라고 친다: 다음 판으로 올리며 새로 만든다
    for (const [from, lost, version] of [[old, [], DB_VERSION], [old, [], NEXT], [without(old, ['decks', 'uploads'], ['library', 'tags']), ['decks', 'uploads'], NEXT]] as [Dump, string[], number][]) {
      const idb = newDevice();
      await fill(from, idb);
      await openApp(idb, { builtins: [], version }).loadSnapshot();
      const after = await dump(idb);
      assert.equal(after.version, version);
      assert.deepEqual(layoutOf(after), now);
      // 붙여 넣은 글이 들던 항목의 사본만 옮긴다(0.6.0, tests/store/fixes.test.ts). 나머지는 한 줄도 바뀌지 않는다
      type Named = { id: string; by?: string; name: string };
      const emptied = (p: Pack): Pack => { if (p.source.type !== 'pasted') return p; const { variants: _v, ...rest } = p; return { ...rest, items: [] }; };
      const isMoved = (from.stores.packs!.rows as Pack[]).some((p) => p.source.type === 'pasted' && p.items.length);
      for (const [name, { rows, keys }] of Object.entries(from.stores)) {
        const now = after.stores[name]!;
        if (name === 'packs') assert.deepEqual(now.rows, (rows as Pack[]).map(emptied), name);
        else if (name === 'items' || name === 'variants') {
          const old = new Set((rows as Named[]).map((r) => r.id));
          assert.deepEqual(like(now.rows as Named[], rows).filter((r) => old.has(r.id)), rows, name);
          assert.ok(isMoved || now.rows.length === rows.length);
        } else if (name === 'running') {
          // 하던 하루에는 옮긴 항목이 접힌다: 만난 날(met)만 더해진다
          const day = (list: unknown[]) => JSON.parse(JSON.stringify((unsigned(list) as Named[]).filter((r) => r.name !== 'rev'), (k, v) => (k === 'met' && typeof v === 'number' ? undefined : v)));
          assert.deepEqual(like(day(now.rows), rows), day(rows), name);
        }
        else if (name === 'settings') assert.deepEqual(asWas(now.rows), asWas(rows), name);
        else assert.deepEqual([now.rows, now.keys], [rows, keys], name);
      }
      for (const name of lost) assert.deepEqual(after.stores[name]!.rows, []);
    }
  }
});

test('0.5.0까지 items에 넣어 둔 대화의 항목은 저장소에 그대로 있고 엔진에는 가지 않는다. 묶음의 새 판도 그 줄을 건드리지 않는다', async () => {
  for (const version of RELEASED) {
    const old = recorded(version);
    const idb = newDevice();
    await fill(old, idb);
    const app = openApp(idb);
    const { snapshot } = await app.loadSnapshot();
    const rows = old.stores.items!.rows as Item[];
    assert.ok(rows.some((it) => !it.by) && rows.some((it) => it.by));
    // 붙여 넣은 글에서 옮겨 온 항목은 더해진다. 있던 줄은 그대로다
    const had = (list: Item[]) => list.filter((it) => rows.some((r) => r.id === it.id));
    assert.deepEqual(plain(like(had(snapshot.items), rows)), plain(rows.filter((it) => it.by)), version);
    const next = structuredClone(builtinPacks[0]!);
    next.rev += 1;
    next.items = next.items.map((it) => ({ ...it, rev: it.rev + 1, ko: '새 판의 뜻' }));
    assert.ok((await app.importPacks(JSON.stringify(next))).ok);
    assert.deepEqual(like(had((await dump(idb)).stores.items!.rows as Item[]), rows), rows, version);
    assert.equal((await app.loadSnapshot()).snapshot.packs.find((p) => p.id === next.id)!.items[0]!.ko, '새 판의 뜻');
  }
});

test('내보낸 버전에서 하던 하루를 이어 마치고, 덱과 자료실과 백업도 쓸 수 있다', async () => {
  for (const version of RELEASED) {
    const old = recorded(version);
    const idb = newDevice();
    await fill(old, idb);
    const app = openApp(idb, { version: NEXT });
    let { day, snapshot } = await app.loadSnapshot();
    const { decks } = snapshot;
    assert.ok(day && decks!.length && snapshot.cards.length && snapshot.uploads!.every((u) => u.stored));
    const deck = await app.library.members(decks![0]!);
    assert.ok(deck.ids.length && (await app.library.entries(deck.ids)).length === deck.ids.length);
    const learner = beginner(new Set());
    let ms = day.lastMs;
    for (let i = 0; i < 300 && day.phase !== 'done'; i += 1) {
      // 단어 확인과 읽기는 Step에 없다
      const reading = readOf(day);
      const { e, secs } = day.phase === 'check' ? { e: { type: 'check', known: false }, secs: 8 }
        : reading ? { e: reading.kind === 'read' ? { type: 'read', activeMs: 60_000 } : { type: 'next' }, secs: 60 } : learner(stepOf(day), day);
      ms += secs * 1000;
      day = dispatch(day, { ...e, at: day.seq } as DayEvent, { ms, tz: day.tz });
      await app.saveChanges(day.changes, { day });
    }
    assert.equal(day.phase, 'done', version);
    const end = await everything(idb, builtinPacks, NEXT);
    const kept = old.stores.log!.rows as { id: string }[];
    assert.deepEqual(end.log.slice(0, kept.length), plain(kept));
    const again = newDevice();
    assert.ok((await openApp(again).restoreBackup((await openApp(idb, { version: NEXT }).exportBackup()).text)).ok);
    assert.deepEqual(await everything(again), end);
  }
});

test('0.8.0에서 하다 만 하루 넷(복습, 대화, 글, 더 하기)을 저장소에서 꺼내 이어 하면 0.8.0이 마친 것과 같다: 카드, 진행, 하루 기록, 복습 기록', async () => {
  const { days, libs } = leftDays();
  assert.deepEqual(Object.keys(days).length, 4);
  for (const [name, left] of Object.entries(days)) {
    const idb = newDevice();
    const before = openApp(idb, { builtins: [] });
    await before.loadSnapshot();
    for (const [i, lib] of libs.entries()) await before.library.saveLibFile(lib, 1, `s${i}`, i + 1);
    const { s } = left;
    for (const day of s.days) await before.saveChanges({ ...NOTHING, day });
    await before.saveChanges({ ...NOTHING, packs: s.packs, items: s.items, variants: s.variants, cards: s.cards, progress: s.progress, flags: s.flags, marks: s.marks, decks: s.decks, log: left.log, settings: s.settings }, { day: left.day });
    // 앱을 새로 열어 이어 한다
    const app = openApp(idb, { builtins: [] });
    const opened = await app.loadSnapshot();
    assert.deepEqual([plain(opened.day), sorted(opened.snapshot).cards], [plain(left.day), sorted(s).cards], `${name}: 연 모습`);
    let day = opened.day!;
    for (const [event, ms] of left.events) {
      const next = dispatch(day, { ...event, at: day.seq } as DayEvent, { ms, tz: day.tz });
      assert.notEqual(next, day, `${name}: ${event.type}을 받지 않음`);
      day = next;
      await app.saveChanges(day.changes, { day });
    }
    const [now, was] = [sorted((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot), sorted(left.end.s)];
    // app은 기록을 적은 앱의 버전이다. rule, how, want는 0.10.0이 등급이 있는 줄에 더 적는 칸이다
    const logs = (list: LogEntry[]) => plain(list).map(({ app: _app, rule: _r, how: _h, want: _w, ...entry }) => entry);
    assert.deepEqual([now.cards, now.progress, now.days], [was.cards, was.progress, was.days], name);
    assert.deepEqual(logs(await app.logSince(0)), logs(left.end.log), name);
    assert.deepEqual([day.phase, day.record], ['done', left.end.day.record], name);
  }
});

/** 기록의 줄에서 앱의 버전을 뺀 것 */
const withoutApp = (list: LogEntry[]) => plain(list).map(({ app: _app, ...entry }) => entry);
/** 내보낸 버전이 저장한 것 그대로의 기기. libs: 그 낱말 파일 */
/** 하던 것의 줄에서, 어느 앱이 저장했는지(app, 0.14.0부터 적는다)를 뺀 것 */
const unsigned = (rows: unknown[]) => rows.map((row) => { const { app: _app, ...old } = row as { name: string; app?: string }; return old; });
async function deviceOf(kept: KeptRecord, libs = kept.libs): Promise<IDBFactory> {
  const { s } = kept;
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  for (const [i, lib] of libs.entries()) await app.library.saveLibFile(lib, 1, `s${i}`, i + 1);
  for (const day of s.days) await app.saveChanges({ ...NOTHING, day });
  await app.saveChanges({ ...NOTHING, packs: s.packs, items: s.items, variants: s.variants, cards: s.cards, progress: s.progress, flags: s.flags, marks: s.marks, decks: s.decks, log: kept.log, settings: s.settings }, { day: kept.day, practice: kept.flash });
  // 그 버전은 하던 하루를 어느 앱이 저장했는지 적지 않았다(app, 0.14.0)
  const all = await dump(idb);
  all.stores.running!.rows = unsigned(all.stores.running!.rows);
  const old = newDevice();
  await fill(all, old);
  return old;
}

test('0.10.0의 기록을 처음 열 때 만난 말에 빈도의 단계가 붙는다. 그 밖에는 한 칸도 바뀌지 않고, 다시 열면 쓰지 않는다', async () => {
  const kept = keptRecord('0.10.0');
  // 넷에 하나는 빈도 값이 없다
  const libs = kept.libs.map((lib) => ({ ...lib, entries: lib.entries.map((e, i) => (i % 4 ? { ...e, z: i % 7 } : e)) }));
  const rows = new Map(libs.flatMap((lib) => lib.entries.map((e) => [e.id, e])));
  const idb = await deviceOf(kept, libs);
  const all = async () => (await dump(idb)).stores;
  const before = await all();
  const { snapshot, day } = await openApp(idb, { builtins: [] }).loadSnapshot();
  const after = await all();
  for (const [name, { rows: was }] of Object.entries(before)) {
    const noRev = (list: unknown[]) => (name === 'running' ? unsigned(list).filter((x) => x.name !== 'rev') : list);
    assert.deepEqual(plain(asWas(noRev(after[name]!.rows))), plain(asWas(noRev(was))), name);
  }
  const met = snapshot.items.filter((it) => rows.has(it.id));
  const wanted = (it: Item) => { const { z, lang } = rows.get(it.id)!; return freqOf(lang, z); };
  assert.deepEqual(met.map((it) => [it.id, it.attrs?.freq?.v, it.attrs?.freq?.by]), met.map((it) => [it.id, wanted(it), wanted(it) && 'calc']));
  assert.ok(met.filter(wanted).length > 8 && met.some((it) => !wanted(it)) && snapshot.items.some((it) => !rows.has(it.id)));
  // 하던 하루가 든 말에도
  const inDay = Object.values(day!.items).filter((it) => rows.has(it.id) && wanted(it));
  assert.ok(inDay.length > 3 && inDay.every((it) => it.attrs!.freq!.v === wanted(it)));
  const writes = failAt(0, 'full');
  await openApp(idb, { builtins: [] }).loadSnapshot();
  assert.equal(writes(), 0);

  // 같은 자료를 다시 받아도 그 말의 줄은 그대로다(붙인 것이 promote가 붙이는 것과 같다)
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  for (const [i, lib] of libs.entries()) await app.library.saveLibFile(lib, 1, `s${i}`, i + 5);
  // 글에서 올라온 말에는 자료의 이름(src)이 비어 있었고, 받을 때 채워진다(0.6.0부터)
  const unnamed = (list: unknown[]) => JSON.parse(JSON.stringify(list, (key, v) => (key === 'src' ? undefined : v)));
  assert.deepEqual(unnamed((await all()).items!.rows), unnamed(after.items!.rows));
});

test('0.10.0의 기록에 말을 고치는 일을 하고 저장소, 새 자료, 백업을 지난다: 지우고 되살린 말, 합치고 푼 말, 새로 시작한 말, 새 칸의 고침', async () => {
  const kept = keptRecord('0.10.0');
  const idb = await deviceOf(kept);
  const load = async () => (await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot;
  let ms = kept.views.ms;
  /** 앱을 새로 열어 하나를 하고 저장한다 */
  const change = async (make: (s: Snapshot, c: { ms: number; tz: number }) => Changes | { refused: string }) => {
    const app = openApp(idb, { builtins: [] });
    const { snapshot } = await app.loadSnapshot();
    const ch = make(snapshot, { ms: ms += 1000, tz: 540 });
    assert.ok('cards' in ch, JSON.stringify(ch));
    const { struck } = await warned(() => app.saveChanges(ch));
    assert.deepEqual(struck, []);
  };
  const again = async (change: (e: LibFile['entries'][number]) => LibFile['entries'][number]) => { const app = openApp(idb, { builtins: [] }); await app.loadSnapshot(); for (const lib of kept.libs) await app.library.saveLibFile({ ...lib, entries: lib.entries.map(change) }, 1, `x${ms}`, ms += 1000); };
  const cardsOf = (s: Snapshot, ...ids: string[]) => sorted(s).cards.filter((k) => ids.includes(k.itemId));
  const start = sorted(await load());
  const log = async () => plain(await openApp(idb, { builtins: [] }).logSince(0));
  const lines = await log();
  const alive = start.cards.filter((k) => k.s !== undefined && k.status === 'active');
  const [hidden, restarted] = [alive.find((k) => k.itemId.startsWith('en:') && !/ladder/.test(k.itemId))!.itemId, alive.find((k) => k.itemId.startsWith('zh:') && !/雨傘/.test(k.itemId))!.itemId];

  await change((s, c) => hideWord(s, hidden, c));
  await change((s, c) => mergeWords(s, 'en:ladder:uw1', 'en:ladder:uw2', c));
  await change((s, c) => restartWord(s, restarted, c));
  await change((s, c) => tagItems(s, ['en:candle:uw1', 'zh:雨傘:uw1'], ['회화', '시험 전'], [], c));
  await change((s, c) => fixItem(s, 'en:kettle:uw1', { pos: '동사', extra: { syn: 'boiler', usage: '' }, attrs: { cefr: 'C2', freq: '1' } }, c));
  await change((s, c) => setPrefs(s, { newPerDay: 7, order: { review: 'urgent' } }, c));
  await change((s, c) => saveFilter(s, '내 선택', { tags: ['회화'], not: { star: true } }, c, 'en'));
  const edited = sorted(await load());
  assert.ok(cardsOf(edited, hidden).every((k) => k.status === 'suspended') && cardsOf(edited, hidden).some((k) => k.s !== undefined));
  assert.ok(edited.marks.find((m) => m.itemId === hidden)!.off!.live!.length > 0);
  assert.equal(cardsOf(edited, 'en:ladder:uw1').length, 0);
  assert.ok(cardsOf(edited, restarted).every((k) => k.s === undefined && k.status === 'candidate'));
  assert.equal(edited.tally![restarted], undefined);
  // 손대지 않은 말의 카드와 지난 기록은 한 칸도 바뀌지 않는다
  const touched = [hidden, restarted, 'en:ladder:uw1', 'en:ladder:uw2'];
  const others = (s: Snapshot) => s.cards.filter((k) => !touched.includes(k.itemId));
  assert.deepEqual(others(edited), others(start));
  assert.deepEqual((await log()).slice(0, lines.length), lines);
  assert.ok((await log()).slice(lines.length).every((e) => e.src === 'reset' && e.itemId === restarted));

  // 모든 뜻과 칸이 바뀐 새 자료를 받아도 카드와 사용자의 말은 그대로이고, 숨긴 말은 돌아오지 않는다
  await again((e) => ({ ...e, ko: `${e.ko} 새 판`, pos: '새 품사', extra: { ...e.extra, syn: '새 말' } }));
  const next = sorted(await load());
  assert.deepEqual(next.cards, edited.cards);
  const said = (s: Snapshot) => plain(s.marks.map(({ fix, ...m }) => ({ ...m, fix: fix && { pos: fix.pos?.v, extra: Object.fromEntries(Object.entries(fix.extra ?? {}).map(([k, f]) => [k, f.v])), ko: fix.ko?.v, read: fix.read?.v } })));
  assert.deepEqual(said(next), said(edited));
  const kettle = next.items.find((it) => it.id === 'en:kettle:uw1')!;
  assert.deepEqual([kettle.pos, kettle.extra!.syn, kettle.ko], ['동사', 'boiler', '물 끓이는 주전자']);
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  const query = { lang: 'en' as const };
  const deck = { id: 'x', name: 'x', kind: 'words' as const, on: true, order: 0, createdDay: 1, query };
  assert.ok(!(await app.library.members(deck)).ids.includes(hidden));
  assert.deepEqual((await app.library.members({ ...deck, query: { ...query, attrs: { freq: ['1'] } } })).ids, ['en:kettle:uw1']);

  // 백업으로 옮긴 기기도 같다
  const moved = openApp(newDevice(), { builtins: [] });
  await moved.loadSnapshot();
  assert.ok((await moved.restoreBackup((await app.exportBackup()).text)).ok);
  assert.deepEqual(sorted((await moved.loadSnapshot()).snapshot), next);
  assert.deepEqual([next.settings.prefs!.newPerDay, next.settings.filters!.map((f) => f.name)], [7, ['내 선택']]);

  // 되살리고 풀면 처음의 카드다
  await change((s, c) => unhideWord(s, hidden, c));
  await change((s, c) => unmergeWord(s, 'en:ladder:uw1', c));
  assert.deepEqual(cardsOf(await load(), hidden, 'en:ladder:uw1', 'en:ladder:uw2'), cardsOf(start, hidden, 'en:ladder:uw1', 'en:ladder:uw2'));
  assert.ok((await openApp(idb, { builtins: [] }).library.members(deck)).ids.includes(hidden));
});

test('0.12.0이 받은 새 파일에서 옛(깨진) 문장에 남은 카드: 0.13.0을 처음 열 때 한 번 쓸 문장으로 옮긴다. 기억, 사용자가 고친 문장, 하던 하루는 그대로이고 다시 열면 쓰지 않는다', async () => {
  const kept: { day: number; backup: { state: { cards: Card[] } } } = JSON.parse(brotliDecompressSync(readFileSync(new URL('./fixtures/received-0.12.0.json.br', import.meta.url))).toString());
  const idb = newDevice();
  const first = openApp(idb, { builtins: [] });
  assert.ok((await first.restoreBackup(JSON.stringify(kept.backup))).ok);
  const { snapshot: s } = await openApp(idb, { builtins: [] }).loadSnapshot();
  const text = (id: string) => { const k = s.cards.find((c) => c.itemId === id)!; return [k.srcRef!.split(':').at(-1), s.variants.find((v) => v.id === k.srcRef)?.text, s.variants.find((v) => v.id === k.srcRef)?.ko]; };
  assert.deepEqual(Object.fromEntries(s.cards.map((k) => [k.itemId.split(':')[1], text(k.itemId)])), {
    ladder: ['1', 'A new ladder stood in the hall.', '새 사다리가 복도에 서 있었다.'], candle: ['1', 'A new candle burned all night.', '밤새 탔다.'], 雨傘: ['1', '她買了雨傘。', '그녀는 우산을 샀다.'],
    kettle: ['3', 'She filled the kettle twice.', '두 번 채웠다.'], // 틀림으로 판정된 문장은 밋밋하지 않은 문장으로
    basket: ['kept-1', 'My basket is full of plums.', '내 바구니에는 자두가 가득하다.'], // 사용자가 고친 문장
    pillow: ['1', 'He threw a pillow at me.', '나에게 던졌다.'], ribbon: ['1', 'A ribbon held the letters.', '편지를 묶고 있었다.'],
  });
  const memory = (list: Card[]) => plain(list.map(({ srcRef: _s, ...k }) => k)).sort((a, b) => (a.itemId < b.itemId ? -1 : 1));
  assert.deepEqual(memory(s.cards), memory(kept.backup.state.cards));
  assert.deepEqual([s.variants.filter((v) => /kept/.test(v.id)).map((v) => v.item), s.variants.filter((v) => v.dull).map((v) => v.text).sort()], [['en:basket:uw1'], ['A kettle here.', 'This is a candle.']]);
  // 도중에 실패하거나 닫히면 앞의 것 그대로이고, 다음에 열 때 한다
  const device = async () => { const x = newDevice(); assert.ok((await openApp(x, { builtins: [] }).restoreBackup(JSON.stringify(kept.backup))).ok); return x; };
  const [whole, broken] = [await device(), await device()];
  const count = failAt(0, 'full');
  await openApp(whole, { builtins: [] }).loadSnapshot();
  const total = count();
  const old = await contents(broken);
  assert.ok(total > 12);
  // 첫 쓰기(빈도의 단계를 붙였다는 줄)와 마지막 둘(세어 적어 두는 줄)은 실패해도 이 일과 상관없다
  for (const how of ['full', 'killed'] as const) for (let n = 2; n <= total - 2; n += 1) {
    const stop = failAt(n, how);
    const opened = await openApp(broken, { builtins: [] }).loadSnapshot();
    stop();
    assert.equal(opened.snapshot.cards.length, s.cards.length);
    assert.deepEqual(await contents(broken), old, `${how} ${n}`);
    await new Promise<void>((done) => { const open = broken.open('cems'); open.onsuccess = () => { const tx = open.result.transaction('settings', 'readwrite'); tx.objectStore('settings').delete('freq'); tx.oncomplete = () => { open.result.close(); done(); }; }; });
  }
  // 다시 열어도, 한 번 더 돌려도 바뀌지 않는다
  const once = await contents(idb);
  const writes = failAt(0, 'full');
  await openApp(idb, { builtins: [] }).loadSnapshot();
  assert.equal(writes(), 0);
  const again = newDevice();
  await openApp(again, { builtins: [] }).restoreBackup((await openApp(idb, { builtins: [] }).exportBackup()).text);
  await openApp(again, { builtins: [] }).loadSnapshot();
  assert.deepEqual(await contents(again), once);
  // 하던 하루를 이어 마친다: 하루가 든 옛 사본이 옮긴 자리를 되돌리지 않는다
  const app = openApp(idb, { builtins: [] });
  let d = (await app.loadSnapshot()).day!;
  assert.deepEqual([d.phase, d.screenAt], ['review', 1]);
  for (let n = 2; d.phase === 'review' && n < 30; n += 1) { d = dispatch(d, { type: 'review', missed: [], replayed: false, at: d.seq }, at(kept.day, n)); await app.saveChanges(d.changes, { day: d }); }
  const end = (await app.loadSnapshot()).snapshot;
  assert.deepEqual([d.struck ?? [], end.cards.every((k) => k.reps === 2), Object.fromEntries(end.cards.map((k) => [k.itemId, k.srcRef]))], [[], true, Object.fromEntries(s.cards.map((k) => [k.itemId, k.srcRef]))]);
});

/** 저장소에 든 것(저장 번호와 저장 층이 적어 두는 줄은 빼고) */
const contents = async (idb: IDBFactory) => Object.fromEntries(Object.entries((await dump(idb)).stores).map(([name, { rows }]) => [name, plain(asWas(rows)).filter((x) => (x as { name?: string }).name !== 'rev')]));

test('모두 지우기: 백업이 먼저 만들어지고, 지우면 설정과 열쇠만 남아 처음처럼 쓸 수 있으며, 그 백업을 되살리면 지우기 전과 같다', async () => {
  const kept = keptRecord('0.11.0');
  const idb = await deviceOf(kept);
  const app = openApp(idb);
  await app.loadSnapshot();
  await app.secrets.set('github', '지어낸 열쇠');
  await app.updateFeed(() => ({ repo: 'a/b', got: { 'words-en.cemslib': { sha: 'x', at: 1 } } as never, keyExpires: '2030-01-01' }));
  await app.saveSettings({ minutes: 45, asked: [{ lang: 'en', word: '없는말' }] });
  const before = await contents(idb);
  const ready = await app.prepareErase('all');
  assert.deepEqual(await contents(idb), before, '아직 지우지 않았다');
  assert.match(ready.name, /^cems-backup-\d{8}\.json\.gz$/);
  // 백업을 저장했다고 적는 일(설정)은 막지 않는다. 배운 것이 더 있으면 백업에 없으므로 지우지 않는다
  await app.saveSettings({ lastBackupAt: 5 });
  const early = await app.prepareErase('all');
  await app.saveChanges({ ...NOTHING, marks: [{ itemId: 'en:hammer:uw1', at: 9, star: true }] });
  await assert.rejects(early.erase(), { code: 'stale' });
  await app.saveChanges({ ...NOTHING, marks: [before.marks!.find((m) => (m as { itemId: string }).itemId === 'en:hammer:uw1') as never] });
  await assert.rejects(ready.erase(), { code: 'stale' });
  const last = await app.prepareErase('all');
  const whole = await contents(idb);
  await last.erase();
  await assert.rejects(app.saveChanges(NOTHING), { code: 'stale' }, '다시 읽기 전에는 저장하지 못한다');
  const { snapshot: s, day, practice } = await app.loadSnapshot();
  assert.deepEqual([s.items, s.cards, s.marks, s.flags, s.days, s.decks, s.uploads, s.variants, s.progress, day, practice, await app.logSince(0), s.tally, s.groups], [[], [], [], [], [], [], [], [], [], null, null, [], undefined, undefined]);
  assert.deepEqual(s.packs.map((p) => p.id).sort(), builtinPacks.map((p) => p.id).sort());
  const { prefs, minutes, courses, mix, groups, levels } = kept.s.settings;
  assert.deepEqual(plain(s.settings), plain({ prefs, courses, mix, groups, levels, minutes: 45, lastBackupAt: 5, feed: { repo: 'a/b', got: {}, keyExpires: '2030-01-01' } }), `${minutes}`);
  assert.equal(await app.secrets.get('github'), '지어낸 열쇠');
  const fresh = startDay(s, { ms: kept.views.ms, tz: 540 });
  await app.saveChanges(fresh.changes, { day: fresh });
  assert.ok((await app.restoreBackup(last.bytes)).ok);
  await app.loadSnapshot();
  assert.deepEqual(await contents(idb), whole);
  // 다른 창이 먼저 저장했으면 지우지 않는다
  const mine = await app.prepareErase('all');
  const other = openApp(idb);
  await other.loadSnapshot();
  await other.saveChanges({ ...NOTHING, marks: [{ itemId: 'x', at: 1, star: true }] });
  await assert.rejects(mine.erase(), { code: 'stale' });
});

test('학습 기록 지우기: 카드, 기록, 하루, 진행만 없어지고 단어를 처음 만나는 때로 돌아간다. 직접 만든 말, 고침, 태그, 덱, 글, 자료는 남는다. 되살리면 전과 같다', async () => {
  const kept = keptRecord('0.11.0');
  const idb = await deviceOf(kept);
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  const whole = await contents(idb);
  const ready = await app.prepareErase('records');
  await ready.erase();
  const { snapshot: s, day, practice } = await app.loadSnapshot();
  const now = await contents(idb);
  for (const name of ['packs', 'flags', 'decks', 'library', 'uploads', 'settings']) assert.deepEqual(now[name], whole[name], name);
  assert.deepEqual([day, practice, s.progress, s.days, await app.logSince(0), s.tally], [null, null, [], [], [], undefined]);
  assert.ok(s.cards.every((k) => k.s === undefined && k.reps === 0));
  const own = (x: { items: Item[] }) => x.items.filter((it) => it.by !== 'library').map((it) => it.id).sort();
  assert.deepEqual(own(s), own(kept.s));
  const said = (list: Mark[]) => plain(list.map(({ lost: _l, off, merged, ...m }) => ({ ...m, off: off?.at, into: merged?.into }))).sort((a, b) => (a.itemId < b.itemId ? -1 : 1));
  assert.deepEqual(said(s.marks), said(kept.s.marks));
  // 배우던 낱말 파일의 말이 덱에서 다시 새 단어로 나온다. 숨긴 말은 나오지 않는다
  const c = { ms: kept.views.ms, tz: 540 };
  const fed = { ...s, ...(await createFeeder(app.library).load(s, c)) };
  const next = Object.values(fed.feed!).flat().map((e) => e.id);
  assert.ok(next.includes('en:hammer:uw1') && next.includes('zh:鑰匙:uw1') && !next.includes('en:pillow:uw1'), next.join(' '));
  // 이어서 복습할 수 있다: 남은 말이 처음 넣은 때처럼 나온다
  let d = startPart(fed, null, 'review', c)!;
  await app.saveChanges(d.changes, { day: d });
  for (let n = 1; d.phase === 'review' && n < 40; n += 1) {
    const step = stepOf(d);
    assert.equal(step.kind, 'review');
    d = dispatch(d, { ...(step.kind === 'review' && step.screen.dir === 'produce' ? { type: 'produce', result: 'known' } : { type: 'review', missed: [], replayed: false }), at: d.seq } as DayEvent, { ...c, ms: c.ms + n * 9000 });
    await app.saveChanges(d.changes, { day: d });
  }
  assert.deepEqual([d.struck ?? [], (await app.loadSnapshot()).snapshot.cards.filter((k) => k.s !== undefined).length], [[], 3]);
  assert.ok((await app.restoreBackup(ready.bytes)).ok);
  await app.loadSnapshot();
  assert.deepEqual(await contents(idb), whole);
});

test('글과 단어 자료 지우기: 그 글과 자료만 없어지고 배운 말, 카드, 기록은 남는다', async () => {
  const kept = keptRecord('0.11.0');
  for (const what of ['texts', 'words'] as const) {
    const idb = await deviceOf(kept);
    const app = openApp(idb, { builtins: [] });
    const { snapshot: before } = await app.loadSnapshot();
    await (await app.prepareErase(what)).erase();
    const { snapshot: s } = await app.loadSnapshot();
    const key = (list: Card[]) => list.map((k) => [cardKey(k), k.s, k.reps, k.status]).sort();
    assert.deepEqual([key(s.cards), s.items.map((it) => it.id).sort()], [key(before.cards), before.items.map((it) => it.id).sort()], what);
    assert.equal((await app.logSince(0)).length, kept.log.length);
    assert.deepEqual([s.packs.filter((p) => p.source.type === 'pasted').length, s.uploads!.length], what === 'texts' ? [0, 2] : [before.packs.filter((p) => p.source.type === 'pasted').length, 0]);
  }
});

test('단어와 기록의 표: 만난 말의 뜻(고친 것)과 횟수가 표 파일로 나온다. 엑셀이 읽는 파일이고, 저장소는 그대로다', async () => {
  const kept = keptRecord('0.11.0');
  const idb = await deviceOf(kept);
  const app = openApp(idb, { builtins: [] });
  const { snapshot: s } = await app.loadSnapshot();
  const before = await contents(idb);
  const now = new Date(kept.views.ms);
  const { name, text } = await app.exportRecords(now);
  assert.match(name, /^cems-records-\d{8}\.csv$/);
  assert.ok(text.startsWith('\ufeff'));
  assert.equal(text.slice(1), recordsCsv(s, { ms: now.getTime(), tz: -now.getTimezoneOffset() }));
  const [table] = await readTable(new TextEncoder().encode(text), name);
  const column = table!.rows[0]!.indexOf('lemma');
  assert.ok(column >= 0 && table!.rows.length > 30 && table!.rows.some((r) => r[column] === 'kettle' && r.includes('물 끓이는 주전자')));
  assert.deepEqual(await contents(idb), before);
});

test('통계가 드는 기록: 보이는 기간을 먼저, 그 앞을 뒤에 읽어도 한 번에 읽은 것과 같다. 닫으면 새로 읽는다', async () => {
  const kept = keptRecord('0.11.0');
  const app = openApp(await deviceOf(kept), { builtins: [] });
  await app.loadSnapshot();
  const all = plain(await app.logSince(0));
  const last = all.at(-1)!.day;
  const held = app.openLog();
  const [week, month, whole] = await Promise.all([held.since(last - 6), held.since(last - 29), held.since(0)]);
  assert.deepEqual([plain(week), plain(month), plain(whole)], [all.filter((e) => e.day >= last - 6), all.filter((e) => e.day >= last - 29), all]);
  assert.deepEqual(plain(await held.since(last - 6)), plain(week));
  held.close();
  await app.saveChanges({ ...NOTHING, log: [{ ...all.at(-1)!, id: '새 줄' }] });
  assert.equal((await held.since(0)).length, all.length + 1);
});

test('하던 판(고르기, 쳐 넣기)은 연습의 자리에 저장되고, 앱을 다시 열어도 백업을 지나도 같다', async () => {
  const kept = keptRecord('0.11.0');
  const idb = await deviceOf(kept);
  const app = openApp(idb, { builtins: [] });
  const { snapshot: s } = await app.loadSnapshot();
  const c = { ms: kept.views.ms, tz: 540 };
  const recent = await app.recentLog(7, c);
  for (const [lang, mode] of [['en', 'pickKo'], ['zh-TW', 'pinyin']] as const) {
    const pool = await app.library.quizRows(s, quizWant(s, recent, { lang }, mode, 10, c), 1);
    const p = startQuiz(s, recent, { lang }, mode, { size: 10 }, pool, c)!;
    assert.ok(p.quiz.length > 2, mode);
    await app.saveChanges(p.changes, { practice: p });
    assert.deepEqual(plain((await openApp(idb, { builtins: [] }).loadSnapshot()).practice), plain(p));
    const next = openApp(newDevice(), { builtins: [] });
    await next.loadSnapshot();
    assert.ok((await next.restoreBackup((await app.exportBackupFile()).bytes)).ok);
    const moved = await next.loadSnapshot();
    assert.deepEqual([plain(moved.practice), plain(moved.day)], [plain(p), plain(kept.day)]);
  }
});

test('답마다 앱을 닫았다 열며 푼 판은 닫지 않고 푼 것과 같다: 카드, 기록, 하던 하루. 틀린 고르기는 카드에 몰랐음으로 남고 하던 복습에서도 빠진다', async () => {
  const kept = keptRecord('0.11.0');
  const play = async (closes: boolean) => {
    const idb = await deviceOf(kept);
    let app = openApp(idb, { builtins: [] });
    let { snapshot: s, day } = await app.loadSnapshot();
    const c = (n: number) => ({ ms: kept.views.ms + n * 7000, tz: 540 });
    for (const [i, [lang, mode]] of ([['en', 'pickKo'], ['zh-TW', 'pinyin'], ['en', 'spell']] as const).entries()) {
      const recent = await app.recentLog(7, c(i * 100));
      const pool = await app.library.quizRows(s, quizWant(s, recent, { lang }, mode, 10, c(i * 100)), 1);
      let p = startQuiz(s, recent, { lang }, mode, { size: 10 }, pool, c(i * 100))!;
      await app.saveChanges(p.changes, { practice: p });
      for (let n = 1; quizOf(p); n += 1) {
        const q = quizOf(p)!;
        const wrong = n % 3 === 0;
        p = n === 5 ? backQuiz(p, c(i * 100 + n)) : answerQuiz(p, q.form === 'choice' ? { form: 'choice', pick: wrong ? q.options.findIndex((_, k) => !q.right.includes(k)) : q.right[0]! } : { form: 'typed', text: wrong ? 'zz' : q.answer }, c(i * 100 + n));
        day = applyToDay(day!, p.changes);
        await app.saveChanges(p.changes, { practice: p, day });
        if (!closes) continue;
        app = openApp(idb, { builtins: [] });
        const again = await app.loadSnapshot();
        ({ snapshot: s, day } = again);
        p = again.practice as QuizState;
      }
      await app.saveChanges(NOTHING, { practice: null });
      s = (await app.loadSnapshot()).snapshot;
    }
    return everything(idb, []);
  };
  const [open, closed] = [await play(false), await play(true)];
  assert.deepEqual(closed, open);
  const mine = (open.log as LogEntry[]).slice(kept.log.length);
  assert.ok(mine.filter((e) => e.drill?.kind === 'pickKo').length > 5 && mine.some((e) => e.retry) && mine.some((e) => e.src === 'undo') && mine.some((e) => e.changed && e.grade === 1));
  assert.ok(open.loaded.snapshot.cards.length >= kept.s.cards.length);
});

for (const [version, what] of [['0.11.0', '성조 연습'], ['0.12.0', '섞어서 푸는 판'], ['0.13.0', '섞어서 푸는 판']] as const) test(`${version}에서 하다 만 ${what}을 이어 마치면 ${version}이 마친 것과 같다`, async () => {
  const kept = keptRecord(version);
  const left = (kept.tone ?? kept.quiz)!;
  const idb = await deviceOf({ ...kept, s: left.s, log: left.log, day: left.day, flash: left.practice as never });
  const app = openApp(idb, { builtins: [] });
  const opened = await app.loadSnapshot();
  assert.deepEqual([plain(opened.day), plain(opened.practice), sorted(opened.snapshot).cards], [left.day, left.practice, sorted(left.s).cards]);
  let [day, drill] = [opened.day!, opened.practice as DrillState | QuizState];
  for (const [to, event, ms] of left.events) {
    const c = { ms, tz: 540 };
    if (to === 'drill') {
      drill = drill.kind === 'quiz' ? answerQuiz(drill, event as QuizAnswer, c) : answerDrill(drill, event as DrillAnswer, c);
      day = applyToDay(day, drill.changes);
      await app.saveChanges(drill.changes, { practice: drill, day });
    } else {
      day = dispatch(day, { ...event, at: day.seq } as DayEvent, c);
      drill = applyToPractice(drill, day.changes);
      await app.saveChanges(day.changes, { day, practice: drill });
    }
  }
  const [now, was] = [sorted((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot), sorted(left.end.s)];
  for (const name of ['cards', 'progress', 'days', 'marks', 'flags', 'items'] as const) assert.deepEqual(now[name], was[name], name);
  assert.deepEqual(withoutApp(await app.logSince(0)), withoutApp(left.end.log));
});

for (const version of ['0.12.0', '0.13.0'] as const) test(`${version}에서 하다 만 낱말 확인을 이어 마치면 ${version}이 마친 것과 같다${version === '0.12.0' ? ': 옛 답(알았음, 몰랐음)은 옛 뜻 그대로다' : ''}`, async () => {
  const kept = keptRecord(version);
  for (const left of Object.values(kept.words!)) {
    const idb = await deviceOf({ ...kept, s: left.s, log: left.log, day: left.day, flash: null as never });
    const app = openApp(idb, { builtins: [] });
    let day = (await app.loadSnapshot()).day!;
    assert.deepEqual(plain(day), left.day);
    for (const [, event, ms] of left.events) {
      const next = dispatch(day, { ...event, at: day.seq } as DayEvent, { ms, tz: 540 });
      assert.notEqual(next, day);
      day = next;
      await app.saveChanges(day.changes, { day });
    }
    const [now, was] = [sorted((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot), sorted(left.end.s)];
    for (const name of ['cards', 'progress', 'marks', 'flags', 'items', 'variants'] as const) assert.deepEqual(now[name], was[name], name);
    // 단추마다의 수(checkBy, 0.13.0)만 더해질 수 있다
    assert.deepEqual(version === '0.12.0' ? now.days.map(({ checkBy: _by, ...r }) => r) : now.days, was.days);
    assert.deepEqual(withoutApp(await app.logSince(0)), withoutApp(left.end.log));
  }
});

test('0.13.0에서 화자가 셋인 대화의 역할 말하기를 하다 만 하루: 말할 줄이 달라졌으므로 그 단계만 처음부터 한다. 멈추지 않고, 기록은 그대로이며, 0.14.0에서 하다 만 것은 그 자리에서 이어진다', async () => {
  const kept = keptRecord('0.13.0');
  const left = kept.role!;
  const [st, pack] = [left.day.stages[left.day.stageAt]!, Object.values(left.day.packs).find((p) => p.speakers?.length === 3)!];
  assert.ok(st.sec === 'tryout' && st.kind === 'role' && st.pack === pack.id && st.speaker === pack.speakers![1]!.id && left.day.pos === 1);
  // 다른 부분으로 옮겨 두고 온 자리도 같다
  const away: DayState = { ...left.day, parts: { ...left.day.parts!, places: { 'text:zh-TW.dialogue': { stage: st, pos: 1 } } } };
  const other = openApp(await deviceOf({ ...kept, s: left.s, log: left.log, day: away, flash: null as never }), { builtins: [] });
  assert.equal((await other.loadSnapshot()).day!.parts!.places!['text:zh-TW.dialogue']!.pos, 0);

  const idb = await deviceOf({ ...kept, s: left.s, log: left.log, day: left.day, flash: null as never });
  const app = openApp(idb, { builtins: [] });
  const opened = await app.loadSnapshot();
  let day = opened.day!;
  assert.deepEqual(plain(day), { ...left.day, pos: 0 });
  assert.deepEqual([sorted(opened.snapshot), plain(await app.logSince(0))], [{ ...sorted(left.s), uploads: plain(opened.snapshot.uploads), tally: plain(opened.snapshot.tally), groups: plain(opened.snapshot.groups) }, plain(left.log)]);
  const said: number[] = [];
  let ms = day.lastMs;
  const say = async () => { const step = stepOf(day); assert.ok(step.kind === 'role'); said.push(step.line); day = dispatch(day, { type: 'role', ok: true, at: day.seq }, { ms: ms += 9000, tz: 540 }); await app.saveChanges(day.changes, { day }); };
  await say();
  await say();
  // 이제는 이 앱이 저장한 하루다: 닫았다 열어도 그 자리이다
  const again = (await openApp(idb, { builtins: [] }).loadSnapshot()).day!;
  assert.equal(again.pos, 2);
  while (day.phase === 'lesson' && stepOf(day).kind === 'role') await say();
  assert.deepEqual(said, pack.lines.flatMap((l, i) => (l.sp === pack.speakers![0]!.id ? [] : [i])));
  const end = (await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot;
  assert.ok(end.progress.find((p) => p.packId === pack.id)!.roles[st.speaker] !== undefined);
  assert.deepEqual(plain(await app.logSince(0)).slice(0, left.log.length), plain(left.log));
});

for (const version of ['0.9.0', '0.10.0', '0.11.0', '0.12.0', '0.13.0'] as const) test(`${version}의 기록: 열어도 카드, 고침, 기록은 한 칸도 바뀌지 않고 보이는 것이 같으며, 하다 만 것을 이어 마치면 ${version}이 마친 것과 같다`, async () => {
  const kept = keptRecord(version);
  const { s, views } = kept;
  const idb = await deviceOf(kept);
  const app = openApp(idb, { builtins: [] });
  const opened = await app.loadSnapshot();
  assert.deepEqual([sorted(opened.snapshot).cards, plain(opened.day), plain(opened.practice), plain(await app.logSince(0))], [sorted(s).cards, plain(kept.day), plain(kept.flash), plain(kept.log)]);
  for (const name of ['marks', 'flags', 'items', 'variants', 'progress', 'days'] as const) assert.deepEqual(sorted(opened.snapshot)[name], sorted(s)[name], name);

  const c = { ms: views.ms, tz: 540 };
  const recent = await app.recentLog(7, c);
  const curves = Object.fromEntries(opened.snapshot.cards.map((k) => {
    const m = memoryOf(k.itemId, opened.snapshot, kept.log, c, k.dir);
    return [`${k.itemId}|${k.dir}`, m && { status: m.status, dueDay: m.dueDay, s: m.s, intervals: m.intervals, reviews: m.reviews, points: m.curve.length }];
  }));
  assert.deepEqual(plain(curves), plain(views.curves));
  assert.deepEqual(notebook(opened.snapshot, recent, { recent: 'missed' }, 'due', c).rows.map((r) => r.item.id).sort(), views.missed);
  assert.deepEqual(plain(Object.fromEntries(notebook(opened.snapshot, recent, {}, 'due', c).rows.map((r) => [r.item.id, r.status]))), plain(views.status));

  let day = opened.day!;
  if (version !== '0.9.0') {
    let flash = opened.practice as FlashState;
    for (const [to, event, ms] of kept.events) {
      const at1 = { ms, tz: 540 };
      if (to === 'flash') {
        flash = 'back' in event ? backFlash(flash, at1) : answerFlash(flash, event.g!, at1);
        day = applyToDay(day, flash.changes);
        await app.saveChanges(flash.changes, { practice: flash, day });
      } else {
        const next = dispatch(day, { ...event, at: day.seq } as DayEvent, at1);
        assert.notEqual(next, day, `${event.type}을 받지 않음`);
        day = next;
        flash = applyToPractice(flash, day.changes);
        await app.saveChanges(day.changes, { day, practice: flash });
      }
    }
    const [now, was] = [sorted((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot), sorted(kept.end.s)];
    for (const name of ['cards', 'progress', 'days', 'marks', 'flags', 'items'] as const) assert.deepEqual(now[name], was[name], name);
    return assert.deepEqual(withoutApp(await app.logSince(0)), withoutApp(kept.end.log));
  }
  // 이어 마치기(0.10.0): 플래시카드의 답은 이제 복습으로 계산되므로 그 단어들은 0.9.0과 달라진다(일부러). 복습의 사건만 보내면 그 밖의 카드는 0.9.0이 마친 것과 같다
  const flashed = new Set(kept.flash.flash.map((x) => x.itemId));
  for (const [to, event, ms] of kept.events) {
    if (to !== 'day') continue;
    const next = dispatch(day, { ...event, at: day.seq } as DayEvent, { ms, tz: 540 });
    assert.notEqual(next, day, `${event.type}을 받지 않음`);
    day = next;
    await app.saveChanges(day.changes, { day });
  }
  const [now, was] = [sorted((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot), sorted(kept.end.s)];
  const rest = (cards: Card[]) => cards.filter((k) => !flashed.has(k.itemId));
  assert.deepEqual([rest(now.cards), now.progress, now.cards.length], [rest(was.cards), was.progress, was.cards.length]);
  const after = new Map((await app.logSince(0)).map((e) => [e.id, e]));
  assert.ok(kept.log.every((e) => JSON.stringify(plain(after.get(e.id))) === JSON.stringify(e)), '옛 줄은 한 칸도 바뀌지 않는다');
});

test('판을 올리다 실패하면 옛 판 그대로이고, 다음에 열면 된다', async () => {
  const from = without(recorded('0.3.0'), ['decks'], ['library', 'tags']);
  const { prototype } = (globalThis as unknown as { IDBDatabase: { prototype: IDBDatabase } }).IDBDatabase;
  const real = prototype.createObjectStore;
  for (const [name, code] of [['QuotaExceededError', 'full'], ['UnknownError', 'unavailable']] as const) {
    const idb = newDevice();
    await fill(from, idb);
    prototype.createObjectStore = () => { throw new DOMException('', name); };
    try {
      await assert.rejects(openApp(idb, { version: NEXT }).loadSnapshot(), fails(code));
    } finally {
      prototype.createObjectStore = real;
    }
    assert.deepEqual(await dump(idb), from);
    assert.ok((await openApp(idb, { version: NEXT }).loadSnapshot()).day);
    assert.equal((await dump(idb)).version, NEXT);
  }
});

// ── 복습한 카드를 지키는 규칙(DESIGN 10장). 저장소에는 guardRemovals가 지나게 한 것만 남는다 ──

const key = (itemId: string) => ({ itemId, dir: 'listen' as const });
/** n번 복습한 카드 */
const learnt = (itemId: string, reps: number, o = {}) => card(itemId, { s: reps * 2, d: 5, reps, lastDay: DAY, dueDay: DAY + reps, ...o });
/** 기억 없는 후보 */
const blank = (itemId: string) => ({ ...key(itemId), status: 'candidate' as const, evidenceAt: [DAY], reps: 0, lapses: 0, shown: {} });
type Kept = Record<string, number | '후보'>;
const kept = (cards: Changes['cards']): Kept => Object.fromEntries(cards.map((c) => [c.itemId, c.s === undefined ? '후보' as const : c.reps]).sort());
/** 카드가 든 기기. 그 창은 이미 읽어 두었다 */
async function withCards(...cards: Changes['cards']) {
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, cards });
  return { idb, app, now: async () => kept((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot.cards) };
}
/** 막을 때 콘솔에 남기는 오류를 모은다 */
function warned<T>(work: () => Promise<T>): Promise<{ value: T; struck: string[] }> {
  const struck: string[] = [];
  const spy = mock.method(console, 'error', (_: string, keys: string[]) => { struck.push(...keys); });
  return work().then((value) => ({ value, struck })).finally(() => spy.mock.restore());
}

/** 사용자가 이름으로 청한 '기록 지우고 새로'(0.11.0): 그 말의 카드만 빈 카드가 된다 */
const RESTARTED: GuardCase[] = [
  ['새로 시작한 말', [learnt('a', 3)], { cards: [blank('a')], restarted: ['a'] }, { a: '후보' }, []],
  ['새로 시작한 말이 아닌 말도 함께 덮으려 함', [learnt('a', 3), learnt('b', 5)], { cards: [blank('a'), blank('b')], restarted: ['a'] }, { a: '후보', b: 5 }, ['b|listen']],
  ['새로 시작한 말이라도 카드를 지우지는 못함', [learnt('a', 3)], { removedCards: [key('a')], restarted: ['a'] }, { a: 3 }, ['a|listen']],
];

test('복습한 카드는 기억을 이어받는 카드가 있을 때만 지워지고, 기억 없는 카드로 덮이지 않는다', async () => {
  const move = (from: string, to: string) => ({ from: key(from), to: key(to) });
  const cases: GuardCase[] = [
    ['후보는 그냥 지워진다', [blank('a')], { removedCards: [key('a')] }, {}, []],
    ['그냥 지우기', [learnt('a', 3)], { removedCards: [key('a')] }, { a: 3 }, ['a|listen']],
    ['빈 후보로 덮기', [learnt('a', 3)], { cards: [blank('a')] }, { a: 3 }, ['a|listen']],
    ['복습한 카드로 덮기는 된다', [learnt('a', 3)], { cards: [learnt('a', 4)] }, { a: 4 }, []],
    ['옮기며 지우기', [learnt('a', 3), blank('b')], { cards: [learnt('b', 3)], removedCards: [key('a')], carried: [move('a', 'b')] }, { b: 3 }, []],
    ['더 많이 복습한 카드가 저장되어 있음', [learnt('a', 3), learnt('b', 5)], { removedCards: [key('a')], carried: [move('a', 'b')] }, { b: 5 }, []],
    ['적혀 있지 않음', [learnt('a', 3)], { cards: [learnt('b', 3)], removedCards: [key('a')] }, { a: 3, b: 3 }, ['a|listen']],
    ['이어받는 카드가 복습을 덜 했음', [learnt('a', 3)], { cards: [learnt('b', 2)], removedCards: [key('a')], carried: [move('a', 'b')] }, { a: 3, b: 2 }, ['a|listen']],
    ['이어받는 카드에 기억이 없음', [learnt('a', 3)], { cards: [blank('b')], removedCards: [key('a')], carried: [move('a', 'b')] }, { a: 3, b: '후보' }, ['a|listen']],
    ['이어받는 카드가 없음', [learnt('a', 3)], { removedCards: [key('a')], carried: [move('a', 'b')] }, { a: 3 }, ['a|listen']],
    ['서로에게 옮기며 둘 다 지움', [learnt('a', 3), learnt('b', 3)], { removedCards: [key('a'), key('b')], carried: [move('a', 'b'), move('b', 'a')] }, { a: 3, b: 3 }, ['a|listen', 'b|listen']],
    ['넣으면서 지움', [learnt('a', 3)], { cards: [learnt('a', 4)], removedCards: [key('a')] }, { a: 4 }, ['a|listen']],
    ['이어받을 카드를 빈 카드로 덮음', [learnt('a', 3), learnt('b', 5)], { cards: [blank('b')], removedCards: [key('a')], carried: [move('a', 'b')] }, { a: 3, b: 5 }, ['a|listen', 'b|listen']],
    ['다른 방향의 카드는 이어받은 것이 아니다', [learnt('a', 3)], { cards: [{ ...learnt('b', 3), dir: 'produce' }], removedCards: [key('a')], carried: [move('a', 'b')] }, { a: 3, b: 3 }, ['a|listen']],
  ];
  await guarded(cases);
});

test('사용자가 새로 시작한 말의 카드만 빈 카드로 덮인다', () => guarded(RESTARTED));

type GuardCase = [why: string, had: Changes['cards'], change: Partial<Changes>, left: Kept, struck: string[]];
async function guarded(cases: GuardCase[]) {
  for (const [why, had, change, left, struck] of cases) {
    const rest: Partial<Changes> = { log: [entry(why)], marks: [{ itemId: 'x', at: 1, star: true }], flags: [{ sentenceRef: 'p/L1', at: 1, kind: 'odd', resolved: false }], settings: { minutes: 10 } };
    const asked = structuredClone({ ...NOTHING, ...rest, ...change });
    const whole = structuredClone(asked);
    const { app, idb, now } = await withCards(...had);
    const got = await warned(() => app.saveChanges(asked));
    assert.deepEqual([await now(), got.struck], [left, struck], why);
    assert.deepEqual(asked, whole, `${why}: 받은 변경은 고치지 않는다`);
    // 막힌 것 말고는 모두 저장된다
    const { loaded, log } = await everything(idb, []);
    assert.deepEqual([log.map((e) => (e as LogEntry).id), loaded.snapshot.marks.length, loaded.snapshot.flags.length, loaded.snapshot.settings.minutes], [[why], 1, 1, 10], why);
    // 화면의 사본도 같다
    const copy = applyChanges({ ...loaded.snapshot, cards: had }, whole);
    assert.deepEqual(kept(copy.cards), left, `${why}: 화면의 사본`);
    // 같은 변경이 다시 와도 결과는 같다
    await warned(() => app.saveChanges(whole));
    assert.deepEqual(await now(), left, `${why}: 두 번`);
  }
}

test('저장하지 못한 변경을 다시 보내도 복습한 카드의 기억은 한 곳에 남는다. 옮김과 지움이 다른 변경에 나뉘어 있어도 같다', async () => {
  const carried = [{ from: key('a'), to: key('b') }];
  const moved: Changes = { ...NOTHING, cards: [learnt('b', 3)], log: [entry('옮김')] };
  const gone: Changes = { ...NOTHING, removedCards: [key('a')], carried, log: [entry('지움')] };
  const lost: Changes = { ...NOTHING, removedCards: [key('c')], cards: [blank('d')], log: [entry('막힘')] };
  const had = [learnt('a', 3), blank('b'), learnt('c', 2), learnt('d', 9)];
  const orders: [string, Changes[], Kept, string[]][] = [
    ['한 변경에서', [{ ...moved, removedCards: gone.removedCards, carried }, lost], { b: 3, c: 2, d: 9 }, ['c|listen', 'd|listen']],
    ['옮긴 후 지움', [moved, gone, lost], { b: 3, c: 2, d: 9 }, ['c|listen', 'd|listen']],
    // 이어받을 카드가 아직 없을 때 온 지움은 막히고, 뒤에 옮겨도 둘 다 남는다. 잃는 것은 없다
    ['지운 후 옮김', [gone, moved, lost], { a: 3, b: 3, c: 2, d: 9 }, ['a|listen', 'c|listen', 'd|listen']],
  ];
  for (const [why, list, left, struck] of orders) {
    const direct = await withCards(...had);
    const { struck: first } = await warned(async () => { for (const ch of list) await direct.app.saveChanges(ch); });
    assert.deepEqual([await direct.now(), first], [left, struck], why);
    const want = await everything(direct.idb, []);
    for (const how of ['full', 'killed'] as const) for (const n of [1, 2, 3, 4]) {
      const late = await withCards(...had);
      await warned(async () => {
        // 앞의 것이 모두 실패하고, 마지막 저장이 함께 싣는다
        for (const [i, ch] of list.entries()) {
          if (i === list.length - 1) { await late.app.saveChanges(ch); continue; }
          const restore = failAt(Math.min(n, 2), how);
          await assert.rejects(late.app.saveChanges(ch), `${why} ${how} ${n}`);
          restore();
          assert.deepEqual(await late.now(), kept(had), `${why}: 실패한 저장은 아무것도 바꾸지 않는다`);
        }
      });
      assert.deepEqual(await everything(late.idb, []), want, `${why} ${how} ${n}`);
    }
  }
});

test('무작위 변경 400번: 복습한 카드의 기억은 그 자리에 있거나, 적힌 카드로 옮겨 가 복습이 줄지 않는다. 저장소와 화면의 사본이 같다', async () => {
  let seed = 11;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const names = ['a', 'b', 'c', 'd', 'e'];
  const some = () => names.filter(() => rnd(3) === 0);
  const { app } = await withCards();
  let { snapshot } = await app.loadSnapshot();
  let blocked = 0;
  let removed = 0;
  for (let i = 0; i < 400; i += 1) {
    const before = new Map(snapshot.cards.map((c) => [c.itemId, c]));
    // 복습한 카드를 넣을 때는 엔진처럼 횟수를 줄이지 않는다
    const cards = some().map((id) => (rnd(2) ? blank(id) : learnt(id, (before.get(id)?.reps ?? 0) + rnd(3) + 1)));
    const change: Changes = { ...NOTHING, cards, removedCards: some().map(key), carried: some().map((from) => ({ from: key(from), to: key(names[rnd(5)]!) })) };
    const { struck } = await warned(() => app.saveChanges(change));
    const copy = applyChanges(snapshot, change);
    ({ snapshot } = await app.loadSnapshot());
    const after = new Map(snapshot.cards.map((c) => [c.itemId, c]));
    assert.deepEqual(kept(copy.cards), kept(snapshot.cards), `${i}번째`);
    blocked += struck.length;
    for (const [id, was] of before) {
      const is = after.get(id);
      if (was.s === undefined || is?.s !== undefined) continue;
      assert.equal(is, undefined, `${i}번째: ${id}의 기억이 지워짐`);
      const to = change.carried!.find((x) => x.from.itemId === id)?.to.itemId;
      const heir = to === undefined ? undefined : after.get(to);
      assert.ok(heir?.s !== undefined && heir.reps >= was.reps, `${i}번째: ${id}를 이어받은 카드가 없음 ${JSON.stringify(change)}`);
      removed += 1;
    }
  }
  assert.ok(blocked > 100 && removed > 5, `막음 ${blocked}, 옮김 ${removed}`);
});

// 저장소의 items에는 묶음의 항목도 모두 있다(엔진 시험의 world는 비어 있다)
test('덱에서 복습하던 말이 시작한 대화의 말과 합쳐질 때: 저장이 어디서 끊겨도 카드는 하나이고 기억이 따라간다', async () => {
  const word = builtinPacks[0]!.items.find((it) => it.kind === 'word' && builtinPacks[0]!.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  const row = { id: `zh:${word.lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma: word.lemma, key: word.lemma, read: word.read, ko: word.ko, attrs: {}, ex: [{ text: `我們今天也說${word.lemma}這個詞。` }], tags: [], upload: 'u', n: 0 } as unknown as LibEntry;
  const device = async () => {
    const idb = newDevice();
    const app = openApp(idb);
    await app.loadSnapshot();
    const up = promote(row, '');
    await app.saveChanges({
      ...NOTHING, items: [up.item], variants: up.variants, cards: [learnt(row.id, 7, { dueDay: DAY + 60 })], marks: [{ itemId: row.id, at: 1, star: true }], settings: { courses: [ZH] },
      progress: [{ packId: builtinPacks[0]!.id, status: 'active', step: 'D2', days: 1, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, startedDay: DAY - 1, lastDay: DAY - 1 }],
    });
    const day = startDay((await app.loadSnapshot()).snapshot, at(DAY));
    assert.deepEqual([day.struck, day.changes.carried!.map((x) => x.to.itemId), day.changes.removedCards.map((k) => k.itemId)], [undefined, [word.id], [row.id]]);
    return { idb, app, day };
  };
  const plainRun = await device();
  assert.deepEqual((await warned(() => plainRun.app.saveChanges(plainRun.day.changes, { day: plainRun.day }))).struck, []);
  const want = await everything(plainRun.idb);
  const same = want.loaded.snapshot.cards.filter((c) => [word.id, row.id].includes(c.itemId));
  assert.deepEqual(same.map((c) => [c.itemId, c.reps, c.s, c.dueDay]), [[word.id, 7, 14, DAY + 60]]);
  for (const n of [1, 2, 3, 4, 5]) {
    const { idb, app, day } = await device();
    const restore = failAt(n, 'full');
    await assert.rejects(app.saveChanges(day.changes, { day }), fails('full'));
    restore();
    assert.deepEqual(kept((await openApp(idb).loadSnapshot()).snapshot.cards), { [row.id]: 7 }, `${n}번째 쓰기에서 끊김`);
    await app.saveChanges(NOTHING);
    assert.deepEqual(await everything(idb), want, `${n}번째 쓰기 후 다시`);
  }
});

test('사용자가 스스로 한 일은 막지 않는다: 앞의 백업을 복원하면 그때의 카드로 돌아가고, 자료를 지워도 카드는 그대로다', async () => {
  const { app, now } = await withCards(blank('a'), learnt('b', 1));
  await app.library.saveLibFile(file([libEntry('harbour')]), 1, 'x', 1);
  const old = await app.exportBackupFile();
  // 그 후에 a를 복습하고, b를 더 복습하고, c가 생겼다. 저장하지 못한 변경도 남아 있다
  await app.saveChanges({ ...NOTHING, cards: [learnt('a', 2), learnt('b', 6), learnt('c', 4)] });
  const later = await app.exportBackupFile();
  const stop = failAt(1, 'full');
  await assert.rejects(app.saveChanges({ ...NOTHING, cards: [learnt('b', 7)] }));
  stop();
  const { value, struck } = await warned(() => app.restoreBackup(old.bytes));
  assert.deepEqual([value.ok, struck, await now()], [true, [], { a: '후보', b: 1 }], '복습한 카드가 후보로 돌아가고 c는 없어진다');
  await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, log: [entry('복원 후')] });
  assert.deepEqual(await now(), { a: '후보', b: 1 }, '복원 전에 저장하지 못한 것은 버린다');
  assert.ok((await app.restoreBackup(later.bytes)).ok);
  await app.loadSnapshot();
  const [upload] = await app.library.uploads();
  await app.library.removeUpload(upload!.id);
  assert.deepEqual([await now(), await app.library.lookup('en', ['harbour'])], [{ a: 2, b: 6, c: 4 }, []]);
});

test('0.3.0의 기록이 든 기기에 병음이 든 자료를 다시 가져오면 예문의 seg와 read만 생기고 카드, 북마크, 메모, 제외한 문장, 기록은 그대로다', async () => {
  const idb = newDevice();
  await fill(recorded('0.3.0'), idb);
  const app = openApp(idb);
  await app.loadSnapshot();
  type Row = Record<string, unknown>;
  const rowsIn = async () => Object.fromEntries(Object.entries((await dump(idb)).stores).map(([name, { rows }]) => [name, rows as Row[]]));
  const old = (await rowsIn()).library!.filter((r) => r.lang === 'zh-TW') as unknown as LibEntry[];
  assert.ok(old.length > 5 && old.every((e) => e.ex.every((x) => !x.read)));
  // 옛 자료에서 올라와 복습하던 단어 둘: 하나는 북마크와 메모, 하나는 문장을 제외함
  const [umbrella, key] = ['雨傘', '鑰匙'].map((lemma) => promote(old.find((e) => e.lemma === lemma)!, '중국어 단어 자료', 20_811));
  const card = (itemId: string) => ({ itemId, dir: 'listen' as const, status: 'active' as const, evidenceAt: [20_811], reps: 2, lapses: 1, shown: {}, dueDay: 20_815 });
  await app.saveChanges({
    ...NOTHING, items: [umbrella!.item, key!.item], variants: [...umbrella!.variants, ...key!.variants], cards: [card(umbrella!.item.id), card(key!.item.id)],
    marks: [{ itemId: umbrella!.item.id, at: 5, star: true, note: '자주 잊음' }], flags: [{ sentenceRef: key!.variants[0]!.id, at: 6, kind: 'odd', resolved: false }],
  });
  const before = await rowsIn();

  const upload = before.uploads!.find((u) => u.lang === 'zh-TW') as unknown as { name: string; attrs: LibFile['attrs'] };
  const read = (text: string) => ({ seg: [...text], read: [...text].map((c) => (/\p{Script=Han}/u.test(c) ? 'mā' : '')) });
  const entries = old.sort((a, b) => a.n - b.n).map(({ upload: _u, n: _n, sum: _s, clean: _c, ...e }) => ({ ...e, ex: e.ex.map((x) => ({ ...x, ...read(x.text) })) }));
  const checked = checkLibFile({ format: 'cems-lib-1', lang: 'zh-TW', name: upload.name, madeAt: '2026-12-29', attrs: upload.attrs, entries });
  assert.ok(checked.ok);
  assert.deepEqual(await app.library.saveLibFile(checked.file, 1, 'new', 9), { added: 0, changed: old.length, same: 0 });

  const after = await rowsIn();
  const kept = Object.keys(before).filter((name) => !['library', 'uploads', 'variants', 'items', 'running'].includes(name));
  for (const name of kept) assert.deepEqual(after[name], before[name], name);
  assert.deepEqual(after.running!.filter((r) => r.name !== 'rev'), before.running!.filter((r) => r.name !== 'rev'), '진행 중인 하루');
  const without = (list: Row[], ...keys: string[]) => list.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
  assert.deepEqual(without(after.items!, 'rev'), without(before.items!, 'rev'));
  assert.deepEqual(without(after.variants!, 'seg', 'read'), without(before.variants!, 'seg', 'read'));
  assert.deepEqual(after.variants!.filter((v) => v.read).map((v) => v.item as string).sort(), [umbrella!.item.id, key!.item.id].sort(), '복습하던 문장에도 병음이 생긴다');
});

test('다른 창이 저장소를 놓지 않으면 기다리다 unavailable로 알리고, 놓은 후에는 열린다', async () => {
  const idb = newDevice();
  await fill(recorded('0.3.0'), idb);
  const held = await new Promise<IDBDatabase>((resolve) => { const r = idb.open('cems'); r.onsuccess = () => resolve(r.result); });
  const turn = async (n = 20) => { for (let i = 0; i < n; i += 1) await new Promise((done) => { setImmediate(done); }); };
  mock.timers.enable({ apis: ['setTimeout'] });
  const app = openApp(idb, { version: NEXT });
  let over = false;
  const outcome = assert.rejects(app.loadSnapshot().finally(() => { over = true; }), fails('unavailable'));
  await turn();
  mock.timers.tick(14_000);
  await turn();
  assert.equal(over, false, '옛 창의 저장 하나(10초)가 끝날 만큼은 기다린다');
  mock.timers.tick(1000);
  await outcome;
  mock.timers.reset();
  held.close();
  for (const { day } of await Promise.all([app, openApp(idb, { version: NEXT })].map((a) => a.loadSnapshot()))) assert.ok(day, '두 창이 함께 열어도');
  assert.equal((await dump(idb)).version, NEXT);
});

test('판의 규칙: 배치를 바꾸면 번호가 오르고, 있던 저장소는 키가 그대로이며 유일 색인을 새로 얻지 않는다', async () => {
  const now = layoutOf(await fresh());
  for (const version of RELEASED) {
    const old = recorded(version);
    const was = layoutOf(old);
    if (JSON.stringify(was) !== JSON.stringify(now)) assert.ok(DB_VERSION > old.version, 'STORES를 바꾸었으면 DB_VERSION을 올린다');
    assert.ok(DB_VERSION >= old.version, '내보낸 번호는 내리지 않는다');
    for (const [name, { key, auto, index }] of Object.entries(was)) {
      assert.deepEqual([now[name]?.key, now[name]?.auto], [key, auto], `${name}: 있는 저장소의 키는 바꿀 수 없다`);
      for (const i of index) assert.deepEqual(now[name]!.index.find(([n]) => n === i[0]), i, `${name}.${i[0]}: 같은 이름의 색인을 다르게 만들 수 없다`);
      // 이미 겹친 줄이 있는 기기에서는 유일 색인을 만들지 못해 저장소가 영영 열리지 않는다
      for (const [n, , unique] of now[name]!.index) assert.ok(!unique || index.some(([i]) => i === n), `${name}.${n}`);
    }
  }
});

test('IndexedDB가 없거나 막혔거나 답이 없으면 unavailable', async () => {
  const saved = globalThis.indexedDB;
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true, writable: true });
  await assert.rejects(openApp(undefined as unknown as IDBFactory).loadSnapshot(), fails('unavailable'));
  globalThis.indexedDB = saved;
  const blocked = { open() { throw new DOMException('', 'SecurityError'); } } as unknown as IDBFactory;
  await assert.rejects(openApp(blocked).loadSnapshot(), fails('unavailable'));

  mock.timers.enable({ apis: ['setTimeout'] });
  const waiting = openApp({ open: () => ({}) } as unknown as IDBFactory).loadSnapshot();
  const outcome = assert.rejects(waiting, fails('unavailable'));
  for (let i = 0; i < 5; i += 1) await new Promise((done) => { setImmediate(done); });
  mock.timers.tick(5000);
  await outcome;
  mock.timers.reset();
});

test('내장 묶음의 새 판은 콘텐츠만 바꾸고, 낮은 판으로 되돌리지 않는다', async () => {
  const idb = newDevice();
  const { changes, next } = await oneEvent(idb);
  const app = openApp(idb);
  await app.loadSnapshot();
  await app.saveChanges(changes, { day: next });
  const before = await everything(idb);

  const first = structuredClone(builtinPacks[0]!) as Pack;
  first.rev += 1;
  first.titleKo = '바뀐 제목';
  first.items[0] = { ...first.items[0]!, rev: first.items[0]!.rev + 1, ko: '바뀐 뜻' };
  first.lines.pop();
  const updated = await everything(idb, [first, ...builtinPacks.slice(1)]);
  assert.equal(updated.loaded.snapshot.packs.find((p) => p.id === first.id)!.titleKo, '바뀐 제목');
  assert.equal(updated.loaded.snapshot.packs.find((p) => p.id === first.id)!.items[0]!.ko, '바뀐 뜻');
  for (const key of ['cards', 'progress', 'days', 'flags', 'marks', 'settings'] as const) assert.deepEqual(updated.loaded.snapshot[key], before.loaded.snapshot[key], key);
  assert.deepEqual([updated.loaded.day, updated.log], [before.loaded.day, before.log]);
  assert.deepEqual(await everything(idb, builtinPacks), updated, '옛 앱으로 열어도 그대로');
  const second = { ...builtinPacks[1]!, rev: 5 };
  const both = await everything(idb, [first, second]);
  assert.deepEqual(both.loaded.snapshot.packs.map((p) => p.rev), [first.rev, 5, builtinPacks[2]!.rev, builtinPacks[3]!.rev]);
  const third = { ...builtinPacks[2]!, rev: builtinPacks[2]!.rev + 1 };
  const last = await everything(idb, [builtinPacks[0]!, second, third]);
  assert.deepEqual(last.loaded.snapshot.packs.map((p) => p.rev), [first.rev, 5, third.rev, builtinPacks[3]!.rev], '다른 묶음이 새 판일 때도 낮은 판은 넣지 않는다');
});

test('카드 키는 엔진의 것과 같은 짝이다', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  await app.saveChanges({ ...NOTHING, cards: [card('a'), card('a', { dir: 'produce' }), card('a', { reps: 2 })] });
  const { cards } = (await app.loadSnapshot()).snapshot;
  assert.deepEqual(cards.map((c) => [cardKey(c), c.reps]).sort(), [['a|listen', 2], ['a|produce', 1]]);
  await app.saveChanges({ ...NOTHING, removedCards: [{ itemId: 'a', dir: 'listen' }] });
  assert.deepEqual((await app.loadSnapshot()).snapshot.cards.map(cardKey), ['a|produce']);
});


test('엔진 시험의 처음 상태(world)는 저장소에서 읽은 것과 칸마다 같다: 내장 묶음만, 그리고 묶음을 가져온 뒤', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  const first = (await app.loadSnapshot()).snapshot;
  const mine = world(structuredClone(builtinPacks)).s;
  // 저장소는 과정을 사용자가 켤 때까지 비워 둔다. 시험의 world는 중국어 대화를 켜 둔다
  assert.deepEqual(sorted(plain({ ...first, settings: { ...first.settings, courses: [ZH] } })), sorted(plain(mine)));
  assert.deepEqual(Object.keys(first).sort(), Object.keys(mine).sort(), '칸의 이름');
  // 가져온 묶음의 항목도 묶음에만 있다
  const extra: Pack = { ...structuredClone(builtinPacks[0]!), id: 'zh.d.test-0009', rev: 1, order: 99, items: structuredClone(builtinPacks[0]!.items).map((it, i) => (i === 0 ? { ...it, rev: it.rev + 1, note: '고친 것' } : it)) };
  const got = await app.importPacks(JSON.stringify(extra));
  assert.ok(got.ok && got.packs[0]!.result === 'added', JSON.stringify(got));
  const second = (await app.loadSnapshot()).snapshot;
  const two = world([...structuredClone(builtinPacks), extra]).s;
  assert.deepEqual(sorted(plain({ ...second, settings: { ...second.settings, courses: [ZH] } })), sorted(plain(two)));
});
