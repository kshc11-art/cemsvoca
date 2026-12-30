// 저장의 창구(설계서 6.4, 6.6, 6.7). 규칙은 엔진이 정하고 여기서는 받은 값을 그대로 넣고 꺼낸다.
// 저장소의 문제는 StoreError로 던지고, 파일의 문제(틀린 묶음, 틀린 백업)는 값으로 돌려준다.
import { applyToDay, applyToPractice, cardKey, fixCsv, fixRows, flagAfter, flagRow, FREQ, guardRemovals, promote, recordsCsv, removeText, studyDay, tidy, ymd } from '../engine/index.ts';
import type { AnyPractice, Card, Changes, Clock, DayState, FixRow, Flag, Item, LibEntry, LogEntry, Pack, Settings, Snapshot, Tally, Upload } from '../engine/index.ts';
import type { FeedState, Secrets } from '../engine/feedTypes.ts';
import { ALL, ask, LONG_WORK_MS, StoreError, transact, type StoreName } from './db.ts';
import { itemsIn, PACK_STORES, packsIn, putChecked, putNewer, type ImportResult, type ItemRow } from './packs.ts';
import { pack, unpack, type BackupError, type Rows } from './backup.ts';
import { ERASED, eraseRecords, settingsLeft, type Erase } from './erase.ts';
import { createLibrary } from './library.ts';
import { textOf } from './libfile.ts';

/** 도중에 앱이 닫혀도 이어 갈 하루와 연습. 지난 날의 것일 수 있다 */
/** practice: 연습 하나. 스스로 판정하는 것, 채점하는 것(0.8.0), 플래시카드(0.9.0), 고르기와 쳐 넣기(0.12.0)가 같은 자리에 있다 */
export type Running = { day: DayState | null; practice: AnyPractice | null };
export type Loaded = Running & { snapshot: Snapshot };
export type RestoreResult = { ok: true; exportedAt: string } | { ok: false; error: BackupError };

/** idb, version: 시험만 준다(메모리의 기기, 아직 내보내지 않은 저장소의 판) */
export type StoreOptions = { builtins?: Pack[]; app?: string; idb?: IDBFactory; version?: number };

const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
/** 과정이 비어 있으면 처음 실행이다 */
const FIRST: Settings = { courses: [], minutes: 20, levels: {} };
const MAIN = 'main';
/** 낱말 파일의 행의 ID */
const FROM_FILE = /:u[wpg]\d+$/;
const REV = 'rev';
/**
 * 열쇠의 줄. settings 저장소에 'main'과 따로 둔다: 설정은 화면과 하루와 백업으로 돌아다니고, 0.4.0의 백업은 'main'을 그대로 옮긴다.
 * 이 줄은 secrets의 함수만 읽고 쓴다
 */
const SECRETS = 'secrets';
const BACKUP_MAX = 200_000_000;
/** 답한 수를 적어 두는 줄(settings 저장소. 설정도 백업도 아니다). 기록은 더하기만 하므로 upTo(마지막으로 센 줄의 열쇠) 뒤의 것만 더 센다. since: 말마다 '새로' 시작한 줄의 열쇠 */
const TALLY = 'tally';
type Counted = { name: typeof TALLY; upTo: number; since: Record<string, number>; tally: Tally };
/** 기록을 한 번에 읽는 줄 수 */
const LOG_BATCH = 5000;
/** 만난 말에 빈도의 단계를 더했다는 줄(settings 저장소). 경계(FREQ)가 바뀌면 다시 한다 */
const BANDS = 'freq';
const BANDS_RULE = JSON.stringify(FREQ);
/** 만난 말의 처음 문장을 지금의 자료에 맞추었다는 줄(settings 저장소, 0.13.0) */
const FIRSTS = 'first';
/** 화면에 줄 것을 읽는 저장소 */
const READ: StoreName[] = ['packs', 'variants', 'items', 'cards', 'progress', 'days', 'flags', 'marks', 'decks', 'uploads', 'library', 'settings', 'running'];

const read = <T>(tx: IDBTransaction, name: StoreName) => ask<T[]>(tx.objectStore(name).getAll());
/** 설정으로 다뤄도 되는 칸. 열쇠가 섞여 들어와도 여기서 떨어진다 */
const settingsIn = ({ name: _name, secrets: _secrets, ...rest }: Settings): Settings => rest;

async function readSettings(tx: IDBTransaction): Promise<Settings> {
  return settingsIn((await ask<Settings | undefined>(tx.objectStore('settings').get(MAIN))) ?? FIRST);
}

const keysIn = ({ name: _name, ...keys }: Secrets & { name?: string } = {}): Secrets => keys;
const readSecrets = async (tx: IDBTransaction): Promise<Secrets> => keysIn(await ask(tx.objectStore('settings').get(SECRETS)));

async function readRev(tx: IDBTransaction): Promise<number> {
  return (await ask<{ n: number } | undefined>(tx.objectStore('running').get(REV)))?.n ?? 0;
}

