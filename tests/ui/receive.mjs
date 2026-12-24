// 자료 바로 받기: 열쇠를 넣는 화면, 목록과 받기, 어긋나는 경우마다의 말과 할 일. 서버는 이 컴퓨터 안의 대역이다.
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { builtinPacks } from '../../src/content/index.ts';
import { FEED } from '../../src/engine/index.ts';
import { KEY, REPO, startGithub } from '../store/github.ts';
import { entry, file } from '../store/lib.ts';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use, wake } from './lib/day.mjs';
import { rowsIn, setTextSize, setTime } from './lib/harness.mjs';
import { firstRun, press, settled, step, where } from './lib/learner.mjs';
import { chinese, english, packed } from './lib/library.mjs';
import { notebook, practise, sheet, sheetGone } from './lib/notebook.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
let github;
const talk = { ...builtinPacks[0], id: 'zh.d.made-up-1', title: '買雨傘', titleKo: '우산 사기', source: { type: 'textbook', name: '시험 책 1과', private: true } };
const index = (files) => JSON.stringify({ format: 'cems-feed-1', madeAt: '2026-12-24', files });
const LISTED = [
  { name: 'en.cemslib', kind: 'lib', lang: 'en', title: '영어 단어', count: 24, madeAt: '2026-12-20' },
  { name: 'zh.cemslib', kind: 'lib', lang: 'zh-TW', title: '중국어 단어', count: 8, madeAt: '2026-12-24' },
  { name: 'talks.packs.json', kind: 'packs', lang: 'zh-TW', title: '교재 대화', count: 1, madeAt: '2026-12-24' },
];
beforeEach(async () => {
  github = await startGithub({
    'en.cemslib': packed(english()), 'zh.cemslib': packed(chinese()), 'talks.packs.json': JSON.stringify({ format: 'cems-bundle-1', packs: [talk] }), 'index.json': index(LISTED),
  });
  github.expires = '2027-12-24 05:12:34 UTC';
});
afterEach(() => github.close().catch(() => {}));

/** 앱이 부르는 진짜 주소를 대역으로. 그 요청과 그 실패만 빼고 바깥 요청과 화면 오류를 그대로 본다 */
async function newPhone(options) {
  const phone = await kit.phone(options);
  await phone.context.route('https://api.github.com/**', async (route) => {
    const url = route.request().url().replace('https://api.github.com', github.api).replace(FEED.repo, REPO);
    await phone.wait?.(route.request().url());
    const response = await route.fetch({ url }).catch(() => null);
    await (response ? route.fulfill({ response }) : route.abort());
  });
  const { external, errors } = phone;
  phone.context.on('request', () => { external.splice(0, external.length, ...external.filter((u) => !u.startsWith('https://api.github.com/'))); });
  phone.context.on('console', () => { errors.splice(0, errors.length, ...errors.filter((e) => !/Failed to load resource/.test(e))); });
  return phone;
}
const settings = async (page) => { await press(page, '설정'); await settled(page); };
const keyScreen = async (page) => { await page.getByRole('button', { name: /^자료 받기/ }).tap(); await page.getByRole('heading', { name: '자료 저장소의 열쇠' }).waitFor(); await settled(page); };
/** 아이폰의 붙여 넣기: 글자를 치지 않고 paste 사건으로 온다 */
const paste = (page, text) => page.getByLabel('열쇠', { exact: true }).evaluate((el, value) => {
  const data = new DataTransfer();
  data.setData('text', value);
  el.focus();
  if (el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, value);
}, text);
const row = (page, name) => page.locator('.feed-list li', { hasText: name });
const enter = async (page) => {
  await firstRun(page);
  await settings(page);
  await keyScreen(page);
  await paste(page, `${KEY}\n`);
  await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
  await settled(page);
};

