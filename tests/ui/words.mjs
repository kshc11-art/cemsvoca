// 단어 넣기: 검색에서 하나, 목록으로 여럿, 모르는 단어를 AI에 묻고 답을 넣기. 단어와 문장은 모두 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit, copyFaults } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, setTime } from './lib/harness.mjs';
import { press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, english } from './lib/library.mjs';
import { notebook, sheet, sheetGone, topSheet } from './lib/notebook.mjs';

const kit = use();
const search = (page) => page.getByRole('searchbox', { name: '검색' });
const box = (page) => page.getByLabel('단어', { exact: true });
const answerBox = (page) => page.getByLabel('답', { exact: true });
const heading = (page, name) => page.getByRole('heading', { name });
const part = (page, name) => page.locator('.words-part').filter({ has: heading(page, new RegExp(`^${name}`)) });
const cardsOf = async (page) => (await rowsIn(page, 'cards')).map((c) => `${c.itemId}|${c.dir}|${c.status}`).sort();
const leaders = async (page) => (await page.locator('.leader').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const topOf = async (locator) => Math.round((await locator.boundingBox()).y);

async function open(phone, page) {
  page ??= await phone.open();
  await begin(page, english(), chinese());
  await notebook(page);
  return page;
}
/** 목록을 적고 찾기까지 */
async function find(page, text) {
  await press(page, '단어 넣기');
  await settled(page);
  await box(page).fill(text);
  await page.getByRole('button', { name: /^찾기 \d/ }).tap();
  await page.locator('.words-part').first().waitFor();
  await settled(page);
}
const take = async (page) => { await page.locator('.frame-foot button').first().tap(); await settled(page); };

test('검색에서 찾은 단어 하나: 병음으로 찾은 중국어, 사전에만 있는 영어. 누른 줄은 그 자리에 남고 다음 날 복습에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await open(phone);
  await search(page).fill('yusan');
  const row = page.locator('.nb-lib .nb-row', { hasText: '雨傘' });
  await row.waitFor();
  const before = await topOf(row);
  await press(page, '雨傘 넣기');
  await row.getByText('내일부터').waitFor();
  assert.equal(await topOf(row), before, '넣은 줄이 움직이지 않는다');
  assert.equal(await page.locator('.nb-row').count(), 1, '위의 목록에 겹쳐 나오지 않는다');
  // 사전의 뜻은 문장이 없어 기다린다. 한 단어의 두 뜻을 넣을 수 있다
  await search(page).fill('pace');
  await heading(page, /^사전/).waitFor();
  await press(page, 'pace 보조 넣기');
  await press(page, 'pace 행보 넣기');
  assert.equal(await page.locator('.nb-lib').getByText('문장 없음').count(), 2);
  // 자료실의 단어는 예문이 있어 다음 날 묻는다
  await search(page).fill('kettle');
  await press(page, 'kettle 넣기');
  await page.getByText('내일부터').waitFor();
  assert.equal((await cardsOf(page)).filter((c) => c.endsWith('candidate')).length, 4);
  // 다시 찾으면 언제 나오는지가 보이고 [넣기]는 없다
  await search(page).fill('雨傘');
  await page.locator('.nb-row', { hasText: '대기' }).waitFor();
  assert.equal(await page.getByRole('button', { name: '雨傘 넣기' }).count(), 0);
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await settled(page);
  await press(page, '오늘 시작');
  const asked = [];
  for (let i = 0; i < 4 && ['front', 'review'].includes(await where(page)); i++) { await settled(page); asked.push(await page.locator('.frame').innerText()); await step(page); }
  assert.ok(asked.some((t) => t.includes('Please fill the kettle')), `넣은 단어를 그 예문으로 묻는다: ${asked.join(' / ')}`);
});

