// 단어 넣기: 검색에서 하나, 목록으로 여럿, 모르는 단어를 AI에 묻고 답을 넣기. 단어와 문장은 모두 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { entry } from '../store/lib.ts';
import { audit, copyFaults } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, setTime, soon } from './lib/harness.mjs';
import { press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, english } from './lib/library.mjs';
import { closeSheet, notebook, openFix, saveFix, sheet, sheetGone, topSheet } from './lib/notebook.mjs';
import { ARTICLE, addText, onlyReading, readTo, tapWord } from './lib/reading.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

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
  await soon(async () => assert.equal((await cardsOf(page)).filter((c) => c.endsWith('candidate')).length, 4));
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
  const cards = await soon(async () => { const list = await cardsOf(page); assert.equal(list.length, 6); return list; });
  assert.deepEqual(['en:pace:d1|read|candidate', 'en:pace:d2|read|candidate'].filter((c) => !cards.includes(c)), []);
  assert.deepEqual(await leaders(page), ['남은 단어 1', '모르는 단어 AI에 묻기 2', '문장 없는 단어 대기 · AI에 묻기 3']);
  await page.getByRole('button', { name: /^남은 단어/ }).tap();
  await page.getByRole('group', { name: 'spell 뜻' }).waitFor();
  assert.equal(await page.locator('.words-part').count(), 1, '정하지 않은 줄만 남는다');
  await press(page, '단어 고치기');
  await settled(page);
  await press(page, '표현장으로');
  await settled(page);
  assert.deepEqual(await leaders(page), ['예문 보관함 4', '모르는 단어 AI에 묻기 2', '문장 없는 단어 대기 · AI에 묻기 3']);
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
  // 문장을 기다리던 pace는 쓸 문장을 받지 못해 넣을 것이 없다
  await page.getByRole('button', { name: '2개 넣기' }).waitFor();
  assert.match(await part(page, '못 넣는 줄').innerText(), /pace[^]*예문 제외 · 단어 없음/);
  await page.getByRole('switch', { name: 'qvostik 넣기' }).tap();
  await page.getByRole('button', { name: '1개 넣기' }).waitFor();
  await page.getByRole('switch', { name: 'qvostik 넣기' }).tap();
  await page.getByRole('button', { name: '2개 넣기' }).tap();
  await heading(page, '2개 넣음').waitFor();
  await soon(async () => assert.deepEqual((await rowsIn(page, 'items')).filter((it) => it.attrs?.from).map((it) => [it.lemma, it.ko, it.read]).sort(), [['qvostik', '작은 꼬리', undefined], ['量販店', '대형 마트', 'liàngfàndiàn']]));
  assert.deepEqual(await leaders(page), ['문장 없는 단어 대기 · AI에 묻기 1']);
  // 그 후에 앱을 열면 홈이다
  page = await reopen(phone, page);
  await page.getByRole('button', { name: /^표현장/ }).waitFor();
});

test('받은 답에는 답 없는 단어와 못 넣는 줄이 까닭과 함께 보이고, 간체로 온 예문은 넣지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  await find(page, 'pace\nqvostik\n量販店\n門鈴');
  for (const name of ['보조', '행보']) await page.getByRole('group', { name: 'pace 뜻' }).getByRole('button', { name }).tap();
  await take(page);
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  await press(page, '답 붙여 넣기');
  await settled(page);
  // 그려진 표를 복사한 것, 굵은 글씨, 뒤바뀐 두 뜻
  await answerBox(page).fill('단어\t읽기\t뜻\t예문\t예문의 번역\npace\t\t행보\tHis next pace surprised the town.\t그의 다음 행보가 마을을 놀라게 했다.\n**pace**\t\t보조\tShe kept pace with the dog.\t그녀는 개와 보조를 맞추었다.\n門鈴\tménlíng\t초인종\t谁按了門鈴？\t누가 초인종을 눌렀지?\n量販店\tliangfandian\t대형 마트\t那家量販店十點半關門。\t그 대형 마트는 10시 반에 닫는다.\nlantern\t\t등불\tA lantern.\t등불.');
  await page.getByRole('button', { name: '4개 넣기' }).waitFor();
  assert.match(await part(page, '넣을 것').innerText(), /행보[\s\S]*His next pace[\s\S]*보조[\s\S]*kept pace[\s\S]*예문 제외 · 간체[\s\S]*읽기 제외 · 성조 없음/);
  assert.match(await part(page, '답 없음 1').innerText(), /qvostik/);
  assert.match(await part(page, '못 넣는 줄 1').innerText(), /lantern[\s\S]*묻지 않은 단어/);
  await take(page);
  const own = async () => (await rowsIn(page, 'variants')).filter((v) => v.origin === 'ai' && v.item.startsWith('en:pace'));
  await soon(async () => assert.deepEqual((await own()).map((v) => [v.item, v.text]).sort(), [['en:pace:d1', 'She kept pace with the dog.'], ['en:pace:d4', 'His next pace surprised the town.']]));
});