test('열쇠를 붙여 넣으면 그 자리에서 확인하고, 모두 받으면 두 언어의 단어와 대화가 들어온다', { timeout: 90_000 }, async () => {
  const phone = await newPhone();
  let page = await phone.open();
  await firstRun(page);
  await settings(page);
  await audit(page, '열쇠 없는 설정');
  assert.deepEqual(github.seen, [], '열쇠가 없으면 묻지 않는다');
  await keyScreen(page);
  await audit(page, '열쇠 화면');
  // GitHub의 화면은 저장소만 빼고 채워져 열린다
  const link = new URL(await page.getByRole('link', { name: 'GitHub 열기' }).getAttribute('href'));
  assert.equal(link.origin + link.pathname, 'https://github.com/settings/personal-access-tokens/new');
  const { name, description, ...rest } = Object.fromEntries(link.searchParams);
  assert.deepEqual(rest, { expires_in: '365', contents: 'read' });
  assert.ok(name.length <= 40 && description.includes(FEED.repo.split('/')[1]), '할 일을 GitHub의 화면에 적어 둔다');

  await paste(page, ` ${KEY}\n`);
  await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
  await settled(page);
  assert.ok(!(await page.content()).includes(KEY.slice(0, 20)), '화면에 열쇠가 남지 않는다');
  await page.getByText(`…${KEY.slice(-4)} · 만료 2027.12.24.`).waitFor();
  assert.deepEqual(await page.locator('.feed-list li .feed-line').allTextContents(), ['24개 · 12.20. 자료', '8개 · 12.24. 자료', '1편 · 12.24. 자료']);
  await audit(page, '열쇠 맞음');
  await press(page, '모두 받기 3');
  await page.getByRole('button', { name: /다시 받기$/ }).nth(2).waitFor();
  assert.deepEqual(await page.locator('.feed-list li .feed-line').allTextContents(), ['24개 · 받음 12.24.', '8개 · 받음 12.24.', '1편 · 받음 12.24.']);
  await row(page, '영어 단어').getByText('새로 24').waitFor();
  await row(page, '교재 대화').getByText('새로 1편').waitFor();
  await audit(page, '모두 받음');
  await press(page, '닫기');
  await settled(page);
  await audit(page, '받은 후의 설정');
  assert.equal(await page.locator('.set-head b').count(), 0);
  assert.equal((await rowsIn(page, 'library')).length, 32);
  assert.ok((await rowsIn(page, 'packs')).some((p) => p.id === talk.id));

  // 새 판이 올라오면 다음에 설정을 열 때 보인다. 그대로인 것은 다시 받을 수 있다
  github.files['zh.cemslib'] = packed(chinese((list) => list.slice(1)));
  github.files['index.json'] = index(LISTED.map((f) => (f.name === 'zh.cemslib' ? { ...f, count: 7, madeAt: '2026-12-25' } : f)));
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  await settings(page);
  await page.getByText('새 자료 1').waitFor();
  assert.equal(await row(page, '중국어 단어').locator('.feed-line').textContent(), '7개 · 12.25. 자료 · 전에 받음 12.24.');
  await audit(page, '새 자료가 있는 설정');
  await press(page, '중국어 단어 받기');
  await row(page, '중국어 단어').getByText('그대로 7').waitFor();
  await press(page, '영어 단어 다시 받기');
  await row(page, '영어 단어').getByText('그대로 24').waitFor();
  // 열쇠 삭제: 받은 자료는 남는다
  await press(page, '열쇠 삭제');
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).tap();
  await sheetGone(page);
  await page.getByRole('button', { name: /^자료 받기/ }).waitFor();
  assert.equal((await rowsIn(page, 'library')).length, 31);
});