async function putChanges(tx: IDBTransaction, changes: Changes): Promise<void> {
  const put = (name: StoreName, rows: object[]) => rows.forEach((row) => tx.objectStore(name).put(row));
  // 복습한 카드는 그 기억을 이어받는 카드가 같은 변경에 있을 때만 지우고, 사용자가 새로 시작한 말(restarted)만 빈 카드로 덮는다(DESIGN 10장). 막힌 것은 남기고 알린다
  const stored = new Map<string, Card | undefined>();
  for (const k of changes.removedCards) stored.set(cardKey(k), await ask<Card | undefined>(tx.objectStore('cards').get([k.itemId, k.dir])));
  for (const k of changes.cards) if (k.s === undefined) stored.set(cardKey(k), await ask<Card | undefined>(tx.objectStore('cards').get([k.itemId, k.dir])));
  for (const k of changes.carried ?? []) if (!stored.has(cardKey(k.to))) stored.set(cardKey(k.to), await ask<Card | undefined>(tx.objectStore('cards').get([k.to.itemId, k.to.dir])));
  const safe = { cards: changes.cards, removedCards: changes.removedCards, carried: changes.carried, erased: changes.erased, removedItems: changes.removedItems, restarted: changes.restarted };
  const struck = guardRemovals((key) => stored.get(key), safe);
  if (struck.length) console.error('복습한 카드를 지우려는 변경을 막음', struck);
  put('cards', safe.cards);
  for (const { itemId, dir } of safe.removedCards) tx.objectStore('cards').delete([itemId, dir]);
  put('progress', changes.progress);
  if (changes.day) put('days', [changes.day]);
  // 제외와 되돌리기는 있던 줄의 고침과 별표를 남긴다
  for (const f of changes.flags) put('flags', [flagRow(flagAfter(f.patch ? await ask<Flag | undefined>(tx.objectStore('flags').get(f.sentenceRef)) : undefined, f))]);
  put('marks', changes.marks);
  put('variants', changes.variants ?? []);
  put('decks', changes.decks ?? []);
  for (const id of changes.removedDecks ?? []) tx.objectStore('decks').delete(id);
  // 붙여 넣은 글. 뜻을 선택할 때마다 그 글의 묶음이 통째로 다시 온다
  put('packs', changes.packs ?? []);
  for (const id of changes.removedPacks ?? []) tx.objectStore('packs').delete(id);
  // 읽다가 올라왔다 거둔 자료실의 행
  for (const id of changes.removedItems ?? []) tx.objectStore('items').delete(id);
  for (const id of changes.removedVariants ?? []) tx.objectStore('variants').delete(id);
  for (const item of changes.items ?? []) {
    const old = await ask<ItemRow | undefined>(tx.objectStore('items').get(item.id));
    put('items', [{ ...item, lang: item.lang ?? old?.lang }]);
  }
  if (changes.settings) put('settings', [{ ...settingsIn({ ...(await readSettings(tx)), ...changes.settings }), name: MAIN }]);
  const log = tx.objectStore('log');
  for (const entry of changes.log) {
    if ((await ask(log.index('id').getKey(entry.id))) === undefined) log.add(entry); // 이미 있는 기록은 고치지 않는다.
  }
}

/** 기록에서 답한 수를 센다(Snapshot.tally): 카드를 바꾼 채점만, 되돌린 것은 빼고, '새로'(src 'reset')가 있으면 그 뒤의 것만 */
async function countOn(tx: IDBTransaction): Promise<Counted> {
  const log = tx.objectStore('log');
  const at = (await ask<Counted | undefined>(tx.objectStore('settings').get(TALLY))) ?? { name: TALLY, upTo: 0, since: {}, tally: {} };
  const add = (e: LogEntry, by: 1 | -1) => {
    if (!e.changed || e.grade === undefined) return;
    const t = (at.tally[e.itemId] ??= { n: 0, miss: 0 });
    t.n += by;
    if (e.grade === 1) t.miss += by;
  };
  for (;;) {
    const range = IDBKeyRange.lowerBound(at.upTo, true);
    const [keys, lines] = await Promise.all([ask(log.getAllKeys(range, LOG_BATCH)) as Promise<number[]>, ask<LogEntry[]>(log.getAll(range, LOG_BATCH))]);
    for (const [i, e] of lines.entries()) {
      if (e.src === 'reset') {
        at.since[e.itemId] = keys[i]!;
        delete at.tally[e.itemId];
      } else if (e.src === 'undo') {
        const key = e.undoes === undefined ? undefined : ((await ask(log.index('id').getKey(e.undoes))) as number | undefined);
        const undone = key !== undefined && key > (at.since[e.itemId] ?? 0) && (await ask<LogEntry>(log.get(key)));
        if (undone) add(undone, -1);
      } else add(e, 1);
    }
    if (!lines.length) return at;
    at.upTo = keys.at(-1)!;
  }
}

/** putChanges와 진행 중인 상태를 쓰는 데 여는 저장소 */
const SAVED: StoreName[] = ['packs', 'items', 'variants', 'cards', 'progress', 'days', 'log', 'flags', 'marks', 'decks', 'settings', 'running'];

