// 고치기(0.6.0): 복습하던 중에 틀린 읽기, 뜻, 예문을 고치고 하던 자리에서 이어 한다. 낱말과 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTextSize } from './lib/harness.mjs';
import { firstRun, press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, english, newDeck } from './lib/library.mjs';
import { closeSheet, notebook, sheet } from './lib/notebook.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
/** 맨 위에 열린 시트 */
const top = (page) => page.locator('dialog[open]').last();
const openFix = async (page, root = page) => {
  await settled(page);
  await root.getByRole('button', { name: '고치기', exact: true }).first().tap();
  await top(page).getByRole('heading', { name: '고치기' }).waitFor();
};
const word = (page, name) => top(page).getByRole('button', { name: new RegExp(`^${name} 읽기`) });
const tone = (page, char, name) => top(page).getByRole('radiogroup', { name: `${char} 성조` }).getByRole('radio', { name });
/** 닫힌 시트의 내용까지 치워진 때 */
const gone = (page) => page.waitForFunction(() => !document.querySelector('.fix-part'));
const save = async (page) => {
  const n = await page.locator('dialog[open]').count();
  await top(page).getByRole('button', { name: '저장' }).tap();
  await page.waitForFunction((was) => document.querySelectorAll('dialog[open]').length < was, n);
  await gone(page);
};
/** 시트 밖의 문장 */
const readings = (page) => page.locator('.frame-main .piece-read').evaluateAll((list) => list.filter((el) => !el.closest('dialog')).map((el) => el.textContent));
const toAnswer = async (page) => { for (let i = 0; i < 12 && (await where(page)) !== 'review'; i++) await step(page); await settled(page); };

test('복습 도중에 성조 하나를 네 번 눌러 고친다: 그 문장이 바뀌고 하던 자리에서 이어 한다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await press(page, '오늘 시작');
  await toAnswer(page);
  const before = { read: await readings(page), count: await page.locator('.count').textContent(), log: (await rowsIn(page, 'log')).length };
  assert.deepEqual(before.read, ['nǐ', 'shì', 'nǎlǐ', 'rén']);
  await openFix(page);
  assert.equal(await top(page).getByRole('button', { name: '저장' }).isEnabled(), false, '고친 것이 없으면 저장할 것도 없다');
  await word(page, '哪裡').tap();
  assert.equal(await tone(page, '哪', '3성').getAttribute('aria-checked'), 'true');
  await tone(page, '哪', '2성').tap();
  assert.equal(await word(page, '哪裡').getAttribute('aria-label'), '哪裡 읽기 nálǐ', '시트의 문장도 그 자리에서 바뀐다');
  await save(page);
  assert.deepEqual(await readings(page), ['nǐ', 'shì', 'nálǐ', 'rén']);
  assert.equal(await page.locator('.count').textContent(), before.count);
  assert.equal(await where(page), 'review', '답이 열린 채다');
  await press(page, '다음');
  await settled(page);
  assert.notEqual(await page.locator('.count').textContent(), before.count);
  assert.equal((await rowsIn(page, 'log')).length - before.log, 2, '그 문장의 두 표현만 기록된다');
  // 표현과 다른 문장도 함께 바뀌고, 다시 열어도 남는다
  page = await reopen(phone, page);
  await notebook(page);
  await page.getByRole('searchbox', { name: '검색' }).fill('哪裡');
  await page.locator('.nb-row > button', { hasText: 'nálǐ' }).first().waitFor();
});