test('틀린 글자는 GitHub에 묻기 전에, 틀린 열쇠와 막힌 저장소는 물은 후에 할 일과 함께 알린다', LIMIT, async () => {
  const phone = await newPhone();
  const page = await phone.open();
  await firstRun(page);
  await settings(page);
  await keyScreen(page);
  await paste(page, 'https://github.com/settings');
  await page.getByText('GitHub 열쇠 아님').waitFor();
  await paste(page, 'ghp_madeUpClassicTokenOfAllRepos');
  await page.getByText('다른 저장소까지 열리는 열쇠').waitFor();
  await audit(page, '받지 않는 열쇠');
  assert.deepEqual(github.seen, []);
  // 글자가 빠진 열쇠
  await paste(page, KEY.slice(0, -3));
  await page.getByText('열쇠가 맞지 않음').waitFor();
  await page.getByText('401').waitFor();
  const inView = async () => (await page.getByLabel('열쇠', { exact: true }).boundingBox()).y + 44 <= (await page.locator('.frame-foot').boundingBox()).y;
  assert.ok(await inView(), '틀렸다는 말 아래에서 다시 붙여 넣을 수 있다');
  await audit(page, '틀린 열쇠');
  // 저장소를 고르지 않은 열쇠: 글자는 맞으므로 GitHub에서 고치고 다시 확인한다
  github.status = 404;
  await paste(page, KEY);
  await page.getByRole('heading', { name: '자료 저장소가 열리지 않음' }).waitFor();
  await settled(page);
  await page.getByText(/Repository access → Only select repositories/).waitFor();
  assert.equal(await page.getByRole('link', { name: 'GitHub에서 고치기' }).getAttribute('href'), 'https://github.com/settings/personal-access-tokens');
  await audit(page, '열리지 않는 저장소');
  github.status = 403;
  await press(page, '다시 확인');
  await page.getByRole('heading', { name: '자료를 읽을 권한 없음' }).waitFor();
  await page.getByText(/Contents → Read-only/).waitFor();
  github.status = 0;
  await settled(page);
  await press(page, '다시 확인');
  await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
});

test('받다가 끊기거나 손상된 파일은 넣지 않고, 연결이 없으면 마지막 목록이 남는다', LIMIT, async () => {
  const phone = await newPhone();
  let page = await phone.open();
  await enter(page);
  await press(page, '닫기');
  await settled(page);
  github.trouble = 'stale'; // 대역으로 돌리는 길에서는 끊긴 답이 연결 없음이 된다. 끊김은 tests/store/feed.test.ts가 본다
  await press(page, '영어 단어 받기');
  await row(page, '영어 단어').getByText('받다가 끊김').waitFor();
  assert.equal(await row(page, '영어 단어').locator('.why small').textContent(), '목록과 다른 내용');
  await audit(page, '받다가 끊긴 줄');
  github.trouble = null;
  github.files['zh.cemslib'] = 'not a file of words';
  github.files['talks.packs.json'] = JSON.stringify({ format: 'cems-bundle-1', packs: [talk, { ...talk, id: 'zh.d.made-up-2', title: '짧은 대화', lines: talk.lines.slice(0, 1) }] });
  github.files['later.lib.json'] = JSON.stringify({ format: 'cems-lib-9' });
  github.files['index.json'] = index([...LISTED, { name: 'later.lib.json', kind: 'lib', lang: 'en', title: '다음 앱의 자료', count: 3, madeAt: '2026-12-24', minApp: '9.0.0' }]);
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  await page.waitForTimeout(100);
  await setTime(phone, '2026-12-24T09:05');
  await settings(page);
  await row(page, '다음 앱의 자료').getByText('앱 업데이트 후 받기').waitFor();
  assert.equal(await row(page, '다음 앱의 자료').getByRole('button').count(), 0);
  await press(page, '중국어 단어 받기');
  await row(page, '중국어 단어').getByText('손상된 파일').waitFor();
  assert.deepEqual(await rowsIn(page, 'library'), []);
  await audit(page, '손상된 파일의 줄');
  // 대화 하나가 검사에 걸리면 나머지는 들어가고, 걸린 것의 까닭이 나오며 '받음'이 되지 않는다
  await press(page, '교재 대화 받기');
  await row(page, '교재 대화').getByText('검사 미통과 · 넣지 않음').waitFor();
  assert.equal(await row(page, '교재 대화').locator('.packs li').count(), 1);
  await row(page, '교재 대화').getByText('새로 1편').waitFor();
  await page.getByRole('button', { name: '교재 대화 받기' }).waitFor();
  assert.ok((await rowsIn(page, 'packs')).some((p) => p.id === talk.id));
  await audit(page, '검사에 걸린 대화의 줄');
  // 비행기 모드
  await github.close();
  await setTime(phone, '2026-12-24T09:10');
  await press(page, '홈으로');
  await settled(page);
  await settings(page);
  await page.getByText('연결 없음').waitFor();
  assert.equal(await page.locator('.feed-list li').count(), 4, '마지막 목록');
  assert.equal(await page.getByRole('button', { name: '영어 단어 받기' }).getAttribute('aria-disabled'), 'true');
  await audit(page, '연결 없는 설정');
});

