// 내보낸 앱(0.3.0)이 쓰던 저장소를 지금 앱으로 연다. 옛 쪽은 실제로 내보낸 app/을 띄운다.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import { build } from 'vite';
import { gzipSync } from 'node:zlib';
import { builtinPacks } from '../../src/content/index.ts';
import { dump, fill, recorded } from '../store/device.ts';
import { KEY, startGithub } from '../store/github.ts';
import { DB_VERSION } from '../../src/store/db.ts';
import { reopen, use, wake } from './lib/day.mjs';
import { APP, ROOT, rowsIn, setTime, waitForOffline } from './lib/harness.mjs';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, english, keyScreen, newDeck, packed, paste, toGithub } from './lib/library.mjs';
import { closeSheet, notebook, rows, sheet } from './lib/notebook.mjs';
import { addText, ARTICLE, tapWord } from './lib/reading.mjs';

const LIMIT = { timeout: 90_000 };
const VERSION = '0.3.0';
/** 그 버전을 내보낸 커밋. 얕게 받은 저장소(GitHub 검사)에는 없어 그것만 더 받는다 */
const RELEASED = 'd7795fe10465b4f820ec2e3e10629e119a63d331';
/** 기록을 멈춘 때. 이 시각으로 열어야 진행 중인 하루가 이어진다 */
const LEFT_AT = '2026-12-26T09:30';

/** 저장소의 판을 하나 올린 앱. 이 시험에서만 지으며, 다음에 정말로 올릴 때 쓰던 기기가 열리는지 미리 본다 */
const NEXT = DB_VERSION + 1;

const kit = use();
let released;
let raised;
before(async () => {
  released = await mkdtemp(path.join(tmpdir(), 'cems-released-'));
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });
  try { git('cat-file', '-e', `${RELEASED}^{commit}`); } catch { git('fetch', '--depth=1', 'origin', RELEASED); }
  execFileSync('tar', ['-x', '-C', released], { input: git('archive', RELEASED, 'app') });
  raised = path.join(released, 'raised');
  const raise = {
    name: 'raise', enforce: 'pre',
    transform: (code, id) => (id.endsWith('/src/store/db.ts') ? code.replace(`DB_VERSION = ${DB_VERSION};`, `DB_VERSION = ${NEXT};`) : undefined),
  };
  await build({ configFile: path.join(ROOT, 'vite.config.ts'), logLevel: 'error', plugins: [raise], build: { outDir: raised } });
});
after(() => rm(released, { recursive: true, force: true }));
beforeEach(() => {
  kit.site.appDir = path.join(released, 'app');
  kit.site.cache = 'no-store';
});

/** 자료 하나를 바로 받고 하나는 받지 않은 채로 둔다 */
async function receiveOne(phone, page) {
  const talk = { ...builtinPacks[0], id: 'zh.d.made-up-1', title: '買雨傘', titleKo: '우산 사기', order: 99, source: { type: 'textbook', name: '시험 책 1과', private: true } };
  const files = [
    { name: 'talks.packs.json', kind: 'packs', lang: 'zh-TW', title: '교재 대화', count: 1, madeAt: '2026-12-24' },
    { name: 'en.cemslib', kind: 'lib', lang: 'en', title: '영어 단어', count: 24, madeAt: '2026-12-24' },
  ];
  const github = await startGithub({
    'talks.packs.json': JSON.stringify({ format: 'cems-bundle-1', packs: [talk] }), 'en.cemslib': packed(english()),
    'index.json': JSON.stringify({ format: 'cems-feed-1', madeAt: '2026-12-24', files }),
  });
  github.expires = '2027-12-24 05:12:34 UTC';
  await toGithub(phone, github);
  await press(page, '설정');
  await settled(page);
  await keyScreen(page);
  await paste(page, KEY);
  await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
  await settled(page);
  await press(page, '교재 대화 받기');
  await page.getByText('새로 1편').waitFor();
  await press(page, '닫기');
  await settled(page);
  await press(page, '홈으로');
  await settled(page);
  await github.close();
}

/**
 * 저장소의 기록을 만든다. 내보내기 직전에 그 버전의 화면과 손짓으로 한 번 만들고 다시 고치지 않는다.
 * RECORD=0.5.0 node --test --test-name-pattern=기록 tests/ui/upgrade.mjs
 */
