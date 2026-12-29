import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { pickFile, saveFile } from '../../src/device/files.ts';
import { askBadge, badgeState, showBadge } from '../../src/device/badge.ts';
import { keepAwake, requestPersistence } from '../../src/device/keep.ts';
import { pass, phone, settled } from './fakes.ts';

afterEach(() => mock.timers.reset());

function wakeLock(p: ReturnType<typeof phone>, o: { fail?: boolean; delay?: number } = {}) {
  const locks = new Set<object>();
  const drop = () => { for (const l of locks) (l as { released: boolean }).released = true; locks.clear(); };
  p.nav.wakeLock = {
    async request() {
      if (o.delay) await new Promise((done) => { setTimeout(done, o.delay); });
      if (o.fail) throw new DOMException('', 'NotAllowedError');
      const lock = { released: false, async release() { lock.released = true; locks.delete(lock); } };
      locks.add(lock);
      return lock;
    },
  };
  return { locks, drop };
}

test('아이콘의 숫자: 허락하기 전에는 놓지 않고, 단추를 눌렀을 때만 묻는다. 99까지이고 0이면 지운다. 없는 기기와 거절은 값으로 안다', async () => {
  const { nav } = phone();
  const g = globalThis as { Notification?: { permission: string; requestPermission: () => Promise<string> } };
  try {
    assert.equal(badgeState(), 'none', 'Safari의 화면에는 없다');
    const set: (number | null)[] = [];
    Object.assign(nav, { setAppBadge: async (n: number) => { if (g.Notification?.permission !== 'granted') throw new DOMException('', 'NotAllowedError'); set.push(n); }, clearAppBadge: async () => { set.push(null); } });
    assert.equal(badgeState(), 'none');
    let [answer, asked] = ['granted', 0];
    g.Notification = { permission: 'default', async requestPermission() { asked += 1; return (this.permission = answer); } };
    await showBadge(5);
    assert.deepEqual([badgeState(), set, asked], ['ask', [], 0]);
    assert.equal(await askBadge(), 'on');
    for (const n of [5, 240, 0]) await showBadge(n);
    assert.deepEqual([set, await askBadge(), asked], [[5, 99, null], 'on', 1]);
    answer = 'denied';
    g.Notification.permission = 'default';
    assert.equal(await askBadge(), 'denied');
    await showBadge(3);
    assert.deepEqual([set.length, await askBadge(), asked], [3, 'denied', 2], '거절한 뒤에는 다시 묻지 않는다');
  } finally {
    delete g.Notification;
  }
});

test('화면 켜 두기: 뒤로 갔다 오면 다시 잡고, 놓으면 다시 잡지 않는다', async () => {
  const p = phone();
  const { locks, drop } = wakeLock(p);
  const release = keepAwake();
  await pass(50);
  assert.equal(locks.size, 1);
  drop(); // 뒤로 가면 기기가 거둬 간다.
  p.show('hidden');
  await pass(50);
  assert.equal(locks.size, 0);
  p.show('visible');
  p.show('visible');
  await pass(50);
  assert.equal(locks.size, 1);
  release();
  p.show('visible');
  await pass(50);
  assert.equal(locks.size, 0);
});

test('화면 켜 두기: 잡는 중에 놓아도 남지 않고, 거절되거나 없어도 오류가 없다', async () => {
  const p = phone();
  const { locks } = wakeLock(p, { delay: 100 });
  keepAwake()();
  await pass(300);
  assert.equal(locks.size, 0);
  wakeLock(p, { fail: true });
  keepAwake()();
  delete p.nav.wakeLock;
  keepAwake()();
  await pass(100);
});

test('저장 유지 요청: 허용, 거부, 기능 없음, 답 없음', async () => {
  const p = phone();
  const ask = async (storage: unknown) => {
    p.nav.storage = storage;
    const asked = requestPersistence();
    await pass(1200);
    return (await settled(asked))?.value;
  };
  assert.equal(await ask({ persist: async () => true }), true);
  assert.equal(await ask({ persist: async () => false }), false);
  assert.equal(await ask(undefined), null);
  assert.equal(await ask({ persist: () => new Promise(() => {}) }), null);
  assert.equal(await ask({ persist: async () => { throw new Error('막힘'); } }), null);
});

