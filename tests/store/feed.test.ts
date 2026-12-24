// 자료 바로 받기: 목록과 받기(src/device/feed.ts), 넣고 적기(src/store/feed.ts). 서버는 이 컴퓨터 안의 대역이다
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { gzipSync } from 'node:zlib';
import { builtinPacks } from '../../src/content/index.ts';
import type { FeedFile, FeedIndex, FeedPlace } from '../../src/engine/feedTypes.ts';
import type { Pack } from '../../src/engine/index.ts';
import { githubFeed } from '../../src/device/feed.ts';
import { createFeed } from '../../src/store/feed.ts';
import { FileError } from '../../src/store/table.ts';
import { dump, failAt, fill, newDevice, openApp, plain, recorded } from './device.ts';
import { DIR, KEY, REPO, shaOf, startGithub, type Github } from './github.ts';
import { entry, file, manyEntries } from './lib.ts';

const PLACE: FeedPlace = { repo: REPO, dir: DIR };
const gz = (json: unknown) => new Uint8Array(gzipSync(JSON.stringify(json)));
const WORDS = 'words-en.cemslib';
const TALKS = 'talks-zh.packs.json';
/** 앱에 없는 대화 하나 */
const talk = (o: Partial<Pack> = {}): Pack => ({ ...structuredClone(builtinPacks[0]!), id: 'zh.d.made-0001', ...o });
const bundle = (...packs: unknown[]) => JSON.stringify({ format: 'cems-bundle-1', packs });
const index = (o: Partial<FeedIndex['files'][number]> = {}): FeedIndex => ({
  format: 'cems-feed-1', madeAt: '2027-07-01', files: [{ name: WORDS, kind: 'lib', lang: 'en', title: '영어 낱말', count: 40, madeAt: '2027-07-01', ...o }],
});

let github: Github;
beforeEach(async () => { github = await startGithub({ 'index.json': JSON.stringify(index()), [TALKS]: bundle(talk()), [WORDS]: gz(file(manyEntries(40))) }); });
afterEach(() => github.close());

const source = (o: { stallMs?: number } = {}) => githubFeed({ api: github.api, ...o });
const listed = (name: string): FeedFile => {
  const bytes = typeof github.files[name] === 'string' ? new TextEncoder().encode(github.files[name]) : github.files[name] as Uint8Array;
  return { name, path: `${DIR}/${name}`, size: bytes.length, sha: shaOf(bytes) };
};
/** 기기 하나의 앱과 그 받기 */
async function device(idb = newDevice(), key: string | null = KEY) {
  const app = openApp(idb);
  await app.loadSnapshot();
  await app.secrets.set('github', key);
  return { idb, app, feed: createFeed({ source: source(), store: app }) };
}
const feedOf = async (app: ReturnType<typeof openApp>) => (await app.loadSnapshot()).snapshot.settings.feed;
/** 저장소의 모든 줄. 시각이 적히는 칸은 뺀다 */
const contentsOf = async (idb: IDBFactory) => JSON.parse(JSON.stringify(Object.fromEntries(Object.entries((await dump(idb)).stores).filter(([name]) => name !== 'settings').map(([name, s]) => [name, s.rows]))), (key, v) => (key === 'at' ? undefined : v));

// ── 목록 ──────────────────────────────────────

test('목록: 폴더의 파일과 목록 파일. 요청은 둘이고 붙이는 머리는 둘뿐이다', async () => {
  github.expires = '2028-03-14 05:12:34 UTC';
  assert.deepEqual(await source().list(PLACE, KEY), { ok: true, files: [listed(TALKS), listed(WORDS)], index: index(), keyExpires: '2028-03-14' });
  assert.deepEqual(github.seen.map((r) => [r.method, r.path]), [['GET', `/repos/${REPO}/contents/${DIR}`], ['GET', `/repos/${REPO}/contents/${DIR}/index.json`]]);
  for (const { headers } of github.seen) {
    assert.equal(headers.authorization, `Bearer ${KEY}`);
    assert.ok(!('x-github-api-version' in headers), 'GitHub의 허용 목록에 없는 머리: 브라우저에서는 요청 전체가 막힌다');
  }
});