/** 밖의 변경을 진행 중인 하루와 연습에 접은 것. 접지 못하는 연습(손상된 것, 이 앱이 모르는 종류)은 버린다: 답은 누를 때마다 저장했으므로 없어지는 것은 남은 문제뿐이다 */
function folded({ day, practice }: Running, changes: Changes): Partial<Running> {
  const kept = (p: AnyPractice): AnyPractice | null => {
    try { return applyToPractice(p, changes); } catch (error) { console.error('접지 못한 연습을 버림', error); return null; }
  };
  return { ...(day && { day: applyToDay(day, changes) }), ...(practice && { practice: kept(practice) }) };
}

/** 진행 중인 상태의 줄. app: 저장한 앱의 버전(0.14.0부터 적는다) */
type RunningRow<T> = { name: string; state: T; app?: string };

/**
 * 0.13.0까지의 앱이 저장한 하루(app이 없는 줄): 화자가 셋 이상인 대화에서 둘째 화자를 맡는 날에 말할 줄이 늘었다(ownLines, 0.14.0). 저장된 자리(몇째 줄)가 다른 줄을 가리키므로
 * 그 단계만 처음부터 한다. 다른 부분으로 옮기며 두고 온 자리(parts.places)도 같다
 */
function rolesAnew(day: DayState): DayState {
  const isOther = (st: DayState['stages'][number] | undefined): boolean => {
    const speakers = st?.sec === 'tryout' && st.kind === 'role' ? day.packs[st.pack]?.speakers ?? [] : [];
    return speakers.length > 2 && st?.sec === 'tryout' && st.kind === 'role' && st.speaker === speakers[1]!.id;
  };
  const places = day.parts?.places;
  return {
    ...day, ...(day.phase === 'lesson' && isOther(day.stages[day.stageAt]) && { pos: 0 }),
    ...(places && { parts: { ...day.parts!, places: Object.fromEntries(Object.entries(places).map(([part, at]) => [part, isOther(at.stage) ? { ...at, pos: 0 } : at])) } }),
  };
}

/** 진행 중인 상태와 저장 번호. 준 것만 바꾸며 null은 지운다 */
function putRunning(tx: IDBTransaction, running: Partial<Running>, rev: number, app: string): void {
  const store = tx.objectStore('running');
  for (const [name, state] of Object.entries(running)) {
    if (state) store.put({ name, state, app } satisfies RunningRow<unknown>);
    else store.delete(name);
  }
  store.put({ name: REV, n: rev });
}

/**
 * 저장소에서 바뀐 것을 앞에 읽은 것과 견줘 변경으로 만든다. 자료나 대화를 넣은 뒤 다시 읽었을 때, 화면이 들고 있던 하루와 연습에
 * applyToDay와 applyToPractice로 접는 데 쓴다: 접지 않으면 하루가 들고 있던 옛 사본이 다음 저장에 새 값(옮겨 간 처음 문장 등)을 덮는다.
 * 없어진 표시와 제외(원본이 고친 값을 따라왔다)는 '남은 말이 없음'으로 준다: 하루가 적어 둔 고침(DayCheck.fixes)도 없어져야 한다.
 * 하루가 든 단어의 행을 자료실에서 다시 읽는 일은 접은 뒤에 한다: 접을 때 없어진 고침은 전의 자료 값으로 돌아간다
 */
export function changedSince(before: Snapshot, after: Snapshot): Changes {
  const diff = <T>(old: T[], now: T[], keyOf: (x: T) => string) => {
    const [had, have] = [new Map(old.map((x) => [keyOf(x), JSON.stringify(x)])), new Set(now.map(keyOf))];
    return { put: now.filter((x) => had.get(keyOf(x)) !== JSON.stringify(x)), gone: old.filter((x) => !have.has(keyOf(x))) };
  };
  const [cards, items, variants, packs] = [diff(before.cards, after.cards, cardKey), diff(before.items, after.items, (x) => x.id), diff(before.variants, after.variants, (x) => x.id), diff(before.packs, after.packs, (x) => x.id)];
  const [marks, flags] = [diff(before.marks, after.marks, (x) => x.itemId), diff(before.flags, after.flags, (x) => x.sentenceRef)];
  return {
    ...NOTHING, cards: cards.put, removedCards: cards.gone.map(({ itemId, dir }) => ({ itemId, dir })), items: items.put, removedItems: items.gone.map((x) => x.id),
    variants: variants.put, removedVariants: variants.gone.map((x) => x.id), packs: packs.put, removedPacks: packs.gone.map((x) => x.id),
    marks: [...marks.put, ...marks.gone.map(({ itemId, at }) => ({ itemId, at }))],
    flags: [...flags.put, ...flags.gone.map(({ sentenceRef, at, kind }) => ({ sentenceRef, at, kind, resolved: true }))],
  };
}

/** 내보내는 표 파일. 앞의 글자 하나(BOM)는 엑셀이 한글을 읽게 한다 */
const table = (what: string, csv: string, now: Date) => ({ name: `cems-${what}-${ymd(studyDay({ ms: now.getTime(), tz: -now.getTimezoneOffset() }))}.csv`, text: `\ufeff${csv}` });

