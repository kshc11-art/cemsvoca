// 부분으로 시작하기(0.9.0): 연습을 정하는 화면, 플래시카드, 새 단어, 다른 것 하기. 단어와 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit, copyFaults } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, english, inSheet, newDeck } from './lib/library.mjs';
import { closeSheet, kindOf, notebook, sheet, sheetGone } from './lib/notebook.mjs';
import { addText, ARTICLE } from './lib/reading.mjs';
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
/** 열려 있는 덱 시트에서 다른 언어의 덱을 하나 더 */
async function newDeckIn(page, name) {
  await inSheet(page, '새 덱').tap();
  await sheet(page).getByRole('radio', { name }).tap();
  await inSheet(page, '만들기').tap();
  await sheet(page).getByRole('heading', { name: '덱', exact: true }).waitFor();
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

const row = (page, name) => page.locator('.today-row').filter({ has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) });
const above = async (page) => { await page.locator('.today-row').first().waitFor(); return page.locator('.today ol .today-name b').allTextContents(); };
const below = (page) => page.locator('.home-more .today-name b').allTextContents();
/** 지금 부분이 끝나 홈이 나올 때까지 */
async function toHome(page) {
  for (let i = 0; i < 80; i++) {
    await settled(page);
    if ((await where(page)) === 'home') return;
    await step(page);
  }
  throw new Error('홈에 이르지 못함');
}

test('홈: 부분을 하나씩 시작한다. 복습만 해도 되고, 마친 것은 표시되며 [오늘 시작]은 남은 것만 한다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone({ time: '2026-12-25T09:00' });
  let page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await settled(page);
  assert.deepEqual([await above(page), await below(page)], [['복습', '중국어 대화'], ['새 단어', '영어 글', '연습']]);
  assert.match(await row(page, '복습').innerText(), /\d+분/);
  // 복습을 건너뛰고 대화만 연다. 하다 멈추면 그 줄에 표시된다
  await row(page, '중국어 대화').tap();
  await settled(page);
  assert.equal(await where(page), 'listen');
  assert.equal(await page.getByRole('button', { name: '다른 것 하기' }).count(), 0, '이것만 하려고 열었다');
  await press(page, '홈으로');
  await settled(page);
  assert.equal(await row(page, '중국어 대화').getAttribute('data-begun'), 'true');
  await row(page, '복습').tap();
  await toHome(page);
  assert.equal(await row(page, '복습').getAttribute('data-done'), 'true');
  const [{ reviewed }] = (await rowsIn(page, 'days')).slice(-1);
  assert.match(await row(page, '복습').innerText(), new RegExp(`복습\\s*${reviewed}\\s`), '오늘 복습한 수');
  assert.deepEqual((await rowsIn(page, 'days')).at(-1).parts, ['review']);
  await page.locator('.today').getByText(/^남은 \d+분$/).waitFor();
  page = await reopen(phone, page);
  await settled(page);
  await page.getByRole('button', { name: /^(오늘 시작|이어 하기)$/ }).tap();
  await settled(page);
  assert.equal(await where(page), 'listen', '마친 복습은 다시 하지 않는다');
});

test('다른 것 하기: [오늘 시작]으로 온 대화에서 다른 부분으로 가고, 대화는 그 자리에 남는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await closeSheet(page);
  await row(page, '새 단어').tap();
  await page.getByRole('button', { name: /^\d+개 시작$/ }).waitFor();
  await press(page, '홈으로');
  await settled(page);
  await press(page, '오늘 시작');
  for (let i = 0; i < 20 && (await where(page)) !== 'listen'; i++) { await settled(page); await step(page); await settled(page); }
  await press(page, '다른 것 하기');
  await sheet(page).getByText('연습', { exact: true }).waitFor();
  await audit(page, '다른 것 하기');
  await sheet(page).getByRole('button', { name: /^연습/ }).tap();
  await page.getByRole('heading', { name: '연습' }).waitFor();
  await settled(page);
  await press(page, '뒤로');
  await settled(page);
  assert.equal(await row(page, '중국어 대화').getAttribute('data-begun'), 'true');
  await press(page, '이어 하기');
  await settled(page);
  assert.equal(await where(page), 'listen');
});

