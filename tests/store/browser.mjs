// 실제 브라우저(Chromium)의 IndexedDB, 녹음, 파일로 하는 시험. 실행: node --test tests/store/browser.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, afterEach, before, beforeEach } from 'node:test';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { ROOT, openPhone, startSite } from '../ui/lib/harness.mjs';
import { DIR, KEY, REPO, startGithub, useGithub } from './github.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const LIMIT = { timeout: 30_000 };
const DAY_MS = 21_000 * 86_400_000;

let scratch, browser, site, phone;
before(async () => {
  scratch = await mkdtemp(path.join(tmpdir(), 'cems-store-'));
  const from = (file) => JSON.stringify(path.join(ROOT, 'src', file));
  await writeFile(path.join(scratch, 'index.html'), '<!doctype html><title>시험</title><script type="module" src="./main.ts"></script>');
  await writeFile(path.join(scratch, 'main.ts'), `
    import * as engine from ${from('engine/index.ts')};
    import * as device from ${from('device/index.ts')};
    import { store } from ${from('store/index.ts')};
    import { file, manyEntries } from ${JSON.stringify(path.join(ROOT, 'tests/store/lib.ts'))};
    Object.assign(window, { cems: { engine, device, store, file, manyEntries } });`);
  await build({ configFile: false, root: scratch, base: './', publicDir: path.join(ROOT, 'src/public'), logLevel: 'error', build: { outDir: 'app', target: 'es2022', modulePreload: false } });
  browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
});
after(async () => {
  await browser?.close();
  await rm(scratch, { recursive: true, force: true });
});
beforeEach(async () => {
  site = await startSite();
  site.appDir = path.join(scratch, 'app');
  phone = await openPhone(browser, site, { acceptDownloads: true, permissions: ['microphone'] });
});
afterEach(async () => {
  await phone.close();
  await site.close();
});

const open = async () => {
  const page = await phone.open();
  await page.waitForFunction(() => window.cems);
  return page;
};

/** 앱을 연 화면이 하는 일. 저장된 하루가 있으면 이어 간다. */
const begin = (page) => page.evaluate(async (ms) => {
  const { engine, store } = window.cems;
  const clock = (window.clock = { ms, tz: 540 });
  let { snapshot, day } = await store.loadSnapshot();
  if (!snapshot.settings.courses.length) {
    await store.saveSettings({ courses: ['zh-TW.dialogue'] });
    ({ snapshot, day } = await store.loadSnapshot());
  }
  if (!day) {
    day = engine.startDay(snapshot, clock);
    await store.saveChanges(day.changes, { day });
  }
  window.day = day;
  /** 지금 화면에서 한 번 누른다: 줄 보기에서는 첫 낱말의 뜻, 그 밖에는 다음으로. */
  window.press = () => {
    clock.ms += 5000;
    const step = engine.stepOf(window.day);
    const at = window.day.seq;
    let event = { type: 'next' };
    if (step.kind === 'questions') event = { type: 'answers', picked: [0, 0, 0] };
    if (step.kind === 'role') event = { type: 'role', ok: false };
    if (step.kind === 'tryout') event = { type: 'tryout', result: 'stuck' };
    if (step.kind === 'lines') {
      const line = step.pack.lines[step.line];
      const word = line.spans.find((s) => !window.day.looked.includes(`tap:${s.item}`) && window.day.items[s.item].kind === 'word');
      if (word) event = { type: 'lookup', itemId: word.item, line: step.line, pos: word.r[0][0] };
    }
    window.day = engine.dispatch(window.day, { ...event, at }, clock);
    return store.saveChanges(window.day.changes, { day: window.day });
  };
  return day.seq;
}, DAY_MS);

const all = (page) => page.evaluate(async () => {
  const { store } = window.cems;
  return JSON.parse(JSON.stringify({ ...(await store.loadSnapshot()), log: await store.logSince(0) }));
});