test('GitHub에 다녀오는 동안 앱이 닫혔으면 열쇠 화면으로 다시 열린다. 만료가 다가오면 설정에 알린다', LIMIT, async () => {
  const phone = await newPhone();
  let page = await phone.open();
  await firstRun(page);
  await settings(page);
  await keyScreen(page);
  await phone.context.route('https://github.com/**', (route) => route.fulfill({ body: 'made up', contentType: 'text/html' }));
  const [other] = await Promise.all([phone.context.waitForEvent('page'), page.getByRole('link', { name: 'GitHub 열기' }).tap()]);
  await other.waitForLoadState();
  await other.close();
  phone.external.length = 0;
  page = await reopen(phone, page);
  await page.getByRole('heading', { name: '자료 저장소의 열쇠' }).waitFor();
  await settled(page);
  github.expires = '2027-01-03 05:12:34 UTC';
  await paste(page, KEY);
  await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
  await settled(page);
  await press(page, '닫기');
  await settled(page);
  await page.locator('.feed-soon', { hasText: '만료 1.3.' }).waitFor();
  await audit(page, '곧 만료되는 열쇠');
  await press(page, '새로 넣기');
  await page.getByRole('heading', { name: '자료 저장소의 열쇠' }).waitFor();
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  assert.equal(await page.locator('.home-date').count(), 1, '열쇠를 넣은 후에는 홈으로 열린다');
});

const stored = async (page) => (await rowsIn(page, 'settings')).find((r) => r.name === 'secrets')?.github ?? null;
/** GitHub으로 나갔다가 앱이 닫힌 후 다시 엶 */
async function awayAndBack(phone, page, name) {
  await phone.context.route('https://github.com/**', (route) => route.fulfill({ body: 'made up', contentType: 'text/html' }));
  const [other] = await Promise.all([phone.context.waitForEvent('page'), page.getByRole('link', { name }).tap()]);
  await other.waitForLoadState();
  await other.close();
  phone.external.splice(0, phone.external.length, ...phone.external.filter((u) => !u.startsWith('https://github.com/')));
  return reopen(phone, page);
}

test('목록을 본 뒤에 새 파일이 올라왔으면 [받기]가 목록을 다시 보고 새것을 받는다. 없어진 파일은 줄이 없어지고 까닭이 나온다', LIMIT, async () => {
  const phone = await newPhone();
  const page = await phone.open();
  await enter(page);
  await press(page, '닫기');
  await settled(page);
  github.files['zh.cemslib'] = packed(chinese((list) => list.slice(1)));
  github.files['index.json'] = index(LISTED.map((f) => (f.name === 'zh.cemslib' ? { ...f, count: 7, madeAt: '2026-12-25' } : f)));
  await press(page, '중국어 단어 받기');
  await row(page, '중국어 단어').getByText('새로 7').waitFor();
  assert.equal(await row(page, '중국어 단어').locator('.feed-line').textContent(), '7개 · 받음 12.24.');
  assert.equal(await row(page, '중국어 단어').locator('.why').count(), 0);
  // 폴더에서 없어진 파일은 열쇠의 탓이 아니다
  delete github.files['en.cemslib'];
  github.files['index.json'] = index(LISTED.slice(1));
  await press(page, '영어 단어 받기');
  await page.getByText('영어 단어 · 올린 곳에 없음').waitFor();
  assert.equal(await row(page, '영어 단어').count(), 0);
  assert.equal(await page.getByText(/Repository access/).count(), 0);
  await audit(page, '없어진 자료');
  // 정말로 깨져 오는 파일은 되풀이해 묻지 않는다
  github.trouble = 'stale';
  const asked = github.seen.length;
  await press(page, '교재 대화 받기');
  await row(page, '교재 대화').getByText('받다가 끊김').waitFor();
  assert.ok(github.seen.length - asked <= 4, `${github.seen.length - asked}번 물음`);
  github.trouble = null;
  // 설정을 열어 둔 채 다음 날 다시 보면 목록을 본다
  github.files['talks.packs.json'] = JSON.stringify({ format: 'cems-bundle-1', packs: [talk, { ...talk, id: 'zh.d.made-up-3' }] });
  github.files['index.json'] = index([LISTED[1], { ...LISTED[2], count: 2 }]);
  await setTime(phone, '2026-12-25T09:00');
  await wake(page);
  await page.getByText(/^2편/).waitFor();
});