test('대륙의 읽기로 보이는 답에는 확인하라는 표시가 붙고, 켠 것과 끈 것은 그대로다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  // 자료는 危의 대만 읽기(wéi)와 대륙 읽기(wēi)를 안다
  await begin(page, chinese((list) => [...list, ...[['危險', 'wéixiǎn', 'wēixiǎn', '위험하다'], ['危機', 'wéijī', 'wēijī', '위기']].map(([lemma, read, readCN, ko]) => entry(lemma, { lang: 'zh-TW', sheet: 'hsk', read, ko, extra: { readCN }, ex: [{ text: `這個${lemma}很大。`, ko: `이 ${ko}.` }] }))]));
  await notebook(page);
  await find(page, '危樓\n量販店');
  await take(page);
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  await press(page, '답 붙여 넣기');
  await settled(page);
  await answerBox(page).fill('危樓 | wēilóu | 무너질 듯한 건물 | 那棟危樓沒有人住。 | 그 위험한 건물에는 아무도 살지 않는다.\n量販店 | liàngfàndiàn | 대형 마트 | 那家量販店十點半關門。 | 그 대형 마트는 10시 반에 닫는다.');
  await page.getByRole('switch', { name: '量販店 넣기' }).tap();
  const row = (word) => page.locator('.got', { hasText: word });
  await row('危樓').getByText('대만 읽기 확인').waitFor();
  assert.equal(await row('量販店').getByText('대만 읽기 확인').count(), 0);
  assert.equal(await page.getByRole('switch', { name: '危樓 넣기' }).isChecked(), true);
  assert.equal(await page.getByRole('switch', { name: '量販店 넣기' }).isChecked(), false);
  await audit(page, '대만 읽기 확인');
  await page.getByRole('button', { name: '1개 넣기' }).tap();
  await heading(page, '1개 넣음').waitFor();
  await soon(async () => assert.equal((await rowsIn(page, 'items')).find((it) => it.lemma === '危樓')?.read, 'wēilóu', '읽기는 적힌 대로 들어간다'));
});

test('읽는 도중에 표시만 한 단어의 답을 넣어도 글은 보던 자리에 있고, 그 단어에는 뜻이 걸린다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'fennick');
  await press(page, '표시만');
  await tapWord(page, 'skerrils');
  await press(page, '표시만');
  const at = () => page.locator('.frame-main').evaluate((m) => Math.round(m.scrollTop));
  await page.locator('.frame-main').evaluate((m) => m.scrollTo(0, m.scrollHeight));
  await page.waitForTimeout(300);
  const [before, marks] = [await at(), await page.locator('.mark').count()];
  assert.ok(before > 0, '글이 한 화면보다 길다');
  await press(page, '홈으로');
  await settled(page);
  await notebook(page);
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  await press(page, '답 붙여 넣기');
  await settled(page);
  await answerBox(page).fill('fennick | | 배를 매는 줄 | | ');
  await page.getByRole('button', { name: '1개 넣기' }).tap();
  await heading(page, '1개 넣음').waitFor();
  await settled(page);
  await press(page, '닫기');
  await settled(page);
  assert.deepEqual(await leaders(page), ['예문 보관함 9', '모르는 단어 AI에 묻기 1']);
  await press(page, '오늘 학습 이어 하기');
  await settled(page);
  assert.equal(await where(page), 'read');
  assert.ok(Math.abs(await at() - before) <= 2, `보던 자리 ${before}, 돌아온 자리 ${await at()}`);
  assert.equal(await page.locator('.mark').count(), marks);
  assert.deepEqual([await page.locator('.mark[data-look="picked"]').allTextContents(), await page.locator('.mark[data-look="unknown"]').allTextContents()], [['fennick'], ['skerrils']]);
  await readTo(page, 'done');
  await press(page, '닫기');
  await notebook(page);
  assert.equal(await page.locator('.nb-row', { hasText: 'fennick' }).locator('.nb-when').textContent(), '대기');
});

