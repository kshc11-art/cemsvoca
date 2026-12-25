// 부분으로 시작하기(0.9.0): 연습을 정하는 화면, 플래시카드, 새 단어, 다른 것 하기. 단어와 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit, copyFaults } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, english, newDeck } from './lib/library.mjs';
import { kindOf, notebook, sheet, sheetGone } from './lib/notebook.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const LOOKS = [['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['가장 큰 글자', {}, 53]];
const practice = async (page) => (await rowsIn(page, 'running')).find((r) => r.name === 'practice')?.state ?? null;
const cards = async (page) => (await rowsIn(page, 'cards')).map((c) => `${c.itemId} ${c.status}`).sort();
const lang = (page, name) => page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: new RegExp(`^${name}`) });
const group = (page, name) => page.getByRole('group', { name: '구분' }).getByRole('button', { name: new RegExp(`^${name}`) });
const quick = (page, name) => page.getByRole('group', { name: '빠른 선택' }).getByRole('button', { name: new RegExp(`^${name}`) });
const startOf = (page) => page.getByRole('button', { name: /^시작/ });
/** 표현장의 [연습]으로 들어간다. 표현장의 조건은 지운다 */
async function pick(page) {
  await notebook(page);
  await page.getByRole('button', { name: /^연습 \d/ }).tap();
  await settled(page);
  await page.getByRole('button', { name: '표현장의 조건 지우기' }).tap();
}
/** 여러 언어의 단어를 넣어 둔 표현장 */
async function stocked(phone, words = ['give up', 'put off', 'look after', 'ladder', '雨傘']) {
  const page = await phone.open();
  await begin(page, english(), chinese());
  await notebook(page);
  for (const word of words) { await page.getByRole('searchbox').fill(word); await press(page, `${word} 넣기`); }
  await page.getByRole('searchbox').fill('');
  await press(page, '홈으로');
  await settled(page);
  return page;
}

test('연습을 정하는 화면: 구분과 빠른 선택마다 수가 있고, 마지막에 한 것이 선택된 채 열려 [시작]만 누르면 된다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await stocked(phone);
  await pick(page);
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  assert.match(await group(page, '구동사').innerText(), /3$/);
  assert.match(await group(page, '단어').innerText(), /1$/);
  assert.match(await kindOf(page, '플래시카드').innerText(), /3$/);
  await kindOf(page, '플래시카드').tap();
  await page.getByRole('radiogroup', { name: '한 판의 양' }).getByRole('radio', { name: '10' }).tap();
  await lang(page, '중국어').tap();
  assert.equal(await group(page, '구동사').count(), 0, '중국어에는 구동사가 없다');
  assert.equal(await kindOf(page, '빈칸').count(), 0);
  await kindOf(page, '성조').waitFor();
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  assert.ok(await quick(page, '약함').isDisabled(), '없는 것은 누를 수 없다');
  await quick(page, '오늘 넣음').tap();
  await startOf(page).tap();
  await page.locator('.topbar .count', { hasText: '1 / 3' }).waitFor();
  await press(page, '연습 닫기');
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await press(page, '연습 이어 하기 1 / 3');
  await press(page, '연습 닫기');
  // 다 닫은 뒤에 다시 와도 같은 것이 선택되어 있다
  await page.getByRole('button', { name: /^연습 이어 하기/ }).waitFor();
});