export type Store = ReturnType<typeof createStore>;

/** 창 하나의 저장소. 앱은 index.ts의 store를 쓰고, 시험은 여러 창을 만든다. */
export function createStore({ builtins = [], app = '', idb, version }: StoreOptions = {}) {
  /** 이 창이 마지막으로 읽거나 쓴 저장 번호. 저장소의 번호와 다르면 다른 창이 먼저 저장한 것이다 */
  let seen: number | null = null;
  /** 이 창이 설정 말고 저장한 횟수. 백업을 만든 뒤에 배운 것이 있으면 지우지 않는다(prepareErase) */
  let edits = 0;
  /** 저장하지 못한 변경. 다음 저장에 함께 넣는다 */
  let unsaved: { changes: Changes[]; running: Partial<Running> } | null = null;

  // 쓰기는 부른 순서대로 하나씩 한다.
  let last: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(job: () => Promise<T>): Promise<T> => {
    const next = last.then(job);
    last = next.catch(() => {});
    return next;
  };

  const run = <T>(mode: IDBTransactionMode, names: StoreName[], work: (tx: IDBTransaction) => Promise<T>, limitMs?: number) => transact(mode, names, work, limitMs, idb, version);

  const readIn = async (tx: IDBTransaction) => {
    const snapshot: Snapshot = {
      packs: await read(tx, 'packs'),
      variants: await read(tx, 'variants'),
      items: await itemsIn(tx),
      cards: await read(tx, 'cards'),
      progress: await read(tx, 'progress'),
      days: await read(tx, 'days'),
      flags: await read(tx, 'flags'),
      marks: await read(tx, 'marks'),
      decks: await read(tx, 'decks'),
      uploads: await Promise.all((await read<Upload>(tx, 'uploads')).map(async (u) => ({ ...u, stored: await ask(tx.objectStore('library').index('upload').count(IDBKeyRange.only(u.id))) }))),
      settings: await readSettings(tx),
    };
    const state = <T>(name: keyof Running) => ask<RunningRow<T> | undefined>(tx.objectStore('running').get(name));
    const day = await state<DayState>('day');
    return { snapshot, day: day ? (day.app === undefined ? rolesAnew(day.state) : day.state) : null, practice: (await state<AnyPractice>('practice'))?.state ?? null, rev: await readRev(tx) };
  };
  const readAll = () => run('readonly', READ, readIn, LONG_WORK_MS);

  const save = (changes: Changes, running: Partial<Running>) => inOrder(async () => {
    const given = Object.fromEntries(Object.entries(running).filter(([, state]) => state !== undefined));
    const batch = { changes: [...(unsaved?.changes ?? []), changes], running: { ...unsaved?.running, ...given } };
    if (Object.keys(given).length || Object.entries(changes).some(([name, x]) => name !== 'settings' && (Array.isArray(x) ? x.length : x))) edits += 1;
    try {
      seen = await run('readwrite', SAVED, async (tx) => {
        const rev = await readRev(tx);
        if (rev !== seen) throw new StoreError('stale');
        for (const each of batch.changes) await putChanges(tx, each);
        putRunning(tx, batch.running, rev + 1, app);
        return rev + 1;
      });
      unsaved = null;
    } catch (error) {
      // 다른 창이 앞서 갔으면 이 창의 변경은 옛 상태로 계산한 것이라 버린다.
      unsaved = (error as StoreError).code === 'stale' ? null : batch;
      throw error;
    }
  });
  /**
   * 0.10.0까지 올라온 말에 빈도의 단계(attrs.freq)를 더한다. 새로 올라오는 말과 새 자료를 받은 말에는 promote가 넣으므로 한 번이면 된다.
   * 행이 없어졌거나 빈도 값이 없는 말, 파일이나 사용자가 적은 값은 그대로 둔다. 할 것이 없으면 빈 목록, 이미 했으면 null
   */
  const unbanded = (items: Item[]) => run('readonly', ['library', 'uploads', 'settings'], async (tx): Promise<Item[] | null> => {
    const met = items.filter((it) => it.by === 'library' && (it.attrs?.freq?.by ?? 'calc') === 'calc');
    if (!met.length || (await ask<{ rule: string } | undefined>(tx.objectStore('settings').get(BANDS)))?.rule === BANDS_RULE) return null;
    const names = new Map((await read<Upload>(tx, 'uploads')).map((u) => [u.id, u.name]));
    const rows = await Promise.all(met.map((it) => ask<LibEntry | undefined>(tx.objectStore('library').get(it.id))));
    return met.flatMap((it, i): Item[] => {
      const row = rows[i];
      const freq = row && promote(row, names.get(row.upload) ?? '').item.attrs?.freq;
      return freq && freq.v !== it.attrs?.freq?.v ? [{ ...it, attrs: { ...it.attrs, freq } }] : [];
    });
  }, LONG_WORK_MS);

  /**
   * 앱을 열 때의 손질(엔진의 tidy): 0.5.0까지의 글이 들던 항목의 사본을 옮기고, 고침을 모르는 옛 앱이 다녀가 어긋난 값을 고침대로 맞춘다. 빈도의 단계도 이때 한 번 더한다(unbanded).
   * 진행 중인 하루와 연습에도 접는다. 앱을 열 때마다 보며 할 일이 없으면 쓰지 않는다. 저장하지 못해도 앱은 연다: 다음에 열 때 다시 하고, 엔진은 하루를 시작할 때 스스로도 한다
   */
  async function tidied(all: Awaited<ReturnType<typeof readAll>>): Promise<typeof all | null> {
    const tidying = tidy(all.snapshot);
    const items = new Map(all.snapshot.items.concat(tidying.items ?? []).map((it) => [it.id, it]));
    const banded = await unbanded([...items.values()]).catch(() => null);
    const changes: Changes = banded?.length ? { ...tidying, items: [...(tidying.items ?? []).filter((it) => !banded.some((x) => x.id === it.id)), ...banded] } : tidying;
    const noted = (tx: IDBTransaction) => { if (banded) tx.objectStore('settings').put({ name: BANDS, rule: BANDS_RULE }); };
    if (![changes.packs, changes.items, changes.variants].some((list) => list?.length)) {
      // 바뀐 것이 없으면 저장 번호를 올리지 않는다: 다른 창이 다시 읽을 까닭이 없다
      if (banded) await run('readwrite', ['settings'], async (tx) => noted(tx)).catch(() => {});
      return all;
    }
    try {
      const running = folded(all, changes);
      await run('readwrite', SAVED, async (tx) => {
        const rev = await readRev(tx);
        if (rev !== all.rev) return; // 그 사이 다른 창이 저장했다. 그 창도 열 때 옮긴다
        await putChanges(tx, changes);
        noted(tx);
        putRunning(tx, running, rev + 1, app);
      });
      return await readAll();
    } catch (error) {
      console.error('앱을 열 때의 손질을 미룸', error); // 저장 공간이 찬 것이 아니면 결함이다
      return null;
    }
  }
  /**
   * 0.13.0을 처음 열 때 한 번(library.ts의 resettle): 0.12.0까지의 앱이 받은 새 파일에서 옛(깨진) 문장에 남은 카드를 쓸 문장으로 옮긴다. 하던 하루와 연습에도 접는다.
   * 자료를 받을 때마다 하는 일이 아니다. 하지 못해도 앱은 연다: 다음에 열 때 다시 한다
   */
  async function refirst(all: Awaited<ReturnType<typeof readAll>>): Promise<typeof all> {
    if (!all.snapshot.items.some((it) => it.by === 'library')) return all;
    try {
      if (await run('readonly', ['settings'], (tx) => ask(tx.objectStore('settings').get(FIRSTS)))) return all;
      await run('readwrite', READ, async (tx) => {
        if ((await readRev(tx)) !== all.rev) return; // 그 사이 다른 창이 저장했다. 그 창도 열 때 한다
        await resettle(tx);
        const changes = changedSince(all.snapshot, (await readIn(tx)).snapshot);
        if (Object.values(changes).some((x) => Array.isArray(x) && x.length)) putRunning(tx, folded(all, changes), all.rev + 1, app);
        tx.objectStore('settings').put({ name: FIRSTS, done: true });
      }, LONG_WORK_MS);
      return await readAll();
    } catch (error) {
      console.error('처음 문장 옮기기를 미룸', error);
      return all;
    }
  }
  /** 앞에 부른 저장이 끝나기를 기다리고, 저장하지 못한 것이 있으면 다시 저장한다. 읽는 일은 모두 이 뒤에 한다: 읽은 것에 앞의 변경이 빠져 있으면 한 일을 되풀이한다 */
  const flush = async () => {
    await last;
    if (unsaved) await save(NOTHING, {});
  };

  const logBy = (index: 'day' | 'itemId', range: () => IDBKeyRange) =>
    run('readonly', ['log'], (tx) => ask<LogEntry[]>(tx.objectStore('log').index(index).getAll(range())), LONG_WORK_MS);
  const logSince = (day: number) => logBy('day', () => IDBKeyRange.lowerBound(day));

  /** 말마다의 답한 수. 새 기록이 없으면 쓰지 않는다. 적어 두지 못해도 센 것은 준다. 기록이 하나도 없으면 undefined */
  async function tally(): Promise<Tally | undefined> {
    const { last, kept } = await run('readonly', ['log', 'settings'], async (tx) => ({
      last: (await ask(tx.objectStore('log').openKeyCursor(null, 'prev')))?.primaryKey as number | undefined, kept: await ask<Counted | undefined>(tx.objectStore('settings').get(TALLY)),
    }));
    if (last === undefined) return undefined;
    if (kept?.upTo === last) return kept.tally;
    let now: Counted | undefined;
    await run('readwrite', ['log', 'settings'], async (tx) => { now = await countOn(tx); tx.objectStore('settings').put(now); }, LONG_WORK_MS).catch((error) => { if (!now) throw error; });
    return now!.tally;
  }

  /** 백업 파일의 이름과 내용 */
  async function exportBackup(now = new Date()): Promise<{ name: string; text: string }> {
    await flush().catch(() => {}); // 저장 공간이 없어도 이미 저장된 것은 내보낸다.
    const rows = await run('readonly', ALL, async (tx) => {
      const { ai, ...settings } = await readSettings(tx);
      const { key: _key, ...rest } = ai ?? {};
      const out = { settings: ai ? { ...settings, ai: rest } : settings } as unknown as Rows;
      for (const name of ALL) if (name !== 'settings' && name !== 'aijobs') out[name] = await read(tx, name);
      out.running = out.running.filter((row) => (row as { name: string }).name !== REV);
      return out;
    }, LONG_WORK_MS);
    const day = ymd(studyDay({ ms: now.getTime(), tz: -now.getTimezoneOffset() }));
    return { name: `cems-backup-${day}.json`, text: await pack(rows, app, now) };
  }

  const { library, resettle } = createLibrary({ run, inOrder });

  /** 같은 백업을 gzip으로 누른 파일. 정리본 둘이 들어 있으면 글 그대로는 10MB가 넘고 이것은 2MB 남짓이다. */
  async function exportBackupFile(now?: Date): Promise<{ name: string; bytes: Uint8Array }> {
    const { name, text } = await exportBackup(now);
    const packed = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    return { name: `${name}.gz`, bytes: new Uint8Array(await new Response(packed).arrayBuffer()) };
  }

  /**
   * 지우기의 앞: 백업 파일을 만들어 준다. 화면은 이것을 먼저 저장하게 한 뒤에 erase를 부른다. 그 사이에 배운 것이 있으면 백업에 없으므로 지우지 않고 'stale'을 던진다(다시 준비한다).
   * 지운 뒤에는 loadSnapshot을 다시 불러야 한다. words와 texts는 하던 하루를 두므로, 자료를 지운 때처럼 다시 읽은 것과의 차이를 접는다
   */
  async function prepareErase(what: Erase, now = new Date()): Promise<{ name: string; bytes: Uint8Array; erase: () => Promise<void> }> {
    await flush();
    const before = edits;
    const file = await exportBackupFile(now);
    const c = { ms: now.getTime(), tz: -now.getTimezoneOffset() };
    /** 다른 창이 앞서 갔으면 rev가 다르다 */
    const isSame = async (tx: IDBTransaction) => { if (edits !== before || (await readRev(tx)) !== seen) throw new StoreError('stale'); };
    const erase = async () => {
      await flush();
      if (what === 'words' || what === 'texts') {
        await run('readonly', ['running'], isSame);
        if (what === 'words') for (const u of await library.uploads()) await library.removeUpload(u.id);
        else for (;;) {
          const { snapshot } = await readAll();
          const text = snapshot.packs.find((p) => p.source.type === 'pasted');
          if (!text) return;
          await save(removeText(snapshot, text.id, c), {});
        }
        return;
      }
      await inOrder(() => run('readwrite', ERASED[what], async (tx) => {
        await isSame(tx);
        const rev = await readRev(tx);
        if (what === 'records') await eraseRecords(tx, studyDay(c));
        else {
          const [settings, secrets] = [await readSettings(tx), await readSecrets(tx)];
          for (const name of ALL) tx.objectStore(name).clear();
          tx.objectStore('settings').put({ ...settingsLeft(settings), name: MAIN });
          if (Object.keys(secrets).length) tx.objectStore('settings').put({ ...secrets, name: SECRETS });
        }
        tx.objectStore('running').put({ name: REV, n: rev + 1 });
      }, LONG_WORK_MS));
    };
    return { ...file, erase };
  }

  /**
   * 고친 것과 제외한 문장의 목록. 만난 적 없는 말의 기본형과 분류의 전의 값은 Snapshot에 없어 자료실에서 채운다. 화면의 목록과 내보내는 표가 함께 쓴다.
   * 분류, 태그, 지움은 원본에 들어간 뒤에도 표시(Mark)에 남는다: 받은 자료가 이미 그렇게 말하면 목록에서 뺀다
   */
  async function fixes(): Promise<FixRow[]> {
    await flush().catch(() => {});
    const { snapshot } = await readAll();
    const rows = fixRows(snapshot);
    const isMarked = (r: FixRow) => r.field.startsWith('a.') || r.field === 'tags' || r.field === 'removed';
    const found = new Map((await library.entries([...new Set(rows.filter((r) => !r.lemma || isMarked(r)).map((r) => r.id))])).map((e) => [e.id, e]));
    const tagsIn = (text: string | undefined) => (text ?? '').split(',').map((t) => t.trim()).filter(Boolean).sort().join();
    return rows.flatMap((row): FixRow[] => {
      // 카드 없는 말의 제외(낱말 확인에서 한 것)에는 저장된 문장이 없다: 자료가 말하던 그 문장을 보인다
      const r = row.field === 'ex.removed' && !row.old && row.of ? { ...row, old: row.of } : row;
      const e = found.get(r.id);
      if (r.field === 'removed' && !e && FROM_FILE.test(r.id) && snapshot.uploads?.some((u) => u.lang === r.lang && u.stored)) return [];
      if (!e) return [r];
      const name = r.field.slice(2);
      if (r.field === 'tags' && tagsIn(e.extra?.tags) === tagsIn(r.now)) return [];
      if (r.field.startsWith('a.') && e.attrs[name] === r.now && e.by?.[name] === 'user') return [];
      return [{ ...r, lemma: r.lemma || e.lemma, ...(r.field.startsWith('a.') && !r.old && { old: e.attrs[name] ?? '' }) }];
    });
  }

  return {
    /** 자료실. 행은 Snapshot에 싣지 않는다 */
    library,
    fixes,

    /** 고친 것을 엑셀 원본에 넣을 표(CSV). 비공개 저장소의 엑셀에는 tools/library.ts가 넣는다 */
    async exportFixes(now = new Date()): Promise<{ name: string; text: string }> {
      return table('fixes', fixCsv(await fixes(), -now.getTimezoneOffset()), now);
    },

    /** 만난 단어와 학습 기록의 표(CSV, 엔진의 recordsCsv) */
    async exportRecords(now = new Date()): Promise<{ name: string; text: string }> {
      await flush().catch(() => {});
      const [{ snapshot }, count] = [await readAll(), await tally().catch(() => undefined)];
      return table('records', recordsCsv({ ...snapshot, ...(count && { tally: count }) }, { ms: now.getTime(), tz: -now.getTimezoneOffset() }), now);
    },

    /** 열쇠. 설정, 백업, 하루의 어디에도 들어가지 않는다 */
    secrets: {
      /** 화면에 보일 것: 있는 열쇠마다 끝 네 글자 */
      hints: (): Promise<Secrets> => run('readonly', ['settings'], async (tx) => Object.fromEntries(Object.entries(await readSecrets(tx)).map(([name, key]) => [name, key.slice(-4)]))),
      /** 요청을 보내기 바로 전에만 부른다. 화면의 상태나 오류에 두지 않는다 */
      get: (name: keyof Secrets): Promise<string | null> => run('readonly', ['settings'], async (tx) => (await readSecrets(tx))[name] ?? null),
      /**
       * null이나 빈칸이면 지운다. 남는 열쇠가 없으면 줄째 지운다: 저장 공간이 차면 쓰기는 안 되어도 지우기는 된다.
       * 하지 못하면 StoreError를 던진다. 그때는 앞의 열쇠가 그대로 있다
       */
      set: (name: keyof Secrets, key: string | null): Promise<void> => inOrder(() => run('readwrite', ['settings'], async (tx) => {
        const { [name]: old, ...rest } = await readSecrets(tx);
        const value = key?.trim();
        const store = tx.objectStore('settings');
        if (value || Object.keys(rest).length) store.put({ ...rest, ...(value && { [name]: value }), name: SECRETS });
        else store.delete(SECRETS);
        // 만료일은 앞 열쇠의 것이다. 새 열쇠의 것은 목록을 볼 때 온다
        const { feed, ...settings } = await readSettings(tx);
        if (name === 'github' && value && value !== old && feed?.keyExpires) {
          const { keyExpires: _expires, ...left } = feed;
          store.put({ ...settings, feed: left, name: MAIN });
        }
      })),
    },

    /** 앱을 열 때와, 저장이 'stale'로 거절되었을 때, 복원한 뒤. 내장 묶음이 없거나 옛 판이면 먼저 넣고, 앱을 열 때의 손질을 한다(tidied). */
    async loadSnapshot(): Promise<Loaded> {
      await flush().catch((error: StoreError) => { if (error.code !== 'stale') throw error; });
      return inOrder(async () => {
        let all = await readAll();
        const revs = new Map(all.snapshot.packs.map((p) => [p.id, p.rev]));
        if (builtins.some((p) => p.rev > (revs.get(p.id) ?? 0))) {
          await run('readwrite', PACK_STORES, (tx) => putNewer(tx, builtins));
          all = await readAll();
        }
        const tidy1 = await tidied(all); // 하지 못했으면 있던 그대로 연다. 뒤의 손질도 다음에 한다
        const { rev, ...loaded } = tidy1 ? await refirst(tidy1) : all;
        seen = rev;
        const [groups, count] = [await library.groups().catch(() => undefined), await tally().catch(() => undefined)]; // 세지 못해도 앱은 연다
        return { ...loaded, snapshot: { ...loaded.snapshot, ...(groups && { groups }), ...(count && { tally: count }) } };
      });
    },

    /**
     * 엔진이 만든 변경과 진행 중인 상태를 한 번에 저장한다. 전부 저장되거나 전혀 저장되지 않는다.
     * running에서 준 것만 바꾸며 null은 지운다. 실패하면 StoreError를 던지고, 저장하지 못한 것은
     * 다음 저장에 함께 들어간다('stale' 제외). 같은 변경을 다시 넣어도 결과는 같다.
     */
    saveChanges: (changes: Changes, running: Partial<Running> = {}): Promise<void> => save(changes, running),

    saveSettings: (settings: Partial<Settings>): Promise<void> => save({ ...NOTHING, settings }, {}),

    /**
     * 받은 자료의 기록(Settings.feed)만 읽고 고쳐 쓴다. 학습의 계산과 상관없으므로 저장 번호를 올리지 않는다:
     * 받는 동안 열려 있던 다른 창의 저장이 'stale'이 되지 않는다. 바뀐 것을 돌려준다
     */
    updateFeed: (change: (old: FeedState) => FeedState): Promise<FeedState> => inOrder(() => run('readwrite', ['settings'], async (tx) => {
      const settings = await readSettings(tx);
      const feed = change(settings.feed ?? { got: {} });
      tx.objectStore('settings').put({ ...settings, feed, name: MAIN });
      return feed;
    })),

    /** 말마다의 답한 수(Snapshot.tally). 앱을 연 뒤에 답한 것까지 */
    async tally(): Promise<Tally | undefined> {
      await flush().catch(() => {});
      return tally();
    },

    /** 그 학습일부터의 기록 */
    logSince,

    /**
     * 통계 화면이 열려 있는 동안 드는 기록. since(그 학습일부터)는 아직 읽지 않은 앞부분만 더 읽는다: 보이는 기간을 먼저 그리고 나머지(since(0))를 뒤에 읽는다.
     * 한 해의 기록(4만 줄)을 다 읽는 데 1초다. 화면을 닫을 때 close로 놓는다
     */
    openLog(): { since(day: number): Promise<LogEntry[]>; close(): void } {
      let [held, from, last]: [LogEntry[], number, Promise<unknown>] = [[], Infinity, flush().catch(() => {})];
      return {
        since(day) {
          const next = last.then(async () => {
            if (day < from) {
              const more = await logBy('day', () => (from === Infinity ? IDBKeyRange.lowerBound(day) : IDBKeyRange.bound(day, from, false, true)));
              [held, from] = [[...more, ...held], day];
            }
            return day === from ? held : held.filter((e) => e.day >= day);
          });
          last = next.catch(() => {});
          return next;
        },
        close: () => { held = []; from = Infinity; },
      };
    },

    /** 오늘을 포함해 최근 며칠의 기록 */
    recentLog: (days: number, c: Clock): Promise<LogEntry[]> => logSince(studyDay(c) - days + 1),

    /** 한 항목의 기록 전체 */
    itemLog: (itemId: string): Promise<LogEntry[]> => logBy('itemId', () => IDBKeyRange.only(itemId)),

    /** 묶음 파일 하나를 가져온다. 통과한 묶음만 넣고 나머지는 사유를 돌려준다. 다음 loadSnapshot부터 보인다. */
    async importPacks(text: string): Promise<ImportResult> {
      const packs = packsIn(text);
      if (typeof packs === 'string') return { ok: false, error: packs };
      return inOrder(() => run('readwrite', PACK_STORES, (tx) => putChecked(tx, packs), LONG_WORK_MS));
    },

    /** 백업 파일의 이름과 내용. 저장한 뒤 saveSettings({ lastBackupAt })를 부른다. */
    exportBackup,

    exportBackupFile,

    /** 종류마다 지우기와 모두 지우기. 백업 없이 지우는 길은 없다 */
    prepareErase,

    /**
     * 지금 있는 것을 모두 지우고 백업의 것으로 바꾼다. 도중에 실패하면 아무것도 바뀌지 않는다.
     * 성공하면 loadSnapshot을 다시 불러야 한다. 그 전의 저장은 'stale'로 거절된다.
     * file: exportBackup의 글이나 exportBackupFile의 바이트
     */
    async restoreBackup(file: string | Uint8Array): Promise<RestoreResult> {
      const backup = await unpack(typeof file === 'string' ? file : await textOf(file, BACKUP_MAX).catch(() => ''));
      if (typeof backup === 'string') return { ok: false, error: backup };
      const { log, settings, ...rows } = backup.rows;
      try {
        await inOrder(() => run('readwrite', ALL, async (tx) => {
          const rev = await readRev(tx);
          const mine = (await readSettings(tx)).ai;
          const secrets = await readSecrets(tx);
          for (const name of ALL) tx.objectStore(name).clear();
          for (const [name, list] of Object.entries(rows)) for (const row of list) tx.objectStore(name).put(row);
          for (const entry of log) tx.objectStore('log').add(entry);
          // 열쇠는 백업에 없으므로 이 기기의 것을 남긴다.
          const ai = mine?.key ? { ...(settings.ai as Settings['ai']), key: mine.key } : settings.ai;
          tx.objectStore('settings').put({ ...settingsIn({ ...settings, ...(ai ? { ai } : {}) } as Settings), name: MAIN });
          if (Object.keys(secrets).length) tx.objectStore('settings').put({ ...secrets, name: SECRETS });
          tx.objectStore('running').put({ name: REV, n: rev + 1 });
        }, LONG_WORK_MS));
      } catch (error) {
        const { name } = ((error as StoreError).cause ?? {}) as { name?: string };
        if (name === 'DataError' || name === 'ConstraintError') return { ok: false, error: 'broken' }; // 키가 없거나 겹치는 줄
        throw error;
      }
      unsaved = null;
      return { ok: true, exportedAt: backup.exportedAt };
    },
  };
}