test('저장하는 도중에 화면이 닫혀도 카드, 기록, 진행이 어긋나지 않는다', LIMIT, async () => {
  let page = await open();
  await begin(page);
  let last = 0;
  for (let round = 0; round < 10; round += 1) {
    await page.evaluate(async (n) => {
      for (let i = 0; i < 2; i += 1) await window.press();
      window.press().catch(() => {}); // 기다리지 않고
      if (n % 3) await new Promise((done) => { setTimeout(done, n); });
    }, round);
    await page.close();
    page = await open();
    const { snapshot, day, log } = await all(page);
    // 하루의 상태에 든 카드는 저장된 카드와, 기록 수는 하루가 센 수와 같아야 한다.
    const kept = Object.fromEntries(snapshot.cards.map((c) => [`${c.itemId}|${c.dir}`, c]));
    assert.deepEqual(day.cards, kept, `${round}번째`);
    assert.equal(log.length, day.logN);
    assert.deepEqual(snapshot.progress.find((p) => p.packId === 'zh.d.orig-0001'), day.progress['zh.d.orig-0001']);
    // 누른 낱말은 `tap:`으로 한 번씩 적힌다. 함께 후보가 된 표현은 세지 않는다
    const moved = day.seq + day.looked.filter((id) => id.startsWith('tap:')).length;
    assert.ok(moved === last + 2 || moved === last + 3, `기다린 저장 둘은 남아 있다: ${last} → ${moved}`);
    last = moved;
    await begin(page);
  }
  assert.deepEqual(phone.errors, []);
});

test('두 창에서 이어 하면 뒤진 창의 저장은 stale', LIMIT, async () => {
  const [a, b] = [await open(), await open()];
  await begin(a);
  assert.equal(await begin(b), 0);
  await a.evaluate(async () => { for (let i = 0; i < 4; i += 1) await window.press(); });
  const before = await a.evaluate(() => window.cems.store.logSince(0).then((l) => l.length));
  assert.equal(await b.evaluate(() => window.press().then(() => 'saved', (e) => e.code)), 'stale');
  assert.equal(await a.evaluate(() => window.press().then(() => 'saved', (e) => e.code)), 'saved');
  const seq = await a.evaluate(() => window.day.seq);
  assert.equal(await begin(b), seq);
  assert.equal(await b.evaluate(() => window.press().then(() => 'saved', (e) => e.code)), 'saved');
  assert.ok((await all(b)).log.length >= before);
});

test('백업 → 저장소 삭제 → 파일로 복원하면 같다', LIMIT, async () => {
  const page = await open();
  await begin(page);
  await page.evaluate(async () => {
    for (let i = 0; i < 25; i += 1) await window.press();
    await window.cems.store.saveSettings({ ai: { provider: 'gemini', key: 'SECRET' } });
  });
  const before = await all(page);
  assert.ok(before.snapshot.cards.length > 3);

  const [download, saved] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(async () => { const { name, text } = await window.cems.store.exportBackup(); return window.cems.device.saveFile(name, text); }),
  ]);
  assert.equal(saved, 'downloaded');
  assert.match(download.suggestedFilename(), /^cems-backup-\d{8}\.json$/);
  const text = await readFile(await download.path(), 'utf8');
  assert.ok(!text.includes('SECRET'));

  const deleted = await page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.deleteDatabase('cems');
    request.onsuccess = () => resolve('deleted');
    request.onblocked = () => resolve('blocked');
  }));
  assert.equal(deleted, 'deleted', '앱이 저장소를 잡고 있지 않다');
  await page.reload();
  await page.waitForFunction(() => window.cems);
  assert.deepEqual((await all(page)).snapshot.cards, []);

  const [chooser, restored] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.evaluate(async () => { const file = await window.cems.device.pickFile(); return window.cems.store.restoreBackup(file.bytes); }),
    page.waitForEvent('filechooser').then((c) => c.setFiles({ name: '백업.json', mimeType: 'application/json', buffer: Buffer.from(text) })),
  ]);
  assert.ok(chooser && restored.ok);
  delete before.snapshot.settings.ai.key;
  assert.deepEqual(await all(page), before);
});