test('[단어 넣기]는 언제나 적는 화면을 연다: 모르는 단어를 보고 돌아온 뒤에도, 앞에 남은 자리가 어떤 것이어도', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await open(phone);
  const writes = async (why) => { await settled(page); await press(page, '단어 넣기'); await settled(page); assert.equal(await box(page).count(), 1, why); await press(page, '표현장으로'); await settled(page); };
  await search(page).fill('qvostik');
  await press(page, '나중에 AI에 묻기');
  await search(page).fill('');
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  await press(page, '뒤로');
  await writes('보고 돌아온 뒤');
  // 붙여 넣은 답은 남아 있고, 그것 때문에 적는 화면이 막히지 않는다
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  await press(page, '답 붙여 넣기');
  await settled(page);
  await answerBox(page).fill('무슨 말');
  await press(page, '보낼 글로');
  await settled(page);
  await press(page, '뒤로');
  await writes('답을 붙여 넣다 만 뒤');
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  await press(page, '붙여 넣은 답 보기');
  await settled(page);
  assert.equal(await answerBox(page).inputValue(), '무슨 말');
  await press(page, '보낼 글로');
  await settled(page);
  await press(page, 'qvostik 빼기');
  await press(page, '뒤로');
  await writes('목록을 비운 뒤');
  // 앞의 앱이 남긴 것과 망가진 것
  for (const left of ['{"step":"unknown","text":"","picks":{},"answer":"","off":[]}', '{"step":"answer","text":" ","answer":"a | b"}', '{"step":"found","text":""}', '{"step":"found","text":"12345"}', '{"step":"later","text":7,"picks":{"pace":"dict:x"},"off":null}', '"x"', '[1]', '{']) {
    await page.evaluate((v) => localStorage.setItem('cems.words', v), left);
    page = await reopen(phone, page);
    await settled(page);
    await notebook(page);
    await writes(left);
  }
  // 적다 만 목록은 그 화면으로 돌아간다
  await find(page, 'pace\nladder');
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await press(page, '단어 넣기');
  await page.getByRole('group', { name: 'pace 뜻' }).waitFor();
  // 모르는 단어로 들어왔다 나가면 표현장이고, 적던 목록은 그대로다
  await press(page, '단어 고치기');
  await settled(page);
  assert.equal(await box(page).inputValue(), 'pace\nladder');
});

test('시트에서 적던 것은 바깥을 누르거나 닫아도 남고, 넣으면 없어진다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await open(phone);
  const beside = async () => { await page.touchscreen.tap(180, 24); await sheetGone(page); await page.waitForTimeout(600); };
  await search(page).fill('量販店');
  await press(page, '뜻 적기');
  await topSheet(page).getByLabel(/^뜻/).fill('대형 마트');
  await topSheet(page).getByLabel(/^문장/).fill('那家量販店十點半關門。');
  await beside();
  await press(page, '뜻 적기');
  assert.deepEqual([await topSheet(page).getByLabel(/^뜻/).inputValue(), await topSheet(page).getByLabel(/^문장/).inputValue()], ['대형 마트', '那家量販店十點半關門。']);
  await beside();
  // 다른 단어의 시트에는 섞이지 않는다. 앱을 닫아도 남는다
  await search(page).fill('qvostik');
  await press(page, '뜻 적기');
  assert.equal(await topSheet(page).getByLabel(/^뜻/).inputValue(), '');
  await beside();
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await search(page).fill('量販店');
  await press(page, '뜻 적기');
  await topSheet(page).getByRole('button', { name: '넣기' }).tap();
  await sheetGone(page);
  await page.locator('.nb-row', { hasText: '대형 마트' }).locator('button').first().tap();
  // 문장 더하기
  await sheet(page).getByRole('button', { name: '문장 더하기' }).tap();
  await topSheet(page).getByLabel('문장', { exact: true }).fill('我們去量販店買傘。');
  await topSheet(page).getByRole('button', { name: '닫기' }).tap();
  await heading(page, '문장 더하기').waitFor({ state: 'detached' });
  await sheet(page).getByRole('button', { name: '문장 더하기' }).tap();
  assert.equal(await topSheet(page).getByLabel('문장', { exact: true }).inputValue(), '我們去量販店買傘。');
  await topSheet(page).getByRole('button', { name: '넣기' }).tap();
  await heading(page, '문장 더하기').waitFor({ state: 'detached' });
  await sheet(page).getByRole('button', { name: '문장 더하기' }).tap();
  assert.equal(await topSheet(page).getByLabel('문장', { exact: true }).inputValue(), '', '넣은 것은 다시 나오지 않는다');
});