/** 문서의 대역: 만든 요소와 누름을 남긴다. */
function page(p: ReturnType<typeof phone>) {
  const made: (EventTarget & Record<string, unknown>)[] = [];
  const doc = p.doc as unknown as Record<string, unknown>;
  doc.createElement = () => {
    const el = Object.assign(new EventTarget() as EventTarget & Record<string, unknown>, { clicked: 0, removed: false, click() { el.clicked += 1; }, remove() { el.removed = true; } });
    made.push(el);
    return el;
  };
  doc.body = { append() {} };
  return made;
}

test('저장: 공유 창이 있으면 공유하고, 닫은 것은 실패가 아니다', async () => {
  const p = phone();
  const made = page(p);
  const shared: File[] = [];
  p.nav.canShare = (d: { files: File[] }) => d.files.length === 1;
  p.nav.share = async ({ files }: { files: File[] }) => { shared.push(files[0]!); };
  assert.equal(await saveFile('cems-backup.json', '{"a":1}'), 'shared');
  assert.deepEqual([shared[0]!.name, shared[0]!.type, await shared[0]!.text()], ['cems-backup.json', 'application/json', '{"a":1}']);
  assert.equal(await saveFile('cems-backup.json.gz', new Uint8Array([31, 139, 8]), 'application/gzip'), 'shared');
  assert.deepEqual([shared[1]!.type, [...await shared[1]!.bytes()]], ['application/gzip', [31, 139, 8]]);
  p.nav.share = async () => { throw new DOMException('', 'AbortError'); };
  assert.equal(await saveFile('a.json', '{}'), 'cancelled');
  assert.equal(made.length, 0);
});

test('저장: 공유할 수 없거나 공유가 실패하면 내려받는다', async () => {
  const p = phone();
  const made = page(p);
  assert.equal(await saveFile('a.json', '{}'), 'downloaded');
  p.nav.canShare = () => true;
  p.nav.share = async () => { throw new DOMException('', 'NotAllowedError'); };
  assert.equal(await saveFile('b.json', '{}'), 'downloaded');
  assert.deepEqual(made.map((el) => [el.download, el.clicked]), [['a.json', 1], ['b.json', 1]]);
  assert.match(String(made[0]!.href), /^blob:/);
});

test('파일 선택: 내용, 취소, 읽기 실패, 다시 부르면 앞의 것은 취소', async () => {
  const p = phone();
  const made = page(p);
  const choose = (file: unknown) => {
    const input = made.at(-1)!;
    input.files = file ? [file] : [];
    input.dispatchEvent(new Event(file ? 'change' : 'cancel'));
  };
  const picking = pickFile();
  // 아이폰은 모르는 확장자를 흐리게 하여 누르지 못하게 하므로 종류를 정하지 않는다.
  assert.deepEqual([made[0]!.type, made[0]!.accept, made[0]!.clicked], ['file', undefined, 1]);
  choose(new File([new Uint8Array([31, 139, 0, 255])], '자료.cemslib'));
  assert.deepEqual(await picking, { ok: true, name: '자료.cemslib', bytes: new Uint8Array([31, 139, 0, 255]) });
  assert.equal(made[0]!.removed, true);

  const cancelled = pickFile();
  choose(null);
  assert.deepEqual(await cancelled, { ok: false, error: 'cancelled' });

  const broken = pickFile();
  choose({ name: 'x.json', arrayBuffer: async () => { throw new Error('읽을 수 없음'); } });
  assert.deepEqual(await broken, { ok: false, error: 'unreadable' });

  const first = pickFile();
  const second = pickFile();
  assert.deepEqual(await first, { ok: false, error: 'cancelled' });
  choose(new File(['{}'], 'b.json'));
  assert.equal((await second).ok, true);
});