test('저장 공간이 차면 full이고 앞의 상태가 남으며, 공간이 생기면 이어 저장된다', LIMIT, async () => {
  const page = await open();
  const cdp = await phone.context.newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: site.origin, quotaSize: 6_000_000 });
  await begin(page);
  await page.evaluate(() => window.press());
  const before = await all(page);
  /** 다른 자료가 남은 공간을 채운다. */
  await page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('other', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('junk', { autoIncrement: true });
    request.onsuccess = () => {
      const fill = (size) => {
        const tx = request.result.transaction('junk', 'readwrite');
        tx.objectStore('junk').add(Array.from({ length: size }, () => String.fromCharCode(33 + Math.random() * 90)).join(''));
        tx.oncomplete = () => fill(size);
        tx.onabort = () => (size > 2000 ? fill(size / 4) : resolve(request.result.close()));
      };
      fill(400_000);
    };
  }));
  const press = () => page.evaluate(() => window.press().then(() => 'saved', (e) => e.code));
  assert.equal(await press(), 'full');
  assert.equal(await press(), 'full');
  const other = await open();
  assert.deepEqual(await all(other), before);
  await page.evaluate(() => new Promise((resolve) => { indexedDB.deleteDatabase('other').onsuccess = resolve; }));
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: site.origin });
  assert.equal(await press(), 'saved');
  const after = await all(other);
  assert.equal(after.log.length, after.day.logN, '저장하지 못했던 기록도 들어간다');
  assert.deepEqual(after.day, await page.evaluate(() => JSON.parse(JSON.stringify(window.day))));
});

test('IndexedDB가 막힌 창에서는 unavailable', LIMIT, async () => {
  await phone.context.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }));
  const page = await open();
  assert.equal(await page.evaluate(() => window.cems.store.loadSnapshot().then(() => 'ok', (e) => e.code)), 'unavailable');
});

test('녹음: 실제 녹음기로 녹음하고 듣고 마이크를 끈다. 소리가 없는 기기의 읽기는 값으로 끝난다', LIMIT, async () => {
  const page = await open();
  const result = await page.evaluate(async () => {
    const { device } = window.cems;
    const tracks = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (o) => { const s = await real(o); tracks.push(...s.getTracks()); return s; };
    const recording = device.record({ onStart: () => setTimeout(() => recording.stop(), 700) });
    const done = await recording.done;
    if (!done.ok) return done;
    return {
      type: done.clip.blob.type, size: done.clip.blob.size, tracks: tracks.map((t) => t.readyState), played: await done.clip.play(),
      persisted: await device.requestPersistence(), spoken: (await device.speak('六十塊。', 'zh-TW')).end,
    };
  });
  assert.match(result.type, /^audio\/(mp4|webm)/);
  assert.ok(result.size > 1000);
  assert.deepEqual(result.tracks, ['ended']);
  assert.equal(result.played, 'done');
  assert.equal(typeof result.persisted, 'boolean');
  assert.ok(['no-voice', 'no-end', 'failed', 'unsupported'].includes(result.spoken), result.spoken);
});