test('열쇠를 지우지 못했으면 지웠다고 하지 않는다', LIMIT, async () => {
  const phone = await newPhone();
  const page = await phone.open();
  await enter(page);
  await press(page, '닫기');
  await settled(page);
  await page.evaluate(() => {
    const real = IDBObjectStore.prototype.delete;
    window.mend = () => { IDBObjectStore.prototype.delete = real; };
    IDBObjectStore.prototype.delete = function (...a) { if (this.name === 'settings') throw new DOMException('', 'UnknownError'); return real.apply(this, a); };
  });
  const forget = async () => { await press(page, '열쇠 삭제'); await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).tap(); await sheetGone(page); };
  await forget();
  await page.getByText('삭제 안 됨').waitFor();
  assert.deepEqual([await stored(page), await page.getByText(`열쇠 …${KEY.slice(-4)}`).count()], [KEY, 1]);
  await audit(page, '지우지 못한 열쇠');
  await page.evaluate(() => window.mend());
  await forget();
  await page.getByRole('button', { name: /^자료 받기/ }).waitFor();
  assert.equal(await stored(page), null);
});

test('새 열쇠는 목록을 연 후에만 쓰던 열쇠를 바꾼다. 어느 때나 지울 수 있고, 보이는 만료일은 그 열쇠의 것이다', LIMIT, async () => {
  const phone = await newPhone();
  let page = await phone.open();
  github.expires = '2027-01-03 05:12:34 UTC';
  await enter(page);
  await press(page, '닫기');
  await settled(page);
  await press(page, '새로 넣기');
  await settled(page);
  const isKept = async (what) => {
    await page.getByText(`쓰던 열쇠 …${KEY.slice(-4)} 그대로`).waitFor();
    assert.equal(await stored(page), KEY, what);
  };
  // 글자가 빠진 열쇠, 저장소를 정하지 않은 열쇠, 확인하지 못한 열쇠
  await paste(page, KEY.slice(0, -4));
  await page.getByText('열쇠가 맞지 않음').waitFor();
  await isKept('빠진 글자');
  await audit(page, '바꾸지 않은 열쇠');
  github.status = 404;
  await paste(page, 'github_pat_anotherMadeUpKey');
  await page.getByText('자료 저장소가 열리지 않음').waitFor();
  await isKept('안 열림');
  github.status = 0;
  github.drops = 99;
  await paste(page, 'github_pat_anotherMadeUpKey');
  await page.getByText('연결 없음').waitFor();
  await isKept('확인 못 함');
  github.drops = 0;
  await page.getByRole('button', { name: '설정으로' }).tap();
  await settled(page);
  await page.locator('.feed-soon', { hasText: '만료 1.3.' }).waitFor();
  await press(page, '영어 단어 받기');
  await row(page, '영어 단어').getByText('새로 24').waitFor();
  // 만료가 다가온 열쇠를 지움
  await press(page, '새로 넣기');
  await settled(page);
  await press(page, '열쇠 삭제');
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).tap();
  await sheetGone(page);
  assert.equal(await stored(page), null);
  // 처음 넣는 열쇠가 틀리면 저장하지 않는다. 막힌 열쇠는 저장하고, 거기서도 지울 수 있다
  await paste(page, KEY.slice(0, -4));
  await page.getByText('열쇠가 맞지 않음').waitFor();
  assert.equal(await stored(page), null);
  // 만료일은 앞 열쇠의 것을 보이지 않는다
  github.status = 503;
  await paste(page, KEY);
  await page.getByRole('heading', { name: 'GitHub이 답하지 않음' }).waitFor();
  await page.getByRole('button', { name: '설정으로' }).tap();
  await settled(page);
  assert.equal(await page.locator('.feed-soon').count(), 0);
  assert.equal(await page.getByRole('button', { name: '열쇠 삭제' }).count(), 1);
  await audit(page, '확인하지 못한 열쇠의 줄');
  // 쓰던 열쇠가 만료됨
  github.status = 401;
  await press(page, '다시 확인');
  await page.getByText('열쇠가 맞지 않음').waitFor();
  await press(page, '고치기');
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '열쇠 삭제' }).count(), 1);
  page = await awayAndBack(phone, page, 'GitHub 열기');
  await page.getByRole('heading', { name: '자료 저장소의 열쇠' }).waitFor();
});