test('받은 답을 넣은 수는 단추의 수와 같다: 새 단어, 문장만 더한 단어, 읽기만 더한 단어를 나누어 적는다. 넣을 것이 없는 답은 세지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  await find(page, 'pace\nspell: 주문\n散步: 거닐다\nqvostik\n量販店\nmitten: 벙어리장갑');
  await page.getByRole('group', { name: 'pace 뜻' }).getByRole('button', { name: '보조' }).tap();
  await take(page);
  await heading(page, '4개 넣음').waitFor();
  await page.getByRole('button', { name: /^모르는 단어/ }).tap();
  await settled(page);
  await press(page, '답 붙여 넣기');
  await settled(page);
  await answerBox(page).fill('mitten | | 벙어리장갑 | The witch forgot. | 마녀는 잊었다.\npace | | 보조 | She kept pace with the dog. | 그녀는 개와 보조를 맞추었다.\nspell | | 주문 | The witch forgot the spell. | 마녀는 주문을 잊었다.\n散步 | sànbù | 거닐다 | 我們去買傘。 | 우리는 우산을 사러 간다.\nqvostik | | 작은 꼬리 | The kite has a long blue qvostik. | 연에 꼬리가 있다.\n量販店 | liàngfàndiàn | 대형 마트 | 那家量販店十點半關門。 | 그 마트는 10시 반에 닫는다.');
  await page.getByRole('button', { name: '5개 넣기' }).waitFor();
  assert.equal(await page.getByRole('switch', { name: 'mitten 넣기' }).count(), 0, '문장을 받지 못한 단어에는 넣을 것이 없다');
  await part(page, '못 넣는 줄').getByText('mitten').waitFor();
  await page.getByRole('switch', { name: '散步 넣기' }).waitFor();
  await page.getByRole('button', { name: '5개 넣기' }).tap();
  await heading(page, '5개 넣음').waitFor();
  assert.deepEqual(await page.locator('.frame-added .note').allInnerTexts(), ['새 단어 2개 · 문장을 더한 단어 2개 · 읽기를 더한 단어 1개', '4개 내일부터 차례로 복습']);
  assert.deepEqual(await leaders(page), ['문장 없는 단어 대기 · AI에 묻기 2']);
});