test('다른 것 하기: 대화에서 글로 바로 옮겨 읽고, 홈에서 대화를 다시 열면 하던 단계다. 두 부분이 같은 날의 기록에 남는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await row(page, '중국어 대화').waitFor();
  await press(page, '오늘 시작');
  for (let i = 0; i < 20 && (await where(page)) !== 'listen'; i++) { await settled(page); await step(page); await settled(page); }
  await press(page, '다른 것 하기');
  await sheet(page).getByRole('button', { name: /^영어 글/ }).tap();
  await page.getByText('The ferry had been out of service', { exact: false }).first().waitFor();
  await settled(page);
  assert.equal(await page.getByRole('dialog').count(), 0, '시트가 닫힌다');
  await page.getByRole('button', { name: /^(홈으로|닫기|멈추고)/ }).first().tap();
  await settled(page);
  assert.equal(await row(page, '중국어 대화').getAttribute('data-begun'), 'true');
  assert.equal(await row(page, '영어 글').getAttribute('data-begun'), 'true');
  const again = await reopen(phone, page);
  await row(again, '중국어 대화').tap();
  await settled(again);
  assert.equal(await where(again), 'listen', '하던 단계에서 이어진다');
});

test('내 조합: 주말에 할 것을 끄면 그날 [오늘 시작]에서 빠지고 아래에서 하나씩 할 수 있다. 하나는 남는다', LIMIT, async () => {
  const phone = await kit.phone({ time: '2026-12-26T09:00' });
  let page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await settled(page);
  await press(page, '주말에 할 것');
  const tick = (name) => sheet(page).getByRole('checkbox', { name });
  await tick('주말 복습').tap();
  assert.equal(await tick('주말 복습').getAttribute('aria-checked'), 'false');
  assert.ok(await tick('주말 중국어 대화').isDisabled(), '마지막 하나는 끌 수 없다');
  await audit(page, '내 조합');
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  assert.deepEqual([await above(page), (await below(page)).includes('복습')], [['중국어 대화'], true]);
  page = await reopen(phone, page);
  await settled(page);
  assert.deepEqual(await above(page), ['중국어 대화']);
  await press(page, '주말에 할 것');
  await tick('주말 복습').tap();
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  assert.deepEqual(await above(page), ['복습', '중국어 대화']);
});

test('새 단어: 언어와 구분을 정하면 그 구분의 단어만 묻는다. 켠 덱에 없는 구분은 누를 수 없다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english(), chinese());
  await newDeck(page);
  await newDeckIn(page, '중국어');
  await closeSheet(page);
  await row(page, '새 단어').tap();
  await settled(page);
  await page.getByRole('radio', { name: /^영어/ }).tap();
  const kinds = page.getByRole('radiogroup', { name: '구분' });
  await kinds.getByRole('radio', { name: /^단어/ }).and(page.locator(':disabled')).waitFor();
  await kinds.getByRole('radio', { name: /^구동사.*4$/ }).tap();
  await audit(page, '새 단어');
  await page.getByRole('button', { name: /^구동사 \d개 시작$/ }).tap();
  const seen = [];
  for (let i = 0; i < 10; i++) {
    await settled(page);
    if ((await where(page)) === 'home') break;
    seen.push(await page.locator('.words .vh').textContent().catch(() => ''));
    await step(page);
  }
  assert.ok(seen.length > 0);
  assert.deepEqual(seen.filter((t) => !/give up|gave up|look after|run out|ran out|put off/i.test(t)), [], '구동사만');
  assert.equal(await where(page), 'home', '새 단어만 하고 홈으로');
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
  await check('홈');
  await press(page, '평일에 할 것');
  await check('내 조합');
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  await newDeck(page);
  await closeSheet(page);
  await row(page, '새 단어').tap();
  await page.getByRole('button', { name: /^\d+개 시작$/ }).waitFor();
  await check('새 단어');
  await press(page, '홈으로');
  await settled(page);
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