test('막힌 열쇠를 GitHub에서 고치고 돌아오면, 앱이 닫혔어도 열쇠 화면에서 확인까지 되어 있다', LIMIT, async () => {
  const phone = await newPhone();
  let page = await phone.open();
  await firstRun(page);
  await settings(page);
  await keyScreen(page);
  github.status = 404;
  await paste(page, KEY);
  await page.getByRole('heading', { name: '자료 저장소가 열리지 않음' }).waitFor();
  await settled(page);
  await page.getByText(/CEMS … → Edit/).waitFor();
  page = await awayAndBack(phone, page, 'GitHub에서 고치기');
  await page.getByRole('heading', { name: '자료 저장소가 열리지 않음' }).waitFor();
  await settled(page);
  github.status = 0;
  // 앱이 열려 있었으면 돌아온 것만으로 다시 확인한다
  await wake(page);
  await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
  await settled(page);
  await press(page, '닫기');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
});

/** 자료 하나의 답을 붙들어 둔다. 돌려준 함수로 놓는다 */
function holdFile(phone, name) {
  let go;
  const held = new Promise((done) => { go = done; });
  phone.wait = (url) => (url.endsWith(name) ? held : undefined);
  return () => { phone.wait = undefined; go(); };
}
const hasScreen = async (page, what) => {
  await page.waitForTimeout(300);
  const { text, buttons } = await page.evaluate(() => ({ text: document.querySelector('.app').innerText.trim().length, buttons: document.querySelectorAll('.app button').length }));
  assert.ok(text > 5 && buttons > 0, `${what}: 글자 ${text}, 단추 ${buttons}`);
};
const received = (page) => page.waitForFunction(() => new Promise((done) => { const open = indexedDB.open('cems'); open.onsuccess = () => { const q = open.result.transaction('uploads').objectStore('uploads').count(); q.onsuccess = () => { open.result.close(); done(q.result > 0); }; }; }));

test('연습을 마친 화면과 04시를 넘긴 하루에 자료가 들어와도 보던 화면이 그대로다', { timeout: 90_000 }, async () => {
  for (const at of ['연습', '하루']) {
    const phone = await newPhone({ time: at === '하루' ? '2026-12-25T03:50' : '2026-12-24T09:00' });
    const page = await phone.open();
    if (at === '연습') await restore(page, await history({ days: 9 }));
    else await firstRun(page);
    await settings(page);
    await keyScreen(page);
    await paste(page, KEY);
    await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
    await settled(page);
    await press(page, '닫기');
    await settled(page);
    const go = holdFile(phone, 'en.cemslib');
    await press(page, '영어 단어 받기');
    await page.getByText(/받는 중/).waitFor();
    await press(page, '홈으로');
    await settled(page);
    if (at === '연습') {
      await notebook(page);
      await page.getByRole('button', { name: /^연습 / }).tap();
      await sheet(page).getByRole('button', { name: '시작' }).tap();
      await practise(page);
    } else {
      await press(page, '오늘 시작');
      await settled(page);
      await setTime(phone, '2026-12-25T04:01');
      await step(page);
      await settled(page);
    }
    const before = await page.locator('.frame-main').innerText();
    go();
    await received(page);
    await hasScreen(page, at);
    assert.equal(await page.locator('.frame-main').innerText(), before, at);
  }
});

