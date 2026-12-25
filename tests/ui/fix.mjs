// 고치기(0.6.0): 복습하던 중에 틀린 읽기, 뜻, 예문을 고치고 하던 자리에서 이어 한다. 낱말과 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTextSize } from './lib/harness.mjs';
import { firstRun, press, settled, step, where } from './lib/learner.mjs';
import { begin, bring, chinese, english, newDeck } from './lib/library.mjs';
import { closeSheet, fixGone, notebook, openFix, saveFix, sheet, topSheet } from './lib/notebook.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const word = (page, name) => topSheet(page).getByRole('button', { name: new RegExp(`^${name} 읽기`) });
const tone = (page, char, name) => topSheet(page).getByRole('radiogroup', { name: `${char} 성조` }).getByRole('radio', { name });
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
  // 답을 한참 보다가 눌러도, 고치지 않고 닫은 뒤에 다시 눌러도 열린다
  await page.waitForTimeout(900);
  await openFix(page);
  await topSheet(page).getByRole('button', { name: '닫기' }).tap();
  await fixGone(page);
  await page.waitForTimeout(300);
  await openFix(page);
  assert.equal(await topSheet(page).getByRole('button', { name: '저장' }).isEnabled(), false, '고친 것이 없으면 저장할 것도 없다');
  await word(page, '哪裡').tap();
  assert.equal(await tone(page, '哪', '3성').getAttribute('aria-checked'), 'true');
  await tone(page, '哪', '2성').tap();
  assert.equal(await word(page, '哪裡').getAttribute('aria-label'), '哪裡 읽기 nálǐ', '시트의 문장도 그 자리에서 바뀐다');
  await saveFix(page);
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
  assert.equal(await topSheet(page).getByLabel('문장', { exact: true }).count(), 0, '대화의 글은 고치지 않는다');
  await topSheet(page).locator('button.word').first().tap();
  await topSheet(page).getByRole('button', { name: '글자 고치기' }).tap();
  const latin = topSheet(page).getByLabel('로마자');
  assert.equal(await latin.inputValue(), 'ni hao');
  await latin.fill('ni haq');
  await topSheet(page).getByText('병음 아님').waitFor();
  assert.equal(await topSheet(page).getByRole('button', { name: '저장' }).isEnabled(), false);
  await latin.fill('nin hao');
  await topSheet(page).getByLabel('번역').fill('어서 오세요. 무엇을 드릴까요?');
  await saveFix(page);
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
  await topSheet(page).getByLabel('문장', { exact: true }).fill('We will keep the garden.');
  await topSheet(page).getByLabel('뜻').fill('그만두다, 포기하다');
  await topSheet(page).getByRole('button', { name: '저장' }).tap();
  await topSheet(page).getByText(/문장에 give up 없음/).waitFor();
  await topSheet(page).getByLabel('문장', { exact: true }).fill('She never gave up her garden.');
  await topSheet(page).getByLabel('번역').fill('그는 정원을 포기하지 않았다.');
  await saveFix(page);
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
  await topSheet(page).getByLabel('뜻').fill('버블 밀크티');
  await topSheet(page).getByRole('switch', { name: '대만에서 쓰지 않는 말' }).tap();
  await saveFix(page);
  assert.equal(await page.locator('dialog[open]').count(), 1, '자세히는 열려 있다');
  await sheet(page).locator('.item-ko', { hasText: '버블 밀크티' }).waitFor();
  await sheet(page).getByText('직접 뺌').waitFor();
  // 쓰인 문장의 읽기도 여기서 고친다
  await sheet(page).locator('.uses').getByRole('button', { name: '고치기' }).first().tap();
  await topSheet(page).locator('button.word').first().waitFor();
  await page.keyboard.press('Escape');
  await fixGone(page);
  await closeSheet(page);
  await row.filter({ hasText: '버블 밀크티' }).waitFor();
});

