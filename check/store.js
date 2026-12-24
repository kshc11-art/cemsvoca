// 진행 상태 한 건을 IndexedDB에 둔다. 저장이 안 되는 기기에서는 거절하고, 화면이 메모리로 이어 간다.
const DB = 'cems-check';
const STORE = 'state';
const KEY = 'current';
const LIMIT_MS = 3000;

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// 앱이 뒤로 갔다 오면 열어 둔 연결이 끊길 수 있어 매번 새로 연다.
async function run(mode, action) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('저장소 응답 없음')), LIMIT_MS);
  });
  const work = async () => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = action(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  };
  try {
    return await Promise.race([work(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

export const load = async () => (await run('readonly', (s) => s.get(KEY))) ?? null;
export const save = async (state) => { await run('readwrite', (s) => s.put(state, KEY)); };
export const clear = async () => { await run('readwrite', (s) => s.delete(KEY)); };