test('목록: 목록 파일이 없거나 읽을 수 없거나 모르는 판이어도 폴더의 파일은 보인다', async () => {
  for (const text of [undefined, '{"format":', '[]', JSON.stringify({ ...index(), format: 'cems-feed-2' }), JSON.stringify({ ...index(), files: 'x' })]) {
    if (text === undefined) delete github.files['index.json'];
    else github.files['index.json'] = text;
    assert.deepEqual(await source().list(PLACE, KEY), { ok: true, files: [listed(TALKS), listed(WORDS)], index: null }, text);
  }
  // 줄 하나가 틀리면 그 줄만 뺀다
  github.files['index.json'] = JSON.stringify({ ...index(), files: [{ name: 5 }, null, { ...index().files[0], count: '많음' }, index().files[0]] });
  assert.deepEqual((await source().list(PLACE, KEY) as { index: FeedIndex }).index, index());
});

// ── 어긋나는 경우. 앱의 저장소에 아무것도 적히지 않고, 무슨 일이었는지 남는다 ──

test('연결 없음: 마지막 목록은 남고 이미 받은 것도 그대로다', async () => {
  const { app, feed } = await device();
  assert.ok((await feed.look(PLACE)).ok);
  const before = await feedOf(app);
  await github.close();
  assert.deepEqual(await feed.look(PLACE), { ok: false, problem: 'offline', detail: '' });
  assert.deepEqual(await feed.receive(PLACE, listed(WORDS)), { ok: false, problem: 'offline', detail: '' });
  assert.deepEqual([await feedOf(app), before?.files], [before, [listed(TALKS), listed(WORDS)]]);
});

test('요청은 막히는데 GitHub은 열리면 그렇게 말한다', async () => {
  // 사전 요청이 거절된 브라우저: 열쇠를 붙인 요청만 실패한다
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string, init?: RequestInit) => (new Headers(init?.headers).has('authorization') ? Promise.reject(new TypeError('Load failed')) : real(url, init))) as typeof fetch;
  try {
    assert.deepEqual(await source().list(PLACE, KEY), { ok: false, problem: 'offline', detail: 'GitHub은 열림 · 열쇠를 붙인 요청만 막힘' });
  } finally { globalThis.fetch = real; }
});

test('열쇠 없음: 묻지도 않는다', async () => {
  const { feed } = await device(newDevice(), null);
  assert.deepEqual([await feed.look(PLACE), await feed.receive(PLACE, listed(WORDS))], [{ ok: false, problem: 'no-key', detail: '' }, { ok: false, problem: 'no-key', detail: '' }]);
  assert.equal(github.seen.length, 0);
});

test('틀린 열쇠: 지우지 않는다. 머리에 넣을 수 없는 글자는 보내지 않고 같은 답을 한다', async () => {
  const { app, feed } = await device(newDevice(), 'github_pat_wrong');
  assert.deepEqual(await feed.look(PLACE), { ok: false, problem: 'bad-key', detail: '401' });
  assert.deepEqual(await app.secrets.hints(), { github: 'rong' });
  const asked = github.seen.length;
  for (const key of ['열쇠입니다', 'two words', 'a\nb']) assert.deepEqual(await source().list(PLACE, key), { ok: false, problem: 'bad-key', detail: '열쇠에 쓸 수 없는 글자' });
  assert.equal(github.seen.length, asked);
});

test('저장소나 폴더 없음, 권한 없음, 폴더가 아닌 파일', async () => {
  const gone = { ok: false, problem: 'not-found', detail: '404' };
  assert.deepEqual(await source().list({ ...PLACE, repo: 'someone/other' }, KEY), gone);
  assert.deepEqual(await source().list({ ...PLACE, dir: 'nowhere' }, KEY), gone);
  assert.deepEqual(await source().get(PLACE, { ...listed(WORDS), path: `${DIR}/gone.cemslib` }, KEY), gone);
  github.status = 403; // 열쇠가 그 저장소를 보지만 Contents 권한이 없을 때
  assert.deepEqual(await source().list(PLACE, KEY), { ...gone, detail: '403' });
});