test('다른 뜻으로 온 답은 그 뜻을 보이고 꺼져 있다. 지우기는 한 번 묻는다: 직접 만든 단어는 지워지고, 자료의 단어는 숨기며, 둘 다 그 자리에서 되돌린다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  await find(page, 'qvostik: 작은 꼬리\nladder\n量販店: 대형 마트');
  await take(page);
  await page.getByRole('button', { name: /^문장 없는 단어/ }).tap();
  await settled(page);
  await press(page, '답 붙여 넣기');
  await settled(page);
  await answerBox(page).fill('qvostik | | 혜성 | The qvostik crossed the night sky. | 혜성이 밤하늘을 가로질렀다.\n量販店 | liàngfàndiàn | 대형 마트 | 那家量販店十點半關門。 | 그 마트는 10시 반에 닫는다.');
  await page.getByRole('button', { name: '1개 넣기' }).waitFor();
  await page.locator('.got', { hasText: 'qvostik' }).getByText('다른 뜻 혜성').waitFor();
  const wrong = page.getByRole('switch', { name: 'qvostik 넣기' });
  await wrong.tap();
  await page.getByRole('button', { name: '2개 넣기' }).waitFor();
  await wrong.tap();
  await page.getByRole('button', { name: '1개 넣기' }).tap();
  await heading(page, '1개 넣음').waitFor();
  await press(page, '닫기');
  await settled(page);
  const erase = () => sheet(page).getByRole('button', { name: '단어 지우기' });
  const openRow = async (word) => { await search(page).fill(word); await page.locator('.nb-row', { hasText: word }).locator('button').first().tap(); await sheet(page).getByLabel('메모').waitFor(); };
  const undone = () => page.locator('.undone').getByRole('button', { name: '되돌리기' });
  const sure = () => page.getByRole('alertdialog').getByRole('button', { name: '지우기', exact: true }).tap();
  // 직접 만든 단어와 자료의 단어 모두, 지웠다가 되돌리면 저장된 것이 전과 같다
  const stored = async () => Object.fromEntries(await Promise.all(['items', 'variants', 'cards'].map(async (name) => [name, (await rowsIn(page, name)).map((x) => JSON.stringify(x)).sort()])));
  for (const word of ['ladder', '量販店']) {
    const before = await stored();
    await openRow(word);
    await erase().tap();
    await sure();
    await sheetGone(page);
    assert.equal(await page.locator('.nb-list:not(.nb-lib *) .nb-row', { hasText: word }).count(), 0);
    await undone().tap();
    await page.locator('.nb-row', { hasText: word }).first().waitFor();
    assert.equal(await undone().count(), 0);
    await soon(async () => assert.deepEqual(await stored(), before, word));
  }
  for (const word of ['量販店', 'qvostik']) {
    await openRow(word);
    await erase().tap();
    await page.getByRole('alertdialog').getByRole('button', { name: '취소' }).tap();
    await erase().tap();
    await audit(page, '단어 지우기');
    await sure();
    await sheetGone(page);
  }
  await soon(async () => assert.deepEqual([(await rowsIn(page, 'items')).map((it) => it.lemma), await cardsOf(page), (await rowsIn(page, 'variants')).filter((v) => v.id.startsWith('own:'))].map((x) => x.length), [1, 1, 0]));
});

test('다른 창이 먼저 저장해 저장하지 못한 것은 남아 있다: 단어 목록, 받은 답, 뜻 적기, 메모', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  await search(page).fill('mitten');
  await press(page, '나중에 AI에 묻기');
  await search(page).fill('');
  let n = 0;
  /** 다른 창이 저장한 뒤의 누름은 거절되고, 그 기록으로 홈이 다시 열린다 */
  const refused = async (act) => {
    await page.waitForTimeout(60);
    const other = await phone.open();
    await settled(other);
    await notebook(other);
    await search(other).fill(`qv${'abcdefg'[n++]}stik`);
    await press(other, '나중에 AI에 묻기');
    await other.waitForTimeout(60);
    await other.close();
    await act();
    await page.getByRole('alert').getByText('다른 창에서 먼저 저장').waitFor();
    await press(page, '확인');
    await settled(page);
    await notebook(page);
  };
  await find(page, 'pace\nspell: 주문');
  await page.getByRole('group', { name: 'pace 뜻' }).getByRole('button', { name: '보조' }).tap();
  await refused(() => take(page));
  await press(page, '단어 넣기');
  await page.getByRole('group', { name: 'pace 뜻' }).getByRole('button', { name: '보조', pressed: true }).waitFor();
  await take(page);
  await heading(page, '2개 넣음').waitFor();
  const toAnswer = async (label) => { await page.getByRole('button', { name: /^모르는 단어/ }).tap(); await settled(page); await press(page, label); await settled(page); };
  await toAnswer('답 붙여 넣기');
  await answerBox(page).fill('mitten | | 벙어리장갑 | She lost a red mitten. | 그녀는 빨간 벙어리장갑을 잃어버렸다.');
  await refused(() => page.getByRole('button', { name: '1개 넣기' }).tap());
  await toAnswer('붙여 넣은 답 보기');
  await page.getByRole('button', { name: '1개 넣기' }).tap();
  await heading(page, '1개 넣음').waitFor();
  await press(page, '닫기');
  await settled(page);
  const write = async () => { await search(page).fill('量販店'); await press(page, '뜻 적기'); return topSheet(page); };
  let form = await write();
  await form.getByLabel(/^뜻/).fill('대형 마트');
  await refused(() => form.getByRole('button', { name: '넣기' }).tap());
  form = await write();
  assert.equal(await form.getByLabel(/^뜻/).inputValue(), '대형 마트');
  await form.getByRole('button', { name: '넣기' }).tap();
  await sheetGone(page);
  const openWord = async () => { await search(page).fill('量販店'); await page.locator('.nb-row', { hasText: '대형 마트' }).locator('button').first().tap(); await sheet(page).getByLabel('메모').waitFor(); };
  await openWord();
  await sheet(page).getByLabel('메모').fill('역 앞에 있음');
  await refused(() => closeSheet(page));
  await openWord();
  assert.equal(await sheet(page).getByLabel('메모').inputValue(), '역 앞에 있음');
  await closeSheet(page);
  await soon(async () => assert.equal((await rowsIn(page, 'marks')).find((m) => m.note)?.note, '역 앞에 있음'));
});