test('자료실: 지어낸 20,000행의 저장, 찾기, 덱의 시간과 도중에 닫힌 가져오기', LIMIT, async (t) => {
  let page = await open();
  await begin(page);
  // 가져오는 도중에 화면을 닫으면 앞의 자료실이거나 새 자료실이다. 섞이지 않는다.
  const outcomes = [];
  for (const wait of [30, 90, 200, 400]) {
    await page.evaluate(async (ms) => {
      const { store, file, manyEntries } = window.cems;
      for (const u of await store.library.uploads()) await store.library.removeUpload(u.id);
      await store.library.saveLibFile(file(manyEntries(50)), 1, 'a', 1);
      const next = file(manyEntries(20_000));
      store.library.saveLibFile(next, 1, 'b', 2).catch(() => {});
      await new Promise((done) => { setTimeout(done, ms); });
    }, wait);
    await page.reload();
    await page.waitForFunction(() => window.cems);
    outcomes.push(await page.evaluate(async () => {
      const { library } = window.cems.store;
      return [Object.keys(await library.known('en')).length, (await library.uploads()).map((u) => u.at).join()].join('/');
    }));
  }
  t.diagnostic(outcomes.join(' '));
  assert.ok(outcomes.every((o) => o === '50/1' || o === '20000/2') && outcomes.includes('50/1'), outcomes.join(' '));
  await begin(page);

  const time = await page.evaluate(async () => {
    const { library } = window.cems.store;
    const out = {};
    const timed = async (name, work) => { const from = performance.now(); const value = await work(); out[name] = Math.round(performance.now() - from); return value; };
    const made = window.cems.file(window.cems.manyEntries(20_000));
    for (const u of await library.uploads()) await library.removeUpload(u.id);
    out.counts = await timed('save', () => library.saveLibFile(made, 1, 'b', 2));
    const deck = { id: 'd', name: 'd', kind: 'words', on: true, order: 0, createdDay: 0, sort: ['priority'], query: { lang: 'en', attrs: { priority: ['P2'], cefr: ['B2', 'C1'] } } };
    const cold = [];
    for (let i = 0; i < 3; i += 1) {
      await library.removeUpload('없음'); // 들고 있던 것을 버리게 한다.
      out.members = (await timed('membersMs', () => library.members(deck))).ids.length;
      cold.push(out.membersMs);
    }
    out.membersMs = Math.min(...cold);
    // 글 한 편(600단어)을 넣을 때와 단어 하나를 누를 때
    // 지어낸 낱말만 있으면 영어 글로 받지 않으므로 스물에 하나는 흔한 말을 둔다
    const text = Array.from({ length: 600 }, (_, i) => (i % 20 ? made.entries[(i * 37) % 20_000].key : 'the')).join(' ');
    const [pack] = window.cems.engine.planText(`${text}.`, '', (await window.cems.store.loadSnapshot()).snapshot, window.clock).packs;
    const keys = window.cems.engine.phraseKeysOf(pack);
    out.phraseKeys = keys.length;
    await timed('phrasesMs', () => library.lookup('en', keys));
    out.tapKeys = window.cems.engine.lookupKeys(pack, 0, pack.lines[0].text.indexOf(' ', 2000) + 1).keys;
    await timed('tapMs', () => library.lookup('en', out.tapKeys));
    out.tapKeys = out.tapKeys.length;
    const { store } = window.cems;
    out.dict = (await timed('dictFirstMs', () => store.dict(['give up', 'gave', 'give']))).map((e) => e.key).join();
    await timed('dictAgainMs', () => store.dict(['give up', 'gave', 'give', 'garden']));
    out.lookup = (await timed('lookupMs', () => library.lookup('en', [made.entries[12_345].key]))).length;
    // 단어 넣기: 200줄. 절반은 낱말 파일의 말, 나머지는 사전의 말과 어디에도 없는 말
    const lines = window.cems.engine.parseWords(Array.from({ length: 200 }, (_, i) => (i % 2 ? made.entries[(i * 97) % 20_000].lemma : i % 4 ? `x${made.entries[i].lemma}x` : ['gave', 'harbours', 'organisational', 'quickly', 'walnuts'][(i / 4) % 5] + (i > 16 ? `-${i}` : ''))).join('\n'));
    const found = await timed('wordsMs', () => store.lookupWords(window.cems.engine.wordKeys(lines)));
    out.words = [lines.length, new Set(found.lib.map((e) => e.key)).size, found.dict.length, found.noDict ?? false];
    out.entries = (await timed('entriesMs', () => library.entries(made.entries.slice(500, 560).map((e) => e.id)))).length;
    await timed('facetsMs', () => library.facets(deck.query));
    out.search = (await timed('searchMs', () => library.search('en', 'badoki', 20))).length;
    await timed('searchAgainMs', () => library.search('en', 'badok', 20));
    return out;
  });
  t.diagnostic(JSON.stringify(time));
  assert.deepEqual(time.counts, { added: 20_000, changed: 0, same: 0 });
  assert.ok(time.members > 1000 && time.lookup === 1 && time.entries === 60 && time.search > 0);
  const slow = process.env.CI ? 3 : 1; // 한도는 개발 기기에서 잰 값의 것이다.
  assert.equal(time.dict, 'give up,give');
  assert.ok(time.phraseKeys > 1000 && time.phrasesMs < 1000 * slow && time.tapMs < 100 * slow && time.dictFirstMs < 600 * slow && time.dictAgainMs < 30 * slow, JSON.stringify(time));
  assert.ok(time.words[0] === 200 && time.words[1] === 100 && time.words[2] >= 5 && !time.words[3] && time.wordsMs < 1000 * slow, JSON.stringify(time));
  assert.ok(time.save < 10_000 * slow && time.membersMs < 300 * slow && time.lookupMs < 50 * slow, JSON.stringify(time));
  await page.evaluate(() => window.press());
  assert.deepEqual(phone.errors, []);
});