test('요청이 너무 많음과 GitHub의 고장: 잠시 후 다시', async () => {
  for (const [status, remaining] of [[403, 0], [429, 10], [503, 10]] as const) {
    Object.assign(github, { status, remaining });
    assert.deepEqual(await source().list(PLACE, KEY), { ok: false, problem: 'limited', detail: String(status) });
  }
});

test('받다가 끊김, 멈춤, 목록과 다른 내용: 넣지 않는다', async () => {
  const { idb, feed } = await device();
  const before = await dump(idb);
  const { size } = listed(WORDS);
  github.trouble = 'cut';
  assert.deepEqual(await feed.receive(PLACE, listed(WORDS)), { ok: false, problem: 'broken', detail: `${size >> 1}/${size}` });
  github.trouble = 'stall';
  assert.deepEqual(await source({ stallMs: 200 }).get(PLACE, listed(WORDS), KEY), { ok: false, problem: 'broken', detail: `${size >> 1}/${size}` });
  github.trouble = 'stale';
  assert.deepEqual(await feed.receive(PLACE, listed(WORDS)), { ok: false, problem: 'broken', detail: '목록과 다른 내용' });
  github.trouble = null;
  assert.deepEqual(await source().get(PLACE, { ...listed(WORDS), size: 3 }, KEY), { ok: false, problem: 'broken', detail: `${size}/3` });
  assert.deepEqual(await dump(idb), before);
});

test('답이 없으면 기다리다 그만둔다', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = ((_: string, init?: RequestInit) => new Promise((_done, stop) => { init?.signal?.addEventListener('abort', () => stop(init.signal!.reason)); })) as typeof fetch;
  try {
    assert.deepEqual(await source({ stallMs: 50 }).list(PLACE, KEY), { ok: false, problem: 'offline', detail: '답 없음' });
  } finally { globalThis.fetch = real; }
});

test('깨진 파일: 지금의 검사가 말한 것을 그대로 준다. 모르는 형식이면 앱이 낮은 것이다', async () => {
  const { idb, feed } = await device();
  const before = await dump(idb);
  const [one] = manyEntries(1);
  const cases: [string, Uint8Array | string, string, RegExp?][] = [
    ['a.cemslib', gz(file([one!, one!])), 'not-lib', /중복/], ['b.lib.json', '{"format":"cems-lib-1"', 'broken'], ['c.packs.json', '[1]', 'not-lib', /format/],
    ['d.lib.json.gz', gz(file(manyEntries(3))).slice(0, -30), 'broken'], ['e.lib.json', '{"format":"cems-backup-1"}', 'not-lib', /format/],
  ];
  for (const [name, bytes, code, why] of cases) {
    github.files[name] = bytes;
    const got = await feed.receive(PLACE, listed(name));
    assert.ok(!got.ok && got.problem === 'rejected' && got.error instanceof FileError, name);
    assert.equal(got.error.code, code, name);
    if (why) assert.match(got.error.details[0]!, why);
  }
  for (const format of ['cems-lib-2', 'cems-bundle-2', 'cems-photos-1']) {
    github.files['new.lib.json'] = JSON.stringify({ format });
    assert.deepEqual(await feed.receive(PLACE, listed('new.lib.json')), { ok: false, problem: 'too-new', detail: format });
  }
  assert.deepEqual(await dump(idb), before);
});

// ── 넣기 ──────────────────────────────────────