test('받은 중국어 자료가 많아도 화면이 멈추지 않는다: 글꼴 조각을 한 번만 셈한다', { timeout: 90_000 }, async () => {
  const phone = await newPhone();
  // 실제 자료만 한 글자 수(예문 8,000줄, 한 줄 40자)
  const word = (n) => String.fromCodePoint(0x4e00 + (n % 3000), 0x5e00 + Math.floor(n / 3000));
  const chars = (n) => word(n) + String.fromCodePoint(...Array.from({ length: 38 }, (_, i) => 0x4e00 + ((n * 41 + i * 7) % 3000)));
  github.files['zh.cemslib'] = packed(file(Array.from({ length: 8000 }, (_, i) => entry(word(i), { lang: 'zh-TW', read: 'x', ex: [{ text: chars(i), ko: '뜻' }] })), { lang: 'zh-TW', name: '긴 자료' }));
  const page = await phone.open();
  await enter(page);
  await press(page, '중국어 단어 받기');
  await row(page, '중국어 단어').getByText('새로 8,000').waitFor({ timeout: 40_000 });
  await row(page, '중국어 단어').getByText('저장', { exact: true }).waitFor({ timeout: 40_000 });
  await page.evaluate(() => { window.blocks = []; new PerformanceObserver((list) => { for (const e of list.getEntries()) window.blocks.push(Math.round(e.duration)); }).observe({ type: 'longtask' }); });
  await press(page, '닫기');
  await page.getByRole('heading', { name: '설정' }).waitFor();
  await page.waitForTimeout(500);
  const longest = Math.max(0, ...await page.evaluate(() => window.blocks));
  assert.ok(longest < (process.env.CI ? 900 : 300), `가장 긴 멈춤 ${longest}ms`);
});

test('좁은 화면(320px): 저장소의 이름과 뜻이 두 줄로 나뉘지 않는다', LIMIT, async () => {
  const phone = await newPhone({ viewport: { width: 320, height: 568 }, screen: { width: 320, height: 568 } });
  const page = await phone.open();
  await firstRun(page);
  await settings(page);
  await keyScreen(page);
  const lines = (locator) => locator.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size; });
  assert.equal(await lines(page.locator('.key-select u')), 1);
  await audit(page, '좁은 열쇠 화면');
  await page.getByRole('button', { name: '설정으로' }).tap();
  await settled(page);
  await press(page, '홈으로');
  await settled(page);
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'lines') await step(page);
  await settled(page);
  await page.locator('.turn-now button.word').first().tap();
  await page.locator('.gloss').getByRole('button', { name: /취소$/ }).waitFor();
  assert.equal(await lines(page.locator('.gloss-ko')), 1);
  await audit(page, '좁은 뜻');
});

for (const [name, prepare] of [['글자 200%', (p) => p.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }))], ['손쉬운 사용의 가장 큰 글자', (p) => setTextSize(p, 53)]]) {
  test(`${name}: 열쇠 화면과 자료의 줄`, LIMIT, async () => {
    const phone = await newPhone();
    await prepare(phone);
    const page = await phone.open();
    await firstRun(page);
    await settings(page);
    await keyScreen(page);
    await audit(page, '열쇠 화면');
    github.status = 404;
    await paste(page, KEY);
    const title = page.getByRole('heading', { name: '자료 저장소가 열리지 않음' });
    await title.waitFor();
    await settled(page);
    assert.ok((await title.boundingBox()).y >= 0, '까닭이 화면의 맨 위에서 시작한다');
    await audit(page, '열리지 않는 저장소');
    github.status = 0;
    await press(page, '다시 확인');
    await page.getByRole('heading', { name: '열쇠 맞음' }).waitFor();
    await settled(page);
    await press(page, '모두 받기 3');
    await page.getByRole('button', { name: /다시 받기$/ }).nth(2).waitFor();
    await audit(page, '모두 받음');
    await press(page, '닫기');
    await settled(page);
    await audit(page, '설정');
  });
}