test('읽지 못한 줄은 까닭과 함께 보이고 칸에 남는다. 모양이 이상한 줄은 켜지 않고 확인할 것으로 보인다. 적어 온 병음은 읽기가 된다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  await find(page, 'ladder\n24/7\nladder: 사닥다리\n量販店 liàngfàndiàn 대형 마트\n散步 [san4 bu4x] 거닐다');
  assert.match(await part(page, '못 읽은 줄').innerText(), /24\/7\s+글자 없음[^]*사닥다리\s+같은 단어가 위에 있음/);
  assert.match(await part(page, '줄 확인').innerText(), /san4 bu4x/);
  assert.match(await part(page, '넣을 것').innerText(), /liàngfàndiàn/);
  await page.getByRole('button', { name: '2개 넣기' }).waitFor();
  await take(page);
  await heading(page, '2개 넣음').waitFor();
  await soon(async () => assert.equal((await rowsIn(page, 'items')).find((it) => it.lemma === '量販店').read, 'liàngfàndiàn'));
  await press(page, '닫기');
  await settled(page);
  await press(page, '단어 넣기');
  await settled(page);
  assert.equal(await box(page).inputValue(), '散步 [san4 bu4x] 거닐다\n24/7\nladder: 사닥다리');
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
  await soon(async () => assert.deepEqual((await rowsIn(page, 'variants')).filter((v) => v.origin === 'user').map((v) => v.text).sort(), ['The kite has a long blue qvostik.', '那家量販店十點半關門。']));
});