test('카드 5,000장: 복습 하나, 후보 열, 후보 서른의 지움, 옮기며 지움을 저장하는 시간', LIMIT, async (t) => {
  const page = await open();
  await begin(page);
  const time = await page.evaluate(async () => {
    const { store } = window.cems;
    const nothing = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
    const shown = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`p/L${i}`, { day: 20_990 + i, n: 1 }]));
    const learnt = (i, o = {}) => ({ itemId: `en:w${i}:uw1`, dir: 'read', status: 'active', evidenceAt: [20_900], srcRef: `v:en:w${i}:uw1:1`, s: 10, d: 5, reps: 4, lapses: 0, dueDay: 21_010, lastDay: 20_999, shown, ...o });
    const blank = (i) => ({ itemId: `en:w${i}:uw1`, dir: 'read', status: 'candidate', evidenceAt: [21_000], reps: 0, lapses: 0, shown: {} });
    const key = (i) => ({ itemId: `en:w${i}:uw1`, dir: 'read' });
    await store.saveChanges({ ...nothing, cards: Array.from({ length: 5000 }, (_, i) => learnt(i)) });
    const out = {};
    let n = 10_000;
    const median = async (name, make) => {
      const all = [];
      for (let i = 0; i < 25; i += 1) {
        const change = await make(i);
        const from = performance.now();
        await store.saveChanges({ ...nothing, ...change }, { day: window.day });
        all.push(performance.now() - from);
      }
      out[name] = Math.round(all.sort((a, b) => a - b)[12] * 10) / 10;
    };
    const log = (i) => ({ id: `t:${n}:${i}`, ts: i, day: 21_000, ymd: 20270701, tz: 540, itemId: `en:w${i}:uw1`, dir: 'read', kind: 'word', src: 'review', changed: true, first: true });
    const fresh = (size) => Array.from({ length: size }, () => { n += 1; return n; });
    await median('복습', (i) => ({ cards: [learnt(i, { reps: 5 })], log: [log(i)] }));
    await median('후보 10', () => ({ cards: fresh(10).map(blank) }));
    await median('후보 30 지움', async () => { const ids = fresh(30); await store.saveChanges({ ...nothing, cards: ids.map(blank) }); return { removedCards: ids.map(key) }; });
    await median('5장 옮김', (i) => { const ids = fresh(5); const from = ids.map((_, k) => 4999 - i * 5 - k); return { cards: ids.map((id) => learnt(id)), removedCards: from.map(key), carried: from.map((x, k) => ({ from: key(x), to: key(ids[k]) })) }; });
    out.cards = (await store.loadSnapshot()).snapshot.cards.length;
    return out;
  });
  t.diagnostic(JSON.stringify(time));
  assert.equal(time.cards, 5000 + 250, '옮긴 카드는 수가 그대로다');
  const slow = process.env.CI ? 3 : 1;
  assert.ok(time['복습'] < 50 * slow && time['후보 10'] < 50 * slow && time['후보 30 지움'] < 100 * slow && time['5장 옮김'] < 50 * slow, JSON.stringify(time));
  assert.deepEqual(phone.errors, []);
});