test('목록: 물을 것이 없는 줄은 켜져 있고, 뜻은 둘을 켤 수 있고, 정하지 않은 줄은 남고, 모르는 단어는 모인다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  await search(page).fill('雨傘');
  await press(page, '雨傘 넣기');
  await find(page, 'ladder\npace\nspell\n雨傘\n蛋糕\n散步: 거닐다\nqvostik\n量販店');
  assert.deepEqual(await page.locator('.words-part h2').allInnerTexts(), ['뜻 선택 2', '넣을 것 3', '모르는 단어 2', '이미 있음 1']);
  assert.match(await part(page, '이미 있음').innerText(), /雨傘[\s\S]*대기/);
  const senses = page.getByRole('group', { name: 'pace 뜻' }).getByRole('button');
  await senses.nth(0).tap();
  await senses.nth(1).tap();
  await page.getByRole('button', { name: '5개 넣기' }).waitFor();
  // 켜진 줄을 끄고 다시 켠다
  const ladder = part(page, '넣을 것').getByRole('button', { name: /^ladder/ }).first();
  await ladder.tap();
  await page.getByRole('button', { name: '4개 넣기' }).waitFor();
  await ladder.tap();
  await take(page);
  await heading(page, '5개 넣음').waitFor();
  await page.getByText('2개 내일부터 차례로 복습 · 3개 문장 기다림').waitFor();
  const cards = await cardsOf(page);
  assert.equal(cards.length, 6);
  assert.deepEqual(['en:pace:d1|read|candidate', 'en:pace:d2|read|candidate'].filter((c) => !cards.includes(c)), []);
  assert.deepEqual(await leaders(page), ['뜻을 못 정한 단어 1', '모르는 단어 AI에 묻기 2', '문장 없는 단어 대기 · AI에 묻기 3']);
  await page.getByRole('button', { name: /^뜻을 못 정한 단어/ }).tap();
  await page.getByRole('group', { name: 'spell 뜻' }).waitFor();
  assert.equal(await page.locator('.words-part').count(), 1, '정하지 않은 줄만 남는다');
  await press(page, '단어 고치기');
  await settled(page);
  await press(page, '표현장으로');
  await settled(page);
  assert.deepEqual(await leaders(page), ['모르는 단어 AI에 묻기 2', '문장 없는 단어 대기 · AI에 묻기 3']);
});

test('여러 줄을 검색 칸에 붙여 넣으면 목록으로 넘어가고, 적던 것은 앱이 닫혀도 그 화면에 남는다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await open(phone);
  await search(page).evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text', 'ladder\npace\n蛋糕');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await settled(page);
  assert.equal(await box(page).inputValue(), 'ladder\npace\n蛋糕');
  await page.getByRole('button', { name: '찾기 3' }).tap();
  await page.getByRole('group', { name: 'pace 뜻' }).getByRole('button', { name: '행보' }).tap();
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await press(page, '단어 넣기');
  await page.getByRole('group', { name: 'pace 뜻' }).getByRole('button', { name: '행보', pressed: true }).waitFor();
  await page.getByRole('button', { name: '3개 넣기' }).tap();
  await heading(page, '3개 넣음').waitFor();
  await settled(page);
  await press(page, '닫기');
  await settled(page);
  await press(page, '단어 넣기');
  assert.equal(await box(page).inputValue(), '', '다 넣으면 비워진다');
});

const ANSWER = 'qvostik | | 작은 꼬리 | The kite has a long blue qvostik. | 연에 길고 파란 꼬리가 있다.\n量販店 | liàngfàndiàn | 대형 마트 | 那家量販店十點半關門。 | 그 대형 마트는 10시 반에 닫는다.\npace | | 보조 | They walked up the hill. | 그들은 언덕을 걸어 올랐다.';
test('AI에 묻기: 보낼 글이 다 보이고 복사된다. 앱이 닫혀도 답을 넣는 화면으로 돌아오고, 답은 미리 보고 하나씩 끌 수 있다', LIMIT, async () => {
  const phone = await kit.phone();
  await phone.context.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { localStorage.setItem('__copied', t); return Promise.resolve(); } } }); });
  let page = await open(phone);
  await search(page).fill('qvostik');
  await press(page, '나중에 AI에 묻기');
  await page.getByRole('button', { name: '모르는 단어에 모음' }).waitFor();
  await find(page, 'pace: 보조\n量販店');
  await take(page);
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  const shown = await page.locator('.ask-text').textContent();
  for (const word of ['qvostik', '量販店', 'pace = 보조']) assert.ok(shown.includes(word), word);
  await press(page, '복사');
  await page.getByRole('button', { name: '복사됨' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('__copied')), shown, '보이는 글과 복사된 글이 같다');
  page = await reopen(phone, page);
  await answerBox(page).waitFor();
  await answerBox(page).fill('무슨 말인지 모르겠습니다');
  await page.getByText('넣을 수 있는 답 없음').waitFor();
  await answerBox(page).fill(ANSWER);
  await page.getByRole('button', { name: '3개 넣기' }).waitFor();
  assert.match(await page.locator('.frame-main').innerText(), /예문 제외 · 단어 없음/);
  await page.getByRole('switch', { name: 'pace 넣기' }).tap();
  await page.getByRole('button', { name: '2개 넣기' }).tap();
  await heading(page, '2개 넣음').waitFor();
  const items = await rowsIn(page, 'items');
  assert.deepEqual(items.filter((it) => it.attrs?.from).map((it) => [it.lemma, it.ko, it.read]).sort(), [['qvostik', '작은 꼬리', undefined], ['量販店', '대형 마트', 'liàngfàndiàn']]);
  assert.deepEqual(await leaders(page), ['문장 없는 단어 대기 · AI에 묻기 1']);
  // 그 후에 앱을 열면 홈이다
  page = await reopen(phone, page);
  await page.getByRole('button', { name: /^표현장/ }).waitFor();
});