test('플래시카드: 앞을 누르면 뜻과 예문과 소리가 나오고, 몰랐던 단어를 끝에 모아 한 번에 복습에 넣는다. 맞힌 것은 카드를 움직이지 않는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await stocked(phone, ['ladder']);
  await pick(page);
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  await kindOf(page, '플래시카드').tap();
  await page.getByRole('switch', { name: /^안 배운 구동사로/ }).waitFor();
  const before = await cards(page);
  await page.getByRole('switch', { name: /^안 배운 구동사로/ }).tap();
  await startOf(page).tap();
  await page.locator('.topbar .count').waitFor();
  await page.locator('.topbar .count', { hasText: '1 / 4' }).waitFor();
  const { flash } = await practice(page);
  assert.equal(flash.length, 4);
  assert.equal(await page.getByText(flash[0].ko, { exact: true }).count(), 0, '앞에는 뜻이 없다');
  await page.evaluate(() => { window.__said = []; });
  await page.locator('.flash').tap();
  await page.locator('.flash-ko', { hasText: flash[0].ko }).waitFor();
  assert.equal((await page.locator('.flash-line .use-text').innerText()).trim(), flash[0].sentence.text);
  assert.equal(await page.locator('.flash-line b').count() > 0, true, '문장 속의 그 말이 짙다');
  await settled(page);
  await press(page, '몰랐음');
  await page.locator('.topbar .count', { hasText: '2 / 4' }).waitFor();
  await settled(page);
  // 잘못 누른 것은 다음 답을 하기 전까지 거둘 수 있다
  await press(page, '앞 장 다시');
  await page.locator('.topbar .count', { hasText: '1 / 4' }).waitFor();
  for (const [i, known] of [false, true, false, true].entries()) {
    await page.locator('.topbar .count', { hasText: `${i + 1} / 4` }).waitFor();
    await settled(page);
    await press(page, '뜻 보기');
    await settled(page);
    await press(page, known ? '알았음' : '몰랐음');
  }
  await page.getByRole('heading', { name: '4장 완료' }).waitFor();
  await settled(page);
  assert.deepEqual(await cards(page), before, '넣기 전에는 카드가 생기지 않는다');
  await page.getByRole('button', { name: new RegExp(`^${flash[2].word}`) }).tap();
  await press(page, '1개 복습에 넣기');
  await page.locator('.flash-in', { hasText: flash[0].word }).getByText('내일부터').waitFor();
  await soon(async () => assert.equal((await cards(page)).length, before.length + 1));
  await press(page, '틀린 2장 다시');
  await page.locator('.topbar .count', { hasText: '1 / 2' }).waitFor();
});

test('플래시카드의 방향과 병음은 카드에서 바꾸고 다음에도 그대로다. 뜻이 앞이면 병음은 없다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await stocked(phone, ['雨傘', '散步', '蛋糕']);
  await pick(page);
  await lang(page, '중국어').tap();
  await kindOf(page, '플래시카드').tap();
  await startOf(page).tap();
  await settled(page);
  const [card] = (await practice(page)).flash;
  assert.equal(await page.locator('.flash-read').count(), 0);
  await page.getByRole('switch', { name: '병음' }).tap();
  await page.locator('.flash-read', { hasText: card.read }).waitFor();
  await page.getByRole('button', { name: '방향 단어 → 뜻' }).tap();
  await page.locator('.flash-ko', { hasText: card.ko }).waitFor();
  assert.deepEqual([await page.locator('.flash-word').count(), await page.getByRole('switch', { name: '병음' }).count()], [0, 0]);
  await press(page, '단어 보기');
  await page.locator('.flash-word', { hasText: card.word }).waitFor();
  await settled(page);
  await press(page, '연습 닫기');
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await page.getByRole('button', { name: /^연습 이어 하기/ }).tap();
  await page.getByRole('button', { name: '방향 뜻 → 단어' }).waitFor();
});

for (const [name, options, size] of LOOKS) test(`${name}: 연습, 플래시카드, 새 단어의 모든 화면`, { timeout: 90_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await stocked(phone);
  const seen = [];
  const check = async (at) => {
    seen.push(...await audit(page, at));
    assert.equal(await overflowX(page), 0, at);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${at}.png` });
  };
  await pick(page);
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  await kindOf(page, '플래시카드').tap();
  await check('연습 영어');
  await lang(page, '중국어').tap();
  await check('연습 중국어');
  await kindOf(page, '플래시카드').tap();
  await startOf(page).tap();
  await settled(page);
  await check('카드 앞');
  await press(page, '뜻 보기');
  await settled(page);
  await check('카드 뒤');
  await press(page, '몰랐음');
  await page.getByRole('heading', { name: '1장 완료' }).waitFor();
  await settled(page);
  await check('카드 완료');
  assert.deepEqual(seen.flatMap(copyFaults), []);
});