const settings = async (page) => { await press(page, '설정'); await settled(page); };
const search = async (page, text) => { await page.getByRole('searchbox', { name: '검색' }).fill(text); };
const libRow = (page, text) => page.locator('.nb-lib .nb-row > button', { hasText: text });
/** 검색 결과의 단어를 열어 고친다 */
async function fixFound(page, lemma, make) {
  await search(page, lemma);
  await libRow(page, lemma).first().tap();
  await openFix(page, sheet(page));
  await make(topSheet(page));
  await saveFix(page);
}
const openList = async (page) => { await settings(page); await page.getByRole('button', { name: /^고친 것 보기/ }).tap(); await page.getByRole('heading', { name: '고친 것' }).waitFor(); await settled(page); };
const fixed = (page, text) => page.locator('.fixes > li', { hasText: text });

test('검색 결과에서 고친 뜻과 예문으로 찾고, 목록에서 버리고 되돌리고, 표로 내보낸다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone({ acceptDownloads: true, time: '2026-12-25T09:00' });
  const page = await phone.open();
  await begin(page, english(), chinese());
  await settings(page);
  assert.equal(await page.getByText('고친 것').count(), 0, '고친 것이 없으면 줄도 없다');
  await press(page, '홈으로');
  await notebook(page);
  await fixFound(page, 'harbour', async (form) => { await form.getByLabel('뜻').fill('항만'); });
  await sheet(page).locator('.item-ko', { hasText: '항만' }).waitFor();
  // 만나지 않은 단어의 예문도 고친다. 만난 것이 되지는 않는다
  await sheet(page).locator('.uses').getByRole('button', { name: '고치기' }).first().tap();
  await topSheet(page).getByLabel('문장', { exact: true }).fill('The old harbour was quiet at sunrise.');
  await saveFix(page);
  await sheet(page).getByText('The old harbour was quiet at sunrise.').waitFor();
  await sheet(page).getByText('복습 밖').waitFor({ state: 'detached' });
  await closeSheet(page);
  assert.deepEqual(await rowsIn(page, 'items'), []);
  await search(page, '항만');
  await libRow(page, 'harbour').filter({ hasText: '항만' }).waitFor();
  await fixFound(page, '散步', async (form) => { await form.getByRole('button', { name: /^읽기/ }).tap(); await form.getByRole('radiogroup', { name: '散 성조' }).getByRole('radio', { name: '3성' }).tap(); });
  await sheet(page).locator('.item-read', { hasText: 'sǎnbù' }).waitFor();
  await closeSheet(page);
  await press(page, '홈으로');

  await openList(page);
  assert.deepEqual((await page.locator('.fixes > li').evaluateAll((list) => list.map((li) => li.querySelector('.fix-change').innerText.replace(/다음으로 고침/, '').replace(/\s+/g, ' ')))).sort(), ['sànbù → sǎnbù', 'The harbour was quiet at sunrise. → The old harbour was quiet at sunrise.', '항구 → 항만'].sort());
  await audit(page, '고친 것');
  await fixed(page, '항만').getByRole('button', { name: '버리기' }).tap();
  await fixed(page, '항만').getByText('버림').waitFor();
  assert.equal((await rowsIn(page, 'marks')).some((m) => m.itemId.startsWith('en:harbour') && m.fix), false);
  await fixed(page, '항만').getByRole('button', { name: '되돌리기' }).tap();
  await fixed(page, '항만').getByRole('button', { name: '버리기' }).waitFor();
  await press(page, '설정으로');
  await settled(page);
  await page.getByRole('button', { name: /^고친 것 보기/ }).getByText('3').waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^고친 것 내보내기/ }).tap()]);
  assert.equal(download.suggestedFilename(), 'cems-fixes-20261225.csv');
  const lines = (await readFile(await download.path(), 'utf8')).replace('\ufeff', '').split('\n');
  assert.equal(lines[0], 'id,lang,lemma,field,ref,old,now,date,of');
  assert.ok(lines.some((l) => /,en,harbour,ko,,항구,항만,2026-12-25,/.test(l)), lines.join('\n'));
  assert.ok(lines.some((l) => /,zh-TW,散步,read,,sànbù,sǎnbù,/.test(l)));
  await page.getByRole('button', { name: /^고친 것 내보내기/ }).getByText(/내보냄/).waitFor();
});

