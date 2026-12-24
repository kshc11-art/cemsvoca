import assert from 'node:assert/strict';
import test from 'node:test';

let copy = 0;
/** 서비스 워커와 새로 고침의 대역. controlled: 이미 설치된 앱을 연 경우. */
async function open(controlled: boolean, register = async () => ({ update: async () => {} })) {
  const serviceWorker = Object.assign(new EventTarget(), { controller: controlled ? {} : null, register });
  const seen = { reloads: 0 };
  const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true });
  put('navigator', { serviceWorker });
  put('location', { reload: () => { seen.reloads += 1; } });
  put('document', new EventTarget());
  copy += 1;
  const { allowReload, startOffline } = (await import(`../src/pwa.ts?${copy}`)) as typeof import('../src/pwa.ts');
  await startOffline();
  return { seen, allowReload, change: () => serviceWorker.dispatchEvent(new Event('controllerchange')) };
}

test('첫 설치에는 다시 열지 않고, 그 뒤의 새 판에는 다시 연다', async () => {
  const { seen, change } = await open(false);
  change();
  assert.equal(seen.reloads, 0);
  change();
  assert.equal(seen.reloads, 1);
});

test('학습 중에 온 새 판은 홈으로 돌아온 뒤 한 번만 적용한다', async () => {
  const { seen, allowReload, change } = await open(true);
  allowReload(false);
  change();
  assert.equal(seen.reloads, 0);
  allowReload(true);
  allowReload(true);
  assert.equal(seen.reloads, 1);
});

test('등록이 막힌 창에서도 오류를 내지 않는다', async () => {
  const { seen } = await open(false, async () => { throw new DOMException('denied', 'SecurityError'); });
  assert.equal(seen.reloads, 0);
});