test('받은 뒤의 저장소는 같은 파일을 파일로 가져온 것과 칸마다 같다', async () => {
  const { idb, app, feed } = await device();
  const byHand = newDevice();
  const other = openApp(byHand);
  await other.loadSnapshot();
  for (const kind of ['words', 'talks', 'again'] as const) {
    if (kind === 'again') github.files[WORDS] = gz(file([...manyEntries(38), entry('zemeno', { ko: '새로 넣은 말' })]));
    const name = kind === 'talks' ? TALKS : WORDS;
    const got = await feed.receive(PLACE, listed(name));
    assert.ok(got.ok);
    const bytes = github.files[name]!;
    if (typeof bytes === 'string') {
      assert.deepEqual(got.kind === 'packs' && got.packs.map((p) => p.result), ['added']);
      await other.importPacks(bytes);
    } else {
      const read = await other.library.readLibFile(bytes);
      const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))].map((b) => b.toString(16).padStart(2, '0')).join('');
      assert.deepEqual(got.kind === 'lib' && [got.file, got.counts], [read, await other.library.saveLibFile(read, bytes.length, sha, 1)]);
    }
    assert.deepEqual(await contentsOf(idb), await contentsOf(byHand), kind);
    const { got: noted } = (await feedOf(app))!;
    assert.deepEqual([noted[`${DIR}/${name}`]!.sha, noted[`${DIR}/${name}`]!.size], [listed(name).sha, listed(name).size]);
    assert.ok(Math.abs(noted[`${DIR}/${name}`]!.at - Date.now()) < 60_000);
  }
  assert.deepEqual(Object.keys((await feedOf(app))!.got).sort(), [`${DIR}/${TALKS}`, `${DIR}/${WORDS}`]);
});

test('이름의 끝과 누름은 상관없다: 단어 자료는 .cemslib, .lib.json, .lib.json.gz, 대화는 .packs.json, .packs.json.gz', async () => {
  const lib = file(manyEntries(5));
  const list: [string, Uint8Array | string, string][] = [
    ['a.cemslib', gz(lib), 'lib'], ['a.lib.json', JSON.stringify(lib), 'lib'], ['a.lib.json.gz', gz(lib), 'lib'],
    ['b.packs.json', bundle(talk()), 'packs'], ['b.packs.json.gz', gz(JSON.parse(bundle(talk()))), 'packs'], ['한 편.json', JSON.stringify(talk()), 'packs'],
  ];
  for (const [name, bytes, kind] of list) {
    github.files[name] = bytes;
    const got = await (await device()).feed.receive(PLACE, listed(name));
    assert.deepEqual([got.ok, got.ok && got.kind], [true, kind], name);
  }
});

test('넣다가 끊기거나 저장 공간이 없으면 받았다고 적지 않고, 넣기 전과 같다', async () => {
  for (const how of ['full', 'killed'] as const) {
    for (const name of [WORDS, TALKS]) {
      const { idb, feed } = await device();
      const before = await dump(idb);
      const stop = failAt(10, how);
      await assert.rejects(feed.receive(PLACE, listed(name)), (error: { name: string; code: string }) => error.name === 'StoreError' && error.code === (how === 'full' ? 'full' : 'failed'));
      stop();
      assert.deepEqual(await dump(idb), before, `${how} ${name}`);
      assert.ok((await feed.receive(PLACE, listed(name))).ok, '다시 누르면 된다');
    }
  }
  // 자료가 다 들어간 뒤 '받음' 한 줄만 적지 못함: 들어간 것은 들어갔다고 답하고, 줄은 '새 자료'로 남는다
  const [one, two] = [await device(), await device()];
  const writes = failAt(0, 'full');
  await one.feed.receive(PLACE, listed(WORDS));
  const stop = failAt(writes(), 'full');
  const got = await two.feed.receive(PLACE, listed(WORDS));
  stop();
  assert.deepEqual([got.ok, await feedOf(two.app)], [true, undefined]);
  assert.deepEqual(await contentsOf(two.idb), await contentsOf(one.idb));
});