test('바로 받기: 실제 브라우저의 사전 요청을 지나 목록과 파일을 받고, 허용되지 않은 머리는 막힌다', LIMIT, async () => {
  const words = Uint8Array.from({ length: 1_200_000 }, (_, i) => (i * 7919) % 251);
  const github = await startGithub({ 'index.json': '{}', 'words-en.cemslib': words });
  github.expires = '2028-03-14 05:12:34 UTC';
  try {
    const page = await open();
    const got = await page.evaluate(async ([api, repo, dir, key]) => {
      const feed = window.cems.device.githubFeed({ api });
      const list = await feed.list({ repo, dir }, key);
      const file = await feed.get({ repo, dir }, list.files[0], key);
      const wrong = await feed.list({ repo, dir }, 'github_pat_wrong');
      // GitHub이 브라우저에 허용하지 않은 머리를 붙이면 요청 전체가 막힌다: 대역이 진짜 사전 요청을 거친다는 확인
      const extra = await fetch(`${api}/repos/${repo}/contents/${dir}`, { headers: { Authorization: `Bearer ${key}`, 'X-GitHub-Api-Version': '2022-11-28' } }).then(() => 'open', () => 'blocked');
      return { names: list.files.map((f) => f.name), expires: list.keyExpires, size: file.bytes.length, wrong, extra };
    }, [github.api, REPO, DIR, KEY]);
    assert.deepEqual(got, { names: ['words-en.cemslib'], expires: '2028-03-14', size: 1_200_000, wrong: { ok: false, problem: 'bad-key', detail: '401' }, extra: 'blocked' });
    assert.ok(github.seen.some((r) => r.method === 'OPTIONS'));
    // GitHub은 60초 동안 저장해도 된다고 답한다. 방금 올린 파일이 바로 보여야 하므로 브라우저도 저장하지 않는다
    github.files['words-en.cemslib'] = 'changed';
    assert.equal(await page.evaluate(async ([api, repo, dir, key]) => (await window.cems.device.githubFeed({ api }).list({ repo, dir }, key)).files[0].size, [github.api, REPO, DIR, KEY]), 7);
  } finally { await github.close(); }
});

test('바로 받기: 앱의 저장소에 이어진 길로 열쇠를 넣고, 목록을 보고, 받아 넣는다', LIMIT, async () => {
  const github = await startGithub();
  await useGithub(phone.context, github);
  try {
    let page = await open();
    github.files['words-en.cemslib'] = gzipSync(await page.evaluate(() => JSON.stringify(window.cems.file(window.cems.manyEntries(300)))));
    const got = await page.evaluate(async ([place, key]) => {
      const { feed, secrets, loadSnapshot } = window.cems.store;
      await loadSnapshot();
      await secrets.set('github', key);
      const list = await feed.look(place);
      const { counts } = await feed.receive(place, list.feed.files[0]);
      return { counts, got: (await loadSnapshot()).snapshot.settings.feed.got };
    }, [{ repo: REPO, dir: DIR }, KEY]);
    assert.deepEqual([got.counts, Object.keys(got.got)], [{ added: 300, changed: 0, same: 0 }, [`${DIR}/words-en.cemslib`]]);
    await github.close();
    page = await open();
    assert.deepEqual(await page.evaluate((place) => window.cems.store.feed.look(place), { repo: REPO, dir: DIR }), { ok: false, problem: 'offline', detail: '' });
  } finally { await github.close().catch(() => {}); }
});

test('바로 받기: 서비스 워커는 그 주소를 저장하지 않고 그대로 보낸다', LIMIT, async () => {
  const github = await startGithub({ 'words-en.cemslib': 'made up' });
  site.appDir = path.join(ROOT, 'app');
  try {
    const page = await phone.open();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const ask = () => page.evaluate(async ([url, key]) => (await fetch(url, { cache: 'no-store', headers: { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github.raw+json' } })).text(), [`${github.api}/repos/${REPO}/contents/${DIR}/words-en.cemslib`, KEY]);
    assert.equal(await ask(), 'made up');
    github.files['words-en.cemslib'] = 'changed';
    assert.equal(await page.evaluate(async (api) => {
      for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) if (request.url.startsWith(api)) return request.url;
      return null;
    }, github.api), null);
    await github.close();
    await assert.rejects(ask(), /Failed to fetch/, '저장해 둔 것으로 답하지 않는다');
  } finally { await github.close().catch(() => {}); }
});