test('새 자료가 고친 곳을 바꾸면 내 것과 새 것 가운데 하나를 남긴다. 자료에 없어진 것은 그렇다고 적는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await notebook(page);
  await fixFound(page, 'harbour', async (form) => { await form.getByLabel('뜻').fill('항만'); });
  await sheet(page).locator('.uses').getByRole('button', { name: '고치기' }).first().tap();
  await topSheet(page).getByLabel('번역').fill('동틀 녘 항구는 조용했다.');
  await saveFix(page);
  await closeSheet(page);
  await fixFound(page, 'ladder', async (form) => { await form.getByLabel('뜻').fill('사닥다리'); });
  await closeSheet(page);
  await press(page, '홈으로');
  await settings(page);
  await bring(page, { ...english((list) => list.filter((e) => e.lemma !== 'ladder').map((e) => (e.lemma === 'harbour' && e.ko === '항구' ? { ...e, ko: '항구 도시', ex: [{ ...e.ex[0], ko: '해 뜰 때 항구는 고요했다.' }] } : e))), madeAt: '2027-02-01' });
  await page.getByText('원본이 바뀜 2').waitFor();
  await audit(page, '원본이 바뀐 설정');
  await page.getByRole('button', { name: /^고친 것 보기/ }).tap();
  await settled(page);
  await audit(page, '원본이 바뀐 목록');
  await fixed(page, '사닥다리').getByText('자료에 없음').waitFor();
  assert.match(await fixed(page, '사닥다리').innerText(), /^ladder/);
  const mean = fixed(page, '항만');
  assert.match(await mean.innerText(), /항구 도시/);
  await mean.getByRole('button', { name: '새 자료로' }).tap();
  await mean.getByText('새 자료로 바꿈').waitFor();
  await fixed(page, '동틀 녘').getByRole('button', { name: '내 것 그대로' }).tap();
  await fixed(page, '동틀 녘').getByRole('button', { name: '버리기' }).waitFor();
  await press(page, '설정으로');
  await settled(page);
  assert.equal(await page.getByText(/원본이 바뀜/).count(), 0);
  await press(page, '홈으로');
  await notebook(page);
  await search(page, 'harbour');
  await libRow(page, '항구 도시').first().tap();
  await sheet(page).getByText('동틀 녘 항구는 조용했다.').waitFor();
});

const LOOKS = [['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['가장 큰 글자', { text: 53 }]];
for (const [name, look] of LOOKS) test(`고치기의 화면: ${name}`, { timeout: 90_000 }, async () => {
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
  await topSheet(page).getByRole('button', { name: '글자 고치기' }).tap();
  await topSheet(page).getByLabel('로마자').fill('x');
  await audit(page, '틀린 로마자');
  await topSheet(page).getByLabel('로마자').fill('nali');
  await topSheet(page).locator('.fix-word').first().tap();
  await audit(page, '표현의 칸');
  await topSheet(page).getByRole('button', { name: '닫기' }).tap();
  await fixGone(page);
  await page.getByRole('button', { name: /자세히$/ }).first().tap();
  await sheet(page).locator('.uses').waitFor();
  await audit(page, '자세히');
});

/** 대화의 첫날: 줄 보기, 따라 말하기, 역할의 답에 있다 */
for (const [name, look] of LOOKS) test(`대화에서 고치기가 있는 자리: ${name}`, { timeout: 90_000 }, async () => {
  const { text, ...options } = look;
  const phone = await kit.phone(options);
  if (text) await setTextSize(phone, text);
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  const seen = new Set();
  for (let i = 0; i < 80 && seen.size < 3; i++) {
    await settled(page);
    const at = await where(page);
    if (at === 'done') break;
    const name = at === 'judge' ? (await page.locator('.partner').count() ? '역할' : null) : ['lines', 'shadow'].includes(at) ? at : null;
    if (name && !seen.has(name)) {
      seen.add(name);
      assert.equal(await page.getByRole('button', { name: '고치기', exact: true }).count(), 1, name);
      await audit(page, name);
    }
    await step(page, { wrong: true });
  }
  assert.deepEqual([...seen].sort(), ['lines', 'shadow', '역할'].sort());
});
