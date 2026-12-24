// 자료 바로 받기: 열쇠를 넣는 화면, 목록과 받기, 어긋나는 경우마다의 말과 할 일. 서버는 이 컴퓨터 안의 대역이다.
import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { builtinPacks } from '../../src/content/index.ts';
import { FEED } from '../../src/engine/index.ts';
import { DIR, KEY, REPO, startGithub } from '../store/github.ts';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTextSize, setTime } from './lib/harness.mjs';
import { firstRun, press, settled } from './lib/learner.mjs';
import { chinese, english, packed } from './lib/library.mjs';
import { sheetGone } from './lib/notebook.mjs';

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
  assert.deepEqual(rest, { target_name: FEED.repo.split('/')[0], expires_in: '365', contents: 'read' });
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
    await page.getByRole('heading', { name: '자료 저장소가 열리지 않음' }).waitFor();
    await settled(page);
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