test('사전을 읽지 못하면 영어 단어를 모르는 단어로 넘기지 않는다', LIMIT, async () => {
  const phone = await kit.phone({ serviceWorkers: 'block' });
  await phone.context.route('**/dict/**', (route) => route.abort());
  const page = await open(phone);
  await find(page, 'spell\n量販店');
  await heading(page, '사전 없이 못 찾음 1').waitFor();
  await heading(page, '모르는 단어 1').waitFor();
  await phone.context.unroute('**/dict/**');
  await press(page, '다시 찾기');
  await page.getByRole('group', { name: 'spell 뜻' }).waitFor();
  phone.errors.splice(0, phone.errors.length, ...phone.errors.filter((e) => !/Failed to load resource|ERR_FAILED/.test(e)));
});

test('뜻 적기: 단어가 없는 문장은 받지 않고 알려 주며, 있으면 그 문장과 함께 들어간다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  for (const [word, wrong, right, ko] of [['qvostik', 'The kite is blue.', 'The kite has a long blue qvostik.', '작은 꼬리'], ['量販店', '我們去散步。', '那家量販店十點半關門。', '대형 마트']]) {
    await search(page).fill(word);
    await heading(page, '해당 표현 없음').waitFor();
    await press(page, '뜻 적기');
    const form = topSheet(page);
    await form.getByLabel(/^뜻/).fill(ko);
    await form.getByLabel(/^문장/).fill(wrong);
    await form.getByRole('button', { name: '넣기' }).tap();
    await form.getByRole('alert').waitFor();
    assert.equal((await rowsIn(page, 'items')).some((it) => it.lemma === word), false, '문장을 버리고 뜻만 넣지 않는다');
    await form.getByLabel(/^문장/).fill(right);
    await form.getByRole('button', { name: '넣기' }).tap();
    await sheetGone(page);
    await page.locator('.nb-row', { hasText: ko }).waitFor();
  }
  assert.deepEqual((await rowsIn(page, 'variants')).filter((v) => v.origin === 'user').map((v) => v.text).sort(), ['The kite has a long blue qvostik.', '那家量販店十點半關門。']);
});

const twice = (phone) => phone.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }));
for (const [name, options, prepare] of [
  ['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['글자 200%', {}, twice], ['손쉬운 사용의 가장 큰 글자', {}, (phone) => setTextSize(phone, 53)],
]) {
  test(`${name}: 단어 넣기의 모든 화면`, LIMIT, async () => {
    const phone = await kit.phone(options);
    await prepare?.(phone);
    const page = await phone.open();
    const seen = [];
    const check = async (at) => {
      seen.push(...await audit(page, at));
      assert.equal(await overflowX(page), 0, at);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${at}.png` });
    };
    await open(phone, page);
    await check('빈 표현장');
    await search(page).fill('yusan');
    await page.getByRole('button', { name: '雨傘 넣기' }).waitFor();
    await check('자료실에서 찾음');
    await press(page, '雨傘 넣기');
    await check('넣은 줄');
    await search(page).fill('pace');
    await heading(page, /^사전/).waitFor();
    await check('사전에서 찾음');
    await search(page).fill('qvostik');
    await heading(page, '해당 표현 없음').waitFor();
    await check('찾지 못함');
    await press(page, '뜻 적기');
    await topSheet(page).getByLabel(/^뜻/).fill('꼬리');
    await topSheet(page).getByLabel(/^문장/).fill('The kite is blue.');
    await topSheet(page).getByRole('button', { name: '넣기' }).tap();
    await topSheet(page).getByRole('alert').waitFor();
    await check('뜻 적기');
    await sheet(page).getByRole('button', { name: '닫기' }).tap();
    await sheetGone(page);
    await search(page).fill('');
    await press(page, '단어 넣기');
    await settled(page);
    await check('적기 전');
    await press(page, '표현장으로');
    await settled(page);
    await find(page, 'ran\nladder\nharbour\n雨傘\n散步: 거닐다\nqvostik\n量販店');
    await page.getByRole('group', { name: 'run 뜻' }).getByRole('button').first().tap();
    await page.getByRole('button', { name: /^harbour 다른 뜻/ }).tap();
    await check('찾은 것');
    await take(page);
    await check('넣은 후');
    await page.getByRole('button', { name: /^모르는 단어/ }).tap();
    await settled(page);
    await check('AI에 묻기');
    await press(page, '답 붙여 넣기');
    await settled(page);
    await answerBox(page).fill(ANSWER.replace('那家量販店十點半關門。', '我們去散步。'));
    await page.getByText('예문 제외 · 단어 없음').waitFor();
    await check('받은 답');
    await press(page, '보낼 글로');
    await settled(page);
    await press(page, '뒤로');
    await settled(page);
    await check('표현장');
    assert.deepEqual(seen.flatMap(copyFaults), []);
    for (const text of seen) assert.doesNotMatch(text, /정리본|토막|갈래|묶음|낱말/, text);
  });
}