test('검사에 걸린 대화가 하나라도 있으면 받았다고 적지 않는다. 이미 있는 것은 받은 것이다', async () => {
  const { app, feed } = await device();
  const wrong = talk({ id: 'zh.d.made-0002', order: 9002, lines: [] });
  github.files[TALKS] = bundle(talk(), wrong);
  const got = await feed.receive(PLACE, listed(TALKS));
  assert.ok(got.ok && got.kind === 'packs');
  assert.deepEqual(got.packs.map((p) => p.result), ['added', 'failed']);
  assert.equal(await feedOf(app), undefined);
  github.files[TALKS] = bundle(talk());
  const again = await feed.receive(PLACE, listed(TALKS));
  assert.deepEqual([again.ok && again.kind === 'packs' && again.packs[0]!.result, (await feedOf(app))!.got[`${DIR}/${TALKS}`]!.sha], ['same', listed(TALKS).sha]);
});

test('목록을 보는 것과 받은 것을 적는 것은 서로를, 그리고 다른 설정을 덮지 않는다', async () => {
  const { idb, app, feed } = await device();
  await app.saveSettings({ minutes: 30, feed: { got: {}, repo: 'someone/else' } });
  await Promise.all([feed.look(PLACE), feed.receive(PLACE, listed(WORDS)), app.saveSettings({ minutes: 20 }), feed.receive(PLACE, listed(TALKS))]);
  const { settings } = (await app.loadSnapshot()).snapshot;
  assert.deepEqual([settings.minutes, settings.feed!.repo, Object.keys(settings.feed!.got).length, settings.feed!.files!.length, settings.feed!.index], [20, 'someone/else', 2, 2, index()]);
  // 받는 동안 열려 있던 다른 창의 저장이 막히지 않는다: 받은 것은 하루의 계산과 상관없다
  const other = openApp(idb);
  await other.loadSnapshot();
  await feed.look(PLACE);
  await other.saveSettings({ minutes: 10 });
  assert.equal((await feedOf(other))!.repo, 'someone/else');
});

test('받은 것과 마지막 목록은 백업과 함께 옮겨 가고 열쇠는 아니다', async () => {
  const { app, feed } = await device();
  await feed.look(PLACE);
  await feed.receive(PLACE, listed(WORDS));
  const { text } = await app.exportBackup();
  assert.ok(!text.includes('MADEUP'));
  const fresh = openApp(newDevice());
  assert.ok((await fresh.restoreBackup(text)).ok);
  assert.deepEqual([await feedOf(fresh), await fresh.secrets.hints()], [await feedOf(app), {}]);
});

test('열쇠의 글자는 어떤 답과 오류에도 없다', async () => {
  const { feed } = await device();
  const said: unknown[] = [];
  const all = async () => {
    for (const work of [() => feed.look(PLACE), () => feed.receive(PLACE, listed(WORDS)), () => source().list(PLACE, `${KEY}한`)]) said.push(await work().catch((error: Error) => [error.message, error.stack, error.cause, { ...error }]));
  };
  await all();
  for (const status of [401, 403, 404, 500]) { github.status = status; await all(); }
  github.status = 0;
  for (const trouble of ['cut', 'stale'] as const) { github.trouble = trouble; await all(); }
  github.trouble = null;
  const stop = failAt(5, 'full');
  await all();
  stop();
  await github.close();
  await all();
  assert.ok(said.length === 27 && !JSON.stringify(said, (_, v) => (v instanceof Error ? [v.message, v.stack, v.cause] : v)).includes('MADEUP'));
});

test('0.4.0의 기록으로 열면 설정이 그대로이고, 받은 뒤에도 카드와 기록과 표시가 그대로다', async () => {
  const idb = newDevice();
  await fill(recorded('0.4.0'), idb);
  const old = await dump(idb);
  const { feed, app } = await device(idb);
  assert.deepEqual(plain((await app.loadSnapshot()).snapshot.settings), plain(Object.fromEntries(Object.entries(old.stores.settings!.rows[0] as object).filter(([k]) => k !== 'name'))));
  await feed.look(PLACE);
  assert.ok((await feed.receive(PLACE, listed(WORDS))).ok && (await feed.receive(PLACE, listed(TALKS))).ok);
  const now = await dump(idb);
  for (const name of ['cards', 'progress', 'days', 'log', 'marks', 'flags', 'decks', 'checks']) assert.deepEqual(now.stores[name], old.stores[name], name);
});
