// 시험용 기기: 메모리에만 있는 IndexedDB와, 정해진 순간에 실패하는 쓰기.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import type { Pack, Snapshot } from '../../src/engine/index.ts';
import { createStore, type Loaded, type StoreOptions } from '../../src/store/store.ts';
import { builtinPacks } from '../../src/content/index.ts';

export const newDevice = (): IDBFactory => new IDBFactory() as unknown as IDBFactory;
/** 창 하나. 같은 기기로 다시 부르면 앱을 닫고 다시 연 것이거나 두 번째 창이다. */
export const openApp = (idb: IDBFactory, options: StoreOptions = {}) => createStore({ builtins: builtinPacks, app: '0.0.0', idb, ...options });

/** 저장된 뒤의 모습. undefined인 필드와 줄의 순서는 뜻이 없다. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value, (_, v: unknown) =>
  (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)));
export function sorted(s: Snapshot): Snapshot {
  const by = <T>(list: T[], key: (x: T) => string | number) => [...list].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  return plain({
    ...s, packs: by(s.packs, (p) => p.id), items: by(s.items, (i) => i.id), variants: by(s.variants, (v) => v.id),
    cards: by(s.cards, (c) => `${c.itemId}|${c.dir}`), progress: by(s.progress, (p) => p.packId), days: by(s.days, (d) => d.day),
    flags: by(s.flags, (f) => f.sentenceRef), marks: by(s.marks, (m) => m.itemId),
  });
}

/** 저장 층이 스스로 적어 두는 줄: 구분마다의 수(0.9.0), 답한 수와 빈도의 단계를 붙였다는 줄(0.11.0), 처음 문장을 옮겼다는 줄(0.13.0). 설정이 아니며 없으면 다시 한다 */
const NOTES = ['groups', 'tally', 'freq', 'first'];
/** 앱을 열 때 저장 층이 더하는 것을 뺀 모습: 위의 줄과, 만난 말의 빈도의 단계(attrs.freq, 출처 calc) */
export const asWas = <T>(value: T): T => JSON.parse(JSON.stringify(value, (key, v: unknown) => {
  if (Array.isArray(v)) return v.filter((x) => !NOTES.includes((x as { name?: string } | null)?.name ?? ''));
  const { freq, ...rest } = key === 'attrs' && v ? (v as Record<string, { by?: string }>) : {};
  return freq?.by === 'calc' ? (Object.keys(rest).length ? rest : undefined) : v;
}));

/** 창에서 보이는 모든 것 */
export async function everything(idb: IDBFactory, builtins: Pack[] = builtinPacks, version?: number): Promise<{ loaded: Loaded; log: object[] }> {
  const app = openApp(idb, { builtins, version });
  const loaded = await app.loadSnapshot();
  return { loaded: plain({ ...loaded, snapshot: sorted(loaded.snapshot) }), log: plain(await app.logSince(0)) };
}

type Write = 'put' | 'add' | 'delete' | 'clear';
const proto = (globalThis as unknown as { IDBObjectStore: { prototype: Record<Write, (...args: unknown[]) => unknown> } }).IDBObjectStore.prototype;

/**
 * n번째 쓰기에서 실패하게 한다. 'full'은 저장 공간 부족, 'killed'는 앱이 그 순간에 닫힌 것(트랜잭션이 취소됨).
 * @returns 그동안의 쓰기 수를 돌려주며 원래대로 되돌리는 함수
 */
export function failAt(n: number, how: 'full' | 'killed'): () => number {
  let count = 0;
  const original = {} as Record<Write, (...args: unknown[]) => unknown>;
  for (const name of ['put', 'add', 'delete', 'clear'] as const) {
    const real = (original[name] = proto[name]);
    proto[name] = function (this: { transaction: { abort(): void } }, ...args: unknown[]) {
      count += 1;
      if (count === n) {
        if (how === 'full') throw new DOMException('', 'QuotaExceededError');
        this.transaction.abort();
      }
      return real.apply(this, args);
    };
  }
  return () => {
    Object.assign(proto, original);
    return count;
  };
}

/** 저장소 전체를 글자로 옮긴 것: 판, 저장소마다의 키와 색인, 줄. 줄 안에 키가 없는 저장소(log)는 키도 */
export type Dump = { version: number; stores: Record<string, { key: string | string[] | null; auto: boolean; index: [name: string, path: string | string[], unique: boolean, multi: boolean][]; rows: unknown[]; keys?: IDBValidKey[] }> };

/** 저장소를 그대로 읽는다. 앱의 코드를 쓰지 않으며, 화면에도 그대로 넘겨 쓴다(page.evaluate) */
export function dump(idb: IDBFactory = indexedDB): Promise<Dump> {
  return new Promise((resolve, reject) => {
    const request = idb.open('cems');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const out: Dump = { version: db.version, stores: {} };
      const tx = db.transaction([...db.objectStoreNames]);
      for (const name of db.objectStoreNames) {
        const store = tx.objectStore(name);
        const mine: Dump['stores'][string] = out.stores[name] = {
          key: store.keyPath, auto: store.autoIncrement, rows: [],
          index: [...store.indexNames].map((i) => [i, store.index(i).keyPath, store.index(i).unique, store.index(i).multiEntry]),
        };
        store.getAll().onsuccess = (e) => { mine.rows = (e.target as IDBRequest<unknown[]>).result; };
        if (store.keyPath === null) store.getAllKeys().onsuccess = (e) => { mine.keys = (e.target as IDBRequest<IDBValidKey[]>).result; };
      }
      tx.oncomplete = () => { db.close(); resolve(out); };
      tx.onabort = () => reject(tx.error);
    };
  });
}

/** 빈 기기에 그 판의 저장소를 만들고 줄을 넣는다. dump의 반대 */
export function fill(from: Dump, idb: IDBFactory = indexedDB): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = idb.open('cems', from.version);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      for (const [name, { key, auto, index, rows, keys }] of Object.entries(from.stores)) {
        const store = request.result.createObjectStore(name, { keyPath: key, autoIncrement: auto });
        for (const [i, path, unique, multiEntry] of index) store.createIndex(i, path, { unique, multiEntry });
        rows.forEach((row, n) => (keys ? store.put(row, keys[n]) : store.put(row)));
      }
    };
    request.onsuccess = () => { request.result.close(); resolve(); };
  });
}

/** 내보낸 버전의 앱을 눌러 만든 저장소. 만드는 법은 tests/ui/upgrade.mjs */
export const recorded = (version: string): Dump => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/db-${version}.json.gz`, import.meta.url))).toString());
