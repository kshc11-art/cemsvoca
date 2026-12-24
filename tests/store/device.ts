// 시험용 기기: 메모리에만 있는 IndexedDB와, 정해진 순간에 실패하는 쓰기.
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

/** 창에서 보이는 모든 것 */
export async function everything(idb: IDBFactory, builtins: Pack[] = builtinPacks): Promise<{ loaded: Loaded; log: object[] }> {
  const app = openApp(idb, { builtins });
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