test('문장 더하기: 기다리던 단어가 그 문장으로 복습에 들어오고, 더한 문장은 고치고 지울 수 있다. 자료의 예문에는 지우기가 없다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await open(phone);
  await find(page, 'pace\n散步: 거닐다\nkettle');
  await page.getByRole('group', { name: 'pace 뜻' }).getByRole('button', { name: '보조' }).tap();
  await take(page);
  await press(page, '닫기');
  await settled(page);
  const row = (word) => page.locator('.nb-row', { hasText: word });
  for (const [word, wrong, right, ko] of [['pace', 'The dog sleeps.', 'She kept pace with the dog.', '그녀는 개와 보조를 맞추었다.'], ['散步', '我們去買傘。', '下雨天我也去散步。', '비 오는 날에도 나는 거닌다.']]) {
    assert.equal(await row(word).locator('.nb-when').textContent(), '쓸 문장 없음');
    await row(word).locator('button').first().tap();
    await sheet(page).getByRole('button', { name: '문장 더하기' }).tap();
    const form = topSheet(page);
    await heading(page, '문장 더하기').waitFor();
    await form.getByLabel('문장', { exact: true }).fill(wrong);
    await form.getByRole('button', { name: '넣기' }).tap();
    await form.getByRole('alert').waitFor();
    await form.getByLabel('문장', { exact: true }).fill(right);
    await form.getByLabel(/^번역/).fill(ko);
    await form.getByRole('button', { name: '넣기' }).tap();
    await heading(page, '문장 더하기').waitFor({ state: 'detached' });
    const use = sheet(page).locator('.uses li', { hasText: right });
    await use.getByText('더한 문장').waitFor();
    assert.ok((await use.innerText()).includes(ko));
    // 고치면 문장이 그 자리에서 바뀐다
    const form2 = await openFix(page, use);
    await form2.getByLabel('번역').fill(`${ko} 고침`);
    await saveFix(page);
    await sheet(page).getByText(`${ko} 고침`).waitFor();
    assert.equal((await rowsIn(page, 'flags')).length, 0, '원본이 없으므로 고침을 적지 않는다');
    await closeSheet(page);
    assert.equal(await row(word).locator('.nb-when').textContent(), '대기');
    // 지우면 다시 문장을 기다린다
    await row(word).locator('button').first().tap();
    await sheet(page).getByRole('button', { name: '지우기', exact: true }).tap();
    await page.getByRole('alertdialog').getByText('남는 문장 없음 · 복습 대기').waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: '지우기', exact: true }).tap();
    await use.waitFor({ state: 'detached' });
    await closeSheet(page);
    assert.equal(await row(word).locator('.nb-when').textContent(), '쓸 문장 없음');
  }
  // 다른 뜻은 그 자리에서 넣는다. 자료의 예문이 있으면 다음 날부터다
  await row('散步').locator('button').first().tap();
  await sheet(page).getByRole('button', { name: '散步 산책하다 넣기' }).tap();
  await sheet(page).locator('.item-others').getByText('내일부터').waitFor();
  await closeSheet(page);
  assert.equal(await row('散步').count(), 2);
  await row('kettle').locator('button').first().tap();
  await sheet(page).getByText('Please fill the kettle').waitFor();
  assert.equal(await sheet(page).getByRole('button', { name: '지우기', exact: true }).count(), 0);
});

const DAY = dayOf('2026-12-24');
/** 듣기로 익은 단어의 말하기 카드 하나. how: 그 카드의 상태 */
const spoken = (how) => history({ days: 1, edit: (s) => {
  const id = 'zh:雨傘:uw1';
  const card = { itemId: id, evidenceAt: [DAY - 40], srcRef: `v:${id}:1`, shown: {}, pinned: true, lapses: 0 };
  s.items.push({ id, rev: 1, kind: 'word', lemma: '雨傘', read: 'yǔsǎn', ko: '우산', by: 'library', lang: 'zh-TW', met: DAY - 40, tags: [] });
  s.variants.push({ id: `v:${id}:1`, item: id, text: '這把雨傘很輕。', ko: '이 우산은 아주 가볍다.', seg: ['這', '把', '雨傘', '很', '輕', '。'], read: ['zhè', 'bǎ', 'yǔsǎn', 'hěn', 'qīng', ''], r: [[2, 4]], origin: 'maker' });
  s.cards = [{ ...card, dir: 'listen', status: 'active', s: 30, d: 5, dueDay: DAY + 20, lastDay: DAY - 5, lastGrade: 3, reps: 4 }, { ...card, dir: 'produce', ...how }];
} });
const NEW = { status: 'candidate', priority: 2, reps: 0 };
const AGAIN = { status: 'active', s: 3, d: 5, dueDay: DAY, lastDay: DAY - 3, lastGrade: 3, reps: 2 };
async function toCard(page, how) {
  await restore(page, await spoken(how));
  await settled(page);
  await press(page, '오늘 시작');
  await settled(page);
}
const above = async (page) => (await page.locator('.first-say, .cue, .hint').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

test('말하기로 넘어간 단어: 처음에는 처음이라고, 언제나 어느 단어인지 알린다. 답을 열어도 번역을 되풀이하지 않고, 다른 말로 했으면 첫 글자가 힌트다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await toCard(page, NEW);
  assert.deepEqual(await above(page), ['처음 말하기 듣기로 익힌 단어', '이 우산은 아주 가볍다.', '단어 우산']);
  await page.getByText('중국어로 소리 내어 말하기').waitFor();
  await audit(page, '처음 말하기');
  await press(page, '답 보기');
  await settled(page);
  assert.equal(await page.getByText('이 우산은 아주 가볍다.').count(), 1);
  await audit(page, '처음 말하기의 답');
  await page.getByRole('button', { name: /^알았음/ }).tap();
  const produce = async () => (await rowsIn(page, 'cards')).find((c) => c.itemId === 'zh:雨傘:uw1' && c.dir === 'produce');
  await soon(async () => { const card = await produce(); assert.deepEqual([card.status, card.reps], ['active', 1]); });
  // 다음에는 '처음'이 없다. 다른 말로 하면 그다음에 첫 글자를 준다
  const later = await kit.phone();
  page = await later.open();
  await toCard(page, AGAIN);
  assert.deepEqual(await above(page), ['이 우산은 아주 가볍다.', '단어 우산']);
  const hinted = await kit.phone();
  page = await hinted.open();
  await toCard(page, { ...AGAIN, hinted: true });
  assert.deepEqual(await above(page), ['이 우산은 아주 가볍다.', '단어 우산 힌트 雨＿']);
});