test('기록 만들기', { ...LIMIT, skip: !process.env.RECORD }, async () => {
  kit.site.appDir = process.env.RECORD === VERSION ? path.join(released, 'app') : APP;
  const phone = await kit.phone({ time: '2026-12-24T09:00' });
  let page = await phone.open();
  // 'run out of'의 예문은 ran out of이고 자리(at)가 없어, 답을 열면 0.3.0의 화면이 멈춘다. 실제 자료에는 없는 줄이라 뺀다.
  await begin(page, english((list) => list.filter((e) => e.lemma !== 'run out of')), chinese());
  await newDeck(page, {});
  await closeSheet(page);
  if (process.env.RECORD !== VERSION) {
    await addText(page, ARTICLE); // 0.4.0부터: 글 하나, 뜻을 선택한 곳과 표시만 한 곳
    await receiveOne(phone, page); // 0.5.0부터: 지은 열쇠와 받은 자료의 목록, 되돌린 선택
  }
  const read = async (p) => {
    for (const isUndone of [true, false]) {
      await tapWord(p, 'gave');
      await p.locator('.slip').getByRole('button', { name: /포기하다/ }).tap();
      if (isUndone) { await tapWord(p, 'gave'); await press(p, '선택 취소'); }
    }
    await tapWord(p, 'skerrils');
    await press(p, '표시만');
  };
  const plan = { wrong: true, read, look: async (p) => { await p.locator('.turn-now button.word').first().tap(); }, judge: 0, miss: async (p) => { await p.locator('.pick').first().tap(); } };
  for (const day of ['24', '25']) {
    await setTime(phone, `2026-12-${day}T09:00`);
    page = await reopen(phone, page);
    await press(page, '오늘 시작');
    await finishDay(page, plan);
    await press(page, '닫기');
    await settled(page);
  }
  await notebook(page);
  await rows(page).first().tap();
  await sheet(page).getByRole('button', { name: '북마크' }).tap();
  await sheet(page).getByRole('textbox', { name: '메모' }).fill('시험 메모');
  await closeSheet(page);
  await setTime(phone, '2026-12-26T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  const seen = [];
  while (!(seen.at(-1) === 'lines' && seen.at(-2) === 'lines')) { seen.push(await where(page)); await step(page, plan); }
  await setTime(phone, LEFT_AT);
  await page.waitForTimeout(100);
  const made = await page.evaluate(dump);
  await writeFile(path.join(ROOT, `tests/store/fixtures/db-${process.env.RECORD}.json.gz`), gzipSync(JSON.stringify(made), { level: 9 }));
  console.log(seen.join(' '), Object.entries(made.stores).map(([name, s]) => `${name} ${s.rows.length}`).join(', '));
});

/** 0.3.0의 저장소가 든 전화기. 앱을 열기 전에 넣는다 */
async function oldPhone() {
  const phone = await kit.phone({ time: LEFT_AT });
  const page = await phone.open(`${kit.site.url}icon-180.png`);
  await page.evaluate(fill, recorded(VERSION));
  await page.close();
  return phone;
}
const home = (page) => page.locator('.home-date').waitFor();
const state = async (page) => {
  const { version, stores } = await page.evaluate(dump);
  return { version, day: stores.running.rows.find((r) => r.name === 'day').state, log: stores.log.rows.length };
};
/** 새 앱을 내보낸다. 옛 서비스 워커가 옛 앱을 먼저 주고, 새 파일을 다 받으면 새 앱으로 다시 연다 */
const release = (dir) => { kit.site.appDir = dir; };
/** 새 앱의 화면이 뜰 때까지. 다시 여는 순간에는 읽지 못할 수 있다 */
async function renewed(page) {
  const [want] = (await readFile(path.join(kit.site.appDir, 'index.html'), 'utf8')).match(/assets\/index-[^"]+\.js/);
  for (let i = 0; i < 100; i += 1) {
    const now = await page.evaluate(() => document.querySelector('script[type=module]')?.getAttribute('src')).catch(() => null);
    if (now?.endsWith(want)) return home(page);
    await page.waitForTimeout(100);
  }
  throw new Error('새 앱으로 바뀌지 않음');
}

for (const [name, dir, version] of [['지금 앱', () => APP, DB_VERSION], ['판을 올린 앱', () => raised, NEXT]]) test(`0.3.0에서 하던 하루를 ${name}에서 이어 마친다. 기록, 덱, 자료실이 그대로다`, LIMIT, async () => {
  const before = recorded(VERSION);
  const phone = await oldPhone();
  let page = await phone.open();
  await home(page);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.version), VERSION);
  await press(page, '이어 하기');
  assert.equal(await where(page), 'lines');
  assert.equal((await state(page)).version, before.version, '기록은 0.3.0의 것이다');

  release(dir());
  await page.close();
  page = await phone.open();
  await renewed(page);
  const after = await page.evaluate(dump);
  assert.equal(after.version, version);
  for (const [name, { rows: kept }] of Object.entries(before.stores)) if (name !== 'packs' && name !== 'items') assert.deepEqual(after.stores[name].rows, kept, name);

  await press(page, '이어 하기');
  assert.equal(await where(page), 'lines');
  await finishDay(page);
  await press(page, '닫기');
  assert.equal((await rowsIn(page, 'days')).filter((d) => d.done).length, 3);
  await setTime(phone, '2026-12-27T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  await step(page);
  await step(page, { judge: 0 });
  await page.waitForTimeout(60);
  const log = await rowsIn(page, 'log');
  assert.deepEqual(log.slice(0, before.stores.log.rows.length), before.stores.log.rows);
  assert.ok(log.length > before.stores.log.rows.length, '다음 날의 복습이 더해진다');
});

test('창이 둘일 때: 한 창이 새 앱으로 바뀌어도 학습하던 옛 창은 다시 열면 이어진다', LIMIT, async () => {
  const phone = await oldPhone();
  const [idle, busy] = [await phone.open(), await phone.open()];
  await waitForOffline(idle);
  await home(busy);
  await press(busy, '이어 하기');
  await busy.locator('.turn-now button.word').nth(1).tap();
  await busy.waitForTimeout(60);
  const last = await state(busy);
  assert.equal(last.version, 1);

  release(raised);
  await wake(idle);
  await renewed(idle);
  assert.deepEqual(await state(idle), { ...last, version: NEXT });

  // 옛 창은 학습 중이라 아직 옛 앱이다. 다음 저장에서 알리고, 단추 하나로 새 앱에서 이어 한다.
  await busy.locator('.foot-pair button').last().tap();
  await busy.getByRole('alert').getByText('앱 업데이트 필요').waitFor();
  assert.deepEqual(await state(idle), { ...last, version: NEXT }, '옛 앱은 새 저장소에 쓰지 못한다');
  await press(busy, '앱 다시 열기');
  await home(busy);
  await press(busy, '이어 하기');
  assert.equal(await where(busy), 'lines');
  await busy.locator('.foot-pair button').last().tap();
  await busy.waitForTimeout(100);
  assert.equal((await state(busy)).day.seq, last.day.seq + 1);
});

test('옛 창이 저장하는 중이면 끝나기를 기다렸다 연다', LIMIT, async () => {
  const phone = await oldPhone();
  const old = await phone.open();
  await waitForOffline(old);
  await home(old);
  await old.evaluate(async () => (await navigator.serviceWorker.getRegistration()).unregister()); // 다음 창이 새 앱을 바로 받게
  // 0.3.0의 긴 저장(자료 가져오기)을 흉내 낸다: 연결 하나를 7초 동안 잡는다. 새 앱의 여는 한도 5초보다 길다.
  await old.evaluate(() => new Promise((ready) => {
    const request = indexedDB.open('cems', 1);
    request.onsuccess = () => {
      const tx = request.result.transaction('marks', 'readwrite');
      const until = performance.now() + 7000;
      const hold = () => { if (performance.now() < until) tx.objectStore('marks').count().onsuccess = hold; else request.result.close(); };
      hold();
      ready();
    };
  }));
  release(raised);
  const from = Date.now();
  const page = await phone.open();
  await page.getByRole('button', { name: '이어 하기' }).waitFor({ timeout: 20_000 });
  assert.ok(Date.now() - from > 5000, '실제로 기다렸다');
  assert.equal((await state(page)).version, NEXT);
});
