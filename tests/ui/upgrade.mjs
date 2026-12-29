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
import { APP, ROOT, rowsIn, setTime, soon, waitForOffline } from './lib/harness.mjs';
import { answer, finishDay, press, settled, step, where } from './lib/learner.mjs';
import { toGithub } from './lib/library.mjs';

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
async function phoneWith(version, time = LEFT_AT) {
  const phone = await kit.phone({ time });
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
 * RECORD=0.11.0 node --test --test-name-pattern=이어 tests/ui/upgrade.mjs
 * (0.10.0의 기록을 만든 방법은 87a7ab6의 이 파일에, 0.9.0은 684c0ac, 0.8.0은 788a465, 0.7.0은 7082e22, 0.6.0은 82405e4, 0.5.0까지는 7a7f020의 이 파일에 있다)
 */
test('0.10.0의 기록을 이어 하며 하던 플래시카드를 마치고, 말의 칸·태그·지우기·합치기와 설정의 갈래를 쓰고, 방향을 섞은 플래시카드를 하다 만다. 기록은 그대로다', { timeout: 150_000 }, async () => {
  kit.site.appDir = APP;
  const before = recorded('0.10.0');
  const phone = await phoneWith('0.10.0', '2026-12-30T10:00');
  let page = await phone.open();
  await home(page);
  await settled(page);
  const stateOf = (name) => soon(async () => { const row = (await rowsIn(page, 'running')).find((r) => r.name === name); assert.ok(row?.state); return row.state; });
  const go = async (name) => { await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().tap(); await settled(page); };
  const flip = async (n) => { await settled(page); await page.getByRole('button', { name: /^(뜻|단어) 보기$/ }).tap(); await settled(page); await answer(page, n); };
  const top = () => page.locator('dialog[open]').last();
  const shut = async () => { await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('dialog[open]')); await settled(page); };
  // 0.10.0에서 하다 만 플래시카드를 이어 마친다
  const old = before.stores.running.rows.find((r) => r.name === 'practice').state;
  await go('연습');
  if (await page.getByRole('button', { name: /이어 하기/ }).count()) await page.getByRole('button', { name: /이어 하기/ }).tap();
  await page.locator('.topbar .count', { hasText: new RegExp(`^${old.at + 1} / ${old.flash.length}$`) }).waitFor();
  for (let i = old.at; i < old.flash.length; i++) { await page.locator('.topbar .count', { hasText: `${i + 1} / ` }).waitFor(); await flip([3, 2, 4][i % 3]); }
  await page.locator('.frame-foot').getByRole('button', { name: '닫기' }).tap();
  await settled(page);
  if (!(await page.locator('.home-date').count())) await press(page, '홈으로').catch(() => press(page, '뒤로'));
  await home(page);
  // 설정의 갈래
  await go('설정');
  const pick = async (name, value) => { await page.getByRole('button', { name: new RegExp(`^${name} `) }).tap(); await page.getByRole('menuitemradio', { name: value, exact: true }).tap(); await page.getByRole('button', { name: `${name} ${value}` }).waitFor(); };
  await page.getByRole('radio', { name: '모두' }).tap();
  await go('하루');
  await page.getByRole('button', { name: '5개 많게' }).tap();
  await press(page, '설정으로');
  await go('순서');
  await pick('카드 방향', '두 방향 섞기');
  await pick('연습', '약한 것부터');
  await press(page, '설정으로');
  await go('소리와 글자');
  await pick('빠르기', '조금 느리게');
  await page.getByRole('radio', { name: '파랑' }).tap();
  await press(page, '설정으로');
  await press(page, '홈으로');
  await settled(page);
  // 말의 칸, 태그, 뜻이 둘인 말의 합치기
  await go('표현장');
  const search = page.getByRole('searchbox', { name: '검색' });
  const find = async (word) => { await search.fill(word); await page.locator('.nb-row > button', { hasText: word }).first().tap(); await top().getByRole('button', { name: '고치기' }).first().waitFor(); await settled(page); };
  const [first, second, third] = ['en:look after:up1', 'en:pace:d1', 'en:give up:up1'].map((id) => before.stores.items.rows.find((it) => it.id === id));
  await find(first.lemma);
  await top().getByRole('button', { name: '태그 달기' }).tap();
  await top().getByRole('button', { name: /^시험전/ }).tap();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1);
  await top().getByRole('button', { name: '고치기' }).first().tap();
  await top().getByRole('button', { name: /^그 밖/ }).tap();
  await top().getByRole('button', { name: '비슷한 말 더하기' }).tap();
  await page.keyboard.type('zorble');
  await top().getByRole('button', { name: '품사 더하기' }).or(top().locator('.ed-tile', { hasText: '품사' })).first().tap();
  await top().locator('.ed-choices button', { hasText: '감탄사' }).tap();
  await top().getByRole('button', { name: /^저장/ }).tap();
  await page.waitForFunction(() => !document.querySelector('.edit'));
  await shut();
  await find(second.lemma);
  await top().getByRole('button', { name: /^같은 단어 합치기/ }).tap();
  await top().getByRole('button', { name: /개를 하나로$/ }).tap();
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1);
  await shut();
  // 하나는 숨기고, 뺀 조건에 이름을 붙이고, 무작위로 세운다
  await find(third.lemma);
  await top().getByRole('button', { name: '단어 지우기' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: '지우기', exact: true }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await search.fill('');
  await press(page, '필터');
  for (let i = 0; i < 2; i++) await top().getByRole('group', { name: '상태' }).getByRole('button', { name: '보류' }).tap();
  await top().getByRole('button', { name: '이름 붙이기' }).tap();
  await top().getByLabel('필터 이름').fill('보류 빼고');
  await top().getByRole('button', { name: '붙이기' }).tap();
  await top().getByRole('button', { name: /개 보기$/ }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await pick('정렬', '무작위');
  await press(page, '홈으로');
  await settled(page);
  // 방향을 섞은 새 판을 셋째 장에서 멈춘다
  await go('연습');
  await page.getByRole('radio', { name: /^영어/ }).tap();
  const fresh = page.getByRole('switch', { name: /^안 배운/ });
  if (await fresh.count() && await fresh.getAttribute('aria-checked') === 'true') await fresh.tap();
  const plain = page.getByRole('group', { name: '빠른 선택' }).getByRole('button', { name: /^전체/ });
  if (await plain.count()) await plain.tap();
  await page.getByRole('radio', { name: /^플래시카드/ }).tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
  for (const n of [3, 1]) await flip(n);
  await page.locator('.topbar .count', { hasText: /^3 \// }).waitFor();
  await soon(async () => assert.deepEqual((await stateOf('practice')).grades, [3, 1]));

  const made = await page.evaluate(dump);
  const rows = Object.fromEntries(Object.entries(made.stores).map(([name, { rows: list }]) => [name, list]));
  const { state: practice } = rows.running.find((r) => r.name === 'practice');
  assert.deepEqual(rows.log.slice(0, before.stores.log.rows.length), before.stores.log.rows);
  assert.deepEqual([practice.kind, practice.at, new Set(practice.flash.map((x) => x.dir)).size], ['flash', 2, 2], '방향을 섞은 판');
  const mark = (id) => rows.marks.find((m) => m.itemId === id) ?? {};
  assert.deepEqual([mark(first.id).tags, mark(first.id).fix.extra.syn.v.split(', ').at(-1), mark(first.id).fix.pos.v.split(', ').at(-1), mark(third.id).off !== undefined], [['시험전'], 'zorble', '감탄사', true]);
  const joined = rows.marks.find((m) => m.merged);
  assert.ok(joined.itemId.startsWith('en:pace:') && joined.merged.into.startsWith('en:pace:'));
  const main = JSON.stringify(rows.settings.find((r) => r.name === 'main'));
  for (const part of ['"newPerDay":25', '"dir":"mixed"', '"practice":"weak"', '"rate":0.85', '"accent":"blue"', '보류 빼고', '"sort":"random"']) assert.ok(main.includes(part), part);
  const had = new Set(before.stores.cards.rows.map((c) => `${c.itemId}|${c.dir}`));
  assert.ok([...had].every((k) => k.startsWith(joined.itemId) || rows.cards.some((c) => `${c.itemId}|${c.dir}` === k)), '합친 쪽 말고는 카드가 줄지 않는다');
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
  for (const [name, { rows: kept }] of Object.entries(before.stores)) if (name !== 'packs' && name !== 'items') assert.deepEqual(after.stores[name].rows.filter((r) => !['groups', 'tally', 'freq'].includes(r.name)), kept, name); // groups(0.9.0), tally와 freq(0.11.0): 저장 층이 스스로 적어 두는 단어 자료의 수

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
