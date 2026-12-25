// 내보낸 앱(0.3.0)이 쓰던 저장소를 지금 앱으로 연다. 옛 쪽은 실제로 내보낸 app/을 띄운다.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import { build } from 'vite';
import { gzipSync } from 'node:zlib';
import { dump, fill, recorded } from '../store/device.ts';
import { startGithub } from '../store/github.ts';
import { DB_VERSION } from '../../src/store/db.ts';
import { reopen, use, wake } from './lib/day.mjs';
import { APP, ROOT, rowsIn, setTime, waitForOffline } from './lib/harness.mjs';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { toGithub } from './lib/library.mjs';
import { closeSheet, notebook, openFix, saveFix, sheet } from './lib/notebook.mjs';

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

/** 앞 버전의 기록이 든 전화기. 앱을 열기 전에 넣는다 */
async function phoneWith(version) {
  const phone = await kit.phone({ time: LEFT_AT });
  const page = await phone.open(`${kit.site.url}icon-180.png`);
  await page.evaluate(fill, recorded(version));
  await page.close();
  // 기록에 든 지은 열쇠로 진짜 GitHub에 묻지 않게, 닫힌 대역으로 돌린다: 앱에는 통신이 없는 것과 같다
  const github = await startGithub({});
  await github.close();
  await toGithub(phone, github);
  return phone;
}

/**
 * 앞 버전의 기록을 지금 앱으로 이어 하며 새 기능을 쓴다. 이렇게 이어진 것이 다음 버전이 열어야 할 기록이라, 내보내기 직전에 한 번 적어 두고 다시 고치지 않는다.
 * RECORD=0.6.0 node --test --test-name-pattern=이어 tests/ui/upgrade.mjs
 * (0.5.0까지의 기록을 만든 방법은 7a7f020의 이 파일에 있다)
 */
test('0.5.0의 기록을 이어 하며 고치고 제외한다. 글이 들던 항목은 옮겨지고 기록은 그대로다', LIMIT, async () => {
  kit.site.appDir = APP;
  const before = recorded('0.5.0');
  const phone = await phoneWith('0.5.0');
  let page = await phone.open();
  await home(page);
  const texts = (list) => list.filter((p) => p.source.type === 'pasted');
  assert.ok(texts(before.stores.packs.rows).some((p) => p.items.length), '앞 버전의 글은 항목의 사본을 들고 있다');
  assert.ok(texts(await rowsIn(page, 'packs')).every((p) => p.items.length === 0));
  // 하던 대화의 줄에서 읽기와 번역을 고친다
  await press(page, '이어 하기');
  assert.equal(await where(page), 'lines');
  let form = await openFix(page);
  await form.locator('button.word').first().tap();
  await form.locator('.tone[aria-checked="false"]').first().tap();
  await form.getByLabel('번역').fill('고친 번역');
  await saveFix(page);
  await finishDay(page);
  await press(page, '닫기');
  // 다음 날: 한 문장은 제외하고, 다음 답에서 뜻을 고친다
  await setTime(phone, '2026-12-27T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  const toAnswer = async () => { while ((await where(page)) !== 'review') await step(page); await settled(page); };
  await toAnswer();
  await press(page, '문장 제외');
  await page.getByRole('alertdialog').getByRole('button', { name: '제외' }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await toAnswer();
  form = await openFix(page);
  if (await form.locator('.fix-word').count()) await form.locator('.fix-word').first().tap();
  await form.getByLabel('뜻').first().fill('고친 뜻');
  await saveFix(page);
  await press(page, '홈으로');
  // 아직 만나지 않은 단어의 뜻과 예문
  await notebook(page);
  await page.getByRole('searchbox', { name: '검색' }).fill('meadow');
  await page.locator('.nb-lib .nb-row > button', { hasText: 'meadow' }).tap();
  form = await openFix(page, sheet(page));
  await form.getByLabel('뜻').fill('초원');
  await saveFix(page);
  form = await openFix(page, sheet(page).locator('.uses'));
  await form.getByLabel('문장', { exact: true }).fill('Three horses crossed the meadow at noon.');
  await saveFix(page);
  await closeSheet(page);
  await press(page, '홈으로');
  await settled(page);
  await press(page, '이어 하기');
  await setTime(phone, '2026-12-27T09:30');
  await page.waitForTimeout(100);
  const made = await page.evaluate(dump);
  const { marks, flags, log, cards } = Object.fromEntries(Object.entries(made.stores).map(([name, { rows: list }]) => [name, list]));
  assert.deepEqual(log.slice(0, before.stores.log.rows.length), before.stores.log.rows);
  assert.ok(cards.length >= before.stores.cards.rows.length);
  assert.deepEqual([marks.filter((m) => m.fix).length, flags.filter((f) => !f.resolved).length, flags.filter((f) => f.fix).length], [3, 1, 2], '줄의 읽기를 고치면 그 말의 표현도 따라간다');
  if (process.env.RECORD) await writeFile(path.join(ROOT, `tests/store/fixtures/db-${process.env.RECORD}.json.gz`), gzipSync(JSON.stringify(made), { level: 9 }));
});

const oldPhone = () => phoneWith(VERSION);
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
