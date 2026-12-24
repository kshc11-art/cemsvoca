// IndexedDB 열기와 트랜잭션 하나. 저장소 배치는 설계서 6.6이다.
const NAME = 'cems';
/**
 * 저장소의 판. STORES에 저장소나 색인을 더하는 커밋에서만 1 올린다. 시험은 다음 판을 미리 올려 본다.
 * 내보낸 번호는 다시 내리지 않는다: 옛 코드로 되돌려 내보낼 때도 번호는 그대로여야 쓰던 기기에서 열린다.
 */
export const DB_VERSION = 1;

type Layout = { key?: string | string[]; auto?: boolean; index?: Record<string, string | string[]>; unique?: string[]; multi?: string[] };

export const STORES = {
  packs: { key: 'id', index: { 'lang+kind+level': ['lang', 'kind', 'level'] } },
  items: { key: 'id', index: { 'lang+lemma': ['lang', 'lemma'] } },
  variants: { key: 'id', index: { item: 'item' } },
  cards: { key: ['itemId', 'dir'], index: { 'status+dueDay': ['status', 'dueDay'] } },
  progress: { key: 'packId', index: { status: 'status' } },
  days: { key: 'day' },
  checks: { key: ['day', 'course'] },
  flags: { key: 'sentenceRef' },
  marks: { key: 'itemId' },
  // id는 엔진이 붙인 기록의 이름이다. 같은 기록이 두 번 들어가지 않게 색인으로 막는다.
  log: { auto: true, index: { itemId: 'itemId', day: 'day', id: 'id' }, unique: ['id'] },
  // 자료실, 올린 파일, 덱. 0.3.0에서 쓴다.
  library: { key: 'id', index: { 'lang+key': ['lang', 'key'], tags: 'tags', upload: 'upload' }, multi: ['tags'] },
  uploads: { key: 'id' },
  decks: { key: 'id' },
  settings: { key: 'name' },
  aijobs: { key: 'id', auto: true },
  // 진행 중인 하루와 연습, 저장할 때마다 느는 번호.
  running: { key: 'name' },
} satisfies Record<string, Layout>;

export type StoreName = keyof typeof STORES;
export const ALL = Object.keys(STORES) as StoreName[];

/**
 * unavailable: IndexedDB가 없거나 막혔거나 답이 없음. full: 저장 공간 부족.
 * stale: 다른 창이 먼저 저장함(다시 읽어야 함). newer: 더 새 앱이 쓰는 저장소(앱을 다시 열어야 함).
 */
export type StoreErrorCode = 'unavailable' | 'full' | 'stale' | 'newer' | 'failed';

export class StoreError extends Error {
  code: StoreErrorCode;
  constructor(code: StoreErrorCode, cause?: unknown) {
    super(code, { cause });
    this.name = 'StoreError';
    this.code = code;
  }
}

function toStoreError(error: unknown, otherwise: StoreErrorCode): StoreError {
  if (error instanceof StoreError) return error;
  const name = (error as { name?: string } | null)?.name;
  return new StoreError(name === 'QuotaExceededError' ? 'full' : name === 'VersionError' ? 'newer' : otherwise, error);
}

export const ask = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const OPEN_LIMIT_MS = 5000;
/** 앱이 뒤로 가 있던 동안 응답이 끊긴 트랜잭션을 놓아 준다 */
const WORK_LIMIT_MS = 10_000;
export const LONG_WORK_MS = 60_000;

/** 없는 저장소와 색인만 만든다. 있는 것과 그 안의 줄은 그대로이므로 새 기기든 어느 판에서 올리든 같은 코드다 */
function addMissing(db: IDBDatabase, tx: IDBTransaction): void {
  for (const [name, layout] of Object.entries<Layout>(STORES)) {
    const store = db.objectStoreNames.contains(name) ? tx.objectStore(name) : db.createObjectStore(name, { keyPath: layout.key ?? null, autoIncrement: layout.auto ?? false });
    for (const [index, path] of Object.entries(layout.index ?? {})) {
      if (store.indexNames.contains(index)) continue;
      store.createIndex(index, path, { unique: layout.unique?.includes(index) ?? false, multiEntry: layout.multi?.includes(index) ?? false });
    }
  }
}

function open(idb: IDBFactory, version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let late = false;
    let reason: unknown;
    let timer: ReturnType<typeof setTimeout>;
    const waitAtMost = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        late = true;
        reject(new StoreError('unavailable', '응답 없음'));
      }, ms);
    };
    const request = idb.open(NAME, version);
    waitAtMost(OPEN_LIMIT_MS);
    // 판을 올리려면 다른 창의 연결이 닫혀야 한다. 앱은 저장 하나마다 닫으므로(0.3.0도) 그 저장이 끝날 만큼 기다린다.
    request.onblocked = () => waitAtMost(WORK_LIMIT_MS + OPEN_LIMIT_MS);
    // 여기서 실패하거나 앱이 닫히면 판과 자료가 모두 그대로이고, 다음에 열 때 다시 한다.
    request.onupgradeneeded = () => {
      waitAtMost(LONG_WORK_MS);
      const tx = request.transaction!;
      tx.onabort = () => { reason ??= tx.error; }; // request.error는 언제나 AbortError다
      try {
        addMissing(request.result, tx);
      } catch (error) {
        reason = error;
        tx.abort();
      }
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (late) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(reason ?? request.error);
    };
  });
}

/**
 * 트랜잭션 하나로 일하고 닫는다. 앱이 뒤로 갔다 오면 열어 둔 연결이 끊길 수 있어 매번 새로 열며,
 * 그래서 다른 창의 새 앱이 저장소의 판을 올릴 때(versionchange)도 막지 않는다.
 * work가 실패하면 아무것도 저장되지 않는다. work 안에서는 저장소의 요청만 기다린다.
 */
export async function transact<T>(
  mode: IDBTransactionMode, names: StoreName[], work: (tx: IDBTransaction) => Promise<T>, limitMs = WORK_LIMIT_MS, idb?: IDBFactory, version = DB_VERSION,
): Promise<T> {
  let db: IDBDatabase;
  try {
    db = await open(idb ?? globalThis.indexedDB, version);
  } catch (error) {
    throw toStoreError(error, 'unavailable');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(names, mode, { durability: 'strict' });
      let value: T;
      let reason: unknown;
      const giveUp = (error: unknown) => {
        reason ??= error;
        try {
          tx.abort();
        } catch { /* 이미 멈췄다. */ }
      };
      timer = setTimeout(() => {
        giveUp(new StoreError('unavailable', '응답 없음'));
        reject(reason);
      }, limitMs);
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error ?? reason); // 저장 공간 부족은 tx.error에만 남는다.
      work(tx).then((result) => { value = result; }, giveUp);
    });
  } catch (error) {
    throw toStoreError(error, 'failed');
  } finally {
    clearTimeout(timer);
    db.close();
  }
}