for (const [name, options, prepare] of [['어두운 화면', { colorScheme: 'dark' }], ['손쉬운 사용의 가장 큰 글자', {}, (phone) => setTextSize(phone, 53)]]) {
  test(`${name}: 말하기로 넘어간 단어의 앞면과 답`, LIMIT, async () => {
    const phone = await kit.phone(options);
    await prepare?.(phone);
    const page = await phone.open();
    await toCard(page, { ...NEW, hinted: true });
    await audit(page, '앞면');
    assert.equal(await overflowX(page), 0);
    await press(page, '답 보기');
    await settled(page);
    await audit(page, '답');
    assert.equal(await overflowX(page), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-말하기의 답.png` });
  });
}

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
    await find(page, '散步 [san4 bu4x] 거닐다\n24/7\nladder');
    await part(page, '못 읽은 줄').scrollIntoViewIfNeeded();
    await check('확인할 줄과 못 읽은 줄');
    await press(page, '단어 고치기');
    await settled(page);
    await box(page).fill('');
    await press(page, '표현장으로');
    await settled(page);
    await find(page, 'ran\nladder\nharbour\n雨傘\n散步: 거닐다\nqvostik\n量販店');
    await page.getByRole('group', { name: 'run 뜻' }).getByRole('button').first().tap();
    await page.getByRole('button', { name: /^harbour 다른 뜻/ }).tap();
    // 뜻마다 무엇인지 가르는 한 줄이 있고, 자세히가 열린다
    assert.equal(await page.locator('.sense-row', { hasText: '항구' }).locator('small').innerText(), 'The harbour was quiet at sunrise.');
    await page.getByRole('button', { name: '항구 자세히' }).tap();
    await sheet(page).locator('.item-ko', { hasText: '항구' }).waitFor();
    await settled(page);
    await sheet(page).getByRole('button', { name: '닫기' }).tap();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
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
    await page.locator('.nb-row', { hasText: '散步' }).locator('button').first().tap();
    await check('문장 없는 단어의 자세히');
    await sheet(page).getByRole('button', { name: '문장 더하기' }).tap();
    await topSheet(page).getByLabel('문장', { exact: true }).fill('我們去買傘。');
    await topSheet(page).getByRole('button', { name: '넣기' }).tap();
    await topSheet(page).getByRole('alert').waitFor();
    await check('문장 더하기');
    await topSheet(page).getByLabel('문장', { exact: true }).fill('下雨天我也去散步。');
    await topSheet(page).getByRole('button', { name: '넣기' }).tap();
    await heading(page, '문장 더하기').waitFor({ state: 'detached' });
    await sheet(page).getByRole('button', { name: '지우기', exact: true }).scrollIntoViewIfNeeded();
    await check('더한 문장');
    await sheet(page).getByRole('button', { name: '지우기', exact: true }).tap();
    await page.getByRole('alertdialog').waitFor();
    await check('문장 지우기');
    assert.deepEqual(seen.flatMap(copyFaults), []);
    for (const text of seen) assert.doesNotMatch(text, /정리본|토막|갈래|묶음|낱말/, text);
  });
}