test('로마자를 고치면 성조는 남고, 병음이 아니면 저장하지 않는다. 대화의 줄은 번역과 읽기만 고친다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'lines') await step(page, { wrong: true });
  await openFix(page);
  assert.equal(await top(page).getByLabel('문장', { exact: true }).count(), 0, '대화의 글은 고치지 않는다');
  await top(page).locator('button.word').first().tap();
  await top(page).getByRole('button', { name: '글자 고치기' }).tap();
  const latin = top(page).getByLabel('로마자');
  assert.equal(await latin.inputValue(), 'ni hao');
  await latin.fill('ni haq');
  await top(page).getByText('병음 아님').waitFor();
  assert.equal(await top(page).getByRole('button', { name: '저장' }).isEnabled(), false);
  await latin.fill('nin hao');
  await top(page).getByLabel('번역').fill('어서 오세요. 무엇을 드릴까요?');
  await save(page);
  assert.equal((await readings(page))[0], 'nǐn hǎo', '성조는 앞의 것 그대로다');
  await press(page, '줄 뜻');
  await page.getByText('어서 오세요. 무엇을 드릴까요?').waitFor();
});

test('영어: 뜻과 예문을 고친다. 그 말이 없는 문장은 저장하지 않고 그렇다고 알린다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await sheet(page).getByRole('switch', { name: '중국어 대화' }).tap();
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await openFix(page);
  await top(page).getByLabel('문장', { exact: true }).fill('We will keep the garden.');
  await top(page).getByLabel('뜻').fill('그만두다, 포기하다');
  await top(page).getByRole('button', { name: '저장' }).tap();
  await top(page).getByText(/문장에 give up 없음/).waitFor();
  await top(page).getByLabel('문장', { exact: true }).fill('She never gave up her garden.');
  await top(page).getByLabel('번역').fill('그는 정원을 포기하지 않았다.');
  await save(page);
  await page.locator('.check-ko', { hasText: '그만두다, 포기하다' }).waitFor();
  assert.equal(await page.locator('.answer .words > .vh').textContent(), 'She never gave up her garden.');
  assert.equal(await page.locator('.answer .word[data-state="key"]').textContent(), 'gaveup');
  await page.getByText('그는 정원을 포기하지 않았다.').waitFor();
});

test('자세히에서 고치고, 대만에서 쓰지 않는 말은 복습에서 쉰다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await notebook(page);
  const row = page.locator('.nb-row > button', { hasText: '珍珠奶茶' }).first();
  await row.tap();
  await openFix(page, sheet(page));
  await top(page).getByLabel('뜻').fill('버블 밀크티');
  await top(page).getByRole('switch', { name: '대만에서 쓰지 않는 말' }).tap();
  await save(page);
  assert.equal(await page.locator('dialog[open]').count(), 1, '자세히는 열려 있다');
  await sheet(page).locator('.item-ko', { hasText: '버블 밀크티' }).waitFor();
  await sheet(page).getByText('직접 뺌').waitFor();
  // 쓰인 문장의 읽기도 여기서 고친다
  await sheet(page).locator('.uses').getByRole('button', { name: '고치기' }).first().tap();
  await top(page).locator('button.word').first().waitFor();
  await page.keyboard.press('Escape');
  await gone(page);
  await closeSheet(page);
  await row.filter({ hasText: '버블 밀크티' }).waitFor();
});

for (const [name, look] of [['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['가장 큰 글자', { text: 53 }]]) test(`고치기의 화면: ${name}`, LIMIT, async () => {
  const { text, ...options } = look;
  const phone = await kit.phone(options);
  if (text) await setTextSize(phone, text);
  const page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await press(page, '오늘 시작');
  await toAnswer(page);
  await audit(page, '고치기가 있는 답');
  await openFix(page);
  await page.waitForTimeout(400);
  await audit(page, '고치기');
  await word(page, '哪裡').tap();
  await tone(page, '哪', '2성').tap();
  await audit(page, '성조');
  await top(page).getByRole('button', { name: '글자 고치기' }).tap();
  await top(page).getByLabel('로마자').fill('x');
  await audit(page, '틀린 로마자');
  await top(page).getByLabel('로마자').fill('nali');
  await top(page).locator('.fix-word').first().tap();
  await audit(page, '표현의 칸');
});
